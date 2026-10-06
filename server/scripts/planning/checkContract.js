// server/scripts/planning/checkContract.js
'use strict';

const fs = require('fs');
const path = require('path');

// Determine directories (can be overridden by env vars)
const feDir = process.env.CONTRACT_FE_DIR || path.resolve(__dirname, '../../../Code/src/services/planning');
const beRoutesDir = process.env.CONTRACT_BE_DIR || path.resolve(__dirname, '../../routes');
const appJsPath = process.env.CONTRACT_APP_JS || path.resolve(__dirname, '../../app.js');
const allowListPath = path.resolve(__dirname, 'contract.allow.json');

let allowList = [];
if (fs.existsSync(allowListPath)) {
  try {
    const raw = fs.readFileSync(allowListPath, 'utf8');
    allowList = JSON.parse(raw);
  } catch (e) {
    console.warn('Warning: Could not parse contract.allow.json:', e.message);
  }
}

// 1. Parse app.js for mounted legacy routes: app.use('/api/x', ...)
const appJsContent = fs.existsSync(appJsPath) ? fs.readFileSync(appJsPath, 'utf8') : '';
const mountedLegacyRoutes = new Set();
const appUseRegex = /app\.use\(\s*['"](\/api\/[^'"]+)['"]/g;
let appMatch;
while ((appMatch = appUseRegex.exec(appJsContent)) !== null) {
  mountedLegacyRoutes.add(appMatch[1]);
}

// Normalise path: replace :param or ${...} with :p, strip trailing slashes, remove query params
function normalisePath(rawPath) {
  let clean = rawPath.trim();
  // Strip query string if any
  const qIdx = clean.indexOf('?');
  if (qIdx !== -1) clean = clean.substring(0, qIdx);
  // Strip quotes/backticks
  clean = clean.replace(/^[`'"]|[`'"]$/g, '');
  // Replace ${...} templates
  clean = clean.replace(/\$\{[^}]+\}/g, ':p');
  // Replace express :param with :p
  clean = clean.replace(/:[a-zA-Z0-9_]+/g, ':p');
  // Collapse multiple slashes
  clean = clean.replace(/\/+/g, '/');
  // Strip trailing slash if longer than 1 char
  if (clean.length > 1 && clean.endsWith('/')) {
    clean = clean.slice(0, -1);
  }
  return clean;
}

// 2. Parse Backend Routes
const backendEndpoints = new Map(); // key: "METHOD /path" -> { file, method, rawPath, normalised }
if (fs.existsSync(beRoutesDir)) {
  const files = fs.readdirSync(beRoutesDir).filter(f => f.startsWith('planning') && f.endsWith('Routes.js'));
  for (const file of files) {
    const filePath = path.join(beRoutesDir, file);
    const content = fs.readFileSync(filePath, 'utf8');
    // Match router.get('/path', ...), router.post('/path', ...), etc.
    const routeRegex = /router\.(get|post|put|patch|delete)\(\s*['"]([^'"]+)['"]/gi;
    let match;
    while ((match = routeRegex.exec(content)) !== null) {
      const method = match[1].toUpperCase();
      const relPath = match[2];
      const fullPath = '/api/planning' + (relPath.startsWith('/') ? relPath : '/' + relPath);
      const norm = method + ' ' + normalisePath(fullPath);
      backendEndpoints.set(norm, {
        file,
        method,
        rawPath: relPath,
        normalised: norm,
      });
    }
  }
}

// 3. Parse Frontend Service Calls
const frontendCalls = []; // { file, method, rawUrl, normalised, isLegacy }
if (fs.existsSync(feDir)) {
  const feFiles = fs.readdirSync(feDir).filter(f => f.endsWith('.js') && !f.includes('mock') && !f.includes('http'));
  for (const file of feFiles) {
    const filePath = path.join(feDir, file);
    const content = fs.readFileSync(filePath, 'utf8');

    // Match api('METHOD', `/path` or '/path')
    const apiRegex = /api\(\s*['"](GET|POST|PUT|PATCH|DELETE)['"]\s*,\s*([`'"][^`'"]+[`'"])/gi;
    let m;
    while ((m = apiRegex.exec(content)) !== null) {
      const method = m[1].toUpperCase();
      const rawUrl = m[2].slice(1, -1); // remove outer quotes
      processFrontendCall(file, method, rawUrl);
    }

    // Match upload('/path', ...)
    const uploadRegex = /upload\(\s*([`'"][^`'"]+[`'"])/gi;
    while ((m = uploadRegex.exec(content)) !== null) {
      const method = 'POST';
      const rawUrl = m[1].slice(1, -1);
      processFrontendCall(file, method, rawUrl);
    }
  }
}

function processFrontendCall(file, method, rawUrl) {
  let resolvedUrl;
  let isLegacy = false;
  if (rawUrl.startsWith('../')) {
    // Legacy route relative to /api/planning -> /api/x
    isLegacy = true;
    resolvedUrl = path.posix.normalize('/api/planning/' + rawUrl);
  } else {
    resolvedUrl = '/api/planning' + (rawUrl.startsWith('/') ? rawUrl : '/' + rawUrl);
  }
  const norm = method + ' ' + normalisePath(resolvedUrl);
  frontendCalls.push({
    file,
    method,
    rawUrl,
    resolvedUrl,
    normalised: norm,
    isLegacy,
  });
}

// 4. Compare Frontend against Backend & Legacy Routes
const unmatchedCalls = [];
const matchedBackendRoutes = new Set();

for (const call of frontendCalls) {
  // Check if allowlisted
  const isAllowed = allowList.some(item =>
    item.call === call.normalised ||
    (item.method === call.method && item.path === call.normalised.split(' ')[1])
  );
  if (isAllowed) continue;

  if (call.isLegacy) {
    // Check against mountedLegacyRoutes
    const targetPath = normalisePath(call.resolvedUrl);
    let matched = false;
    for (const legacy of mountedLegacyRoutes) {
      if (targetPath === legacy || targetPath.startsWith(legacy + '/')) {
        matched = true;
        break;
      }
    }
    if (!matched) {
      unmatchedCalls.push(call);
    }
  } else {
    if (backendEndpoints.has(call.normalised)) {
      matchedBackendRoutes.add(call.normalised);
    } else {
      unmatchedCalls.push(call);
    }
  }
}

const unusedBackendRoutes = [];
for (const [normKey, be] of backendEndpoints.entries()) {
  if (!matchedBackendRoutes.has(normKey)) {
    unusedBackendRoutes.push(be);
  }
}

// 5. Output Report
console.log('='.repeat(80));
console.log(' PLANNING API CONTRACT VERIFICATION');
console.log('='.repeat(80));
console.log(`Frontend service directory : ${feDir}`);
console.log(`Backend routes directory   : ${beRoutesDir}`);
console.log(`Total frontend calls found : ${frontendCalls.length}`);
console.log(`Total backend routes found : ${backendEndpoints.size}`);
console.log('-'.repeat(80));

if (unmatchedCalls.length > 0) {
  console.error('\n❌ UNMATCHED FRONTEND CALLS (Frontend calls endpoint that DOES NOT exist):');
  console.table(unmatchedCalls.map(c => ({
    File: c.file,
    Method: c.method,
    URL: c.rawUrl,
    Resolved: c.normalised,
  })));
} else {
  console.log('\n✅ All frontend calls matched backend routes or legacy mounts! (0 unmatched)');
}

if (unusedBackendRoutes.length > 0) {
  console.log('\nℹ️  UNUSED BACKEND ROUTES (Backend routes not directly called by frontend services):');
  console.table(unusedBackendRoutes.map(b => ({
    File: b.file,
    Method: b.method,
    Route: b.normalised,
  })));
}

console.log('='.repeat(80));

if (unmatchedCalls.length > 0) {
  process.exit(1);
} else {
  console.log('Contract verification PASSED.\n');
  process.exit(0);
}
