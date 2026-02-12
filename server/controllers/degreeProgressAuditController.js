// server/controllers/degreeProgressAuditController.js
const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const { DataTypes } = require('sequelize');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const { QueryTypes } = require('sequelize');
const redis = require('redis');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
require('dotenv').config();
const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});
redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

async function findUserRowWithRefreshToken() {
  const sql = `SELECT refresh_token FROM app.users WHERE email = :email AND refresh_token IS NOT NULL ORDER BY id DESC LIMIT 1`;
  const replacements = { email: 'jofrey.joseph@flame.edu.in' };
  try {
    const rows = await sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
    if (rows.length === 0) {
      console.error('No user found with refresh_token for email: jofrey.joseph@flame.edu.in');
      return null;
    }
    return rows[0];
  } catch (error) {
    console.error('Error querying for refresh_token:', error);
    return null;
  }
}

async function getSheetNames(auth, spreadsheetId) {
  const sheets = google.sheets({ version: 'v4', auth });
  try {
    const metadata = await sheets.spreadsheets.get({
      spreadsheetId,
      fields: 'sheets.properties',
    });
    const sheetNames = metadata.data.sheets.map(sheet => sheet.properties.title);
    console.log('Available sheet names in the spreadsheet:', sheetNames);
    return sheetNames;
  } catch (e) {
    console.error('Failed to fetch spreadsheet metadata:', e);
    throw new Error(`Unable to retrieve sheet names: ${e.message}`);
  }
}

async function readSheetData(auth, spreadsheetId, sheetName) {
  const sheets = google.sheets({ version: 'v4', auth });
  try {
    const result = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: `${sheetName}!A:AZ`, // Expanded range to cover more columns
    });
    console.log(`Raw result for ${sheetName}:`, JSON.stringify(result, null, 2));
    const values = result?.data?.values || result?.values || [];
    console.log(`Fetched data for ${sheetName}:`, values.length > 0 ? `Values length: ${values.length}` : 'No data');
    if (values.length === 0) {
      console.warn(`No values in response for ${sheetName}`);
    }
    return values;
  } catch (e) {
    if (e.message.includes('This operation is not supported for this document')) {
      throw new Error(`Failed to read '${sheetName}' - likely a Google Doc instead of a Sheet. Open https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit and ensure it's a proper Google Sheets file with the correct tab. Error: ${e.message}`);
    }
    console.error(`Detailed error for ${sheetName}:`, e);
    throw new Error(`Failed to fetch ${sheetName} sheet data: ${e.message}`);
  }
}

async function invalidateDegreeProgressAuditCache() {
  await redisClient.del('totalDegreeProgressAuditCount');
  const pageKeys = await redisClient.keys('degreeprogressaudit:page:*');
  if (pageKeys.length > 0) {
    await redisClient.del(...pageKeys);
  }
}

function normalizeHeader(h) {
  if (!h) return '';
  return h.toString().trim().toLowerCase().replace(/[:\(\)\-\.\/\\]/g, ' ').replace(/\s+/g, ' ').trim();
}

const degreeProgressAuditController = {
  async getAllDegreeProgressAudit(req, res) {
    try {
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 100;
      const offset = (page - 1) * limit;
      const search = req.query.search || '';
      const sortField = req.query.sortField || 'id';
      const sortDir = req.query.sortDir || 'ASC';
      // Build WHERE clause
      let whereClause = '';
      const replacements = {};
      if (search) {
        whereClause += ' WHERE (LOWER("student_name") LIKE LOWER(:search) OR LOWER("email") LIKE LOWER(:search) OR LOWER("course_code") LIKE LOWER(:search) OR LOWER("course_title") LIKE LOWER(:search))';
        replacements.search = `%${search}%`;
      }
      // Column filters for enrollment_status, grade (exact matches)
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
            if (whereClause.includes('WHERE')) {
              whereClause += ` AND (${colCond})`;
            } else {
              whereClause += ` WHERE (${colCond})`;
            }
          }
        }
      }
      // Filters for student_id, term_name (text search)
      if (req.query.student_id) {
        if (whereClause.includes('WHERE')) {
          whereClause += ' AND LOWER("student_id") LIKE LOWER(:student_id)';
        } else {
          whereClause += ' WHERE LOWER("student_id") LIKE LOWER(:student_id)';
        }
        replacements.student_id = `%${req.query.student_id}%`;
      }
      if (req.query.term_name) {
        if (whereClause.includes('WHERE')) {
          whereClause += ' AND LOWER("term_name") LIKE LOWER(:term_name)';
        } else {
          whereClause += ' WHERE LOWER("term_name") LIKE LOWER(:term_name)';
        }
        replacements.term_name = `%${req.query.term_name}%`;
      }
      // Order
      const orderBy = ` ORDER BY "${sortField}" ${sortDir}`;
      // Raw queries to avoid timestamps issue
      const countQuery = `SELECT COUNT(*) as count FROM "app"."degreeprogressaudit" ${whereClause}`;
      const rowsQuery = `SELECT "id", "student_id", "student_name", "scholastic_name", "email", "admission_date", "gpa", "total_required_credits", "remaining_credits_required", "program_credits_attempted", "program_credits_earned", "program_grade_points", "program_quality_points", "discipline_description", "major", "minor", "class_year", "my_term", "pe_pathway_id", "enrollment_status", "term_name", "term_credits_attempted", "term_credits_earned", "term_credits_enrolled", "cumulative_credits_attempted", "cumulative_gpa", "cumulative_quality_points", "term_gpa", "term_grade_points", "quality_points", "quality_points_transcript", "previous_credits_attempted", "previous_quality_points", "course_connection_id", "course_offering_id", "course_code", "course_title", "section_id", "start_date", "end_date", "ignore_credits_earned", "ignore_gpa_calc", "course_credits_attempted", "course_credits_earned", "credits_offered", "grade", "retake", "grade_points_course", "grade_result", "pe_group_name", "plan_requirement_name", "discipline_req_shortname", "parent_pe_discipline_req_name", "degree_awarded", "degree", "manual_override", "parent_text", "created_at" FROM "app"."degreeprogressaudit" ${whereClause}${orderBy} LIMIT ${limit} OFFSET ${offset}`;
      const [countResult] = await sequelize.query(countQuery, { replacements, type: QueryTypes.SELECT });
      const rows = await sequelize.query(rowsQuery, { replacements, type: QueryTypes.SELECT });
      const count = parseInt(countResult.count);
      res.json({
        data: rows,
        total: count,
        page,
        pages: Math.ceil(count / limit),
      });
      // Trigger cache refresh in background if no filters/search
      if (!search && Object.keys(req.query).filter(k => !['page', 'limit', 'sortField', 'sortDir'].includes(k)).length === 0) {
        require('../service/cacheDegreeProgressAudit')();
      }
    } catch (error) {
      console.error('Error fetching degree progress audit:', error);
      res.status(500).json({ message: 'Error fetching degree progress audit', error: error.message });
    }
  },

  async getUnique(req, res) {
    try {
      const { column, search = '' } = req.query;
      const allowedColumns = ['enrollment_status', 'grade', 'student_name', 'term_name'];
      if (!allowedColumns.includes(column)) {
        return res.status(400).json({ message: 'Invalid column' });
      }
      let unique = [];
      let whereCond = `"${column}" IS NOT NULL`;
      const replacements = {};
      if (search) {
        whereCond += ` AND LOWER("${column}") LIKE LOWER(:search)`;
        replacements.search = `%${search}%`;
      }
      const query = `SELECT DISTINCT "${column}" as value FROM "app"."degreeprogressaudit" WHERE ${whereCond} ORDER BY "${column}"`;
      const values = await sequelize.query(query, { replacements, type: QueryTypes.SELECT });
      unique = values.map(v => ({ value: v.value, label: v.value }));
      res.json(unique);
    } catch (error) {
      console.error('Error fetching unique values:', error);
      res.status(500).json({ message: 'Error fetching unique values', error: error.message });
    }
  },

  async importFromSheet(req, res) {
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
      return res.status(400).json({ message: "Missing GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET in env" });
    }
    const spreadsheetId = '1xEXmdzQXYjnxtqgs8hmmcw6o_RNZWdaKkh3w8FUSINI';
    try {
      console.log('--- Starting Degree Progress Audit Import ---');
      const userRow = await findUserRowWithRefreshToken();
      if (!userRow) {
        console.error('Import Error: No user row with refresh_token found in DB');
        return res.status(400).json({ message: "No user row with refresh_token found in DB" });
      }
      console.log('User found with refresh token');
      const refreshToken = userRow.refresh_token;
      
      const oAuth2Client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
      oAuth2Client.setCredentials({ refresh_token: refreshToken });

      console.log('Refreshing Google access token...');
      try {
        await oAuth2Client.getAccessToken();
        console.log('Access token refreshed successfully');
      } catch (e) {
        console.error('Failed to get access token:', e);
        return res.status(400).json({ message: `Failed to refresh credentials: ${e.message}` });
      }

      console.log(`Fetching sample data from sheet: ${spreadsheetId}, range: DegreeAudit!A1:ZZ51`);
      const sheets = google.sheets({ version: 'v4', auth: oAuth2Client });
      let sampleData;
      try {
        const result = await sheets.spreadsheets.values.get({
          spreadsheetId,
          range: 'DegreeAudit!A1:ZZ51',
        });
        sampleData = result.data.values || [];
        console.log(`Successfully fetched ${sampleData.length} sample rows`);
      } catch (e) {
        console.error('Failed to fetch sample data:', e);
        return res.status(400).json({ message: `Failed to fetch sample data: ${e.message}` });
      }

      if (sampleData.length === 0) {
        console.warn('Sheet is empty');
        return res.status(400).json({ message: "No data found in the sheet" });
      }

      const headersOriginal = sampleData[0];
      console.log('Validating headers:', headersOriginal.join(', ').substring(0, 100) + '...');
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

      const requiredFields = ['student_id', 'student_name', 'email', 'course_code', 'course_title', 'enrollment_status', 'term_name', 'course_connection_id'];
      
      const missing = requiredFields.filter(c => {
        const expectedNorm = normalizeHeader(fieldToHeader[c]);
        const exists = headerMap[expectedNorm] !== undefined;
        
        // Special case for enrollment_status fallback
        if (!exists && c === 'enrollment_status') {
           const fallbackNorm = normalizeHeader('Enrollment Status');
           if (headerMap[fallbackNorm] !== undefined) {
             // Side-effect: update the fieldToHeader for the background job to use the fallback found
             fieldToHeader[c] = 'Enrollment Status';
             console.log('Note: Using fallback header "Enrollment Status" for enrollment_status');
             return false;
           }
        }
        return !exists;
      });

      if (missing.length > 0) {
        console.error('Header Validation Failed. Missing:', missing.join(', '));
        return res.status(400).json({ message: `Missing required columns: ${missing.join(', ')}` });
      }
      console.log('Header validation passed');

      // Enqueue full import job
      console.log('Enqueueing background job to BullMQ...');
      const importQueue = require('../queues/importQueue');
      const job = await importQueue.add('importDegreeAudit', {
        refreshToken,
        spreadsheetId,
        sheetName: 'DegreeAudit',
        fieldToHeader,
        dbFields: Object.keys(fieldToHeader)
      });
      console.log(`Job enqueued successfully. JobID: ${job.id}`);

      return res.json({ 
        message: 'Import started in the background.', 
        jobId: job.id,
        previewCount: sampleData.length - 1
      });

    } catch (e) {
      console.error('Critical Import error:', e);
      return res.status(500).json({ message: `Failed to start import: ${e.message}` });
    }
  },

  async getImportStatus(req, res) {
    const { jobId } = req.params;
    if (!jobId) return res.status(400).json({ message: 'Missing jobId' });

    try {
      const importQueue = require('../queues/importQueue');
      const job = await importQueue.getJob(jobId);
      if (!job) {
        return res.status(404).json({ message: 'Job not found' });
      }

      const state = await job.getState();
      const progress = job.progress;
      const result = job.returnvalue;
      const failedReason = job.failedReason;

      res.json({
        id: job.id,
        state,
        progress: typeof progress === 'object' ? progress : { percent: progress || 0 },
        result,
        failedReason,
      });
    } catch (error) {
      console.error('Error fetching job status:', error);
      res.status(500).json({ message: 'Error fetching job status', error: error.message });
    }
  },
};

module.exports = degreeProgressAuditController;