'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  toISODate,
  isDateInHolidayRange,
  getHolidayScheduleKeys,
  isCancelledScheduledAttendance,
} = require('../sportsHolidayService');

test('normalizes supported date formats and rejects invalid dates', () => {
  assert.equal(toISODate('2026-10-21'), '2026-10-21');
  assert.equal(toISODate('21-10-2026'), '2026-10-21');
  assert.equal(toISODate('2026-02-30'), null);
});

test('holiday ranges include both endpoints', () => {
  const holiday = { date: '2026-10-20', end_date: '2026-10-22' };
  assert.equal(isDateInHolidayRange('2026-10-20', holiday), true);
  assert.equal(isDateInHolidayRange('2026-10-22', holiday), true);
  assert.equal(isDateInHolidayRange('2026-10-23', holiday), false);
});

test('only scheduled course-term dates in holiday ranges are cancelled', () => {
  const schedules = [
    { sports_course: 'TENNIS-A-2026-Sports', term: 1, date: '2026-10-21' },
    { sports_course: 'TENNIS-A-2026-Sports', term: 2, date: '2026-10-21' },
    { sports_course: 'TENNIS-A-2026-Sports', term: 1, date: '2026-10-23' },
  ];
  const holidays = [{ holiday: 'Festival', date: '2026-10-20', end_date: '2026-10-22' }];
  const cancelled = getHolidayScheduleKeys(schedules, holidays);

  assert.equal(cancelled.size, 2);
  assert.equal(isCancelledScheduledAttendance({
    sports_course: 'TENNIS-A-2026-Sports',
    term: 1,
    punchdate: '21-10-2026',
  }, cancelled), true);
  assert.equal(isCancelledScheduledAttendance({
    sports_course: 'TENNIS-A-2026-Sports',
    term: 1,
    punchdate: '23-10-2026',
  }, cancelled), false);
});
