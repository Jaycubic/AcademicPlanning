'use strict';

const { Op } = require('sequelize');
const StudentData = require('../models/StudentData');
const { getDisqualifiedStudentKeys, normalizeStudentNumber } = require('../utils/sportsStudentEligibility');

const LOOKUP_BATCH_SIZE = 500;

async function getDisqualifiedStudentKeysFromTracking(studentNumbers) {
  const normalizedNumbers = [...new Set(studentNumbers
    .map(normalizeStudentNumber)
    .filter(number => number !== null && Number.isSafeInteger(Number(number))))];
  const trackingRows = [];

  for (let offset = 0; offset < normalizedNumbers.length; offset += LOOKUP_BATCH_SIZE) {
    const batch = normalizedNumbers.slice(offset, offset + LOOKUP_BATCH_SIZE);
    const rows = await StudentData.findAll({
      attributes: ['StudentCvueNo', 'StudentStatus'],
      where: { StudentCvueNo: { [Op.in]: batch.map(Number) } },
      raw: true,
    });
    trackingRows.push(...rows);
  }

  return getDisqualifiedStudentKeys(studentNumbers, trackingRows);
}

module.exports = { getDisqualifiedStudentKeysFromTracking };
