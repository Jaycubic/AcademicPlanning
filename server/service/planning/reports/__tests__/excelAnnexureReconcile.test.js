'use strict';
// The Annexure is the authority. A manual Excel plan that disagrees with it is flagged, never the other way round.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  normSemester, semesterCovers, parseCapacity, classifyExcelOffering, annexureMissingFromExcel, V,
} = require('../excelAnnexureReconcile');

const ann = (over = {}) => ({ semester: 'Sem 3', attribute: 'Core', short_name: 'MjCo', area: 'Economics', credits: '3', course_title: 'Micro', ...over });
const x = (over = {}) => ({ batch: 'UGLE2025', semester: 'Sem-3', course: 'ECON201', title: 'Micro', credits: '3', sections: 2, capacity: 40, tags: { major: ['Core'], minor: ['-'] }, ...over });

describe('helpers', () => {
  it('normalises semester labels from both sources', () => {
    assert.equal(normSemester('Sem 3'), 'Sem-3');
    assert.equal(normSemester('sem-3'), 'Sem-3');
    assert.equal(normSemester('Term 1'), 'Term-1');
    assert.equal(normSemester('Term-1'), 'Term-1');
    assert.equal(normSemester('Sem 1/2'), 'Sem 1/2');
  });
  it('reads a capacity or a capacity range (upper bound) from the Excel', () => {
    assert.equal(parseCapacity(40), 40);
    assert.equal(parseCapacity('30 - 50'), 50);
    assert.equal(parseCapacity(''), 0);
    assert.equal(parseCapacity(null), 0);
  });
});

describe('semesterCovers (the Annexure labels the whole first year "Sem 1/2")', () => {
  it('matches plain labels exactly', () => {
    assert.equal(semesterCovers('Sem 3', 'Sem-3'), true);
    assert.equal(semesterCovers('Sem 3', 'Sem-4'), false);
    assert.equal(semesterCovers('Term 2', 'Term-2'), true);
  });
  it('lets a combined "Sem 1/2" (any spacing/hyphen) cover Sem-1, Sem-2 and Term-1..Term-4', () => {
    for (const label of ['Sem 1/2', 'Sem-1/2', 'Sem- 1/2']) {
      for (const s of ['Sem-1', 'Sem-2', 'Term-1', 'Term-2', 'Term-3', 'Term-4']) assert.equal(semesterCovers(label, s), true, `${label} ${s}`);
      assert.equal(semesterCovers(label, 'Sem-3'), false);
      assert.equal(semesterCovers(label, 'Term-5'), false);
    }
  });
  it('lets another combined label such as "Sem 5/6" cover only its two semesters', () => {
    assert.equal(semesterCovers('Sem 5/6', 'Sem-5'), true);
    assert.equal(semesterCovers('Sem 5/6', 'Sem-6'), true);
    assert.equal(semesterCovers('Sem 5/6', 'Term-1'), false);
  });
});

describe('classifyExcelOffering (Annexure wins)', () => {
  it('does not flag a Term-n Excel row when the Annexure labels that year "Sem 1/2"', () => {
    const r = classifyExcelOffering(x({ batch: 'UGLE2026', semester: 'Term-3', tags: { major: ['Elective'], minor: ['Elective'] } }), [ann({ semester: 'Sem 1/2', attribute: 'Elective' })], null);
    assert.equal(r.verdict, V.OK);
  });
  it('flags an Excel offering the Annexure does not list for that batch', () => {
    const r = classifyExcelOffering(x(), [], 10);
    assert.equal(r.verdict, V.EXCEL_NOT_IN_ANNEXURE);
    assert.match(r.reason, /Annexure/);
  });
  it('flags the semester when the Annexure places the course elsewhere, and names the Annexure semester', () => {
    const r = classifyExcelOffering(x({ semester: 'Sem-3' }), [ann({ semester: 'Sem 4' })], 10);
    assert.equal(r.verdict, V.EXCEL_SEMESTER);
    assert.match(r.reason, /Sem-4/);
  });
  it('flags core in Excel but elective in the Annexure (and the reverse)', () => {
    assert.equal(classifyExcelOffering(x(), [ann({ attribute: 'Elective', short_name: 'MjEl' })], 10).verdict, V.EXCEL_ATTRIBUTE);
    assert.equal(classifyExcelOffering(x({ tags: { major: ['Elective'], minor: ['Elective'] } }), [ann()], 10).verdict, V.EXCEL_ATTRIBUTE);
  });
  it('flags credits that differ from the Annexure', () => {
    assert.equal(classifyExcelOffering(x({ credits: '2' }), [ann({ credits: '3' })], 10).verdict, V.EXCEL_CREDITS);
  });
  it('is not an Excel problem when nobody holds the major/minor yet (pending students)', () => {
    assert.equal(classifyExcelOffering(x(), [ann()], 0).verdict, V.PENDING_STUDENTS);
  });
  it('accepts section counts that match the headcount at the Excel capacity', () => {
    assert.equal(classifyExcelOffering(x({ sections: 2, capacity: 40 }), [ann()], 70).verdict, V.OK);
  });
  it('treats a headcount within 2 students of a section boundary as OK-at-boundary', () => {
    assert.equal(classifyExcelOffering(x({ sections: 2, capacity: 40 }), [ann()], 81).verdict, V.AT_BOUNDARY);
  });
  it('flags sections that differ from what the headcount needs, with both numbers in the reason', () => {
    const more = classifyExcelOffering(x({ sections: 4, capacity: 40 }), [ann()], 50);
    assert.equal(more.verdict, V.EXCEL_MORE_SECTIONS);
    assert.match(more.reason, /needs 2/);
    const fewer = classifyExcelOffering(x({ sections: 1, capacity: 40 }), [ann()], 120);
    assert.equal(fewer.verdict, V.EXCEL_FEWER_SECTIONS);
  });
  it('skips the headcount test when the headcount is unknown (no cycle for that year)', () => {
    assert.equal(classifyExcelOffering(x(), [ann()], null).verdict, V.OK);
  });
  it('electives are checked for semester/attribute/credits but never for headcount', () => {
    const el = x({ tags: { major: ['Elective'], minor: ['Elective'] }, sections: 9 });
    assert.equal(classifyExcelOffering(el, [ann({ attribute: 'Elective' })], 3).verdict, V.OK);
  });
});

describe('annexureMissingFromExcel', () => {
  const rows = [
    { batch: 'UGLE2025', semester: 'Sem 3', course_code: 'ECON201', attribute: 'Core' },
    { batch: 'UGLE2025', semester: 'Sem 3', course_code: 'ECON202', attribute: 'Core' },
    { batch: 'UGLE2025', semester: 'Sem 3', course_code: 'ART101', attribute: 'Elective' },
  ];
  it('lists Annexure core offerings with students that the Excel plan omits', () => {
    const excelKeys = new Set(['UGLE2025|Sem-3|ECON201']);
    const hc = { 'UGLE2025|Sem-3|ECON202': 12 };
    const out = annexureMissingFromExcel(rows, excelKeys, hc);
    assert.deepEqual(out.map(o => o.course_code), ['ECON202']);
    assert.equal(out[0].headcount, 12);
  });
  it('treats an Annexure "Sem 1/2" offering as present when the Excel has it in any of Term-1..Term-4', () => {
    const y1 = [{ batch: 'UGLE2026', semester: 'Sem 1/2', course_code: 'ENGL101', attribute: 'Foundation Core' }];
    const out = annexureMissingFromExcel(y1, new Set(['UGLE2026|Term-2|ENGL101']), { 'UGLE2026|Sem 1/2|ENGL101': 400 });
    assert.deepEqual(out, []);
    const missing = annexureMissingFromExcel(y1, new Set(), { 'UGLE2026|Sem 1/2|ENGL101': 400 });
    assert.equal(missing.length, 1);
  });
  it('ignores electives and core offerings nobody is allocated to', () => {
    assert.deepEqual(annexureMissingFromExcel(rows, new Set(), {}), []);
  });
});
