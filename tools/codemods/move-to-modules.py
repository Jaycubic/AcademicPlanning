#!/usr/bin/env python3
"""Move server/controllers + server/routes into server/modules/<domain>/{controllers,routes}/ (git mv),
rewriting every literal relative require() that points at a moved file, and the moved files' own requires.

  python tools/codemods/move-to-modules.py            # dry run: prints the plan and what is skipped
  python tools/codemods/move-to-modules.py --apply    # git mv + rewrite

Never moved (reported): files using __dirname/__filename (paths would silently change), files with dynamic
require(), non-JS assets (PDF templates). Verification afterwards: node --check every file, every server test,
and perf/security/route-dump.cjs before/after must be identical.
"""
import os, re, subprocess, sys
from pathlib import Path, PurePosixPath

SERVER = Path(__file__).resolve().parents[2] / 'server'
APPLY = '--apply' in sys.argv

# Ordered: first match wins. Matched against the lower-cased file name without extension.
RULES = [
    ('planning',   r'^planning|^(allocation|capacity|crosslist|cycle|electives|generation(summary)?|grid|guide|offering|owner(ship)?|pipeline|policy|report|review|rule|section|setup|stage|studentelective|workflow)controller$'),
    ('audits',     r'audit|shortfall|degreeprogress|specializationrepair|^repair'),
    ('sports',     r'^sports|masterclass|loadsportsattendance|importsportsregistered'),
    ('people',     r'visitingfacultypayment'),
    ('feedback',   r'feedback|midterm|endterm|commentanalysis'),
    ('students',   r'^student|studentmaster|majorminor|employeestudent|^employee|studyabroad|fourthyear|importsdah|photoportal'),
    ('curriculum', r'annexure|coursearea|classroom|foundationcoreplanning|negativecourse|specscoursepreq|sectioncoding|calendar|electivesportal|programchange'),
    ('people',     r'faculty|^hod|department|school|^area|^role|^user|^auth|^login|settings|legaldocument|footer'),
    ('documents',  r'^pdf|certificates|export|excelimport'),
    ('operations', r'activitytracker|^task|communicationdashboard|webhook'),
]
RE_REQ = re.compile(r"""(require(?:\.resolve)?\(\s*)(['"])(\.{1,2}/[^'"]+)\2""")
RE_UNSAFE = re.compile(r'__dirname|__filename|require\(\s*[^\'"\s)]|require\(\s*`')


def domain_of(name):
    stem = name.rsplit('.', 1)[0].lower()
    for dom, rx in RULES:
        if re.search(rx, stem):
            return dom
    return None


def resolve_js(from_dir: Path, spec: str):
    """Absolute file a relative require spec points to (Node resolution for local files), or None."""
    base = (from_dir / spec).resolve()
    for cand in (base, base.with_name(base.name + '.js'), base.with_name(base.name + '.json'), base / 'index.js'):
        if cand.is_file():
            return cand
    return None


def rel_spec(from_dir: Path, target: Path, original: str):
    r = os.path.relpath(target, from_dir).replace('\\', '/')
    if not r.startswith('.'):
        r = './' + r
    # require('./models') resolved to models/index.js: keep pointing at the directory
    if target.name == 'index.js' and not re.search(r'(^|/)index(\.js)?$', original):
        r = r[: -len('/index.js')]
    # keep the author's style: drop ".js" if the original omitted it, keep "/index" style out
    if not original.endswith('.js') and r.endswith('.js'):
        r = r[:-3]
    return r


def plan():
    moves, skipped = {}, []
    for kind in ('controllers', 'routes'):
        for p in sorted((SERVER / kind).rglob('*')):
            if not p.is_file():
                continue
            if p.suffix != '.js':
                skipped.append((p, 'asset (not code)'))
                continue
            sub = p.parent.relative_to(SERVER / kind)          # e.g. PgMscAudit or planning
            dom = 'audits' if 'PgMscAudit' in sub.parts else 'planning' if 'planning' in sub.parts else domain_of(p.name)
            if not dom:
                skipped.append((p, 'no domain rule'))
                continue
            text = p.read_text(encoding='utf-8', errors='ignore')
            m = RE_UNSAFE.search(text)
            if m:
                skipped.append((p, f'uses {m.group(0).strip()}'))
                continue
            moves[p.resolve()] = (SERVER / 'modules' / dom / kind / sub / p.name).resolve()
    return moves, skipped


def main():
    moves, skipped = plan()
    by_dom = {}
    for src, dst in moves.items():
        by_dom.setdefault(dst.relative_to(SERVER / 'modules').parts[0], []).append(src)
    for dom in sorted(by_dom):
        print(f'{dom:11} {len(by_dom[dom]):3} files')
    print(f'moving {len(moves)}, skipping {len(skipped)}:')
    for p, why in skipped:
        print(f'  skip {p.relative_to(SERVER)} - {why}')
    if not APPLY:
        return

    # 1) rewrite requires in every JS file (with its FUTURE location for moved files)
    js_files = [p for p in SERVER.rglob('*.js') if 'node_modules' not in p.parts]
    rewrites = 0
    for f in js_files:
        f = f.resolve()
        text = f.read_text(encoding='utf-8', errors='surrogateescape')
        old_dir, new_dir = f.parent, moves.get(f, f).parent

        def fix(m):
            nonlocal rewrites
            target = resolve_js(old_dir, m.group(3))
            if target is None or (f not in moves and target not in moves):
                return m.group(0)              # nothing moved on either side: leave the line byte-identical
            new_target = moves.get(target, target)
            spec = rel_spec(new_dir, new_target, m.group(3))
            if spec == m.group(3):
                return m.group(0)
            rewrites += 1
            return f'{m.group(1)}{m.group(2)}{spec}{m.group(2)}'

        new = RE_REQ.sub(fix, text)
        if new != text:
            with open(f, 'w', encoding='utf-8', errors='surrogateescape', newline='') as fh:
                fh.write(new)
    # 2) git mv
    for src, dst in moves.items():
        dst.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(['git', 'mv', str(src), str(dst)], check=True, cwd=SERVER)
    print(f'rewrote {rewrites} require paths, moved {len(moves)} files')


if __name__ == '__main__':
    main()
