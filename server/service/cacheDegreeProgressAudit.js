// server/service/cacheDegreeProgressAudit.js
const cron = require('node-cron');
const { fn, col, QueryTypes } = require('sequelize');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const sequelize = require('../config/connection');
const redis = require('redis');
require('dotenv').config();
const logger = require('../utils/logger');

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});
redisClient.on('error', (err) => logger.error(err, 'Redis Client Error'));
redisClient.connect();

async function cacheDegreeProgressAudit() {
  try {
    logger.info('Caching degree progress audit data...');

    // Pagination settings
    const PAGE_SIZE = 100;
    // Total Count
    const totalCount = await DegreeProgressAudit.count();
    await redisClient.setEx('totalDegreeProgressAuditCount', 3600, JSON.stringify({ total: totalCount }));
    // Aggregate: Enrollment Status Counts
    const enrollmentStatusCounts = await DegreeProgressAudit.findAll({
      attributes: ['enrollment_status', [fn('COUNT', col('enrollment_status')), 'count']],
      group: ['enrollment_status'],
      order: [['enrollment_status', 'ASC']],
      raw: true,
    });
    const formattedEnrollmentStatusCounts = enrollmentStatusCounts.map(item => ({
      enrollment_status: item.enrollment_status,
      count: parseInt(item.count),
    }));
    await redisClient.setEx('enrollmentStatusCounts', 3600, JSON.stringify(formattedEnrollmentStatusCounts));
    // Paginated Caching
    const totalPages = Math.ceil(totalCount / PAGE_SIZE);
    await redisClient.setEx('totalPagesDegreeProgressAudit', 3600, totalPages.toString());
    logger.info({ totalPages: Math.min(totalPages, 10) }, '[CacheDegreeProgressAudit] Started caching');

    // Only cache first 10 pages automatically to save memory/time
    for (let page = 1; page <= Math.min(totalPages, 10); page++) {
      const offset = (page - 1) * PAGE_SIZE;
      const rowsQuery = `SELECT "id", "student_id", "student_name", "scholastic_name", "email", "admission_date", "gpa", "total_required_credits", "remaining_credits_required", "program_credits_attempted", "program_credits_earned", "program_grade_points", "program_quality_points", "discipline_description", "major", "minor", "class_year", "my_term", "pe_pathway_id", "enrollment_status", "term_name", "term_credits_attempted", "term_credits_earned", "term_credits_enrolled", "cumulative_credits_attempted", "cumulative_gpa", "cumulative_quality_points", "term_gpa", "term_grade_points", "quality_points", "quality_points_transcript", "previous_credits_attempted", "previous_quality_points", "course_connection_id", "course_offering_id", "course_code", "course_title", "section_id", "start_date", "end_date", "ignore_credits_earned", "ignore_gpa_calc", "course_credits_attempted", "course_credits_earned", "credits_offered", "grade", "retake", "grade_points_course", "grade_result", "pe_group_name", "plan_requirement_name", "discipline_req_shortname", "parent_pe_discipline_req_name", "degree_awarded", "degree", "manual_override", "parent_text", "created_at" FROM "app"."degreeprogressaudit" ORDER BY "id" ASC LIMIT ${PAGE_SIZE} OFFSET ${offset}`;
      const records = await sequelize.query(rowsQuery, { type: QueryTypes.SELECT });
      await redisClient.setEx(`degreeprogressaudit:page:${page}`, 3600, JSON.stringify({
        data: records,
        total: totalCount,
        page,
        pages: totalPages
      }));
      if (page % 5 === 0) logger.info({ page }, '[CacheDegreeProgressAudit] Cached page');

    }
    logger.info('[CacheDegreeProgressAudit] Finished caching process');
    logger.info({ totalCount }, 'Degree Progress Audit Cache Updated');
  } catch (error) {
    logger.error(error, 'Error in cacheDegreeProgressAudit');
  }
}

function startCronJob() {
  logger.info('Cron job started: Caching degree progress audit data every 1 hour.');

  cron.schedule('0 * * * *', cacheDegreeProgressAudit);
  cacheDegreeProgressAudit(); // Run immediately
}
module.exports = startCronJob;
