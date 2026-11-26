#!/usr/bin/env python3
"""Group the React app by domain: Code/src/pages/* -> Code/src/features/<domain>/pages/*, and move a
component/service/hook/util into features/<domain>/ ONLY when every file importing it belongs to that one domain
(shared code stays where it is). Rewrites every relative import / dynamic import() / vi.mock() specifier.

  python tools/codemods/move-frontend-features.py            # dry run (plan + counts)
  python tools/codemods/move-frontend-features.py --apply    # git mv + rewrite

Verification afterwards: `npm --prefix Code run build` (Rollup fails on any unresolved import), vitest, UI crawl.
"""
import os, re, subprocess, sys
from pathlib import Path

SRC = Path(__file__).resolve().parents[2] / 'Code' / 'src'
APPLY = '--apply' in sys.argv
EXTS = ['', '.jsx', '.js', '.tsx', '.ts', '/index.jsx', '/index.js']
CODE = {'.js', '.jsx', '.ts', '.tsx'}
SPEC = re.compile(r"""((?:from|import|vi\.mock|vi\.importActual|import\()\s*\(?\s*)(['"])(\.{1,2}/[^'"]+)\2""")

PAGE_RULES = [
    ('planning',  r'^planning'),
    ('audits',    r'audit|degreeprogress|auditing'),
    ('sports',    r'sports|masterclass'),
    ('feedback',  r'feedback|endterm|midterm|visitingfacultymidterm'),
    ('electives', r'elective|programchange'),
    ('students',  r'student|parentinfo|idcard|photo|fourthyear|sdah|studyabroad|nomination|declaration|reportday|annexurestudent'),
    ('curriculum', r'annexure|coursearea|foundationcore|negativecourse|specscourse|calendar'),
    ('people',    r'faculty|users|profile|employee|payment|settings'),
    ('operations', r'queue|task|analytics|dashboard|certificates|communication|assigncounter'),
]
KEEP_PAGES = {'login', 'notfound', 'maintenance'}   # app shell stays in pages/


def page_domain(rel: Path):
    if rel.parts[0] == 'planning':
        return 'planning'
    stem = rel.stem.lower()
    if stem in KEEP_PAGES:
        return None
    for dom, rx in PAGE_RULES:
        if re.search(rx, stem):
            return dom
    return None


def resolve(from_dir: Path, spec: str):
    base = (from_dir / spec)
    for e in EXTS:
        c = Path(os.path.normpath(str(base) + e))
        if c.is_file():
            return c.resolve()
    return None


def imports_of(f: Path):
    try:
        text = f.read_text(encoding='utf-8')
    except UnicodeDecodeError:
        return []
    return [t for m in SPEC.finditer(text) if (t := resolve(f.parent, m.group(3)))]


def main():
    files = [p.resolve() for p in SRC.rglob('*') if p.is_file() and 'node_modules' not in p.parts]
    code = [f for f in files if f.suffix in CODE]
    importers = {}
    for f in code:
        for t in imports_of(f):
            importers.setdefault(t, set()).add(f)

    moves, dom_of = {}, {}
    for f in (SRC / 'pages').rglob('*'):
        if not f.is_file():
            continue
        f = f.resolve()
        rel = f.relative_to((SRC / 'pages').resolve())
        d = page_domain(rel)
        if d:
            sub = rel.relative_to('planning') if rel.parts[0] == 'planning' else rel
            moves[f] = (SRC / 'features' / d / 'pages' / sub).resolve()
            dom_of[f] = d

    # Pull domain-exclusive shared code into the domain, to a fixed point.
    shared_roots = [(SRC / x).resolve() for x in ('components', 'services', 'hooks', 'utils')]
    changed = True
    while changed:
        changed = False
        for f in files:
            if f in moves or not any(r in f.parents for r in shared_roots):
                continue
            users = importers.get(f, set()) - {f}
            if not users:
                continue
            doms = {dom_of.get(u) for u in users}
            if len(doms) == 1 and None not in doms:
                d = doms.pop()
                root = next(r for r in shared_roots if r in f.parents)
                rel = f.relative_to(root)
                if rel.parts[0].lower() == d:          # components/planning/x -> features/planning/components/x
                    rel = rel.relative_to(rel.parts[0])
                moves[f] = (SRC / 'features' / d / root.name / rel).resolve()
                dom_of[f] = d
                changed = True

    counts = {}
    for f, d in dom_of.items():
        counts.setdefault(d, [0, 0])[0 if (SRC / 'pages').resolve() in f.parents else 1] += 1
    for d in sorted(counts):
        print(f'{d:11} pages {counts[d][0]:3}  domain-only components/services {counts[d][1]:3}')
    print(f'moving {len(moves)} files; shared code left in place: '
          f'{sum(1 for f in files if any(r in f.parents for r in shared_roots) and f not in moves)} files')
    if not APPLY:
        return

    rewrites = 0
    for f in code:
        text = f.read_text(encoding='utf-8')
        old_dir, new_dir = f.parent, moves.get(f, f).parent

        def fix(m):
            nonlocal rewrites
            target = resolve(old_dir, m.group(3))
            if target is None:
                return m.group(0)
            nt = moves.get(target, target)
            spec = os.path.relpath(nt, new_dir).replace('\\', '/')
            if not spec.startswith('.'):
                spec = './' + spec
            # keep the author's extension style
            orig_ext = Path(m.group(3)).suffix
            if orig_ext not in ('.jsx', '.js', '.ts', '.tsx', '.css', '.svg', '.png', '.json'):
                spec = re.sub(r'(/index)?\.(jsx|js|tsx|ts)$', '', spec) if not m.group(3).endswith('/index') else re.sub(r'\.(jsx|js)$', '', spec)
            if spec == m.group(3):
                return m.group(0)
            rewrites += 1
            return f'{m.group(1)}{m.group(2)}{spec}{m.group(2)}'

        new = SPEC.sub(fix, text)
        if new != text:
            with open(f, 'w', encoding='utf-8', newline='') as fh:
                fh.write(new)
    for src, dst in moves.items():
        dst.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(['git', 'mv', str(src), str(dst)], check=True, cwd=SRC)
    print(f'rewrote {rewrites} import specifiers')


if __name__ == '__main__':
    main()
