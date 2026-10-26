'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  addTableSheet,
  addStreamedTableSheet,
  buildStageExportWorkbook,
} = require('../exportKit');

function createFakeWorkbook() {
  const rows = [];
  const sheets = [];
  const workbook = {
    addWorksheet(name) {
      const sheet = {
        name,
        columns: [],
        committed: false,
        getRow(rowNumber) {
          if (!rows[rowNumber - 1]) {
            rows[rowNumber - 1] = {
              cells: {},
              getCell(column) {
                if (!this.cells[column]) this.cells[column] = {};
                return this.cells[column];
              },
              eachCell(callback) {
                Object.values(this.cells).forEach(callback);
              },
              commit() {},
            };
          }
          return rows[rowNumber - 1];
        },
        addRow(data) {
          const row = {
            data,
            eachCell(callback) {
              Object.values(data).forEach(value => callback({ value }));
            },
            commit() {},
          };
          rows.push(row);
          return row;
        },
        commit() {
          this.committed = true;
        },
      };
      sheets.push(sheet);
      return sheet;
    },
  };
  return { workbook, rows, sheets };
}

test('streamed table export consumes an async iterable and commits the sheet', async () => {
  const { workbook, rows, sheets } = createFakeWorkbook();
  async function* sourceRows() {
    yield { course: 'CS101' };
    yield { course: 'CS102' };
  }

  await addStreamedTableSheet(
    workbook,
    'Courses',
    [{ header: 'Course', key: 'course' }],
    sourceRows()
  );

  assert.equal(rows.filter(row => row.data).length, 2);
  assert.equal(sheets[0].committed, true);
  assert.deepEqual(sheets[0].autoFilter.to, { row: 3, column: 1 });
});

test('addTableSheet consumes a synchronous array and commits the sheet', async () => {
  const { workbook, rows, sheets } = createFakeWorkbook();
  const data = [{ course: 'MATH101' }, { course: 'MATH102' }];

  await addTableSheet(
    workbook,
    'Math Courses',
    [{ header: 'Course', key: 'course' }],
    data
  );

  assert.equal(rows.filter(row => row.data).length, 2);
  assert.equal(sheets[0].committed, true);
  assert.deepEqual(sheets[0].autoFilter.to, { row: 3, column: 1 });
});

test('stage export fails explicitly when no handler is registered', async () => {
  await assert.rejects(
    buildStageExportWorkbook('UNREGISTERED_TEST_STAGE', { id: 1 }),
    error => error.code === 'STAGE_EXPORT_NOT_FOUND' && error.status === 404
  );
});
