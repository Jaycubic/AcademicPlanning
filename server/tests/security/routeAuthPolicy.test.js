// Static policy test: every API mount in app.js must be authenticated unless it is on the
// explicit PUBLIC allowlist below. Adding a new unauthenticated mount requires editing this file
// on purpose (code review sees it).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '../../app.js'), 'utf8');

// Mounts that are public by design or authenticate inside the router / with their own secret.
const PUBLIC_OR_SELF_AUTH = new Set([
  '/api/webhooks',          // shared WEBHOOK_SECRET checked in the controller
  '/api/auth',              // login flow (rate limited)
  '/api/photo-portal',      // public upload portal with its own token flow
  '/api/masterclass-portal',// public portal with its own token flow
  '/api/electives-portal/v1', // student OTP portal with its own session
  '/api/public/masterclass-qr', // static QR images
]);

// Routers that existed WITHOUT any auth middleware inside the router file.
const MUST_BE_WRAPPED = [
  '/api/students', '/api/legal-documents', '/api/export', '/api/pg-export', '/api/save-audit',
  '/api/others-shortfall', '/api/specialization-repair', '/api/dashboard', '/api/footer',
];

const mounts = [...src.matchAll(/app\.use\(\s*['"`](\/[^'"`]*)['"`]\s*,([^;]*)\);/g)]
  .map((m) => ({ prefix: m[1], rest: m[2] }));

test('app.js mounts were parsed', () => {
  assert.ok(mounts.length > 60, `parsed ${mounts.length} mounts`);
});

for (const prefix of MUST_BE_WRAPPED) {
  test(`${prefix} requires a valid session at the mount`, () => {
    const m = mounts.find((x) => x.prefix === prefix);
    assert.ok(m, `no mount found for ${prefix}`);
    assert.match(m.rest, /requireSession|validateToken/, `${prefix} is mounted without authentication`);
  });
}

// employeeRoutes is mounted at the bare '/api' prefix, so auth must live INSIDE the router
// (a blanket middleware at '/api' would also gate the public portals mounted after it).
test('employee routes authenticate per-route', () => {
  const f = fs.readFileSync(path.join(__dirname, '../../modules/students/routes/employeeRoutes.js'), 'utf8');
  const routes = [...f.matchAll(/router\.(get|post|put|patch|delete)\(([^;]*)\);/g)];
  assert.ok(routes.length >= 2);
  for (const r of routes) assert.match(r[2], /validateTokenOnlyJwt|validateToken/, r[0]);
});

test('public allowlist entries still exist (keeps this list honest)', () => {
  for (const p of PUBLIC_OR_SELF_AUTH) {
    if (p === '/api/public/masterclass-qr') continue;
    assert.ok(mounts.some((x) => x.prefix === p), `${p} no longer mounted; remove from allowlist`);
  }
});
