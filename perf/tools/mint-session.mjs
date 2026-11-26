// perf/tools/mint-session.mjs
// Issues a REAL session (same code path as login: tokenIssuer -> sessionRegistry) for a user of the
// CLONE stack, bypassing the email-OTP step so load / ZAP / UI tests can authenticate.
//
//   node perf/tools/mint-session.mjs --user-id 1 --username perf-admin --role admin \
//        [--device load-device-0001] [--ua "Mozilla/5.0 ..."] [--ip 127.0.0.1]
//   prints {"token":"<value for the accessToken cookie>","sid":"...","exp":...}
//
// SAFETY: refuses unless server/.env.perf declares PERF_STACK=1 and Redis is local. It never reads server/.env.
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(path.join(ROOT, 'server', 'package.json'));
process.chdir(path.join(ROOT, 'perf'));                       // so utils/redisClient's dotenv finds NO .env here
require('dotenv').config({ path: path.join(ROOT, 'server', '.env.perf') });

const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : dflt;
};

if (process.env.PERF_STACK !== '1') {
  console.error('Refusing: server/.env.perf must exist and contain PERF_STACK=1 (this tool is for the clone stack only).');
  process.exit(2);
}
const redisHost = process.env.REDIS_HOST || '127.0.0.1';
if (!['127.0.0.1', 'localhost', '::1'].includes(redisHost)) {
  console.error(`Refusing: REDIS_HOST=${redisHost} is not local.`);
  process.exit(2);
}

const { createTokenIssuer } = require('../../server/security/tokenIssuer');
const { createSessionRegistry } = require('../../server/security/sessionRegistry');
const redis = require('../../server/utils/redisClient');
await redis.whenReady;

const registry = createSessionRegistry({ redis });
const issuer = createTokenIssuer({ redis, registry });
const out = await issuer.issueLoginSession(
  { id: Number(arg('user-id', '1')), username: arg('username', 'perf-user') },
  arg('role', 'admin'),
  {
    body: { deviceId: arg('device', 'perf-device-0001') },
    headers: { 'user-agent': arg('ua', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36') },
    ip: arg('ip', '127.0.0.1'),
  },
);
console.log(JSON.stringify({ token: out.encryptedToken, sid: out.sid, exp: out.exp }));
process.exit(0);
