#!/usr/bin/env bash
# Stand up (or refresh) the isolated stress-test copy of the API on the production host.
#
#   perf/server/setup-stress.sh <git-ref> [link|install]
#
# What it creates, all under ~/acp-stress (never inside /opt/View/AcademicPlanning):
#   app/            git checkout of <git-ref> (local clone of the live repo)
#   app/server/.env copy of the live .env with every stateful target redirected:
#                     Postgres  academicplanning  -> academicplanning2
#                     MySQL     studenttracking   -> studenttracking2
#                     Redis     :6379             -> :6390 (private instance; queues/crons cannot steal live jobs)
#                     JWT / refresh / token-encryption secrets -> fresh (live sessions are useless here and vice versa)
#                     e-mail and outbound webhooks blanked (no mail reaches real people)
#                     PORT 5070
# PM2 apps: ACPstress-redis, ACPstress. Remove everything with perf/server/teardown-stress.sh.
#
# deps: "link" re-uses the live node_modules read-only (only valid when the ref has the same lockfile),
#       "install" runs npm ci in the checkout.
set -euo pipefail
REF="${1:?usage: setup-stress.sh <git-ref> [link|install]}"
DEPS="${2:-link}"
LIVE=/opt/View/AcademicPlanning
BASE="$HOME/acp-stress"
HERE="$(cd "$(dirname "$0")" && pwd)"
APP="$BASE/app"
mkdir -p "$BASE/logs"

if [ ! -d "$APP/.git" ]; then
  git clone --quiet --no-checkout "$LIVE" "$APP"
fi
git -C "$APP" fetch --quiet "$LIVE" '+refs/heads/*:refs/remotes/live/*' || true
[ -f "$BASE/branch.bundle" ] && git -C "$APP" fetch --quiet "$BASE/branch.bundle" '+refs/heads/*:refs/remotes/bundle/*' || true
git -C "$APP" checkout --quiet --force --detach "$REF"
echo "checked out $(git -C "$APP" log --oneline -1)"

cd "$APP/server"
# Build outputs that exist only on the live host (not in git): the napi audit engine.
cp -p "$LIVE"/server/audit-engine-native/{index.js,index.d.ts,*.node} audit-engine-native/
case "$DEPS" in
  link)
    if ! cmp -s package-lock.json "$LIVE/server/package-lock.json"; then
      echo "lockfile differs from live: use 'install'" >&2; exit 3
    fi
    rm -rf node_modules && ln -s "$LIVE/server/node_modules" node_modules ;;
  install)
    [ -L node_modules ] && rm node_modules
    nice -n 10 npm ci --no-audit --no-fund --loglevel=error ;;
  *) echo "deps must be link|install" >&2; exit 2 ;;
esac

# Build the redirected .env (python keeps values byte-exact; nothing is printed).
umask 077
python3 - "$LIVE/server/.env" .env <<'PY'
import sys, secrets
src, dst = sys.argv[1], sys.argv[2]
override = {
    'PORT': '5070',
    'DBP_NAME': 'academicplanning2',
    'DB_NAME': 'studenttracking2',
    'REDIS_HOST': '127.0.0.1', 'REDIS_PORT': '6390', 'REDIS_PASSWORD': '', 'REDIS_URL': 'redis://127.0.0.1:6390',
    'REALTIME_PORT': '5071', 'REALTIME_INTERNAL_KEY': secrets.token_hex(24),
    'JWT_SECRET': secrets.token_hex(48), 'REFRESH_SECRET': secrets.token_hex(48),
    'TOKEN_ENCRYPTION_KEY': secrets.token_hex(32), 'FINGERPRINT_PEPPER': secrets.token_hex(32),
    'METRICS_TOKEN': secrets.token_hex(24),
    'EMAIL_USER': '', 'EMAIL_PASS': '',
    'APPS_SCRIPT_WEBHOOK_URL': '', 'APP_WEBHOOK_CALLBACK_URL': '',
    'LOG_PRETTY': 'false', 'NODE_ENV': 'production',
}
out, seen = [], set()
for line in open(src, encoding='utf-8'):
    k = line.split('=', 1)[0].strip()
    if '=' in line and not line.lstrip().startswith('#') and k in override:
        out.append(f'{k}={override[k]}\n'); seen.add(k)
    elif k == 'DATABASE_URL' and '=' in line:
        out.append(line.replace('/academicplanning', '/academicplanning2').replace('/academicplanning22', '/academicplanning2'))
    else:
        out.append(line if line.endswith('\n') else line + '\n')
out += [f'{k}={v}\n' for k, v in override.items() if k not in seen]
open(dst, 'w', encoding='utf-8').writelines(out)
PY
# Hard safety check: never start against live stores.
for want in 'DBP_NAME=academicplanning2' 'DB_NAME=studenttracking2' 'REDIS_PORT=6390' 'PORT=5070' 'REDIS_URL=redis://127.0.0.1:6390'; do
  grep -qx "$want" .env || { echo "safety check failed: $want missing" >&2; exit 4; }
done

pm2 startOrReload "$HERE/ecosystem.stress.config.js" --update-env
pm2 save --force >/dev/null 2>&1 || true
echo "ACPstress up on :5070 (logs: pm2 logs ACPstress)"
