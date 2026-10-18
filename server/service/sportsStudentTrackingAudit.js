'use strict';

const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const SportsRegisteredStudents = require('../models/SportsRegisteredStudents');
const SportsLoadedAttendance = require('../models/SportsLoadedAttendance');
const SportsAttDeviceLog1Part1 = require('../models/SportsAttDeviceLog1Part1');
const SportsStudentUniqueSchedule = require('../models/SportsStudentUniqueSchedule');
const SportsAddDropStaging = require('../models/SportsAddDropStaging');
const SportsAttendance = require('../models/SportsAttendance');
const redisClient = require('../utils/redisClient');
const logger = require('../utils/logger');
const { getDisqualifiedStudentKeysFromTracking } = require('./sportsStudentEligibilityLookup');
const { studentNumberKey } = require('../utils/sportsStudentEligibility');
const DELETION_BATCH_SIZE = 1000;
const STUDENT_TABLES = [
  SportsRegisteredStudents,
  SportsLoadedAttendance,
  SportsAttDeviceLog1Part1,
  SportsStudentUniqueSchedule,
  SportsAddDropStaging,
  SportsAttendance,
];

async function clearSportsStudentCaches() {
  const cacheKeys = [
    'sportsStudentUnique:full',
    'totalSportsStudentUniqueCount',
    'totalPagesSportsStudentUnique',
    'lastSyncSportsUniqueSchedule',
    'totalSportsRegisteredStudentsCount',
    'sportsCourseCounts',
    'totalPagesSportsRegisteredStudents',
    'totalSportsStudents',
    'overallSportsSummary',
    'uniqueSportsNames',
  ];

  for (const pattern of ['sportsStudentUnique:page:*', 'sportsRegisteredStudents:page:*']) {
    for await (const keys of redisClient.scanIterator({ MATCH: pattern, COUNT: 100 })) {
      cacheKeys.push(...keys);
    }
  }

  if (cacheKeys.length > 0) await redisClient.del([...new Set(cacheKeys)]);
}

async function auditSportsStudentTracking() {
  const sourceRows = await Promise.all(STUDENT_TABLES.map(model =>
    model.findAll({
      attributes: [[fn('DISTINCT', col('stu_num')), 'stu_num']],
      raw: true,
    })
  ));
  const allStudentNumbers = [...new Set(sourceRows.flat()
    .map(row => String(row.stu_num ?? '').trim())
    .filter(Boolean))];

  if (allStudentNumbers.length === 0) {
    logger.info('Sports Student Tracking audit completed: no student records to check.');
    return { checked: 0, deletedByTable: {} };
  }

  // Query Student Tracking before beginning any deletion; lookup errors must not
  // be interpreted as missing students.
  const disqualifiedKeys = await getDisqualifiedStudentKeysFromTracking(allStudentNumbers);
  const disqualifiedNumbers = allStudentNumbers.filter(number =>
    disqualifiedKeys.has(studentNumberKey(number))
  );

  if (disqualifiedNumbers.length === 0) {
    logger.info({ checked: allStudentNumbers.length }, 'Sports Student Tracking audit completed; no removals needed.');
    return { checked: allStudentNumbers.length, deletedByTable: {} };
  }

  const deletedByTable = await sequelize.transaction(async transaction => {
    const counts = {};
    for (const model of STUDENT_TABLES) {
      let deletedCount = 0;
      for (let offset = 0; offset < disqualifiedNumbers.length; offset += DELETION_BATCH_SIZE) {
        deletedCount += await model.destroy({
          where: {
            stu_num: {
              [Op.in]: disqualifiedNumbers.slice(offset, offset + DELETION_BATCH_SIZE),
            },
          },
          transaction,
        });
      }
      counts[model.tableName] = deletedCount;
    }
    return counts;
  });

  await clearSportsStudentCaches();
  logger.warn({
    checked: allStudentNumbers.length,
    removedStudents: disqualifiedNumbers.length,
    deletedByTable,
  }, 'Sports Student Tracking audit permanently removed ineligible student records.');

  return {
    checked: allStudentNumbers.length,
    removedStudents: disqualifiedNumbers.length,
    deletedByTable,
  };
}

function scheduleSportsStudentTrackingAudit(cron) {
  cron.schedule('0 0 * * *', () => auditSportsStudentTracking().catch(error => {
    logger.error(error, 'Scheduled Sports Student Tracking audit failed.');
  }), { timezone: 'Asia/Kolkata' });
  logger.info('Sports Student Tracking audit scheduled daily at midnight Asia/Kolkata.');
}

module.exports = {
  auditSportsStudentTracking,
  scheduleSportsStudentTrackingAudit,
};
