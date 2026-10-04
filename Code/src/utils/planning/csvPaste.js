// src/utils/planning/csvPaste.js
/**
 * Parses Excel-pasted text into rows.
 * Splits by newline, then by tab (Excel) or comma.
 * Trims cells. Skips completely empty lines.
 *
 * @param {string} text - Raw pasted text
 * @param {string[]} columns - Expected column keys in order
 * @returns {{ rows: Array<Record<string,string>>, errors: Array<{line: number, message: string}> }}
 */
export function parsePasted(text, columns) {
  if (!text || !columns?.length) return { rows: [], errors: [] };

  const lines = text.split('\n');
  const rows = [];
  const errors = [];

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trimEnd();
    if (!line) return; // skip empty lines

    const lineNumber = idx + 1;
    // Prefer tab delimiter (Excel); fall back to comma
    const delimiter = line.includes('\t') ? '\t' : ',';
    const cells = line.split(delimiter).map((c) => c.trim());

    if (cells.length > columns.length) {
      errors.push({
        line: lineNumber,
        message: `Too many columns (expected ${columns.length}, got ${cells.length})`,
      });
      return;
    }

    const row = {};
    columns.forEach((col, i) => {
      row[col] = cells[i] ?? '';
    });
    rows.push(row);
  });

  return { rows, errors };
}
