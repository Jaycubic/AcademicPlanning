## What and why

## Business logic
- [ ] No business rule changed (or the change is described above and approved)

## Security checklist
- [ ] New/changed routes authenticate (`validateToken` / `validateTokenOnlyJwt`) or are listed in `ci/baselines/public-routes.json` with a reason
- [ ] No secrets, tokens or PII in code, logs or test fixtures
- [ ] Inputs validated; SQL parameterised (no string-built queries)
- [ ] `npm run test:security` passes

## Performance checklist
- [ ] No unbounded query / per-row query inside a loop added
- [ ] Hot query has an index and passes `node ci/perf-db.mjs` on the clone (if touched)
- [ ] `node ci/perf-algo.mjs` passes (if an algorithm was touched)

## Deploy notes
(migrations first, env vars added, flags to flip)
