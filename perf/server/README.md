# On-server stress testing (production host, clone data)

Everything here runs **next to** production on `delloldserver` without touching it:

| Live | Stress copy |
|---|---|
| ACPserver :5050, `/opt/View/AcademicPlanning` | **ACPstress :5070**, `~/acp-stress/app` (git checkout of any ref) |
| Postgres `academicplanning` | `academicplanning2` (pg_dump/restore, row-for-row identical when cloned) |
| MySQL `studenttracking` | `studenttracking2` (`clone-mysql.cjs`) |
| Redis :6379 (shared with other apps) | **ACPstress-redis :6390** (private: queues/crons cannot take live jobs) |
| rust-photo-service :8086 | **ACPstress-photo :8096**, photos in `~/acp-stress/photos` |
| JWT / encryption secrets | fresh per setup (live sessions are useless here and vice versa) |
| e-mail, outbound webhooks | blanked |

Port 5070 (not 5060: fetch() refuses 5060/SIP) is firewalled from the LAN; tests run on the host or through
`ssh -L 5070:127.0.0.1:5070`.

```bash
# once
createdb ... academicplanning2 && pg_dump -Fc academicplanning | pg_restore -d academicplanning2   # see git log for the exact command
node clone-mysql.cjs studenttracking2                       # run from /opt/View/AcademicPlanning/server

# deploy a ref (git bundle of your branch at ~/acp-stress/branch.bundle, or any live ref)
~/acp-stress/bin/setup-stress.sh refs/remotes/bundle/<branch> install     # npm ci
~/acp-stress/bin/setup-stress.sh <live-commit> link                         # reuse live node_modules
STRESS_SPLIT=1 pm2 startOrReload ~/acp-stress/bin/ecosystem.stress.config.js  # api + worker processes
~/acp-stress/bin/setup-stress-photo.sh && pm2 restart ACPstress

# session for tests (prints TOKEN=...)
cd ~/acp-stress/app/server && node ~/acp-stress/bin/mint-stress.cjs 1 admin admin perf-device-0001 | sed -n 's/^TOKEN=//p' > ~/acp-stress/token

# load, host sampling, report
cd ~/acp-stress && (bin/sampler.sh reports/run-host.csv 480 &) && \
  node load/ramp.mjs --token "$(cat token)" --steps 5,10,25,50,100,200,400 --step-seconds 45 --out reports/run.json
python3 load/report.py reports/run.json reports/run-host.csv

# CPU profile under load: kill -USR2 $(pm2 pid ACPstress) ... kill -USR2 again; node bin/cpu-hotspots.mjs reports/cpu-*.cpuprofile
# security: node security/route-inventory.mjs app/server > routes.json; node security/sqli-probe.mjs --routes routes.json --token "$(cat token)"

# remove
~/acp-stress/bin/teardown-stress.sh [--drop-dbs]
```

The load generator gives every virtual user its own client IP (`X-Forwarded-For`, the app trusts one hop) so
the per-IP rate limiter behaves as with real users, and stops at the first step that breaks the SLO twice
(p95 > 3 s or > 2 % errors) or when host MemAvailable falls under 1.2 GB.
