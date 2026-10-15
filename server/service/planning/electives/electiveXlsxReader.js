// server/service/planning/electives/electiveXlsxReader.js
'use strict';

const ExcelJS = require('exceljs');

const REQUIRED_HEADERS = [
  'Student Id',
  'Batch',
  'Elective Choosen',
  'Credits',
  'Academic Year',
  'Semester',
  'Year',
];

const HEADER_MAP = {
  'Student Id': 'student_id',
  'Student ID': 'student_id',
  'student_id': 'student_id',
  'Batch': 'batch',
  'batch': 'batch',
  'Elective Choosen': 'course_code',
  'Elective Chosen': 'course_code',
  'elective_choosen': 'course_code',
  'Credits': 'credits',
  'credits': 'credits',
  'Academic Year': 'academic_year',
  'academic_year': 'academic_year',
  'Semester': 'semester',
  'semester': 'semester',
  'Year': 'year',
  'year': 'year',
};

async function readElectiveXlsx(buffer) {
  if (!buffer || buffer.length === 0) {
    const error = new Error('Empty file provided');
    error.status = 400;
    throw error;
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  // Get the first worksheet
  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    const error = new Error('No worksheet found in the Excel file');
    error.status = 400;
    throw error;
  }

  // Read headers from first row
  const headerRow = worksheet.getRow(1);
  const headers = [];
  headerRow.eachCell((cell, colNumber) => {
    headers[colNumber - 1] = cell.value ? String(cell.value).trim() : '';
  });

  // Build header map (case-insensitive)
  const headerMap = {};
  headers.forEach((h, i) => {
    const normalized = h.toLowerCase().replace(/\s+/g, ' ');
    headerMap[normalized] = i;
  });

  // Check for required headers
  const missingHeaders = [];
  REQUIRED_HEADERS.forEach(required => {
    const normalized = required.toLowerCase().replace(/\s+/g, ' ');
    if (headerMap[normalized] === undefined) {
      missingHeaders.push(required);
    }
  });

  if (missingHeaders.length > 0) {
    const error = new Error(`The following required columns are missing: ${missingHeaders.join(', ')}`);
    error.status = 400;
    error.missingHeaders = missingHeaders;
    throw error;
  }

  // Map data rows
  const mappedRows = [];
  let rowCount = 0;

  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return; // Skip header row

    const rowValues = [];
    row.eachCell((cell, colNumber) => {
      rowValues[colNumber - 1] = cell.value;
    });

    // Skip empty rows
    if (!rowValues.some(val => val !== null && val !== undefined && String(val).trim() !== '')) {
      return;
    }

    const rowDict = {};
    Object.keys(HEADER_MAP).forEach(key => {
      const sheetColName = key;
      const normalized = sheetColName.toLowerCase().replace(/\s+/g, ' ');
      const colIdx = headerMap[normalized];
      const val = colIdx !== undefined ? rowValues[colIdx] : undefined;
      rowDict[HEADER_MAP[key]] = (val === undefined || val === null) ? '' : String(val).trim();
    });

    rowDict._rowNumber = rowNumber;
    mappedRows.push(rowDict);
    rowCount++;
  });

  if (rowCount === 0) {
    const error = new Error('No data rows found in the Excel file');
    error.status = 400;
    throw error;
  }

  return mappedRows;
}

module.exports = {
  readElectiveXlsx,
  REQUIRED_HEADERS,
  HEADER_MAP,
};
