// middleware/maintenance.js
//
// "System under security maintenance" switch.
//   ON when  MAINTENANCE_MODE=on   OR   the flag file  server/MAINTENANCE_ON  exists
//            (the file is re-checked every 5 s, so ops can flip it with touch / rm, no restart).
//   While ON every /api request answers 503 {code:'MAINTENANCE'} + Retry-After, except
//            GET /api/maintenance/status   (the SPA reads this to show the landing page)
//            GET /api/maintenance/bypass?token=...  (owner testing; sets an httpOnly cookie)
//            requests carrying the owner bypass token (header x-maintenance-bypass or cookie maint_bypass)
//   No MAINTENANCE_BYPASS_TOKEN configured => nobody can bypass (fail closed).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { safeEqual } = require('../utils/safeEqual');

const CHECK_EVERY_MS = 5000;
const DEFAULT_FLAG = path.join(__dirname, '..', 'MAINTENANCE_ON');

function createMaintenance({ env = process.env, fileExists = (p) => fs.existsSync(p), flagFile = DEFAULT_FLAG, now = Date.now } = {}) {
  let lastCheck = -Infinity; let fileOn = false;
  const bypassToken = () => String(env.MAINTENANCE_BYPASS_TOKEN || '');
  const cookieValue = () => crypto.createHmac('sha256', bypassToken()).update('maint_bypass_v1').digest('hex');

  function isActive() {
    if (env.MAINTENANCE_MODE === 'on') return true;
    if (now() - lastCheck >= CHECK_EVERY_MS) {
      lastCheck = now();
      try { fileOn = !!fileExists(flagFile); } catch (_) { fileOn = false; }
    }
    return fileOn;
  }
  const hasBypass = (req) => {
    if (!bypassToken()) return false;
    const h = req.headers && req.headers['x-maintenance-bypass'];
    if (h && safeEqual(String(h), bypassToken())) return true;
    const c = req.cookies && req.cookies.maint_bypass;
    return !!(c && safeEqual(String(c), cookieValue()));
  };

  function middleware(req, res, next) {
    const p = req.path || '';
    if (p === '/api/maintenance/status' && req.method === 'GET') {
      res.set('Cache-Control', 'no-store');
      return res.status(200).json({
        active: isActive(),
        message: env.MAINTENANCE_MESSAGE || 'System is under security maintenance',
        eta: env.MAINTENANCE_ETA || null,
      });
    }
    if (p === '/api/maintenance/bypass') {
      const t = String((req.query && req.query.token) || '');
      if (!bypassToken() || !t || !safeEqual(t, bypassToken())) return res.status(403).json({ message: 'Forbidden' });
      res.cookie('maint_bypass', cookieValue(), { httpOnly: true, secure: true, sameSite: 'strict', maxAge: 8 * 3600 * 1000 });
      return res.status(200).json({ message: 'Bypass enabled for this browser (8 hours)' });
    }
    if (!isActive() || !p.startsWith('/api') || hasBypass(req)) return next();
    const retry = String(env.MAINTENANCE_RETRY_AFTER || '1800');
    res.set('Retry-After', retry);
    res.set('Cache-Control', 'no-store');
    return res.status(503).json({
      code: 'MAINTENANCE',
      message: env.MAINTENANCE_MESSAGE || 'System is under security maintenance',
      eta: env.MAINTENANCE_ETA || null,
      retryAfter: Number(retry),
    });
  }

  return { middleware, isActive };
}

const defaultInstance = createMaintenance();
module.exports = { createMaintenance, maintenanceGate: defaultInstance.middleware, isMaintenanceActive: defaultInstance.isActive };
