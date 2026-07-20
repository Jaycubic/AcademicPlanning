// serverClient.js
const express = require('express');
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const helmet = require('helmet');

const app = express();

const REMOTE_PHOTO_BASE = 'http://flameprogramoffice.in/api/Photos';

// ---- SECURITY / CSP ----
// This CSP allows:
//  - scripts/styles/fonts from self + Google fonts/apis
//  - images from self, data:, https:, and specific common hosts like via.placeholder.com
//  - connect to backend direct origin (if client fetches backend directly)
app.use(
  helmet({
    contentSecurityPolicy: {
        directives: {
          // ── default ─────────────────────────────────────────────────────────
          "default-src": ["'self'"],

          // ── scripts ─────────────────────────────────────────────────────────
          "script-src": ["'self'", "'unsafe-inline'", "'unsafe-eval'", "'wasm-unsafe-eval'",
            "https://apis.google.com",
            "https://cdn.jsdelivr.net",
            "https://static.cloudflareinsights.com"],

          // ── styles ──────────────────────────────────────────────────────────
          // Both directives required: style-src covers @import; style-src-elem
          // covers <link> / <style> elements.
          "style-src":      ["'self'", "'unsafe-inline'",
            "https://fonts.googleapis.com"],
          "style-src-elem": ["'self'", "'unsafe-inline'",
            "https://fonts.googleapis.com"],

          // ── fonts ────────────────────────────────────────────────────────────
          // Actual font binary files are served from gstatic.com
          "font-src": ["'self'", "https://fonts.gstatic.com", "data:"],

          // ── images ──────────────────────────────────────────────────────────
          "img-src": ["'self'", "data:", "blob:", "https:", "http:"],

          // ── network connections (Fetch API / XHR / WebSocket) ─────────────
          // IMPORTANT: The ServiceWorker intercepts ALL fetch() calls including
          // Google Fonts. Both googleapis.com AND gstatic.com must be listed
          // here to prevent the SW from throwing CSP violations.
          // MediaPipe: cdn.jsdelivr.net (WASM runtime) + storage.googleapis.com (model)
          "connect-src": [
            "'self'",
            "https://fonts.googleapis.com",
            "https://fonts.gstatic.com",
            "https://cdn.jsdelivr.net",
            "https://storage.googleapis.com",
            "http://flameprogramoffice.in",
            "https://flameprogramoffice.in",
            "ws://flameprogramoffice.in",
            "wss://flameprogramoffice.in",
            "https://cloudflareinsights.com",
            "https://*.cloudflareinsights.com"
          ],

          // ── workers & service workers ────────────────────────────────────────
          "worker-src": ["'self'", "blob:"],

          // ── media (webcam streams) ───────────────────────────────────────────
          "media-src": ["'self'", "blob:"],

          // ── misc hardening ───────────────────────────────────────────────────
          "object-src":      ["'none'"],
          "base-uri":        ["'self'"],
          "frame-ancestors": ["'self'"],
        },
    },
  })
);

// --- Proxy route for student photos ---
// Purpose: serve photos from remote backend through this frontend origin so browser won't block them.
// Example usage in front-end: photoUrl = `/photos/${currentUser.photo}.jpg`
app.get('/photos/:filename', (req, res) => {
  try {
    // sanitize filename and build remote URL (preserve any additional path/extension)
    const filename = req.params.filename;
    if (!filename || filename.includes('..')) {
      return res.status(400).send('Invalid filename');
    }

    const remoteUrl = `${REMOTE_PHOTO_BASE}/${encodeURIComponent(filename)}`;
    const clientModule = remoteUrl.startsWith('https') ? https : http;

    // Set a timeout for the remote request
    const request = clientModule.get(remoteUrl, { timeout: 8000 }, (remoteRes) => {
      // Forward remote status code
      res.statusCode = remoteRes.statusCode || 200;

      // Forward content-type and other useful headers
      const contentType = remoteRes.headers['content-type'];
      if (contentType) res.setHeader('Content-Type', contentType);

      // Set caching headers (tunable)
      res.setHeader('Cache-Control', 'public, max-age=3600');

      // Pipe the remote response body to the client
      remoteRes.pipe(res);
    });

    request.on('timeout', () => {
      request.destroy();
      res.status(504).send('Photo fetch timeout');
    });

    request.on('error', (err) => {
      console.error('Error fetching remote photo:', err.message);
      // If remote returned 404 it may surface as an error — respond with 404
      res.status(502).send('Failed to fetch photo');
    });
  } catch (err) {
    console.error('Proxy photos handler error:', err);
    res.status(500).send('Server error');
  }
});

// Serve static files from the frontend 'dist' folder
app.use(express.static(path.join(__dirname, '..', 'Code', 'dist')));
app.use('/generated_pdfs', express.static('/opt/View/AcademicPlanning/server/generated_pdfs'));

// Serve index.html for SPA routes
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'Code', 'dist', 'index.html'));
});

const PORT = process.env.PORT || 3030;
const HOST = process.env.HOST || '0.0.0.0';

http.createServer(app).listen(PORT, HOST, () => {
  console.log(`Frontend server running on http://${HOST}:${PORT}`);
});