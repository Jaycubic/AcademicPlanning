'use strict';
// The audit engines behind one API (same ten function names as the napi addon, each returning a Promise).
//   AUDIT_ENGINE=native  (default) in-process napi addon, exactly as before
//   AUDIT_ENGINE=service rust-audit-service over loopback HTTP: no event-loop block, crash-isolated,
//                        one bounded Rayon pool for all API instances
//   AUDIT_ENGINE=shadow  run both, RETURN THE NATIVE RESULT, log whether the service agreed (rollout proof)
// Service: AUDIT_SERVICE_URL (default http://127.0.0.1:8077), key AUDIT_INTERNAL_KEY.
const crypto = require('crypto');

const ENGINE_NAMES = {
  runCgpaAudit: 'cgpa',
  runSportsAudit: 'sports',
  runFoundationCoreAudit: 'foundation_core',
  runExperientialLearningAudit: 'experiential_learning',
  runSpecializationAudit: 'specialization',
  runUokAudit: 'uok',
  runOthersShortfallAudit: 'others_shortfall',
  runPgCgpaAudit: 'pg_cgpa',
  runPgGlobalMandateAudit: 'pg_global_mandate',
  runCreditsAudit: 'credits',
};
const MODES = new Set(['native', 'service', 'shadow']);
const digest = (s) => crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, 16);

function createAuditEngine({ mode = 'native', loadNative, callService, log } = {}) {
  if (!MODES.has(mode)) throw new Error(`AUDIT_ENGINE must be native | service | shadow (got "${mode}")`);
  let native = null;
  const nativeApi = () => (native || (native = loadNative()));
  const pending = new Set();

  const engine = {};
  for (const [fn, name] of Object.entries(ENGINE_NAMES)) {
    const runNative = (args) => new Promise((resolve) => resolve(nativeApi()[fn](...args)));
    engine[fn] = (...args) => {
      if (mode === 'native') return runNative(args);
      if (mode === 'service') return callService(name, args);
      // shadow: the user gets the native answer; the comparison happens off the response path.
      return runNative(args).then((nativeOut) => {
        const started = Date.now();
        const p = callService(name, args).then(
          (svcOut) => {
            const equal = svcOut === nativeOut;
            log(equal ? 'info' : 'error', {
              engine: name, equal, ms: Date.now() - started,
              nativeLen: nativeOut.length, serviceLen: svcOut.length,
              ...(equal ? {} : { nativeSha: digest(nativeOut), serviceSha: digest(svcOut) }),
            }, equal ? 'audit shadow: service agrees' : 'audit shadow: SERVICE DIFFERS FROM NATIVE');
          },
          (err) => log('warn', { engine: name, err: err.message }, 'audit shadow: service call failed'),
        ).finally(() => pending.delete(p));
        pending.add(p);
        return nativeOut;
      });
    };
  }
  engine.idle = async () => { while (pending.size) await Promise.all([...pending]); };
  return engine;
}

function httpService({ baseUrl, key, timeoutMs = 300000, fetchImpl = fetch }) {
  return async (name, args) => {
    const res = await fetchImpl(`${baseUrl}/internal/v1/audit/${name}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-internal-key': key },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    if (!res.ok) {
      let msg = text;
      try { msg = JSON.parse(text).error || text; } catch (_) { /* plain text */ }
      throw new Error(`rust-audit-service ${name}: HTTP ${res.status} ${msg}`);
    }
    return text;
  };
}

function fromEnv(env = process.env) {
  const logger = require('../../utils/logger');
  return createAuditEngine({
    mode: String(env.AUDIT_ENGINE || 'native').trim().toLowerCase(),
    loadNative: () => require('../../audit-engine-native'),
    callService: httpService({
      baseUrl: env.AUDIT_SERVICE_URL || `http://127.0.0.1:${env.AUDIT_PORT || 8077}`,
      key: env.AUDIT_INTERNAL_KEY || '',
    }),
    log: (level, obj, msg) => logger[level](obj, msg),
  });
}

module.exports = { createAuditEngine, httpService, ENGINE_NAMES, ...fromEnvLazy() };

// Controllers import the ten functions directly; build the engine on first use so tests can require
// this module without a logger/env.
function fromEnvLazy() {
  let e = null;
  const get = () => (e || (e = fromEnv()));
  const out = {};
  for (const fn of Object.keys(ENGINE_NAMES)) out[fn] = (...args) => get()[fn](...args);
  return out;
}
