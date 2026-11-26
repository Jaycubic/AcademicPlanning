#!/usr/bin/env node
// Triggers every audit on the STRESS instance (AUDIT_ENGINE=shadow), so each engine call runs natively AND in
// rust-audit-service and the API logs whether the outputs were byte-identical ("audit shadow: ...").
//   node audit-shadow-run.cjs --token <t> --batches UGLE2022,UGLE2023 [--base http://127.0.0.1:5070]
// Parameters come from the API's own lookup endpoints (periods / academic years), as the UI does.
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > -1 ? process.argv[i + 1] : d; };
const base = arg('base', 'http://127.0.0.1:5070');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36';
const headers = { cookie: `accessToken=${arg('token')}`, 'x-device-id': arg('device', 'perf-device-0001'), 'user-agent': UA, 'content-type': 'application/json' };
if (!base.endsWith(':5070')) { console.error('refusing: stress instance only (:5070)'); process.exit(2); }

const get = async (p, q) => {
  const r = await fetch(`${base}/api/${p}?${new URLSearchParams(q)}`, { headers });
  return r.ok ? r.json() : null;
};
const post = async (p, body) => {
  const r = await fetch(`${base}/api/${p}`, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(600000) });
  return { status: r.status, text: (await r.text()).slice(0, 140) };
};
const list = (v) => (Array.isArray(v) ? v : v && (v.periods || v.academicYears || v.data || v.validPeriods || v.validAcademicYears)) || [];
const val = (x) => (typeof x === 'string' ? x : x && (x.period || x.value || x.academicYear || x.label || x.semester));

const UG = [
  ['uok-auditing', 'audit'], ['sports-auditing', 'audit'], ['cgpa-auditing', 'audit'],
  ['specialization-auditing', 'audit'], ['experiential-learning-auditing', 'audit'],
  ['foundation-core-auditing', 'audit'], ['others-shortfall', 'trigger-audit'],
];

(async () => {
  for (const batch of arg('batches', 'UGLE2022').split(',')) {
    const years = list(await get('foundation-core-auditing/academic-years', { batch })).map(val).filter(Boolean);
    const academicYear = years[years.length - 1];
    if (!academicYear) { console.log(`${batch}: no academic years`); continue; }
    const periods = list(await get('cgpa-auditing/periods', { batch, academicYear })).map(val).filter(Boolean);
    const period = periods[periods.length - 1];
    console.log(`== ${batch} ${academicYear} ${period} (periods: ${periods.join(', ')})`);
    for (const [svc, verb] of UG) {
      const t0 = Date.now();
      const r = await post(`${svc}/${verb}`, { batch, academicYear, period });
      console.log(`  ${svc.padEnd(32)} HTTP ${r.status} ${Date.now() - t0}ms ${r.text.replace(/\s+/g, ' ')}`);
    }
    const cy = list(await get('credits-auditing/valid-academic-years', { batch })).map(val).filter(Boolean);
    const cAy = cy[cy.length - 1];
    const sem = cAy && list(await get('credits-auditing/valid-periods', { batch, academicYear: cAy })).map(val).filter(Boolean).pop();
    if (sem) {
      const r = await post('credits-auditing/trigger', { batch, academicYear: cAy, semester: sem });
      console.log(`  ${'credits-auditing'.padEnd(32)} HTTP ${r.status} ${r.text.replace(/\s+/g, ' ')}`);
    }
  }
})();
