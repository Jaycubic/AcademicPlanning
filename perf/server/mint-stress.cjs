#!/usr/bin/env node
// Mint an access token for the STRESS instance (run with cwd = ~/acp-stress/app/server).
//   node mint-stress.cjs <userId> <username> <role> <deviceId> [userAgent]
// Prints the encrypted accessToken cookie value on a line `TOKEN=<value>` (take it with: sed -n 's/^TOKEN=//p'). Works for both auth generations:
//   * hardened branch: security/tokenIssuer (fingerprint v2 + single-session registry in the stress Redis)
//   * pre-hardening code: v1 fingerprint SHA256(deviceId|UA|userId), same as authController did
// SAFETY: refuses unless the .env in cwd points at the clone stores.
// Keep the app's own loggers off stdout: the token must be the only thing callers capture.
process.env.LOG_LEVEL = 'silent';
require(require('path').join(process.cwd(), 'node_modules', 'dotenv')).config();
const path = require('path');
const fs = require('fs');

const must = { DBP_NAME: 'academicplanning2', DB_NAME: 'studenttracking2', REDIS_PORT: '6390', PORT: '5070' };
for (const [k, v] of Object.entries(must)) {
  if (process.env[k] !== v) { console.error(`refusing: ${k}=${process.env[k]} (expected ${v})`); process.exit(2); }
}
const [userId, username, role, deviceId, ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36'] = process.argv.slice(2);
if (!userId || !role || !deviceId) { console.error('usage: mint-stress.cjs <userId> <username> <role> <deviceId> [ua]'); process.exit(2); }
const req = (m) => require(path.join(process.cwd(), 'node_modules', m));

(async () => {
  const issuerPath = path.join(process.cwd(), 'security', 'tokenIssuer.js');
  if (fs.existsSync(issuerPath)) {
    const redis = require(path.join(process.cwd(), 'utils', 'redisClient'));
    await redis.whenReady;
    const { createTokenIssuer } = require(issuerPath);
    const { createSessionRegistry } = require(path.join(process.cwd(), 'security', 'sessionRegistry'));
    const registry = createSessionRegistry({ redis });
    const out = await createTokenIssuer({ redis, registry }).issueLoginSession(
      { id: Number(userId), username }, role,
      { body: { deviceId }, headers: { 'user-agent': ua, 'x-device-id': deviceId }, ip: '127.0.0.1' },
    );
    process.stdout.write(`
TOKEN=${out.encryptedToken}
REFRESH=${out.refreshToken}
EXP=${out.exp}
`);
  } else {
    const jwt = req('jsonwebtoken');
    const CryptoJS = req('crypto-js');
    const fpHash = CryptoJS.SHA256(`${deviceId}|${ua}|${userId}`).toString();
    const t = jwt.sign({ userId: Number(userId), username, role, fpHash }, process.env.JWT_SECRET, { expiresIn: '3h' });
    process.stdout.write(`
TOKEN=${CryptoJS.AES.encrypt(t, process.env.TOKEN_ENCRYPTION_KEY).toString()}
`);
  }
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
