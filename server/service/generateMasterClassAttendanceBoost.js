// server/service/generateMasterClassAttendanceBoost.js
const cron = require('node-cron');
const { Op } = require('sequelize');
const sequelize = require('../config/connection');
const SportsMasterClassEvent = require('../models/SportsMasterClassEvent');
const SportsMasterClassRegistration = require('../models/SportsMasterClassRegistration');
const SportsMasterClassAttendanceBoost = require('../models/SportsMasterClassAttendanceBoost');
const SportsMasterClassAttendanceOverride = require('../models/SportsMasterClassAttendanceOverride');
const SportsAttDeviceLog1Part1 = require('../models/SportsAttDeviceLog1Part1');
const { waitForRebuildComplete } = require('./generateSportsAttendance');
const redisClient = require('../utils/redisClient');
const logger = require('../utils/logger');
require('dotenv').config();

// Concurrency guard
let isRunning = false;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function timeToMinutes(timeStr) {
  if (!timeStr) return null;
  const parts = String(timeStr).trim().split(':').map(Number);
  if (parts.length >= 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
    return parts[0] * 60 + parts[1];
  }
  return null;
}

function formatDateToDDMMYYYY(dateStr) {
  if (!dateStr) return null;
  const parts = String(dateStr).split('-');
  if (parts.length === 3) {
    if (parts[0].length === 4) {
      // YYYY-MM-DD -> DD-MM-YYYY
      return `${parts[2]}-${parts[1]}-${parts[0]}`;
    }
    return dateStr;
  }
  return dateStr;
}

function getTodayIST() {
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });
  return formatter.format(new Date()); // YYYY-MM-DD
}

// ─────────────────────────────────────────────────────────────────────────────

/**
 * Computes attendance boost for a single registration.
 *
 * @param {Object|number} registrationOrId - Registration instance/object or registration ID
 * @returns {Promise<Object>} The upserted SportsMasterClassAttendanceBoost instance
 */
async function computeBoostForRegistration(registrationOrId) {
  let reg = registrationOrId;
  if (typeof registrationOrId === 'number' || typeof registrationOrId === 'string') {
    reg = await SportsMasterClassRegistration.findByPk(registrationOrId, {
      include: [{ model: SportsMasterClassEvent, as: 'event' }],
    });
  } else if (!reg.event) {
    reg = await SportsMasterClassRegistration.findByPk(reg.id, {
      include: [{ model: SportsMasterClassEvent, as: 'event' }],
    });
  }

  if (!reg) {
    throw new Error('Registration not found');
  }

  const event = reg.event;
  if (!event) {
    throw new Error(`Event not found for registration ${reg.id} (event_uid: ${reg.event_uid})`);
  }

  const stuNum = (reg.stu_num || '').trim();
  const eventDateISO = event.event_date; // YYYY-MM-DD
  const eventDateDDMMYYYY = formatDateToDDMMYYYY(eventDateISO);

  const startMin = timeToMinutes(event.start_time);
  const endMin = timeToMinutes(event.end_time);

  // Fetch biometric punches for this student on the event date (support both DD-MM-YYYY and YYYY-MM-DD formats)
  const punches = await SportsAttDeviceLog1Part1.findAll({
    where: {
      stu_num: stuNum,
      punch_date: {
        [Op.in]: [eventDateDDMMYYYY, eventDateISO].filter(Boolean),
      },
    },
    raw: true,
  });

  // Find punches that fall within [event.start_time, event.end_time]
  const validPunches = punches.filter(p => {
    const pMin = timeToMinutes(p.punch_time);
    return pMin !== null && startMin !== null && endMin !== null && pMin >= startMin && pMin <= endMin;
  });

  // Sort by punch time ascending to select earliest matching punch
  validPunches.sort((a, b) => {
    return (timeToMinutes(a.punch_time) || 0) - (timeToMinutes(b.punch_time) || 0);
  });

  const matchedPunch = validPunches.length > 0 ? validPunches[0] : null;
  let attended = Boolean(matchedPunch);
  const matchedPunchTime = matchedPunch ? matchedPunch.punch_time : null;
  const boostPercentage = parseFloat(event.boost_percentage) || 10.00;

  // Check if there is an active manual override for this registration
  try {
    const activeOverride = await SportsMasterClassAttendanceOverride.findOne({
      where: {
        registration_id: reg.id,
        is_active: true,
      },
    });
    if (activeOverride) {
      attended = true;
    }
  } catch (overrideErr) {
    logger.warn({ regId: reg.id, err: overrideErr.message }, 'Failed to check active manual override');
  }

  const boostData = {
    registration_id: reg.id,
    event_uid: event.event_uid,
    stu_num: stuNum,
    student_name: reg.student_name,
    boosted_sport_course: reg.boosted_sport_course,
    term: event.term,
    event_date: eventDateDDMMYYYY,
    event_name: event.event_name,
    matched_punch_time: matchedPunchTime,
    attended,
    boost_percentage: boostPercentage,
    computed_at: new Date(),
  };

  const t = await sequelize.transaction();
  try {
    const [boostRecord] = await SportsMasterClassAttendanceBoost.upsert(boostData, {
      transaction: t,
      returning: true,
    });
    await t.commit();

    logger.info(
      { stuNum, eventUid: event.event_uid, attended, matchedPunchTime },
      'MasterClass boost computed successfully'
    );

    return boostRecord;
  } catch (err) {
    await t.rollback();
    logger.error({ stuNum, err: err.message }, 'Failed to upsert attendance boost record');
    throw err;
  }
}

/**
 * Recalculates all boosts for an event.
 * Useful after an admin edits the event's start_time or end_time.
 *
 * @param {string} eventUid
 * @returns {Promise<{ processed: number, attended: number }>}
 */
async function recalculateBoostsForEvent(eventUid) {
  logger.info({ eventUid }, 'Recalculating boosts for event');

  const registrations = await SportsMasterClassRegistration.findAll({
    where: { event_uid: eventUid },
    include: [{ model: SportsMasterClassEvent, as: 'event' }],
  });

  let attendedCount = 0;
  for (const reg of registrations) {
    const boost = await computeBoostForRegistration(reg);
    if (boost.attended) attendedCount++;
  }

  logger.info(
    { eventUid, total: registrations.length, attendedCount },
    'Completed event boost recalculation'
  );

  return { processed: registrations.length, attended: attendedCount };
}

/**
 * Main Boost Calculation Engine run.
 *
 * Scans all registrations whose event has event_date <= today,
 * checks biometric punches, and upserts attendance boost records.
 */
async function generateMasterClassAttendanceBoost() {
  if (isRunning) {
    logger.warn('generateMasterClassAttendanceBoost is already running. Skipping this tick.');
    return;
  }
  isRunning = true;

  try {
    logger.info('Starting MasterClass attendance boost generation...');

    // Wait for the base attendance rebuild to complete before proceeding,
    // ensuring we never read a half-rebuilt sports attendance base.
    try {
      await waitForRebuildComplete(120000, 500);
    } catch (waitErr) {
      logger.warn({ err: waitErr.message }, 'Wait for base attendance rebuild timed out, proceeding with caution');
    }

    const todayIST = getTodayIST();
    const lastSyncKey = 'lastSyncMasterClassAttendanceBoost';
    let lastSync = await redisClient.get(lastSyncKey);
    if (!lastSync) {
      lastSync = '1970-01-01T00:00:00.000Z';
    }

    // Find all registrations for events that occurred today or in the past
    const registrations = await SportsMasterClassRegistration.findAll({
      include: [
        {
          model: SportsMasterClassEvent,
          as: 'event',
          where: {
            event_date: { [Op.lte]: todayIST },
          },
        },
      ],
      order: [['id', 'ASC']],
    });

    if (registrations.length === 0) {
      logger.info('No past or current MasterClass registrations found to evaluate.');
      return;
    }

    logger.info(
      { count: registrations.length, today: todayIST },
      'Evaluating MasterClass registrations for boost...'
    );

    let successCount = 0;
    let attendedCount = 0;

    for (const reg of registrations) {
      try {
        const boost = await computeBoostForRegistration(reg);
        successCount++;
        if (boost.attended) attendedCount++;
      } catch (regErr) {
        logger.error(
          { registrationId: reg.id, stuNum: reg.stu_num, err: regErr.message },
          'Error computing boost for registration. Continuing with others.'
        );
      }
    }

    const now = new Date().toISOString();
    await redisClient.set(lastSyncKey, now);

    logger.info(
      { evaluated: registrations.length, updated: successCount, attended: attendedCount },
      'MasterClass attendance boost generation completed successfully.'
    );
  } catch (error) {
    logger.error({ err: error.message }, 'Error in generateMasterClassAttendanceBoost');
  } finally {
    isRunning = false;
  }
}

/**
 * Starts the MasterClass boost cron job (every 2 minutes, IST).
 */
async function startMasterClassBoostCronJob() {
  logger.info('Cron job started: Generating MasterClass attendance boosts every 2 minutes (IST).');

  const lastSyncKey = 'lastSyncMasterClassAttendanceBoost';
  const lastSync = await redisClient.get(lastSyncKey);

  if (!lastSync) {
    logger.info('No lastSync key found for MasterClass boost — running initial check on startup.');
    await generateMasterClassAttendanceBoost();
  }

  // Schedule every 2 minutes (IST)
  cron.schedule('*/2 * * * *', generateMasterClassAttendanceBoost, {
    timezone: 'Asia/Kolkata',
  });
}

function isBoostCalculating() {
  return isRunning;
}

module.exports = {
  startMasterClassBoostCronJob,
  generateMasterClassAttendanceBoost,
  computeBoostForRegistration,
  recalculateBoostsForEvent,
  isBoostCalculating,
};
