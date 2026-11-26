#!/usr/bin/env bash
# Isolated copy of rust-photo-service for the stress instance (same binary as live):
#   MySQL studenttracking -> studenttracking2, Redis -> :6390, port 8096, photos -> ~/acp-stress/photos.
# Points ACPstress at it (RUST_PHOTO_URL) so upload tests never touch live photos.
set -euo pipefail
LIVE=/opt/View/AcademicPlanning
BASE="$HOME/acp-stress"
DIR="$BASE/photo"
mkdir -p "$DIR" "$BASE/photos"
umask 077
python3 - "$LIVE/rust-photo-service/.env" "$DIR/.env" "$BASE/photos" <<'PY'
import sys, re
src, dst, photos = sys.argv[1:4]
over = {'DB_NAME': 'studenttracking2', 'REDIS_HOST': '127.0.0.1', 'REDIS_PORT': '6390', 'REDIS_PASSWORD': '',
        'RUST_PHOTO_PORT': '8096', 'PHOTO_DIR': photos}
out, seen = [], set()
for line in open(src, encoding='utf-8'):
    k = line.split('=', 1)[0].strip()
    if k == 'DATABASE_URL':
        line = re.sub(r'/studenttracking(\b|$)', '/studenttracking2', line)
    elif k == 'REDIS_URL':
        continue  # force REDIS_HOST/PORT below
    elif k in over:
        line = f'{k}={over[k]}\n'; seen.add(k)
    out.append(line if line.endswith('\n') else line + '\n')
out += [f'{k}={v}\n' for k, v in over.items() if k not in seen]
open(dst, 'w', encoding='utf-8').writelines(out)
PY
grep -qx 'RUST_PHOTO_PORT=8096' "$DIR/.env" && ! grep -E '^DATABASE_URL=.*/studenttracking$' "$DIR/.env" >/dev/null || { echo "safety check failed" >&2; exit 4; }
cd "$DIR"
pm2 delete ACPstress-photo >/dev/null 2>&1 || true
pm2 start "$LIVE/rust-photo-service/target/release/rust-photo-service" --name ACPstress-photo --cwd "$DIR" --interpreter none >/dev/null
# point the stress API at it
ENVF="$BASE/app/server/.env"
grep -q '^RUST_PHOTO_URL=' "$ENVF" && sed -i 's#^RUST_PHOTO_URL=.*#RUST_PHOTO_URL=http://127.0.0.1:8096/api/photo#' "$ENVF" || echo 'RUST_PHOTO_URL=http://127.0.0.1:8096/api/photo' >> "$ENVF"
echo "ACPstress-photo on :8096 (photos in $BASE/photos); restart ACPstress to pick up RUST_PHOTO_URL"
