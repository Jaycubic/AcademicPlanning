// server/controllers/loadSportsAttendanceController.js
const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const sequelize = require('../../../config/connection');
const { Op, QueryTypes } = require('sequelize');
const SportsLoadedAttendance = require('../../../models/SportsLoadedAttendance');
const SportsRegisteredStudents = require('../../../models/SportsRegisteredStudents');
const SportsCourseSetup = require('../../../models/SportsCourseSetup');
const { rebuildAttendanceForStudent } = require('../../../service/generateSportsAttendance');
const logger = require('../../../utils/logger');
const { parseSportsTerm } = require('../../../utils/sportsTerm');
const { getDisqualifiedStudentKeysFromTracking } = require('../../../service/sportsStudentEligibilityLookup');
const { studentNumberKey } = require('../../../utils/sportsStudentEligibility');

// Find Google OAuth refresh token from database for Sandeep Yadav
async function findUserRowWithRefreshToken() {
  const sql = `SELECT refresh_token FROM app.users WHERE email = :email AND refresh_token IS NOT NULL ORDER BY id DESC LIMIT 1`;
  const replacements = { email: "sandeep.yadav@flame.edu.in" };
  try {
    const rows = await sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
    if (rows.length === 0) {
      console.error('[LoadSportsAttendance] No user found with refresh_token for email:', replacements.email);
      return null;
    }
    return rows[0];
  } catch (error) {
    console.error('[LoadSportsAttendance] Error querying for refresh_token:', error);
    return null;
  }
}

// Clean and normalize column header
function normalizeHeader(header) {
  if (!header) return '';
  return header.toString().trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

const loadSportsAttendanceController = {
  /**
   * Syncs attendance records from Google Sheet tab "LoadSportsAttendance"
   * Workbook: 1xEXmdzQXYjnxtqgs8hmmcw6o_RNZWdaKkh3w8FUSINI
   */
  async syncFromSheet(req, res) {
    try {
      if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
        return res.status(500).json({
          success: false,
          message: 'Missing GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET in server environment.',
        });
      }

      const userRow = await findUserRowWithRefreshToken();
      if (!userRow || !userRow.refresh_token) {
        return res.status(400).json({
          success: false,
          message: 'Unable to locate valid Google OAuth credentials with refresh token in the system.',
        });
      }

      const oAuth2Client = new OAuth2Client(
        process.env.GOOGLE_CLIENT_ID,
        process.env.GOOGLE_CLIENT_SECRET
      );
      oAuth2Client.setCredentials({ refresh_token: userRow.refresh_token });

      try {
        await oAuth2Client.getAccessToken();
      } catch (authErr) {
        return res.status(401).json({
          success: false,
          message: `Failed to refresh Google OAuth token: ${authErr.message}`,
        });
      }

      const sheets = google.sheets({ version: 'v4', auth: oAuth2Client });
      const spreadsheetId = '1xEXmdzQXYjnxtqgs8hmmcw6o_RNZWdaKkh3w8FUSINI';
      const sheetRange = 'LoadSportsAttendance!A:Z';

      let sheetData;
      try {
        const result = await sheets.spreadsheets.values.get({
          spreadsheetId,
          range: sheetRange,
        });
        sheetData = result.data.values;
      } catch (fetchErr) {
        console.error('[LoadSportsAttendance] Google Sheets fetch error:', fetchErr.message);
        return res.status(400).json({
          success: false,
          message: `Could not fetch sheet tab "LoadSportsAttendance". Please verify the tab name exists in the workbook. Error: ${fetchErr.message}`,
        });
      }

      if (!sheetData || sheetData.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'No data found in the "LoadSportsAttendance" sheet.',
        });
      }

      // Map headers flexibly
      const rawHeaders = sheetData[0].map(h => (h || '').toString().trim());
      const headerIndexMap = {};
      rawHeaders.forEach((h, idx) => {
        const norm = normalizeHeader(h);
        headerIndexMap[norm] = idx;
      });

      // Target headers to match
      // "Student Number", "Attended Count", "Absent Count", "Attendance", "Sport Course"
      const findHeaderCol = (...aliases) => {
        for (const alias of aliases) {
          const norm = normalizeHeader(alias);
          if (headerIndexMap[norm] !== undefined) {
            return headerIndexMap[norm];
          }
        }
        return undefined;
      };

      const stuNumCol = findHeaderCol('Student Number', 'Student No', 'stu_num', 'student id');
      const attendedCol = findHeaderCol('Attended Count', 'Attended', 'attended_count', 'present count', 'present');
      const absentCol = findHeaderCol('Absent Count', 'Absent', 'absent_count');
      const sportsCourseCol = findHeaderCol('Sport Course', 'Sports Course', 'sports_course', 'course');
      const termCol = findHeaderCol('Term', 'term');

      const missing = [];
      if (stuNumCol === undefined) missing.push('Student Number');
      if (attendedCol === undefined) missing.push('Attended Count');
      if (absentCol === undefined) missing.push('Absent Count');
      if (sportsCourseCol === undefined) missing.push('Sport Course');
      if (termCol === undefined) missing.push('Term');

      if (missing.length > 0) {
        return res.status(400).json({
          success: false,
          message: `Missing required column(s) in sheet: ${missing.join(', ')}. Found headers: ${rawHeaders.join(', ')}`,
        });
      }

      const rows = sheetData.slice(1);
      if (rows.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'No data rows found below headers in "LoadSportsAttendance" sheet.',
        });
      }

      const invalidTermRows = rows.reduce((invalid, row, index) => {
        if (!row || row.length === 0 || !row.some(c => c && c.toString().trim())) return invalid;
        if (parseSportsTerm(row[termCol]) === null) invalid.push(index + 2);
        return invalid;
      }, []);
      if (invalidTermRows.length > 0) {
        return res.status(400).json({
          success: false,
          message: `Term is required and must be a positive number. Invalid row(s): ${invalidTermRows.slice(0, 10).join(', ')}.`,
        });
      }

      const studentNumbers = rows
        .filter(row => row && row.length > 0 && row.some(cell => cell && cell.toString().trim()))
        .map(row => row[stuNumCol] ? row[stuNumCol].toString().trim() : '')
        .filter(Boolean);
      const disqualifiedKeys = await getDisqualifiedStudentKeysFromTracking(studentNumbers);

      // Pre-fetch all registered students to associate metadata (name, coach, term)
      const allRegs = await SportsRegisteredStudents.findAll({ raw: true });
      const regMap = {};
      allRegs.forEach(r => {
        const key = `${(r.stu_num || '').trim()}||${(r.sports_course || '').trim()}||${parseSportsTerm(r.term)}`;
        regMap[key] = r;
      });

      let insertedCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;
      const affectedStuNums = new Set();
      const syncedRecords = [];

      // Process rows
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        if (!row || row.length === 0 || !row.some(c => c && c.toString().trim())) {
          skippedCount++;
          continue;
        }

        const rawStuNum = row[stuNumCol] ? row[stuNumCol].toString().trim() : '';
        const rawCourse = row[sportsCourseCol] ? row[sportsCourseCol].toString().trim() : '';

        if (!rawStuNum || !rawCourse) {
          skippedCount++;
          continue;
        }
        if (disqualifiedKeys.has(studentNumberKey(rawStuNum))) {
          skippedCount++;
          continue;
        }

        const attended = parseInt(row[attendedCol], 10) || 0;
        const absent = parseInt(row[absentCol], 10) || 0;
        const total = attended + absent;
        const attendancePct = total > 0
          ? Math.min(100, Math.max(0, parseFloat(((attended / total) * 100).toFixed(2))))
          : 0;
        const calculatedGrade = attendancePct >= 75 ? 'S' : 'U';

        // Lookup metadata from registered students
        const term = parseSportsTerm(row[termCol]);
        const regKey = `${rawStuNum}||${rawCourse}||${term}`;
        const matchingReg = regMap[regKey];
        const studentName = matchingReg?.student_name || rawStuNum;
        const coachName = matchingReg?.coach_name || 'External Coach';

        const recordData = {
          stu_num: rawStuNum,
          student_name: studentName,
          sports_course: rawCourse,
          term: term,
          coach_name: coachName,
          attended_count: attended,
          absent_count: absent,
          total_sessions: total,
          attendance_percentage: attendancePct,
          calculated_grade: calculatedGrade,
          is_active: true,
          synced_by: req.user?.username || 'GoogleSheet',
          synced_at: new Date(),
        };

        // Upsert into SportsLoadedAttendance
        const existing = await SportsLoadedAttendance.findOne({
          where: {
            stu_num: rawStuNum,
            sports_course: rawCourse,
            term: term,
          },
        });

        if (existing) {
          await existing.update(recordData);
          updatedCount++;
          syncedRecords.push(existing);
        } else {
          const created = await SportsLoadedAttendance.create(recordData);
          insertedCount++;
          syncedRecords.push(created);
        }

        affectedStuNums.add(rawStuNum);
      }

      console.log(`[LoadSportsAttendance] Synced ${insertedCount} new, ${updatedCount} updated. Rebuilding attendance for ${affectedStuNums.size} students...`);

      // Immediately run the background intelligence date predictor for all affected students!
      let rebuildSuccess = 0;
      let rebuildErrors = 0;
      for (const stuNum of affectedStuNums) {
        try {
          await rebuildAttendanceForStudent(stuNum);
          rebuildSuccess++;
        } catch (err) {
          rebuildErrors++;
          console.error(`[LoadSportsAttendance] Rebuild error for ${stuNum}:`, err.message);
        }
      }

      return res.json({
        success: true,
        message: `Synced ${insertedCount + updatedCount} eligible record(s) from Google Sheet (${insertedCount} new, ${updatedCount} updated); skipped ${skippedCount} row(s), including ineligible students. Attendance pipelines rebuilt successfully.`,
        stats: {
          inserted: insertedCount,
          updated: updatedCount,
          skipped: skippedCount,
          total: insertedCount + updatedCount,
          students_rebuilt: rebuildSuccess,
          rebuild_errors: rebuildErrors,
        },
      });

    } catch (error) {
      console.error('[LoadSportsAttendance] Sync error:', error);
      return res.status(500).json({
        success: false,
        message: 'Internal error during Google Sheet sync: ' + error.message,
      });
    }
  },

  /**
   * Fetches loaded attendance records with pagination, search, and KPI summaries
   */
  async getLoadedAttendance(req, res) {
    try {
      const page = parseInt(req.query.page, 10) || 1;
      const limit = parseInt(req.query.limit, 10) || 25;
      const offset = (page - 1) * limit;
      const search = (req.query.search || '').trim();
      const sports_course = (req.query.sports_course || '').trim();
      const grade = (req.query.grade || '').trim();

      const whereClause = { is_active: true };

      if (search) {
        whereClause[Op.or] = [
          { stu_num: { [Op.iLike]: `%${search}%` } },
          { student_name: { [Op.iLike]: `%${search}%` } },
          { sports_course: { [Op.iLike]: `%${search}%` } },
          { coach_name: { [Op.iLike]: `%${search}%` } },
        ];
      }

      if (sports_course) {
        whereClause.sports_course = sports_course;
      }

      if (grade) {
        whereClause[Op.and] = sequelize.where(
          sequelize.literal(`CASE
            WHEN attended_count + absent_count > 0
              AND attended_count::numeric / (attended_count + absent_count) >= 0.75 THEN 'S'
            ELSE 'U'
          END`),
          grade
        );
      }

      const { count, rows } = await SportsLoadedAttendance.findAndCountAll({
        where: whereClause,
        order: [['synced_at', 'DESC'], ['id', 'DESC']],
        limit,
        offset,
      });

      // Compute KPI summaries across all active loaded records
      const allActive = await SportsLoadedAttendance.findAll({
        where: { is_active: true },
        attributes: ['stu_num', 'sports_course', 'attended_count', 'absent_count', 'synced_at'],
        raw: true,
      });

      const uniqueStudents = new Set(allActive.map(r => r.stu_num)).size;
      const uniqueCourses = new Set(allActive.map(r => r.sports_course)).size;
      const totalPct = allActive.reduce((sum, r) => {
        const attended = Number(r.attended_count) || 0;
        const total = attended + (Number(r.absent_count) || 0);
        return sum + (total > 0 ? (attended / total) * 100 : 0);
      }, 0);
      const avgPct = allActive.length > 0 ? (totalPct / allActive.length).toFixed(1) : 0;
      const latestSync = allActive.length > 0
        ? allActive.reduce((latest, r) => (new Date(r.synced_at) > new Date(latest) ? r.synced_at : latest), allActive[0].synced_at)
        : null;

      return res.json({
        success: true,
        data: rows.map(row => {
          const data = row.toJSON();
          const attended = Number(data.attended_count) || 0;
          const total = attended + (Number(data.absent_count) || 0);
          const attendancePercentage = total > 0 ? Number(((attended / total) * 100).toFixed(2)) : 0;
          return {
            ...data,
            attendance_percentage: attendancePercentage,
            calculated_grade: attendancePercentage >= 75 ? 'S' : 'U',
          };
        }),
        pagination: {
          page,
          limit,
          totalRecords: count,
          totalPages: Math.ceil(count / limit) || 1,
        },
        kpis: {
          total_records: allActive.length,
          unique_students: uniqueStudents,
          unique_courses: uniqueCourses,
          average_attendance: avgPct,
          last_sync: latestSync,
        },
      });

    } catch (error) {
      console.error('[LoadSportsAttendance] Fetch error:', error);
      return res.status(500).json({
        success: false,
        message: 'Failed to fetch loaded attendance records: ' + error.message,
      });
    }
  },

  /**
   * Deactivates/removes a loaded attendance record and triggers rebuild
   */
  async deleteLoadedAttendance(req, res) {
    try {
      const { id } = req.params;
      const record = await SportsLoadedAttendance.findByPk(id);

      if (!record) {
        return res.status(404).json({
          success: false,
          message: 'Loaded attendance record not found.',
        });
      }

      const stuNum = record.stu_num;
      await record.destroy();

      // Trigger rebuild for student so attendance table updates cleanly
      try {
        await rebuildAttendanceForStudent(stuNum);
      } catch (rbErr) {
        console.warn('[LoadSportsAttendance] Rebuild warning on delete:', rbErr.message);
      }

      return res.json({
        success: true,
        message: `Loaded attendance record for ${stuNum} removed. Attendance pipeline updated.`,
      });

    } catch (error) {
      console.error('[LoadSportsAttendance] Delete error:', error);
      return res.status(500).json({
        success: false,
        message: 'Failed to delete record: ' + error.message,
      });
    }
  },

  /**
   * Fetches unique course options for filtering
   */
  async getUniqueCourses(req, res) {
    try {
      const records = await SportsLoadedAttendance.findAll({
        attributes: [
          [sequelize.fn('DISTINCT', sequelize.col('sports_course')), 'sports_course'],
        ],
        where: { is_active: true },
        raw: true,
      });

      const courses = records.map(r => r.sports_course).filter(Boolean);
      return res.json({ success: true, courses });
    } catch (error) {
      console.error('[LoadSportsAttendance] Get courses error:', error);
      return res.status(500).json({ success: false, message: error.message });
    }
  },
};

module.exports = loadSportsAttendanceController;
