// middleware/corsConfig.js
// CORS policy. With credentials enabled, reflecting ANY origin lets any website make
// authenticated calls as a logged-in user. Set CORS_ALLOWED_ORIGINS (comma separated) to
// restrict. Unset => legacy behaviour (reflect origin) so nothing breaks until configured.
'use strict';

function buildCorsOptions(env = process.env, log = null) {
  const list = String(env.CORS_ALLOWED_ORIGINS || '')
    .split(',').map((s) => s.trim()).filter(Boolean);
  if (list.length === 0) {
    if (log) log.warn('CORS_ALLOWED_ORIGINS is not set: reflecting every Origin with credentials (insecure)');
    return { origin: true, credentials: true };
  }
  const allowed = new Set(list);
  return {
    credentials: true,
    origin(origin, cb) {
      // No Origin header = same-origin navigation / server-to-server / curl.
      if (!origin) return cb(null, true);
      return cb(null, allowed.has(origin));
    },
  };
}

module.exports = { buildCorsOptions };
