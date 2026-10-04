// src/utils/planning/downloadBlob.js
import { saveAs } from 'file-saver';

/**
 * Downloads a blob using FileSaver saveAs.
 *
 * @param {Blob|Uint8Array|ArrayBuffer} blob
 * @param {string} [filename='download.xlsx']
 */
export function downloadBlob(blob, filename = 'download.xlsx') {
  if (!blob) return;
  const safeFilename = filename || 'download.xlsx';
  saveAs(blob, safeFilename);
}
