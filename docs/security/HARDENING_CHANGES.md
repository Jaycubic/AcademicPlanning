# Security & performance hardening - what changed, how to deploy, how to roll back

Branch `audit/security-performance-hardening`. No business rule was changed. Nothing is deployed or pushed yet.

## Security changes
| # | Finding | Fix | Kill switch / config |
|---|---------|-----|----------------------|
| 1 | The auth middleware printed the decoded JWT (userId, role, device hash) on every request | removed; structured, payload-free logging | - |
| 2 | **10 route groups had no authentication**: `/api/students` (read, create, PATCH, DELETE, photo upload, parents' info), `/api/legal-documents` (CRUD), employee lookup, Excel exports, save-audit, others-shortfall, specialization-repair (trigger), dashboards, footer | session required (`validateTokenOnlyJwt`: signature + revocation + single-session) | - |
| 3 | Socket.IO / Yjs endpoint accepted anyone | handshake verifies the same JWT and session | `SOCKET_AUTH=off` |
| 4 | CORS reflected any `Origin` with credentials | allow-list | `CORS_ALLOWED_ORIGINS` (unset = old behaviour + warning) |
| 5 | Webhook secret compared with `!==` | constant-time compare | - |
| 6 | Device fingerprint: unkeyed SHA-256 over the **full** user agent (breaks on browser updates, precomputable) | v2: HMAC over device id + browser family + OS + device class; device-id shape validation; IP /24 tracking; v1 tokens still accepted during rollout | `FINGERPRINT_PEPPER`, `FINGERPRINT_REQUIRE_DEVICE_ID`, `FINGERPRINT_BIND_IP`, `FINGERPRINT_LEGACY` |
| 7 | A user could be signed in on any number of computers | **one active session per user**: a new login ends the previous one (access + refresh tokens rejected, `SESSION_REPLACED`); logout tombstones the session; per-user session event log; `GET /api/auth/session`; the SPA returns the old device to /login with an explanation | `SINGLE_SESSION=off`, `SINGLE_SESSION_EXEMPT_ROLES` |
| 8 | No maintenance mode | `MAINTENANCE_MODE=on` or `touch server/MAINTENANCE_ON` -> every `/api` call answers 503, SPA shows the "System is under Security Maintenance" page, owner bypass token | `MAINTENANCE_*` |
| 9 | 48 + 21 known vulnerable dependencies | semver-safe upgrades: server 48 -> 16 findings, frontend 21 -> 5; the rest are baselined with reasons in `ci/baselines/npm-audit-accepted.json` | - |
| 11 | **SQL injection** in `/api/sports-attendance`, `/export`, `/export-consolidated` (9 query parameters each + `sortField`/`sortDir`/`page`/`limit`), any signed-in user. Confirmed on the clone by `perf/security/sqli-probe.mjs` (3 of 296 GET routes) | `utils/sportsAttendanceFilter`: Sequelize replacements, ORDER BY whitelist, integer paging. Same rows as before for 13/13 real filter combinations (`perf/security/sports-filter-equivalence.cjs`) | - |
| 12 | 7 runtime packages (`bull`, `google-auth-library`, `form-data`, `luxon`, `ioredis`, `uuid`, `fontkit`) were never declared: a clean `npm ci` crashed at boot | declared at the exact versions live runs; `ci/check-undeclared-deps.mjs` in `sec-deps` | - |
| 13 | **15 of 41 accounts use a well-known default password**, incl. 2 `admin` and 1 `SportsSuperAdmin` (email OTP is then the only real factor) | NOT changed (account data). IDs in `~/acp-stress/reports/weak-passwords.json` on the server | **owner action: force reset** |
| 14 | **Production Redis has no password** (`.env` sets `REDIS_PASSWORD`, server ignores it); sessions and refresh tokens readable by any process on the shared host | NOT changed (shared by other apps) | **owner action: `requirepass` + update every app's env** |
| 10 | Hard-coded fallback internal key in `electivesPortalRoutes.js`, `rust-electives-service/src/{middleware,auth}.rs` | **NOT changed** (changing would alter production behaviour) - the key is in git history, so **rotate it** and then remove the fallbacks | owner action |

## Performance changes
| Change | Measured |
|---|---|
| `crosslist/conflictIndex`: per-student conflict map memoised by (batch, major, secondary major, minor) | `resolveStudentConflicts` x 5,000 students: **1,617 ms -> 36 ms (45x)**, output identical (property test vs. the retained reference implementation) |
| gzip compression for API responses | smaller payloads on large JSON lists |
| `/metrics` (Prometheus) | enables Grafana |
| `LOG_PRETTY=false` | removes synchronous pino-pretty formatting from the hot path (default unchanged) |
| Faculty list: 3 `findByPk` per row -> 1 batched query per lookup table (`service/faculty/facultyEnricher`) | `/api/faculty` p50 393 ms -> 37 ms at 5 users (clone, on-server) |
| Access-token AES decrypt memoised per token (`security/tokenCipher`) | was 11 % of API CPU under load |
| `ACP_ROLE=api|worker` process split (default `all` = unchanged) + graceful shutdown | see `docs/architecture/2026-11-26-architecture-review.md` |

### Database findings (read-only statistics on production)
* `sports_attendance`: **3.56 M** sequential scans reading 65 billion tuples; `sportsatt_devicelog1part1` 24 billion;
  `sports_registered_students` 5.4 billion; `sportsstudent_unique_schedule` 4.4 billion; `degreeprogressaudit` 1.1 billion
  although the tables are small (2k-28k rows). Something polls or loops over them. Next step: capture the statements
  with `pg_stat_statements` (not installed) or `log_min_duration_statement` and fix on the clone with `perf/db/explain-suite.json`.
* 8 large `*_trgm` GIN indexes on `degreeprogressaudit` / `annexurestudentcourses` / `sportsatt_*` have **never been used** (~70 MB, slow every import). Candidates to drop after the clone confirms no query needs them.

## Deploy order
1. (nothing in the database changes).
2. Set new env vars in the PM2 environment: `METRICS_TOKEN`, optionally `FINGERPRINT_PEPPER`, `CORS_ALLOWED_ORIGINS`, `MAINTENANCE_BYPASS_TOKEN`.
3. `npm ci` in `server/` (new deps: compression, cookie, prom-client) and `Code/`, rebuild the frontend, `pm2 reload ACPserver ACPclient`.
4. Everyone is signed in with legacy tokens for up to 45 min; they keep working. After that set `FINGERPRINT_LEGACY=off`.
5. Before step 3 check ACPserver logs for **anonymous callers of the newly protected paths** (another PM2 app may call `/api/students`).

## Roll back
`git revert` the branch merge and `pm2 reload`; or set `SINGLE_SESSION=off SOCKET_AUTH=off` for a soft rollback of the behavioural changes. Redis keys `sess:*` are harmless leftovers.
