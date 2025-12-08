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

const degreeProgressAuditController = {
  async getAllDegreeProgressAudit(req, res) {
    try {
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 100;
      const offset = (page - 1) * limit;
      const search = req.query.search || '';
      const sortField = req.query.sortField || 'id';
      const sortDir = req.query.sortDir || 'ASC';
      // Build filters
      const filters = {};
      // Global search on student_name, email, course_code, course_title
      if (search) {
        filters[Op.or] = [
          { student_name: { [Op.iLike]: `%${search}%` } },
          { email: { [Op.iLike]: `%${search}%` } },
          { course_code: { [Op.iLike]: `%${search}%` } },
          { course_title: { [Op.iLike]: `%${search}%` } },
        ];
      }
      // Column filters for enrollment_status, grade (exact matches)
      const columns = ['enrollment_status', 'grade'];
      for (const column of columns) {
        if (req.query[column]) {
          const vals = req.query[column].split(',');
          const nonEmpty = vals.filter(v => v !== '');
          const hasBlank = vals.includes('');
          const colFilter = [];
          if (nonEmpty.length > 0) {
            colFilter.push({ [Op.in]: nonEmpty });
          }
          if (hasBlank) {
            colFilter.push({ [Op.is]: null });
          }
          if (colFilter.length > 0) {
            filters[column] = { [Op.or]: colFilter };
          }
        }
      }
      // Filters for student_id, term_name (text search)
      if (req.query.student_id) {
        filters.student_id = { [Op.iLike]: `%${req.query.student_id}%` };
      }
      if (req.query.term_name) {
        filters.term_name = { [Op.iLike]: `%${req.query.term_name}%` };
      }
      // Order
      const order = [[sortField, sortDir]];
      // Query DB
      const { count, rows } = await DegreeProgressAudit.findAndCountAll({
        where: filters,
        limit,
        offset,
        order,
      });
      res.json({
        data: rows,
        total: count,
        page,
        pages: Math.ceil(count / limit),
      });
      // Trigger cache refresh in background if no filters/search
      if (Object.keys(filters).length === 0 && !search) {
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
      if (column === 'enrollment_status' || column === 'grade') {
        const whereCond = { [column]: { [Op.ne]: null } };
        if (search) {
          whereCond[column][Op.iLike] = `%${search}%`;
        }
        const values = await DegreeProgressAudit.findAll({
          attributes: [[fn('DISTINCT', col(column)), 'value']],
          where: whereCond,
          raw: true,
        });
        unique = values.map(v => ({ value: v.value, label: v.value }));
      } else if (column === 'student_name') {
        const whereCond = { student_name: { [Op.ne]: null } };
        if (search) {
          whereCond.student_name[Op.iLike] = `%${search}%`;
        }
        const values = await DegreeProgressAudit.findAll({
          attributes: [[fn('DISTINCT', col('student_name')), 'value']],
          where: whereCond,
          raw: true,
        });
        unique = values.map(v => ({ value: v.value, label: v.value }));
      } else if (column === 'term_name') {
        const whereCond = { term_name: { [Op.ne]: null } };
        if (search) {
          whereCond.term_name[Op.iLike] = `%${search}%`;
        }
        const values = await DegreeProgressAudit.findAll({
          attributes: [[fn('DISTINCT', col('term_name')), 'value']],
          where: whereCond,
          raw: true,
        });
        unique = values.map(v => ({ value: v.value, label: v.value }));
      }
      unique.sort((a, b) => a.label.localeCompare(b.label));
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
    if (!process.env.SHEET_ID) {
      return res.status(400).json({ message: "Missing SHEET_ID in env. Set it to '1OiHRpriYcrNg9HUfjprFXeNEdOYPj3ID321UU2J_YBI' or your working spreadsheet ID." });
    }
    const spreadsheetId = process.env.SHEET_ID;
    try {
      const userRow = await findUserRowWithRefreshToken();
      if (!userRow) {
        return res.status(400).json({ message: "No user row with refresh_token found in DB" });
      }
      const refreshToken = userRow.refresh_token;
      if (!refreshToken) {
        return res.status(400).json({ message: "Found user row but refresh_token is NULL" });
      }
      const oAuth2Client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
      oAuth2Client.setCredentials({ refresh_token: refreshToken });
      try {
        await oAuth2Client.getAccessToken();
        console.log('Access token refreshed successfully');
      } catch (e) {
        console.error('Failed to get access token:', e);
        return res.status(400).json({ message: `Failed to refresh credentials: ${e.message}` });
      }
      // Fetch and log available sheet names
      let availableSheets;
      try {
        availableSheets = await getSheetNames(oAuth2Client, spreadsheetId);
      } catch (e) {
        return res.status(400).json({ message: e.message });
      }
      const requiredSheets = ['Degree Progress Audit - Master'];
      const missingSheets = requiredSheets.filter(name => !availableSheets.includes(name));
      if (missingSheets.length > 0) {
        return res.status(400).json({ message: `Missing required sheet tabs: ${missingSheets.join(', ')}. Available: ${availableSheets.join(', ')}. Check https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit?gid=1319503918#gid=1319503918` });
      }
      // Read sheet
      let sheetData;
      try {
        sheetData = await readSheetData(oAuth2Client, spreadsheetId, 'Degree Progress Audit - Master');
      } catch (e) {
        return res.status(400).json({ message: e.message });
      }
      if (!sheetData || sheetData.length === 0) {
        return res.status(400).json({ message: "No data found in the sheet" });
      }
      const headersOriginal = sheetData[0];
      const headerMap = {};
      headersOriginal.forEach((h, i) => {
        const trimmedLower = h ? h.toString().trim().toLowerCase().replace(/[:\(\)]/g, '') : ''; // Clean headers
        headerMap[trimmedLower] = i;
      });
      const rows = sheetData.slice(1);
      if (rows.length === 0) {
        return res.status(400).json({ message: "No records found to import" });
      }
      // Column mapping: Excel header (cleaned lower) to DB field
      const fieldToHeader = {
        student_id: 'cvuestudentnumber',
        student_name: 'contactfullname',
        scholastic_name: 'programenrollmentcontactscholasticname',
        email: 'contactemail',
        admission_date: 'programenrollmentadmissiondate',
        gpa: 'programenrollmentgpa',
        total_required_credits: 'programenrollmenttotalrequiredcredits',
        remaining_credits_required: 'programenrollmentremainingcreditsrequired',
        program_credits_attempted: 'programenrollmentcreditsattempted',
        program_credits_earned: 'programenrollmentcreditsearned',
        program_grade_points: 'programenrollmentgradepoints',
        program_quality_points: 'programenrollmentqualitypoints',
        discipline_description: 'programenrollmentdisciplinedescription',
        major: 'programenrollmentmajor',
        minor: 'programenrollmentminor',
        class_year: 'programenrollmentclassyear',
        my_term: 'myterm',
        pe_pathway_id: 'pepathwayid',
        enrollment_status: 'enrollmentstatus',
        term_name: 'termtermname',
        term_credits_attempted: 'creditsattempted',
        term_credits_earned: 'creditsearned',
        term_credits_enrolled: 'creditsenrolled',
        cumulative_credits_attempted: 'cumulativecreditattempted',
        cumulative_gpa: 'cumulativegpa',
        cumulative_quality_points: 'cumulativequalitypoint',
        term_gpa: 'gpa',
        term_grade_points: 'gradepoints',
        quality_points: 'qualitypoints',
        quality_points_transcript: 'qualitypointstranscript',
        previous_credits_attempted: 'previoussumcreditattempted',
        previous_quality_points: 'previoussumqualitypoint',
        course_connection_id: 'courseconnectionid',
        course_offering_id: 'courseofferingidcourseofferingid',
        course_code: 'coursecodetranscript',
        course_title: 'courseofferingidcoursetranscriptcoursename',
        section_id: 'courseofferingidsectionid',
        start_date: 'courseofferingidstartdate',
        end_date: 'courseofferingidenddate',
        ignore_credits_earned: 'ignorecreditsearned',
        ignore_gpa_calc: 'ignoreforgpacalculation',
        course_credits_attempted: 'creditsattempted',
        course_credits_earned: 'creditsearned',
        credits_offered: 'creditsoffered',
        grade: 'grade',
        retake: 'retake',
        grade_points_course: 'gradepoints',
        grade_result: 'graderesult',
        pe_group_name: 'pegrouppegrouname',
        plan_requirement_name: 'planrequirementcourseplanrequirementname',
        discipline_req_shortname: 'disciplinereqshortname',
        parent_pe_discipline_req_name: 'parentpedisciplinerequirementname',
        degree_awarded: 'disciplinerequirementprogramdisciplinedegreeawarded',
        degree: 'programenrollmentdegree',
        manual_override: 'manualoverride',
        parent_text: 'parenttext',
      };
      // Validate required columns
      const requiredFields = ['student_id', 'student_name', 'email', 'course_code', 'course_title', 'enrollment_status', 'term_name', 'course_connection_id'];
      const missing = requiredFields.filter(c => headerMap[fieldToHeader[c]] === undefined);
      if (missing.length > 0) {
        return res.status(400).json({ message: `Missing required columns: ${missing.join(', ')}. Available: ${headersOriginal.map(h => h ? h.toString().trim() : '').join(', ')}` });
      }
      // Validate rows, collect errors
      const errors = [];
      for (const [idx, row] of rows.entries()) {
        const rowDict = {};
        requiredFields.forEach(c => {
          const headerKey = fieldToHeader[c];
          const i = headerMap[headerKey];
          const val = row[i];
          rowDict[c] = val ? val.toString().trim() : '';
        });
        const rowNum = idx + 2;
        let rowValid = true;
        if (!rowDict.student_id || !rowDict.student_name || !rowDict.email || !rowDict.course_code || !rowDict.course_title || !rowDict.enrollment_status || !rowDict.term_name || !rowDict.course_connection_id) {
          errors.push(`Row ${rowNum}: Required fields cannot be null or empty.`);
          rowValid = false;
        }
      }
      if (errors.length > 0) {
        return res.status(400).json({
          message: `Validation failed. ${errors.length} error(s) found. Import aborted.`,
          errors
        });
      }
      console.log(`${rows.length} rows validated successfully. Preparing CSV for bulk import.`);
      // Truncate table before import (full replace)
      await sequelize.query('TRUNCATE TABLE app.degreeprogressaudit CASCADE;');
      // Prepare CSV
      const dbFields = Object.keys(fieldToHeader);
      const tempDir = path.join(__dirname, '../temp');
      if (!fs.existsSync(tempDir)) {
        fs.mkdirSync(tempDir, { recursive: true });
      }
      const csvPath = path.join(tempDir, `degree_audit_${Date.now()}.csv`);
      const csvHeader = dbFields.join(',');
      let csvContent = [csvHeader];
      for (const [idx, row] of rows.entries()) {
        const fullRowData = {};
        dbFields.forEach(dbField => {
          const headerKey = fieldToHeader[dbField];
          const i = headerMap[headerKey];
          if (i !== undefined && row[i]) {
            let val = row[i].toString().trim();
            // Type conversions for CSV (PostgreSQL COPY expects specific formats)
            if (['admission_date', 'start_date', 'end_date'].includes(dbField)) {
              const date = new Date(val);
              fullRowData[dbField] = isNaN(date.getTime()) ? '' : date.toISOString().split('T')[0];
            } else if (['gpa', 'cumulative_gpa', 'term_gpa', 'grade_points_course', 'program_grade_points', 'program_quality_points', 'cumulative_quality_points', 'quality_points', 'quality_points_transcript', 'term_grade_points', 'previous_quality_points'].includes(dbField)) {
              fullRowData[dbField] = parseFloat(val) || '';
            } else if (['total_required_credits', 'remaining_credits_required', 'program_credits_attempted', 'program_credits_earned', 'term_credits_attempted', 'term_credits_earned', 'term_credits_enrolled', 'cumulative_credits_attempted', 'previous_credits_attempted', 'course_credits_attempted', 'course_credits_earned', 'credits_offered'].includes(dbField)) {
              fullRowData[dbField] = parseInt(val, 10) || '';
            } else if (['ignore_credits_earned', 'ignore_gpa_calc', 'retake', 'manual_override'].includes(dbField)) {
              fullRowData[dbField] = val.toLowerCase() === 'true' ? 't' : 'f';
            } else {
              fullRowData[dbField] = val;
            }
          } else {
            fullRowData[dbField] = '';
          }
        });
        // Escape CSV values
        const csvRow = dbFields.map(field => {
          let val = fullRowData[field];
          if (val === null || val === undefined || val === '') {
            return '';
          }
          if (typeof val === 'string' && (val.includes(',') || val.includes('"') || val.includes('\n'))) {
            val = `"${val.toString().replace(/"/g, '""')}"`;
          }
          return val;
        }).join(',');
        csvContent.push(csvRow);
      }
      // Write CSV (for large files, consider streaming, but for now synchronous)
      fs.writeFileSync(csvPath, csvContent.join('\n'));
      console.log(`CSV written to ${csvPath} with ${rows.length} rows.`);
      // Spawn Python for bulk import
      const pythonScript = path.join(__dirname, '../scripts/bulk_import.py');
      const pythonProcess = spawn('python3', [pythonScript, csvPath, process.env.DB_NAME || 'yourdb', process.env.DB_USER || 'postgres', process.env.DB_PASSWORD || '', process.env.DB_HOST || 'localhost', process.env.DB_PORT || '5432']);
      pythonProcess.stdout.on('data', (data) => {
        console.log(`Python stdout: ${data}`);
      });
      pythonProcess.stderr.on('data', (data) => {
        console.error(`Python stderr: ${data}`);
      });
      pythonProcess.on('close', async (code) => {
        // Clean up CSV
        fs.unlinkSync(csvPath);
        if (code !== 0) {
          console.error('Python process exited with code:', code);
          return res.status(500).json({ message: 'Bulk import failed. Check logs.' });
        }
        // Get final count
        const [{ count }] = await sequelize.query('SELECT COUNT(*) as count FROM app.degreeprogressaudit;', { type: QueryTypes.SELECT });
        await invalidateDegreeProgressAuditCache();
        require('../service/cacheDegreeProgressAudit')();
        res.json({
          message: `Import completed successfully. ${count} records imported.`,
          inserted: count,
          total: count
        });
      });
      // Set timeout for response if needed, but since async, frontend can poll or use websocket
      res.json({ message: 'Import started. Check logs or poll for status.' });
    } catch (e) {
      console.error('Import error:', e);
      res.status(500).json({ message: `Failed to start import: ${e.message}` });
    }
  },
};

module.exports = degreeProgressAuditController;