// server/controllers/pgDegreeProgressAuditController.js
const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const PgDegreeProgressAudit = require('../models/PgDegreeProgressAudit');
const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const { QueryTypes } = require('sequelize');
const redis = require('redis');
require('dotenv').config();

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});
redisClient.on('error', (err) => console.error('PG Redis Client Error:', err));
redisClient.connect();

async function findUserRowWithRefreshToken() {
  const sql = `SELECT refresh_token FROM app.users WHERE email = :email AND refresh_token IS NOT NULL ORDER BY id DESC LIMIT 1`;
  const replacements = { email: 'jofrey.joseph@flame.edu.in' };
  try {
    const rows = await sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
    return rows.length > 0 ? rows[0] : null;
  } catch (error) {
    console.error('Error querying for refresh_token:', error);
    return null;
  }
}

function normalizeHeader(h) {
  if (!h) return '';
  return h.toString().trim().toLowerCase().replace(/[:\(\)\-\.\/\\]/g, ' ').replace(/\s+/g, ' ').trim();
}

const pgDegreeProgressAuditController = {
  async getAllPgDegreeProgressAudit(req, res) {
    try {
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 100;
      const offset = (page - 1) * limit;
      const search = req.query.search || '';
      const sortField = req.query.sortField || 'id';
      const sortDir = req.query.sortDir || 'ASC';

      let whereClause = '';
      const replacements = {};

      if (search) {
        whereClause += ' WHERE (LOWER("student_name") LIKE LOWER(:search) OR LOWER("email") LIKE LOWER(:search) OR LOWER("course_code") LIKE LOWER(:search) OR LOWER("course_title") LIKE LOWER(:search))';
        replacements.search = `%${search}%`;
      }

      const columns = ['enrollment_status', 'grade'];
      let filterIndex = 0;
      for (const column of columns) {
        if (req.query[column]) {
          const vals = req.query[column].split(',');
          const nonEmpty = vals.filter(v => v !== '');
          const hasBlank = vals.includes('');
          let colCond = '';
          if (nonEmpty.length > 0) {
            const placeholders = nonEmpty.map((_, i) => `$${filterIndex + i + 1}`).join(',');
            colCond += `"${column}" IN (${placeholders})`;
            nonEmpty.forEach(val => replacements[`${column}_${filterIndex++}`] = val);
          }
          if (hasBlank) {
            if (colCond) colCond += ' OR ';
            colCond += `"${column}" IS NULL`;
          }
          if (colCond) {
            whereClause += whereClause.includes('WHERE') ? ` AND (${colCond})` : ` WHERE (${colCond})`;
          }
        }
      }

      if (req.query.student_id) {
        whereClause += whereClause.includes('WHERE') ? ' AND LOWER("student_id") LIKE LOWER(:student_id)' : ' WHERE LOWER("student_id") LIKE LOWER(:student_id)';
        replacements.student_id = `%${req.query.student_id}%`;
      }
      if (req.query.term_name) {
        whereClause += whereClause.includes('WHERE') ? ' AND LOWER("term_name") LIKE LOWER(:term_name)' : ' WHERE LOWER("term_name") LIKE LOWER(:term_name)';
        replacements.term_name = `%${req.query.term_name}%`;
      }

      const orderBy = ` ORDER BY "${sortField}" ${sortDir}`;
      const countQuery = `SELECT COUNT(*) as count FROM "app"."pg_degree_progress_audit" ${whereClause}`;
      const rowsQuery = `SELECT * FROM "app"."pg_degree_progress_audit" ${whereClause}${orderBy} LIMIT ${limit} OFFSET ${offset}`;

      const [countResult] = await sequelize.query(countQuery, { replacements, type: QueryTypes.SELECT });
      const rows = await sequelize.query(rowsQuery, { replacements, type: QueryTypes.SELECT });
      const count = parseInt(countResult.count);

      res.json({
        data: rows,
        total: count,
        page,
        pages: Math.ceil(count / limit),
      });
    } catch (error) {
      console.error('Error fetching PG degree progress audit:', error);
      res.status(500).json({ message: 'Error fetching PG degree progress audit', error: error.message });
    }
  },

  async getUnique(req, res) {
    try {
      const { column, search = '' } = req.query;
      const allowedColumns = ['enrollment_status', 'grade', 'student_name', 'term_name'];
      if (!allowedColumns.includes(column)) return res.status(400).json({ message: 'Invalid column' });

      let whereCond = `"${column}" IS NOT NULL`;
      const replacements = {};
      if (search) {
        whereCond += ` AND LOWER("${column}") LIKE LOWER(:search)`;
        replacements.search = `%${search}%`;
      }
      const query = `SELECT DISTINCT "${column}" as value FROM "app"."pg_degree_progress_audit" WHERE ${whereCond} ORDER BY "${column}"`;
      const values = await sequelize.query(query, { replacements, type: QueryTypes.SELECT });
      res.json(values.map(v => ({ value: v.value, label: v.value })));
    } catch (error) {
      console.error('Error fetching unique values:', error);
      res.status(500).json({ message: 'Error fetching unique values', error: error.message });
    }
  },

  async importFromSheet(req, res) {
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
      return res.status(400).json({ message: "Missing Google API credentials" });
    }
    const spreadsheetId = '1xEXmdzQXYjnxtqgs8hmmcw6o_RNZWdaKkh3w8FUSINI';
    try {
      const userRow = await findUserRowWithRefreshToken();
      if (!userRow) return res.status(400).json({ message: "G-Drive authorization required" });

      const refreshToken = userRow.refresh_token;
      const oAuth2Client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
      oAuth2Client.setCredentials({ refresh_token: refreshToken });

      try { await oAuth2Client.getAccessToken(); } catch (e) {
        return res.status(400).json({ message: `Credentials expired: ${e.message}` });
      }

      const sheets = google.sheets({ version: 'v4', auth: oAuth2Client });
      let sampleData;
      try {
        const result = await sheets.spreadsheets.values.get({
          spreadsheetId,
          range: 'PGDegreeAudit!A1:ZZ51',
        });
        sampleData = result.data.values || [];
      } catch (e) {
        return res.status(400).json({ message: `Sheet 'PGDegreeAudit' not found or inaccessible: ${e.message}` });
      }

      if (sampleData.length === 0) return res.status(400).json({ message: "Sheet is empty" });

      const headersOriginal = sampleData[0];
      const headerMap = {};
      headersOriginal.forEach((h, i) => {
        const norm = normalizeHeader(h);
        if (norm) headerMap[norm] = i;
      });

      const fieldToHeader = {
        student_id: 'CVUE Student Number',
        student_name: 'Contact: Full Name',
        scholastic_name: 'Program Enrollment: Contact: Scholastic Name',
        email: 'Contact: Email',
        admission_date: 'Program Enrollment: Admission Date',
        gpa: 'Program Enrollment: GPA',
        total_required_credits: 'Program Enrollment: Total Required Credits',
        remaining_credits_required: 'Program Enrollment: Remaining Credits Required',
        program_credits_attempted: 'Program Enrollment: Credits Attempted',
        program_credits_earned: 'Program Enrollment: Credits Earned',
        program_grade_points: 'Program Enrollment: Grade Points',
        program_quality_points: 'Program Enrollment: Quality Points',
        discipline_description: 'Program Enrollment: Discipline Description',
        major: 'Program Enrollment: Major',
        minor: 'Program Enrollment: Minor',
        class_year: 'Program Enrollment: Class Year',
        my_term: 'My Term',
        pe_pathway_id: 'PE Pathway ID',
        enrollment_status: 'Course Enrollment Status',
        term_name: 'Term: Term Name',
        term_credits_attempted: 'Credits Attempted',
        term_credits_earned: 'Credits Earned',
        term_credits_enrolled: 'Credits Enrolled',
        cumulative_credits_attempted: 'Cumulative Credit Attempted',
        cumulative_gpa: 'Cumulative GPA',
        cumulative_quality_points: 'Cumulative Quality Point',
        term_gpa: 'GPA',
        term_grade_points: 'Grade Points',
        quality_points: 'Quality Points',
        quality_points_transcript: 'Quality Points (Transcript)',
        previous_credits_attempted: 'Previous Sum Credit Attempted',
        previous_quality_points: 'Previous Sum Quality Point',
        course_connection_id: 'Course Connection ID',
        course_offering_id: 'Course Offering ID: Course Offering ID',
        course_code: 'Course Code (Transcript)',
        course_title: 'Course Offering ID: Course: Transcript Course Name',
        section_id: 'Course Offering ID: Section ID',
        start_date: 'Course Offering ID: Start Date',
        end_date: 'Course Offering ID: End Date',
        ignore_credits_earned: 'Ignore Credits Earned',
        ignore_gpa_calc: 'Ignore for GPA calculation',
        course_credits_attempted: 'Credits Attempted',
        course_credits_earned: 'Credits Earned',
        credits_offered: 'Credits Offered',
        grade: 'Grade',
        retake: 'Retake',
        grade_points_course: 'Grade Points',
        grade_result: 'Grade Result',
        pe_group_name: 'PE Group: PE Group Name',
        plan_requirement_name: 'Plan Requirement (Course): Plan Requirement Name',
        discipline_req_shortname: 'Discipline Req. Shortname',
        parent_pe_discipline_req_name: 'Parent: PE Discipline Requirement Name',
        degree_awarded: 'Discipline Requirement: Program Discipline: Degree Awarded',
        degree: 'Program Enrollment: Degree',
        manual_override: 'Manual Override',
        parent_text: 'Parent Text',
      };

      const importQueue = require('../queues/importQueue');
      const job = await importQueue.add('importPgDegreeAudit', {
        refreshToken,
        spreadsheetId,
        sheetName: 'PGDegreeAudit',
        fieldToHeader,
        dbFields: Object.keys(fieldToHeader)
      });

      return res.json({ message: 'PG Import started in the background.', jobId: job.id });
    } catch (e) {
      console.error('Critical PG Import error:', e);
      return res.status(500).json({ message: `Failed to start PG import: ${e.message}` });
    }
  },

  async getImportStatus(req, res) {
    const { jobId } = req.params;
    try {
      const importQueue = require('../queues/importQueue');
      const job = await importQueue.getJob(jobId);
      if (!job) return res.status(404).json({ message: 'Job not found' });

      res.json({
        id: job.id,
        state: await job.getState(),
        progress: typeof job.progress === 'object' ? job.progress : { percent: job.progress || 0 },
        result: job.returnvalue,
        failedReason: job.failedReason,
      });
    } catch (error) {
      res.status(500).json({ message: 'Error fetching job status', error: error.message });
    }
  },
};

module.exports = pgDegreeProgressAuditController;
