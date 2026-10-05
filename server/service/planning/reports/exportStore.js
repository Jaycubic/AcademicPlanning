// server/service/planning/reports/exportStore.js
'use strict';

const fs = require('fs');
const path = require('path');

const EXPORT_DIR = path.resolve(__dirname, '../../../../server/tmp/planning-exports');

/**
 * Ensures the export directory exists.
 */
function ensureDir() {
  if (!fs.existsSync(EXPORT_DIR)) {
    fs.mkdirSync(EXPORT_DIR, { recursive: true });
  }
}

/**
 * Cleans up export files older than maxAgeHours (default 24h).
 * @param {number} [maxAgeHours=24]
 */
function cleanOldExports(maxAgeHours = 24) {
  try {
    ensureDir();
    const files = fs.readdirSync(EXPORT_DIR);
    const now = Date.now();
    const maxAgeMs = maxAgeHours * 60 * 60 * 1000;

    for (const file of files) {
      const filePath = path.join(EXPORT_DIR, file);
      try {
        const stats = fs.statSync(filePath);
        if (now - stats.mtimeMs > maxAgeMs) {
          fs.unlinkSync(filePath);
        }
      } catch {
        /* ignore individual file delete errors */
      }
    }
  } catch (err) {
    console.error('[exportStore.cleanOldExports] Error cleaning exports:', err.message);
  }
}

/**
 * Saves export workbook buffer and metadata to disk.
 *
 * @param {string} fileId
 * @param {Buffer} buffer
 * @param {object} meta
 * @returns {Promise<{ filePath: string, sizeBytes: number }>}
 */
async function saveExport(fileId, buffer, meta = {}) {
  ensureDir();
  cleanOldExports(24);

  const xlsxPath = path.join(EXPORT_DIR, `${fileId}.xlsx`);
  const metaPath = path.join(EXPORT_DIR, `${fileId}.json`);

  const metadata = {
    file_id: fileId,
    cycle_id: meta.cycle_id,
    user_id: meta.user_id,
    filename: meta.filename,
    size_bytes: buffer.length,
    created_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    scope: meta.scope || 'FULL',
    ...meta,
  };

  await fs.promises.writeFile(xlsxPath, buffer);
  await fs.promises.writeFile(metaPath, JSON.stringify(metadata, null, 2), 'utf8');

  return {
    filePath: xlsxPath,
    sizeBytes: buffer.length,
    metadata,
  };
}

/**
 * Retrieves metadata for an export.
 *
 * @param {string} fileId
 * @returns {Promise<object|null>}
 */
async function getExportMetadata(fileId) {
  ensureDir();
  const metaPath = path.join(EXPORT_DIR, `${fileId}.json`);
  if (!fs.existsSync(metaPath)) {
    return null;
  }

  try {
    const raw = await fs.promises.readFile(metaPath, 'utf8');
    const meta = JSON.parse(raw);
    const xlsxPath = path.join(EXPORT_DIR, `${fileId}.xlsx`);
    if (!fs.existsSync(xlsxPath)) {
      return null;
    }
    // Check expiration
    if (meta.expires_at && new Date(meta.expires_at).getTime() < Date.now()) {
      return null;
    }
    return meta;
  } catch {
    return null;
  }
}

/**
 * Returns absolute path to the xlsx file if valid.
 *
 * @param {string} fileId
 * @returns {string|null}
 */
function getExportFilePath(fileId) {
  ensureDir();
  const xlsxPath = path.join(EXPORT_DIR, `${fileId}.xlsx`);
  if (fs.existsSync(xlsxPath)) {
    return xlsxPath;
  }
  return null;
}

function hasRecentExport(cycleId, sinceDate) {
  try {
    ensureDir();
    const files = fs.readdirSync(EXPORT_DIR);
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      const meta = JSON.parse(fs.readFileSync(path.join(EXPORT_DIR, file), 'utf8'));
      if (Number(meta.cycle_id) === Number(cycleId)) {
        if (!sinceDate) return true;
        if (new Date(meta.created_at) >= new Date(sinceDate)) return true;
      }
    }
  } catch {
    /* ignore read errors */
  }
  return false;
}

module.exports = {
  EXPORT_DIR,
  ensureDir,
  cleanOldExports,
  saveExport,
  getExportMetadata,
  getExportFilePath,
  hasRecentExport,
};
