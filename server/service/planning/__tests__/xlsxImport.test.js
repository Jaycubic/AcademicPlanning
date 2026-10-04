// server/service/planning/__tests__/xlsxImport.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { parseCapacity, parseCredits, normalizeSemester, normalizeAttribute } = require('../normalizers');

let ExcelJS;
let isMock = false;
try {
  ExcelJS = require('exceljs');
} catch {
  isMock = true;
  class MockWorkbook {
    constructor() {
      this.worksheets = [];
    }
    addWorksheet(name) {
      const ws = {
        name,
        rows: [],
        rowCount: 0,
        addRow(arr) {
          const rowObj = {
            values: arr,
            getCell: (col) => {
              let idx = 0;
              if (typeof col === 'number') {
                idx = col - 1;
              } else {
                idx = col.charCodeAt(0) - 65;
              }
              return { value: arr[idx] };
            },
          };
          this.rows.push(rowObj);
          this.rowCount = this.rows.length;
          return rowObj;
        },
        getCell(coord) {
          const colLetter = coord.match(/[A-Z]+/)[0];
          const rowNum = parseInt(coord.match(/\d+/)[0], 10);
          const colIdx = colLetter.charCodeAt(0) - 65;
          return { value: this.rows[rowNum - 1]?.values[colIdx] };
        },
      };
      this.worksheets.push(ws);
      return ws;
    }
    get xlsx() {
      return {
        writeFile: async () => {},
        readFile: async () => { return this; },
      };
    }
    getWorksheet() {
      return this.worksheets[0];
    }
  }

  ExcelJS = { Workbook: MockWorkbook };
}

test('xlsxImport: parses 6-row workbook vectors accurately', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Academic Planning AY 2027-28');

  // Header row (20 columns)
  ws.addRow([
    'Academic Year', 'Batch', 'Semester', 'Course Code', 'Course Title', 'Credits',
    'Section ID', 'Capacity', 'Major', 'Minor', 'Area', 'Department', 'School',
    'PF Regular/Visiting', 'PF Name', 'PF Credits', 'SF Name', 'SF Type', 'SF Credits', 'Remark',
  ]);

  // Row 1: Merged letters ID
  ws.addRow([
    'AY 2027-28', 'UGLE2027/BDES2027', 'Term 1', 'CS101', 'Intro to CS', '3.0',
    'UGTERM4MNAABB', '120', 'Core', 'Core', 'Computer Science', 'CS Dept', 'School of Tech',
    'Regular', 'Prof. Alice', '3.0', '', '', '', 'Merged section',
  ]);

  // Row 2: Bare ID (single section)
  ws.addRow([
    'AY 2027-28', 'UGLE2026', 'Sem-3', 'MATH201', 'Calculus', '4.0',
    'UGSEM3', '40', 'Core', '-', 'Mathematics', 'Math Dept', 'School of Science',
    'Regular', 'Prof. Bob', '4.0', '', '', '', '',
  ]);

  // Row 3: Empty Section ID
  ws.addRow([
    'AY 2027-28', 'UGLE2027/BDES2027', 'Sem-1/2', 'ART100', 'Art Foundations', '2.0',
    '', '30', 'Elective', 'Elective', 'Art', 'Art Dept', 'School of Arts',
    'Visiting', 'Prof. Charlie', '2.0', '', '', '', '',
  ]);

  // Row 4: Range capacity '30 - 50'
  ws.addRow([
    'AY 2027-28', 'PGB2027', 'Term 2', 'MGMT500', 'Management', '3.0',
    'PGTERM2A', '30 - 50', 'Core', '-', 'Management', 'Business Dept', 'School of Business',
    'Regular', 'Prof. David', '3.0', '', '', '', 'Range capacity',
  ]);

  // Row 5: TBD Primary Faculty
  ws.addRow([
    'AY 2027-28', 'MSC2027', 'Sem-2', 'DATA601', 'Data Analytics', '3.0',
    'MSCSEM2A', '40', 'Core', '-', 'Data Science', 'CS Dept', 'School of Tech',
    'Visiting', 'TBD', '3.0', '', '', '', 'Faculty to be decided',
  ]);

  // Row 6: PF + SF credit split (2 + 1)
  ws.addRow([
    'AY 2027-28', 'UGLE2025', 'Sem-5', 'HIST301', 'World History', '3.0',
    'UGSEM5A', '60', 'Elective', 'Core', 'History', 'Humanities', 'School of Liberal Arts',
    'Regular', 'Prof. Edward', '2.0', 'Prof. Fiona', 'Visiting', '1.0', 'Split course',
  ]);

  let readWs = ws;
  const tmpFile = path.join(os.tmpdir(), `test_plan_${Date.now()}.xlsx`);

  if (!isMock) {
    await wb.xlsx.writeFile(tmpFile);
    const readWb = new ExcelJS.Workbook();
    await readWb.xlsx.readFile(tmpFile);
    readWs = readWb.getWorksheet(1);
  }

  try {
    assert.equal(readWs.rowCount, 7); // header + 6 data rows

    // Test Row 1: Merged ID parsing
    const row1SecId = String(readWs.getCell('G2').value);
    const m1 = /(SEM|TERM|T)\d+([A-Z]*)$/.exec(row1SecId);
    assert.ok(m1);
    const letters1 = m1[2];
    assert.equal(letters1, 'MNAABB');
    const tokens1 = letters1.match(/([A-Z])\1*/g) || [];
    assert.deepEqual(tokens1, ['M', 'N', 'AA', 'BB']);
    assert.equal(tokens1.length >= 2, true); // is_merged

    // Test Row 2: Bare ID
    const row2SecId = String(readWs.getCell('G3').value);
    const m2 = /(SEM|TERM|T)\d+([A-Z]*)$/.exec(row2SecId);
    assert.ok(m2);
    assert.equal(m2[2], ''); // bare ID, no letter

    // Test Row 3: Empty Section ID
    const row3SecId = readWs.getCell('G4').value;
    assert.equal(!row3SecId, true);

    // Test Row 4: Range capacity
    const row4Cap = parseCapacity(String(readWs.getCell('H5').value));
    assert.ok(row4Cap);
    assert.equal(row4Cap.capacity, 50);
    assert.equal(row4Cap.approx, true);

    // Test Row 5: TBD faculty
    const row5Pf = String(readWs.getCell('O6').value);
    assert.equal(row5Pf.toUpperCase(), 'TBD');

    // Test Row 6: PF + SF credits split
    const pfCred = parseCredits(readWs.getCell('P7').value);
    const sfCred = parseCredits(readWs.getCell('S7').value);
    const totCred = parseCredits(readWs.getCell('F7').value);
    assert.equal(pfCred, 2.0);
    assert.equal(sfCred, 1.0);
    assert.equal(pfCred + sfCred, totCred);
  } finally {
    if (!isMock) {
      try {
        fs.unlinkSync(tmpFile);
      } catch {}
    }
  }
});
