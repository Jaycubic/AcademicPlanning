#!/usr/bin/env node
// Load every SPA route against the STRESS stack as a signed-in user and record what breaks:
// uncaught JS exceptions, console errors, /api responses >= 400, failed requests, blank pages.
// It only navigates: it never clicks buttons (the stress API still proxies to live Rust services / Google).
//
//   node perf/ui/crawl.mjs --base http://localhost:5175 --token <accessToken> --device perf-ui-device-0001 \
//        --user '{"id":1,"username":"admin","email":"x","role":"admin"}' [--mobile] [--out reports/ui-crawl.json]
import fs from 'node:fs';
import path from 'node:path';
import { launchChrome, openPage, sleep } from './cdp.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > -1 ? process.argv[i + 1] : d; };
const base = arg('base', 'http://localhost:5175');
const token = arg('token');
const refresh = arg('refresh', '');
const exp = arg('exp', String(Math.floor(Date.now() / 1000) + 40 * 60));
const device = arg('device', 'perf-ui-device-0001');
const user = arg('user');
const mobile = process.argv.includes('--mobile');
const out = arg('out', 'reports/ui-crawl.json');
const settleMs = Number(arg('settle-ms', '3500'));
export const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
export const MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

const appSrc = fs.readFileSync(path.resolve('Code/src/App.jsx'), 'utf8');
const routes = [...new Set([...appSrc.matchAll(/path="([^"]+)"/g)].map((m) => m[1]))]
  .filter((p) => p !== '*' && !p.includes('*') && p !== '/login')
  .map((p) => p.replace(/:cycleId/g, '1').replace(/:stage/g, 'setup').replace(/:\w+/g, '1'))
  .filter((p) => !arg('only') || arg('only').split(',').includes(p));

const chrome = await launchChrome();
const page = await openPage(chrome.port);
await page.send('Page.enable');
await page.send('Runtime.enable');
await page.send('Network.enable');
await page.send('Log.enable');
await page.send('Network.setUserAgentOverride', { userAgent: mobile ? MOBILE_UA : DESKTOP_UA });
if (mobile) await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });

let cur = null;
const bucket = () => cur || { exceptions: [], consoleErrors: [], apiErrors: [], failed: [] };
page.on('Runtime.exceptionThrown', (p) => bucket().exceptions.push((p.exceptionDetails.exception?.description || p.exceptionDetails.text || '').split('\n')[0]));
page.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'error') bucket().consoleErrors.push(p.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 12000)); });
page.on('Network.responseReceived', (p) => { const u = p.response.url; if (u.includes('/api/') && p.response.status >= 400) bucket().apiErrors.push(`${p.response.status} ${u.replace(base, '')}`); });
page.on('Network.loadingFailed', (p) => { if (!p.canceled) bucket().failed.push(p.errorText); });

// Seed the session the way Login.jsx does after the e-mail code step. Seed on a static file of the same
// origin: on /login the page's own init() would race us and call logout().
await page.send('Page.navigate', { url: `${base}/vite.svg` });
await sleep(800);
await page.send('Network.setCookie', { name: 'accessToken', value: token, url: base, httpOnly: true });
if (refresh) await page.send('Network.setCookie', { name: 'refreshToken', value: refresh, url: base, httpOnly: true });
await page.evaluate(`(() => {
  localStorage.setItem('deviceId', ${JSON.stringify(device)});
  localStorage.setItem('token', ${JSON.stringify(token)});
  localStorage.setItem('user', ${JSON.stringify(user)});
  localStorage.setItem('expiresAt', ${JSON.stringify(exp)}); // seconds, like the API returns
  return true; })()`);

const results = [];
for (const r of routes) {
  cur = { route: r, exceptions: [], consoleErrors: [], apiErrors: [], failed: [] };
  const t0 = Date.now();
  // First route loads the app; afterwards navigate in-app like a user (no full reload).
  if (!results.length) await page.send('Page.navigate', { url: base + r });
  else await page.evaluate(`(() => { history.pushState({}, '', ${JSON.stringify(r)}); dispatchEvent(new PopStateEvent('popstate')); return 1; })()`);
  await sleep(settleMs);
  const info = await page.evaluate(`(() => ({ path: location.pathname, text: (document.body.innerText || '').trim().slice(0, 160), len: (document.body.innerText || '').trim().length }))()`).catch((e) => ({ path: '?', text: String(e), len: 0 }));
  cur.finalPath = info.path;
  cur.redirected = info.path !== r;
  cur.blank = info.len < 20;
  cur.sample = info.text.replace(/\s+/g, ' ');
  cur.ms = Date.now() - t0;
  const bad = cur.exceptions.length + cur.apiErrors.length + (cur.blank ? 1 : 0);
  console.log(`${bad ? 'ISSUE' : 'ok   '} ${r.padEnd(38)} -> ${info.path.padEnd(28)} exc=${cur.exceptions.length} api=${cur.apiErrors.length} cons=${cur.consoleErrors.length}${cur.blank ? ' BLANK' : ''}`);
  results.push(cur);
}
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ base, mobile, at: new Date().toISOString(), results }, null, 1));
page.close();
chrome.close();
const issues = results.filter((x) => x.exceptions.length || x.apiErrors.length || x.blank);
console.log(`\n${results.length} routes, ${issues.length} with issues -> ${out}`);
