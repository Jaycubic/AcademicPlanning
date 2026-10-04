// server/service/planning/__tests__/feedbackSummary.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { summarize, weightedAverage } = require('../feedbackSummary');

test('feedbackSummary: empty input returns structured nulls and never throws', () => {
  const empty1 = summarize([]);
  assert.equal(empty1.overall, null);
  assert.equal(empty1.latest, null);
  assert.equal(empty1.trend, null);
  assert.equal(empty1.band, null);
  assert.deepEqual(empty1.terms, []);
  assert.deepEqual(empty1.by_course, []);

  const empty2 = summarize(null);
  assert.equal(empty2.overall, null);
});

test('feedbackSummary: calculates response-weighted overall average', () => {
  // Course 1: avg 4.0 with 10 responses (weight 40)
  // Course 2: avg 5.0 with 30 responses (weight 150)
  // Total weight: 40 responses; sum: 190; weighted avg = 190 / 40 = 4.75
  const rows = [
    {
      term: '2024-25 Term 1',
      term_sort: 20241,
      course_offering: 'FIN101 Corporate Finance',
      course_code: 'FIN101',
      slot: 'PRIMARY',
      instructor_avg: 4.0,
      responses: 10,
    },
    {
      term: '2024-25 Term 2',
      term_sort: 20242,
      course_offering: 'FIN201 Investment Banking',
      course_code: 'FIN201',
      slot: 'PRIMARY',
      instructor_avg: 5.0,
      responses: 30,
    },
  ];

  const s = summarize(rows);
  assert.equal(s.overall.avg, 4.75);
  assert.equal(s.overall.responses, 40);
  assert.equal(s.overall.terms, 2);
  assert.equal(s.overall.courses, 2);
});

test('feedbackSummary: band edges based on ratio of scale_max (5.0)', () => {
  // cfg defaults: good = 0.8 (4.0/5.0), ok = 0.7 (3.5/5.0)
  const makeRow = (avg) => [{
    term: '2024-25 Term 1',
    term_sort: 20241,
    course_offering: 'TEST101',
    instructor_avg: avg,
    responses: 10,
  }];

  assert.equal(summarize(makeRow(4.5)).band, 'GOOD');
  assert.equal(summarize(makeRow(4.0)).band, 'GOOD'); // 4.0 / 5 = 0.8 -> GOOD
  assert.equal(summarize(makeRow(3.9)).band, 'OK');   // 3.9 / 5 = 0.78 -> OK
  assert.equal(summarize(makeRow(3.5)).band, 'OK');   // 3.5 / 5 = 0.7 -> OK
  assert.equal(summarize(makeRow(3.4)).band, 'LOW');  // 3.4 / 5 = 0.68 -> LOW
});

test('feedbackSummary: trend thresholds (> +0.10 UP, < -0.10 DOWN, else FLAT)', () => {
  const rowLatest = (avg) => ({
    term: '2024-25 Term 2',
    term_sort: 20242,
    instructor_avg: avg,
    responses: 10,
  });
  const rowPrev = (avg) => ({
    term: '2024-25 Term 1',
    term_sort: 20241,
    instructor_avg: avg,
    responses: 10,
  });

  // Diff = 4.5 - 4.3 = +0.20 -> UP
  assert.equal(summarize([rowLatest(4.5), rowPrev(4.3)]).trend, 'UP');

  // Diff = 4.3 - 4.19 = +0.11 -> UP
  assert.equal(summarize([rowLatest(4.3), rowPrev(4.19)]).trend, 'UP');

  // Diff = 4.2 - 4.15 = +0.05 -> FLAT
  assert.equal(summarize([rowLatest(4.2), rowPrev(4.15)]).trend, 'FLAT');

  // Diff = 4.0 - 4.0 = 0.00 -> FLAT
  assert.equal(summarize([rowLatest(4.0), rowPrev(4.0)]).trend, 'FLAT');

  // Diff = 4.15 - 4.3 = -0.15 -> DOWN
  assert.equal(summarize([rowLatest(4.15), rowPrev(4.3)]).trend, 'DOWN');

  // Single term -> null
  assert.equal(summarize([rowLatest(4.5)]).trend, null);
});

test('feedbackSummary: course aggregation computes per-course stats', () => {
  const rows = [
    {
      term: '2024-25 Term 1',
      term_sort: 20241,
      course_code: 'CS101',
      instructor_avg: 4.2,
      responses: 20,
    },
    {
      term: '2024-25 Term 2',
      term_sort: 20242,
      course_code: 'CS101',
      instructor_avg: 4.6,
      responses: 20,
    },
    {
      term: '2024-25 Term 2',
      term_sort: 20242,
      course_code: 'CS201',
      instructor_avg: 4.8,
      responses: 10,
    },
  ];

  const s = summarize(rows);
  assert.equal(s.by_course.length, 2);

  const cs101 = s.by_course.find(c => c.course_code === 'CS101');
  assert.ok(cs101);
  assert.equal(cs101.terms, 2);
  assert.equal(cs101.responses, 40);
  assert.equal(cs101.avg, 4.4); // (4.2*20 + 4.6*20) / 40 = 4.4
});
