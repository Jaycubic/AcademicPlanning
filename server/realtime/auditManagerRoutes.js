'use strict';
// Internal endpoint on the realtime process: applies AuditManager operations sent by api/worker processes
// (realtime/auditManagerClient.js) to the single Yjs-backed AuditManager. Loopback only + shared key.
const crypto = require('crypto');
const express = require('express');

const OPS = { acquireLock: 2, isLocked: 2, releaseLock: 2, updateProgress: 3 };
const plain = (v) => v === undefined || v === null || ['string', 'number'].includes(typeof v);

function sameKey(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function auditManagerRouter({ getManager, key }) {
  if (!key) throw new Error('auditManagerRouter: an internal key is required (REALTIME_INTERNAL_KEY)');
  const router = express.Router();
  router.post('/internal/audit-manager', express.json({ limit: '4kb' }), (req, res) => {
    if (!sameKey(req.get('x-internal-key'), key)) return res.status(401).json({ error: 'unauthorized' });
    const { op, args } = req.body || {};
    if (!Object.prototype.hasOwnProperty.call(OPS, op) || !Array.isArray(args)
        || args.length > OPS[op] || !args.every(plain)) {
      return res.status(400).json({ error: 'bad operation' });
    }
    try {
      // JSON has no undefined: restore it so `${type}:${batch}` keys match the in-process calls exactly.
      return res.json({ result: getManager()[op](...args.map((v) => (v === null ? undefined : v))) });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  });
  return router;
}

module.exports = { auditManagerRouter };
