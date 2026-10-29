// server/service/planning/allocation/__tests__/allocationRules.test.js
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  classify,
  sourceFor,
  decideStatus,
  compareSourcePriority,
} = require('../allocationRules');

describe('Allocation - allocationRules (A1, A2 & Priorities)', () => {
  it('classifies mandatory attributes as CORE (Rule A1)', () => {
    assert.equal(classify({ attribute: 'Core' }), 'CORE');
    assert.equal(classify({ attribute: 'CORE' }), 'CORE');
    assert.equal(classify({ attribute: 'Capstone' }), 'CORE');
    assert.equal(classify({ attribute: 'Foundation Core' }), 'CORE');
  });

  it('classifies elective-like attributes as ELECTIVE (Rule A1)', () => {
    assert.equal(classify({ attribute: 'Elective' }), 'ELECTIVE');
    assert.equal(classify({ attribute: 'Liberal Education' }), 'ELECTIVE');
    assert.equal(classify({ attribute: 'Value Added Courses' }), 'ELECTIVE');
    assert.equal(classify({ attribute: 'Experiential Learning' }), 'ELECTIVE');
  });

  it('respects custom attribute rules when provided', () => {
    const customConfig = {
      mandatory: ['Honors Seminar', 'Major Core'],
      elective: ['Open Elective'],
    };

    assert.equal(classify({ attribute: 'Major Core' }, customConfig), 'CORE');
    assert.equal(classify({ attribute: 'Open Elective' }, customConfig), 'ELECTIVE');
    assert.equal(classify({ attribute: 'Random Course' }, customConfig), 'ELECTIVE');
  });

  it('matches student choices to Annexure Areas and respects course category', () => {
    const annexureRow = {
      batch: 'UG2024',
      department: 'Economics',
      area: 'Economics',
      category: 'Major',
    };
    const minorRow = { ...annexureRow, category: 'Minor' };

    const studentMajor = { batch: 'UG2024', major: 'Economics' };
    const studentSecMajor = { batch: 'UG2024', major: 'Philosophy', secondary_major: 'Economics' };
    const studentMinor = { batch: 'UG2024', major: 'Philosophy', minor: 'Economics' };
    const studentDifferent = { batch: 'UG2024', major: 'History' };
    const studentWrongBatch = { batch: 'UG2025', major: 'Economics' };

    assert.equal(sourceFor(annexureRow, studentMajor), 'MAJOR');
    assert.equal(sourceFor(annexureRow, studentSecMajor), 'SECONDARY_MAJOR');
    assert.equal(sourceFor(annexureRow, studentMinor), null);
    assert.equal(sourceFor(minorRow, studentMinor), 'MINOR');
    assert.equal(sourceFor(annexureRow, studentDifferent), null);
    assert.equal(sourceFor(annexureRow, studentWrongBatch), null);
  });

  it('matches the interdisciplinary major from the description and ignores generic minor values', () => {
    const row = {
      batch: 'UG2024',
      department: 'Computer Science & Design',
      area: 'Computer Science & Design',
      category: 'Major',
    };
    const student = {
      batch: 'UG2024',
      major: 'Open',
      minor: 'Open',
      discipline_description: 'Major in Computer Science and Design\nMinor in Undeclared Minor',
    };

    assert.equal(sourceFor(row, student), 'MAJOR');
    assert.equal(sourceFor({ ...row, area: 'Open' }, student), null);
  });

  it('can use a second described major when the secondary-major field is empty', () => {
    const row = {
      batch: 'UG2024',
      department: 'Economics',
      area: 'Economics',
      category: 'Major',
    };
    const student = {
      batch: 'UG2024',
      major: 'Philosophy',
      discipline_description: 'Major in Philosophy\nSecondary Major in Economics',
    };

    assert.equal(sourceFor(row, student), 'SECONDARY_MAJOR');
  });

  it('matches against Annexure Area rather than Department', () => {
    const row = {
      batch: 'UG2024',
      department: 'Mathematics',
      area: 'Economics',
      category: 'Major',
    };

    assert.equal(sourceFor(row, { batch: 'UG2024', major: 'Economics' }), 'MAJOR');
    assert.equal(
      sourceFor({ ...row, area: 'Mathematics' }, { batch: 'UG2024', major: 'Economics' }),
      null
    );
  });

  it('Rule A2: non-Major/Minor categories are assigned BATCH_WIDE', () => {
    const fcRow = {
      batch: 'UG2024',
      category: 'Foundation Core',
      area: 'Interdisciplinary',
    };

    const student = { batch: 'UG2024', major: 'Physics', minor: null };
    assert.equal(sourceFor(fcRow, student), 'BATCH_WIDE');
  });

  it('decides initial status (CORE -> ALLOCATED, ELECTIVE -> ELIGIBLE)', () => {
    assert.equal(decideStatus('CORE'), 'ALLOCATED');
    assert.equal(decideStatus('ELECTIVE'), 'ELIGIBLE');
  });

  it('correctly compares source priority MAJOR > SECONDARY_MAJOR > MINOR > BATCH_WIDE', () => {
    assert.ok(compareSourcePriority('MAJOR', 'SECONDARY_MAJOR') < 0);
    assert.ok(compareSourcePriority('SECONDARY_MAJOR', 'MINOR') < 0);
    assert.ok(compareSourcePriority('MINOR', 'BATCH_WIDE') < 0);
  });
});
