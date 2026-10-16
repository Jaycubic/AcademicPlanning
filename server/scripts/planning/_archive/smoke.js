// server/scripts/planning/smoke.js
'use strict';

const axios = require('axios');

// Parse CLI args
const args = process.argv.slice(2);
function getArg(flag, defaultVal = null) {
  const idx = args.indexOf(flag);
  if (idx !== -1 && idx + 1 < args.length) return args[idx + 1];
  return defaultVal;
}

const baseUrl = (getArg('--base', 'http://localhost:5000')).replace(/\/+$/, '');
const username = getArg('--user');
const password = getArg('--pass');
const explicitToken = getArg('--token');

const deviceId = 'smoke-test-device-' + Date.now();
const userAgent = 'AcademicPlanning-SmokeRunner/1.0';

let token = explicitToken;
let cookie = '';
let cycleId = null;
let createdCycleId = null;
let failedCount = 0;

function logStep(ok, method, endpoint, note = '') {
  const sym = ok ? '✓' : '✗';
  const paddedMethod = method.padEnd(6);
  const statusStr = sym + '  ' + paddedMethod + ' ' + endpoint;
  console.log(note ? `${statusStr.padEnd(55)} ${note}` : statusStr);
  if (!ok) failedCount++;
}

async function run() {
  console.log('='.repeat(75));
  console.log(' ACADEMIC PLANNING SMOKE TEST RUNNER');
  console.log('='.repeat(75));
  console.log(`Base URL  : ${baseUrl}`);
  console.log(`User      : ${username || (explicitToken ? '(token provided)' : 'none')}`);
  console.log('-'.repeat(75));

  const client = axios.create({
    baseURL: baseUrl,
    timeout: 30000,
    headers: {
      'x-device-id': deviceId,
      'User-Agent': userAgent,
    },
    validateStatus: () => true, // inspect status codes manually
  });

  // Login if credentials provided and no explicit token
  if (!token && username && password) {
    try {
      const res = await client.post('/api/auth/login', {
        email: username,
        password: password,
        deviceId: deviceId,
      });
      if (res.status === 200) {
        token = res.data?.accessToken || res.data?.token || res.data?.data?.accessToken;
        const setCookieHeader = res.headers['set-cookie'];
        if (setCookieHeader) {
          cookie = Array.isArray(setCookieHeader) ? setCookieHeader.join('; ') : setCookieHeader;
        }
        logStep(true, 'POST', '/api/auth/login', '(authenticated)');
      } else {
        logStep(false, 'POST', '/api/auth/login', `HTTP ${res.status}: ${res.data?.message || 'Failed'}`);
        process.exit(1);
      }
    } catch (e) {
      logStep(false, 'POST', '/api/auth/login', e.message);
      process.exit(1);
    }
  }

  // Set auth headers on client
  client.interceptors.request.use((config) => {
    if (token) {
      config.headers['Authorization'] = `Bearer ${token}`;
    }
    if (cookie) {
      config.headers['Cookie'] = cookie;
    }
    return config;
  });

  // 1. GET /api/planning/engine/health
  {
    const res = await client.get('/api/planning/engine/health');
    const ok = res.status === 200 || (res.status === 502 && res.data?.code === 'RUST_DOWN');
    logStep(res.status === 200, 'GET', '/engine/health', res.status === 200 ? 'status: ok' : `(HTTP ${res.status})`);
  }

  // 2. GET /api/planning/start-context
  {
    const res = await client.get('/api/planning/start-context');
    const ok = res.status === 200;
    logStep(ok, 'GET', '/start-context', ok ? `ledger years: ${res.data?.data?.ledger_years?.length ?? 0}` : `(HTTP ${res.status})`);
  }

  // 3. GET /api/planning/cycles
  {
    const res = await client.get('/api/planning/cycles');
    const ok = res.status === 200;
    const cycles = res.data?.data || [];
    if (cycles.length > 0) {
      cycleId = cycles[0].id;
    }
    logStep(ok, 'GET', '/cycles', ok ? `found ${cycles.length} cycles` : `(HTTP ${res.status})`);
  }

  // 4. POST /api/planning/cycles { academic_year: "AY SMOKE-TEST" }
  {
    const res = await client.post('/api/planning/cycles', {
      academic_year: 'AY SMOKE-TEST',
    });
    const ok = res.status === 201 || (res.status === 409 && res.data?.code === 'CYCLE_EXISTS');
    if (res.status === 201) {
      createdCycleId = res.data?.data?.id;
      cycleId = createdCycleId;
      logStep(true, 'POST', '/cycles', `created test cycle id=${cycleId}`);
    } else if (res.status === 409) {
      const listRes = await client.get('/api/planning/cycles');
      const found = (listRes.data?.data || []).find(c => c.academic_year === 'AY SMOKE-TEST');
      if (found) {
        cycleId = found.id;
        createdCycleId = (found.status === 'DRAFT') ? found.id : null;
      }
      logStep(true, 'POST', '/cycles', `cycle already exists, using id=${cycleId}`);
    } else {
      logStep(false, 'POST', '/cycles', `HTTP ${res.status}`);
    }
  }

  const targetCycleId = cycleId || 1;

  // 5. GET /api/planning/cycles/:id/readiness
  {
    const res = await client.get(`/api/planning/cycles/${targetCycleId}/readiness`);
    const ok = res.status === 200;
    logStep(ok, 'GET', `/cycles/${targetCycleId}/readiness`, ok ? `next_step: ${res.data?.data?.next_step_key || 'none'}` : `(HTTP ${res.status})`);
  }

  // 6. POST /api/planning/cycles/:id/demand/preflight
  {
    const res = await client.post(`/api/planning/cycles/${targetCycleId}/demand/preflight`);
    const ok = res.status === 200;
    logStep(ok, 'POST', `/cycles/${targetCycleId}/demand/preflight`, ok ? `ok=${res.data?.data?.ok}` : `(HTTP ${res.status})`);
  }

  // 7. POST /api/planning/cycles/:id/demand/run & poll
  {
    const res = await client.post(`/api/planning/cycles/${targetCycleId}/demand/run`);
    const ok = res.status === 202 || res.status === 200 || (res.status === 409 && res.data?.code === 'CYCLE_STATE');
    const jobId = res.data?.data?.jobId || res.data?.data?.job_id;
    logStep(ok, 'POST', `/cycles/${targetCycleId}/demand/run`, ok ? (jobId ? `enqueued job=${jobId}` : 'sync ok') : `(HTTP ${res.status})`);

    if (jobId) {
      let completed = false;
      const startTime = Date.now();
      while (Date.now() - startTime < 120000) {
        const pollRes = await client.get(`/api/planning/jobs/${jobId}`);
        const state = pollRes.data?.data?.status;
        if (state === 'DONE' || state === 'COMPLETED') {
          completed = true;
          logStep(true, 'POLL', `/jobs/${jobId}`, 'completed ✓');
          break;
        } else if (state === 'ERROR' || state === 'FAILED') {
          logStep(false, 'POLL', `/jobs/${jobId}`, `failed: ${pollRes.data?.data?.error?.message || 'error'}`);
          break;
        }
        await new Promise(r => setTimeout(r, 2000));
      }
      if (!completed && Date.now() - startTime >= 120000) {
        logStep(false, 'POLL', `/jobs/${jobId}`, 'timeout after 120s');
      }
    }
  }

  // 8. POST /api/planning/cycles/:id/copy-forward/run
  {
    const res = await client.post(`/api/planning/cycles/${targetCycleId}/copy-forward/run`, { source: 'NONE' });
    const ok = res.status === 200 || res.status === 202 || res.status === 400 || res.status === 409;
    logStep(ok, 'POST', `/cycles/${targetCycleId}/copy-forward/run`, `HTTP ${res.status}`);
  }

  // 9. POST /api/planning/cycles/:id/sections/preview
  {
    const res = await client.post(`/api/planning/cycles/${targetCycleId}/sections/preview`, { mode: 'FILL_MISSING' });
    const ok = res.status === 200 || (res.status === 502 && res.data?.code === 'RUST_DOWN') || res.status === 409;
    logStep(ok, 'POST', `/cycles/${targetCycleId}/sections/preview`, `HTTP ${res.status}`);
  }

  // 10. GET /api/planning/cycles/:id/offerings?limit=5
  {
    const res = await client.get(`/api/planning/cycles/${targetCycleId}/offerings?limit=5`);
    const ok = res.status === 200;
    logStep(ok, 'GET', `/cycles/${targetCycleId}/offerings?limit=5`, ok ? `rows=${res.data?.data?.length ?? 0}` : `(HTTP ${res.status})`);
  }

  // 11. GET /api/planning/cycles/:id/sections?limit=5
  {
    const res = await client.get(`/api/planning/cycles/${targetCycleId}/sections?limit=5`);
    const ok = res.status === 200;
    logStep(ok, 'GET', `/cycles/${targetCycleId}/sections?limit=5`, ok ? `rows=${res.data?.data?.length ?? 0}` : `(HTTP ${res.status})`);
  }

  // 12. GET /api/planning/course-owners?limit=5
  {
    const res = await client.get('/api/planning/course-owners?limit=5');
    const ok = res.status === 200;
    logStep(ok, 'GET', '/course-owners?limit=5', ok ? `rows=${res.data?.data?.length ?? 0}` : `(HTTP ${res.status})`);
  }

  // 13. GET /api/planning/cycles/:id/summary/school
  {
    const res = await client.get(`/api/planning/cycles/${targetCycleId}/summary/school`);
    const ok = res.status === 200;
    logStep(ok, 'GET', `/cycles/${targetCycleId}/summary/school`, `HTTP ${res.status}`);
  }

  // 14. GET /api/planning/cycles/:id/summary/department
  {
    const res = await client.get(`/api/planning/cycles/${targetCycleId}/summary/department`);
    const ok = res.status === 200;
    logStep(ok, 'GET', `/cycles/${targetCycleId}/summary/department`, `HTTP ${res.status}`);
  }

  // 15. GET /api/planning/cycles/:id/summary/faculty-sufficiency
  {
    const res = await client.get(`/api/planning/cycles/${targetCycleId}/summary/faculty-sufficiency`);
    const ok = res.status === 200;
    logStep(ok, 'GET', `/cycles/${targetCycleId}/summary/faculty-sufficiency`, `HTTP ${res.status}`);
  }

  // 16. Legacy lookups under /api
  {
    const sRes = await client.get('/api/school');
    logStep(sRes.status === 200, 'GET', '/api/school', `HTTP ${sRes.status}`);

    const dRes = await client.get('/api/department');
    logStep(dRes.status === 200, 'GET', '/api/department', `HTTP ${dRes.status}`);

    const aRes = await client.get('/api/area');
    logStep(aRes.status === 200, 'GET', '/api/area', `HTTP ${aRes.status}`);
  }

  // Cleanup created test cycle
  if (createdCycleId) {
    const delRes = await client.delete(`/api/planning/cycles/${createdCycleId}`);
    if (delRes.status === 200) {
      console.log(`\n🧹 Cleaned up smoke test cycle id=${createdCycleId}`);
    } else {
      console.warn(`\n⚠️ Could not clean up cycle id=${createdCycleId} (HTTP ${delRes.status})`);
    }
  }

  console.log('='.repeat(75));
  if (failedCount > 0) {
    console.error(`Smoke test failed with ${failedCount} failure(s).`);
    process.exit(1);
  } else {
    console.log('Smoke test passed successfully.');
    process.exit(0);
  }
}

run().catch((err) => {
  console.error('Fatal error during smoke run:', err);
  process.exit(1);
});
