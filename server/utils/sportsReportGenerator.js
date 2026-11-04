'use strict';

function formatTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`;
}

function formatTimestampForFilename(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `${yyyy}${mm}${dd}_${hh}${min}${ss}`;
}

/**
 * Generates a structured plain-text report listing all ineligible / excluded records and their exact issues.
 *
 * @param {Object} options
 * @param {string} options.type - e.g. 'Sports Registered Students' or 'Sports Add/Drop'
 * @param {number} [options.totalEvaluated] - Total records evaluated from the sheet
 * @param {number} [options.importedCount] - Total successfully imported / processed records
 * @param {number} [options.addedCount] - Added count (for Add/Drop)
 * @param {number} [options.droppedCount] - Dropped count (for Add/Drop)
 * @param {Array<Object>} options.ineligibleRecords - Array of ineligible / excluded record objects
 * @returns {string} Plain-text report
 */
function generateIneligibleReportText({
  type = 'Sports Import',
  totalEvaluated = 0,
  importedCount = 0,
  addedCount,
  droppedCount,
  ineligibleRecords = [],
}) {
  const timestamp = formatTimestamp();
  const divider = '='.repeat(80);
  const subDivider = '-'.repeat(80);

  const lines = [];
  lines.push(divider);
  lines.push(`FLAME UNIVERSITY - ${type.toUpperCase()} INELIGIBLE RECORDS REPORT`);
  lines.push(divider);
  lines.push(`Generated At            : ${timestamp}`);
  lines.push(`Total Records Evaluated : ${totalEvaluated}`);
  if (addedCount !== undefined && droppedCount !== undefined) {
    lines.push(`Added Enrollments       : ${addedCount}`);
    lines.push(`Dropped Enrollments     : ${droppedCount}`);
  } else {
    lines.push(`Successfully Imported   : ${importedCount}`);
  }
  lines.push(`Ineligible / Excluded   : ${ineligibleRecords.length}`);
  lines.push(divider);
  lines.push('');

  if (ineligibleRecords.length === 0) {
    lines.push('No ineligible records found. All evaluated records were processed successfully.');
    lines.push('');
  } else {
    lines.push(`INELIGIBLE / EXCLUDED RECORDS BREAKDOWN (${ineligibleRecords.length} records):`);
    lines.push(subDivider);
    lines.push('');

    ineligibleRecords.forEach((rec, idx) => {
      lines.push(`[#${idx + 1}] Student Number : ${rec.stu_num ?? 'N/A'}`);
      if (rec.student_name) {
        lines.push(`     Student Name   : ${rec.student_name}`);
      }
      if (rec.sports_course) {
        lines.push(`     Sport / Course : ${rec.sports_course}`);
      }
      if (rec.enrollment_status) {
        lines.push(`     Status Action  : ${rec.enrollment_status}`);
      }
      if (rec.term !== undefined && rec.term !== null && rec.term !== '') {
        lines.push(`     Term           : ${rec.term}`);
      }
      if (rec.coach_name) {
        lines.push(`     Coach Name     : ${rec.coach_name}`);
      }
      if (rec.last_modified_date) {
        lines.push(`     Modified Date  : ${rec.last_modified_date}`);
      }
      if (rec.sheet_row) {
        lines.push(`     Sheet Row #    : ${rec.sheet_row}`);
      }
      lines.push(`     ISSUE / REASON : ${rec.reason || 'Not specified'}`);
      lines.push('');
    });
  }

  lines.push(divider);
  lines.push('END OF REPORT');
  lines.push(divider);

  return lines.join('\r\n');
}

module.exports = {
  generateIneligibleReportText,
  formatTimestamp,
  formatTimestampForFilename,
};

