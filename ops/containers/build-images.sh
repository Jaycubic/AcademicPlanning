#!/usr/bin/env bash
# Build the two runtime images (rootless podman, as the app user).
#   bash ops/containers/build-images.sh
# Images: localhost/acp-rust:1  localhost/acp-node:1   (both FROM ubuntu:22.04, one shared base layer)
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
NODE_VERSION=$(node -p 'process.versions.node')          # same Node as the host runs today
CTX=$(mktemp -d); trap 'rm -rf "$CTX"' EXIT

podman build -t localhost/acp-rust:1 -f "$HERE/Containerfile.rust" "$CTX"

# Node: official tarball, verified against nodejs.org SHASUMS256 inside the build.
curl -fsSL -o "$CTX/node.tar.xz"    "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-linux-x64.tar.xz"
curl -fsSL -o "$CTX/SHASUMS256.txt" "https://nodejs.org/dist/v$NODE_VERSION/SHASUMS256.txt"

# Python: the distributions the server's import scripts actually import, plus their dependencies,
# pinned to the versions installed on the host today.
python3 - "$REPO/server/scripts" > "$CTX/python-requirements.txt" <<'PY'
import ast, sys, pathlib, re
from importlib import metadata
mods = set()
for f in pathlib.Path(sys.argv[1]).glob('*.py'):
    try: tree = ast.parse(f.read_text(encoding='utf-8', errors='ignore'))
    except SyntaxError: continue
    for n in ast.walk(tree):
        if isinstance(n, ast.Import): mods.update(a.name.split('.')[0] for a in n.names)
        elif isinstance(n, ast.ImportFrom) and n.module and n.level == 0: mods.add(n.module.split('.')[0])
mods -= set(sys.stdlib_module_names)
dist_of = metadata.packages_distributions()
# Python 3.10 maps modules only via top_level.txt, which meson-built wheels (pandas, numpy) lack:
# fall back to a distribution named like the module.
todo = {d for m in mods for d in dist_of.get(m, [m])}
seen = {}
while todo:
    d = todo.pop()
    key = d.lower().replace('_', '-')
    if key in seen: continue
    try: dist = metadata.distribution(d)
    except metadata.PackageNotFoundError: continue
    seen[key] = f"{dist.metadata['Name']}=={dist.version}"
    for req in dist.requires or []:
        if 'extra ==' in req: continue
        todo.add(re.split(r'[ ;<>=!~\[(]', req, 1)[0])
print('\n'.join(sorted(seen.values())))
PY
echo "python requirements:"; sed 's/^/  /' "$CTX/python-requirements.txt"

cp "$HERE/Containerfile.node" "$CTX/"
podman build -t localhost/acp-node:1 --build-arg NODE_VERSION="$NODE_VERSION" -f "$CTX/Containerfile.node" "$CTX"
podman image ls --format '{{.Repository}}:{{.Tag}}  {{.Size}}' | grep -E 'acp-(rust|node)'
