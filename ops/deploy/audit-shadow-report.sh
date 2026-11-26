#!/usr/bin/env bash
# Summarise AUDIT_ENGINE=shadow comparisons from the PM2 logs (ACPserver instances + ACPworker).
#   bash ops/deploy/audit-shadow-report.sh [since, e.g. 2026-11-26T16:00]
# Verdicts: identical | same rows, order differs (normal: the native engine's own order is random)
#           | CONTENT DIFFERS (investigate before AUDIT_ENGINE=service) | SERVICE CALL FAILED
# Switch when you have enough runs with 0 "CONTENT DIFFERS" and 0 failures:
#   set AUDIT_ENGINE=service in server/.env, then pm2 startOrReload ecosystem.config.js --only ACPserver
#   and --only ACPworker. Back: AUDIT_ENGINE=native, same two commands.
set -euo pipefail
SINCE=${1:-}
cat "$HOME"/.pm2/logs/ACPserver-out*.log "$HOME"/.pm2/logs/ACPworker-out*.log 2>/dev/null \
  | { grep -h '"audit shadow' || true; } | python3 -c '
import sys, json, collections
since = sys.argv[1] if len(sys.argv) > 1 else ""
c = collections.Counter(); bad = []; ms = collections.defaultdict(list)
for line in sys.stdin:
    try: j = json.loads(line)
    except ValueError: continue
    if since and j.get("time", "") < since: continue
    if j.get("err"): v = "SERVICE CALL FAILED"
    elif j.get("equal"): v = "identical"
    elif j.get("sameContent"): v = "same rows, order differs"
    else: v = "CONTENT DIFFERS"
    c[(j.get("engine"), v)] += 1
    if "ms" in j: ms[j.get("engine")].append(j["ms"])
    if v in ("CONTENT DIFFERS", "SERVICE CALL FAILED"): bad.append(j)
if not c:
    print("no shadow comparisons yet (they appear when an audit runs; nightly crons: UoK 02:00, sports 03:00)"); sys.exit(0)
for (e, v), n in sorted(c.items()):
    t = sorted(ms.get(e, [0])); print(f"{n:5}  {e:24} {v:28} service median {t[len(t)//2]} ms")
print(f"total {sum(c.values())}, needing attention {len(bad)}")
for b in bad[:5]: print("  ", {k: b.get(k) for k in ("time", "engine", "nativeLen", "serviceLen", "err")})
' "$SINCE"
