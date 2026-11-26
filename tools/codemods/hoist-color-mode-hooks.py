#!/usr/bin/env python3
"""Hoist inline Chakra `useColorModeValue(...)` calls with LITERAL arguments to the top of their component.

Rules-of-Hooks bug class: calls like `bg={useColorModeValue('white', 'gray.800')}` placed after an early
`return` or inside `.map()` change the number of hooks between renders. A call whose arguments are only
string/number literals (or literal arrays/objects) has no dependency on render-time values, so hoisting it to
a const at the top of the component body is behaviour-identical.

  python tools/codemods/hoist-color-mode-hooks.py <file.jsx> --lines 203,208,... [--write]

--lines are the eslint `react-hooks/rules-of-hooks` report lines for useColorModeValue. Calls on those lines
whose arguments are not pure literals are left alone and listed as SKIPPED for manual review.
"""
import re, sys

LITERAL_ARGS = re.compile(r"""^\s*(('[^'\\]*'|"[^"\\]*"|-?\d+(\.\d+)?|\s|,)+)\s*$""")


def find_call(src, start):
    """Return (call_start, call_end) of `useColorModeValue(` balanced parens beginning at start."""
    i = src.index('(', start)
    depth = 0
    for j in range(i, len(src)):
        c = src[j]
        if c == '(':
            depth += 1
        elif c == ')':
            depth -= 1
            if depth == 0:
                return start, j + 1
    raise ValueError('unbalanced')


def component_body_start(src, pos):
    """Offset just after the opening `{` of the nearest preceding top-level function component."""
    best = None
    for m in re.finditer(r'^(export\s+)?(default\s+)?(function\s+[A-Z]\w*\s*|const\s+[A-Z]\w*\s*=\s*(React\.)?(memo\()?(function\s*)?)\(', src, re.M):
        if m.start() < pos:
            best = m
    if not best:
        raise ValueError('no component found')
    # skip the balanced parameter list, then optional `=>`, to the body brace
    depth, j = 0, best.end() - 1
    while True:
        c = src[j]
        depth += c == '('
        depth -= c == ')'
        j += 1
        if depth == 0:
            break
    brace = src.index('{', j)
    return src.index(chr(10), brace) + 1


def main():
    path = sys.argv[1]
    lines = {int(x) for x in sys.argv[sys.argv.index('--lines') + 1].split(',')}
    write = '--write' in sys.argv
    raw = open(path, 'rb').read().decode('utf-8')
    nl = '\r\n' if '\r\n' in raw else '\n'
    src = raw.replace('\r\n', '\n')
    line_starts = [0] + [m.end() for m in re.finditer('\n', src)]

    edits, skipped = [], []
    for ln in sorted(lines):
        a, b = line_starts[ln - 1], line_starts[ln] if ln < len(line_starts) else len(src)
        for m in re.finditer(r'useColorModeValue\s*\(', src[a:b]):
            s, e = find_call(src, a + m.start())
            args = src[src.index('(', s) + 1:e - 1]
            # UPPER_CASE.member args are allowed only for constants declared at module top level
            # (a component-local `const COLORS` would be in its TDZ above its declaration).
            consts = re.findall(r'\b([A-Z][A-Z0-9_]*)\.[A-Za-z0-9_]+', args)
            module_consts = set(re.findall(r'^(?:export\s+)?const\s+([A-Z][A-Z0-9_]*)\s*=', src, re.M))
            stripped = re.sub(r'\b[A-Z][A-Z0-9_]*\.[A-Za-z0-9_]+', "''", args) if all(c in module_consts for c in consts) else args
            if LITERAL_ARGS.match(stripped):
                edits.append((s, e, re.sub(r'\s+', ' ', args.strip())))
            else:
                skipped.append((ln, src[s:e][:80]))

    # group by component, dedupe identical args -> one const each
    by_comp = {}
    for s, e, args in edits:
        by_comp.setdefault(component_body_start(src, s), []).append((s, e, args))
    out = src
    for body, items in sorted(by_comp.items(), key=lambda x: -x[0]):
        names = {}
        for _, _, args in items:
            names.setdefault(args, f'cmv{len(names) + 1}')
        for s, e, args in sorted(items, key=lambda x: -x[0]):
            out = out[:s] + names[args] + out[e:]
        indent = re.match(r'\s*', out[body:]).group(0) or '  '
        decl = ''.join(f'{indent}const {n} = useColorModeValue({a}); // hoisted: Rules of Hooks\n' for a, n in names.items())
        out = out[:body] + decl + out[body:]
    print(f'{path}: hoisted {len(edits)} calls into {sum(len(set(a for *_, a in v)) for v in by_comp.values())} consts; skipped {len(skipped)}')
    for ln, txt in skipped:
        print(f'  SKIPPED line {ln}: {txt}')
    if write:
        open(path, 'wb').write(out.replace('\n', nl).encode('utf-8'))


if __name__ == '__main__':
    main()
