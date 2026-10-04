// server/service/planning/__tests__/semesterParser.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseSemester } = require('../semesterParser');

test('parseSemester: extracts unit and semester number', () => {
  assert.deepEqual(parseSemester('Sem-3'), { label: 'Sem-3', unit: 'SEM', no: 3, range: null });
  assert.deepEqual(parseSemester('Term-4'), { label: 'Term 4', unit: 'TERM', no: 4, range: null });
  assert.deepEqual(parseSemester('Summer Term'), { label: 'Summer Term', unit: 'SUMMER', no: null, range: null });
});
