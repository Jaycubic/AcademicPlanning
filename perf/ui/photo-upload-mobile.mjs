#!/usr/bin/env node
// End-to-end student photo upload on an emulated phone (iPhone 15 viewport + Safari UA) against the STRESS
// stack: SPA -> Node /api/photo-portal -> isolated rust-photo-service copy (:8096, clone MySQL, own photo dir).
//   node perf/ui/photo-upload-mobile.mjs --base http://localhost:5173 --student 260258 [--device iphone|android]
import fs from 'node:fs';
import { launchChrome, openPage, sleep } from './cdp.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > -1 ? process.argv[i + 1] : d; };
const base = arg('base', 'http://localhost:5173');
const student = arg('student');
const DEVICES = {
  iphone: { ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1', width: 393, height: 852, dpr: 3 },
  android: { ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36', width: 412, height: 915, dpr: 2.625 },
};
const dev = DEVICES[arg('device', 'iphone')];
const log = [];
const step = (s) => { log.push(s); console.log(s); };

const chrome = await launchChrome();
const page = await openPage(chrome.port);
await page.send('Page.enable');
await page.send('Runtime.enable');
await page.send('Network.enable');
await page.send('Network.setUserAgentOverride', { userAgent: dev.ua });
await page.send('Emulation.setDeviceMetricsOverride', { width: dev.width, height: dev.height, deviceScaleFactor: dev.dpr, mobile: true });
await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });

const api = [];
const exceptions = [];
page.on('Network.responseReceived', (p) => { if (p.response.url.includes('/api/')) api.push(`${p.response.status} ${p.response.url.replace(base, '')}`); });
page.on('Runtime.exceptionThrown', (p) => exceptions.push((p.exceptionDetails.exception?.description || p.exceptionDetails.text || '').split('\n')[0]));

const waitFor = async (expr, ms = 15000) => {
  const t = Date.now();
  while (Date.now() - t < ms) { if (await page.evaluate(expr).catch(() => false)) return true; await sleep(250); }
  return false;
};
const clickByText = (re) => page.evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(x => ${re}.test(x.innerText) && !x.disabled); if (!b) return false; b.click(); return true; })()`);

await page.send('Page.navigate', { url: `${base}/PhotoUpload` });
step(`1 page loaded: ${await waitFor(`!!document.querySelector('input[placeholder="e.g. 260XXX"]')`)}`);
const overflow = await page.evaluate('document.documentElement.scrollWidth - window.innerWidth');
step(`  horizontal overflow at ${dev.width}px: ${overflow}px`);

await page.evaluate(`document.querySelector('input[placeholder="e.g. 260XXX"]').focus()`);
await page.send('Input.insertText', { text: student });
step(`2 student id typed; verify clicked: ${await clickByText('/verify|continue|validate/i')}`);
const profile = await waitFor(`!!document.querySelector('input[type=file]') || /tap the photo|Upload/i.test(document.body.innerText)`, 20000);
step(`3 verified -> profile step: ${profile}`);
await sleep(1500);
step(`  clickable groups: ${await page.evaluate("[...document.querySelectorAll('[role=group]')].map(x => getComputedStyle(x).cursor).join(',')")}`);

// Tap the photo square with a real touch event (it is a clickable <div role="group">, not a button).
if (!(await page.evaluate(`!!document.querySelector('input[type=file]')`))) {
  const box = await page.evaluate(`(() => { const e = [...document.querySelectorAll('[role=group]')].find(x => getComputedStyle(x).cursor === 'pointer'); if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  step(`  photo square found: ${!!box}`);
  if (box) {
    await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x, y: box.y }] });
    await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await waitFor(`!!document.querySelector('input[type=file]')`, 5000);
  }
}
// Attach a real JPEG through the page's own file input (generated on a canvas; no file from disk).
const attached = await page.evaluate(`(async () => {
  const input = document.querySelector('input[type=file]');
  if (!input) return 'no file input';
  const c = document.createElement('canvas'); c.width = 600; c.height = 800;
  const g = c.getContext('2d'); g.fillStyle = '#dbe4f0'; g.fillRect(0, 0, 600, 800);
  g.fillStyle = '#f1c27d'; g.beginPath(); g.ellipse(300, 330, 140, 180, 0, 0, Math.PI * 2); g.fill();
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
  const file = new File([blob], 'stress-test.jpg', { type: 'image/jpeg' });
  const dt = new DataTransfer(); dt.items.add(file);
  input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }));
  return 'attached ' + blob.size + ' bytes';
})()`);
step(`4 photo: ${attached}`);
await sleep(1200);
step(`5 upload clicked: ${await clickByText('/^\\s*upload/i')}`);
const done = await waitFor(`/ID Card is Updated|success|uploaded|submitted|thank/i.test(document.body.innerText)`, 30000);
step(`6 success screen: ${done}`);

const result = { device: arg('device', 'iphone'), student, steps: log, api, exceptions, overflow };
fs.mkdirSync('reports', { recursive: true });
fs.writeFileSync('reports/photo-upload-mobile.json', JSON.stringify(result, null, 1));
console.log('API calls:', api.join(' | '));
console.log('exceptions:', exceptions.length ? exceptions.join(' | ') : 'none');
page.close(); chrome.close();
process.exit(done ? 0 : 1);
