'use strict';

function toISODate(value) {
  if (!value) return null;
  const valueText = String(value).trim();
  const isoMatch = valueText.match(/^(\d{4})-(\d{2})-(\d{2})/);
  let result = null;
  if (isoMatch) {
    result = `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }

  const displayMatch = valueText.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (!result && displayMatch) {
    result = `${displayMatch[3]}-${displayMatch[2]}-${displayMatch[1]}`;
  }
  if (!result) return null;

  const [year, month, day] = result.split('-').map(Number);
  const parsedDate = new Date(Date.UTC(year, month - 1, day));
  if (
    parsedDate.getUTCFullYear() !== year ||
    parsedDate.getUTCMonth() !== month - 1 ||
    parsedDate.getUTCDate() !== day
  ) {
    return null;
  }
  return result;
}

function isDateInHolidayRange(date, holiday) {
  const dateISO = toISODate(date);
  const startISO = toISODate(holiday.start_date || holiday.date);
  const endISO = toISODate(holiday.end_date || holiday.date || holiday.start_date);
  return Boolean(dateISO && startISO && endISO && dateISO >= startISO && dateISO <= endISO);
}

function getHolidayScheduleKeys(schedules, holidays) {
  const keys = new Set();
  for (const schedule of schedules || []) {
    const dateISO = toISODate(schedule.date);
    if (!dateISO) continue;
    const holiday = (holidays || []).find(item => isDateInHolidayRange(dateISO, item));
    if (holiday) {
      keys.add(`${schedule.sports_course}||${Number(schedule.term)}||${dateISO}`);
    }
  }
  return keys;
}

function isCancelledScheduledAttendance(row, cancelledScheduleKeys) {
  const dateISO = toISODate(row.punchdate || row.date);
  if (!dateISO) return false;
  return cancelledScheduleKeys.has(
    `${row.sports_course}||${Number(row.term)}||${dateISO}`
  );
}

module.exports = {
  toISODate,
  isDateInHolidayRange,
  getHolidayScheduleKeys,
  isCancelledScheduledAttendance,
};
