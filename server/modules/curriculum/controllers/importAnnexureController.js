// server/controllers/importAnnexureController.js
const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const sequelize = require('../../../config/connection');
const { Op, QueryTypes } = require('sequelize');
const Annexure = require('../../../models/Annexure');
const { Op: SequelizeOp } = require('sequelize');

// Cache models (dependent on Annexure data)
const MandatoryCoursesCache = require('../../../models/MandatoryCoursesCache');
const FoundationCoursesCache = require('../../../models/FoundationCoursesCache');
const PgCoreCourseMandatoryCache = require('../../../models/PgMscAudit/PgCoreCourseMandatoryCache');
const PgExperientialCoursesCache = require('../../../models/PgExperientialCoursesCache');
const PrerequisitesCoursesCache = require('../../../models/PrerequisitesCoursesCache');
const PgLiberalEducationCache = require('../../../models/PgMscAudit/PgLiberalEducationCache');
const PgCapstoneCourseCache = require('../../../models/PgMscAudit/PgCapstoneCourseCache');
const PgSpecializationCache = require('../../../models/PgMscAudit/PgSpecializationCache');
const PgExperientialLearningCache = require('../../../models/PgMscAudit/PgExperientialLearningCache');
const PgElectiveCourseCache = require('../../../models/PgMscAudit/PgElectiveCourseCache');
const PgValueAddedCache = require('../../../models/PgMscAudit/PgValueAddedCache');
const PgGraduationProjectCache = require('../../../models/PgMscAudit/PgGraduationProjectCache');

// Cron update functions (to repopulate caches after import)
const { updateMandatoryCoursesCache } = require('../../../cron/updateMandatoryCoursesCache');
const { updateFoundationCoursesCache } = require('../../../cron/updateFoundationCoursesCache');
const { updatePgCoreCourses } = require('../../../cron/updatePgCoreCourses');
const { updatePgExperientialCoursesCache } = require('../../../cron/updatePgExperientialCoursesCache');
const { updatePrerequisitesCoursesCache } = require('../../../cron/updatePrerequisitesCoursesCache');
const { updatePgLiberalEducationCourse } = require('../../../cron/updatePgLiberalEducationCourse');
const { updatePgCapstoneCourse } = require('../../../cron/updatePgCapstoneCourse');
const { updatePgSpecializationCourse } = require('../../../cron/updatePgSpecializationCourse');
const { updatePgExperientialLearningCourse } = require('../../../cron/updatePgExperientialLearningCourse');
const { updatePgElectiveCourse } = require('../../../cron/updatePgElectiveCourse');
const { updatePgValueAddedCourse } = require('../../../cron/updatePgValueAddedCourse');
const { updatePgGraduationProjectCourse } = require('../../../cron/updatePgGraduationProjectCourse');

async function findUserRowWithRefreshToken() {
  const sql = `SELECT refresh_token FROM app.users WHERE email = :email AND refresh_token IS NOT NULL ORDER BY id DESC LIMIT 1`;
  const replacements = { email: "sandeep.yadav@flame.edu.in" };
  try {
    const rows = await sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
    if (rows.length === 0) {
      console.error('No user found with refresh_token for email:', replacements.email);
      return null;
    }
    return rows[0];
  } catch (error) {
    console.error('Error querying for refresh_token:', error);
    return null;
  }
}

async function importAnnexureData() {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return { success: false, message: "Missing GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET in env" };
  }
  const userRow = await findUserRowWithRefreshToken();
  if (!userRow) {
    return { success: false, message: "No user row with refresh_token found in DB" };
  }
  const refreshTok = userRow.refresh_token;
  if (!refreshTok) {
    return { success: false, message: "Found user row but refresh_token is NULL" };
  }
  const oAuth2Client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
  oAuth2Client.setCredentials({ refresh_token: refreshTok });
  try {
    await oAuth2Client.getAccessToken();
  } catch (e) {
    return { success: false, message: `Failed to refresh credentials: ${e.message}` };
  }
  const sheets = google.sheets({ version: 'v4', auth: oAuth2Client });
  let values;
  try {
    const result = await sheets.spreadsheets.values.get({
      spreadsheetId: '1xEXmdzQXYjnxtqgs8hmmcw6o_RNZWdaKkh3w8FUSINI',
      range: "Annexure!A:Z",
    });
    values = result.data.values;
  } catch (e) {
    return { success: false, message: `Failed to fetch sheet data: ${e.message}` };
  }
  if (!values || values.length === 0) {
    return { success: false, message: "No data found in the sheet" };
  }
  const headers = values[0].map(h => h.trim());
  const headerMap = {};
  headers.forEach((h, i) => headerMap[h] = i);
  const columnMapping = {
    academic_year: "Academic Year",
    batch: "Batch",
    semester: "SemTerm",
    course_code: "Course Code",
    course_title: "Course Description",
    credits: "Credits",
    year: "Year",
    attribute: "Attribute",
    category: "Category",
    short_name: "ShortName",
    department: "Department",
    area: "Area",
    capacity: "Capacity",
    course_type: "Course Type",
    sessions: "Sessions"
  };
  const missingColumns = Object.values(columnMapping).filter(c => headerMap[c] === undefined);
  if (missingColumns.length > 0) {
    return { success: false, message: `The following required columns are missing: ${missingColumns.join(', ')}.` };
  }
  const dataRows = values.slice(1);
  if (dataRows.length === 0) {
    return { success: false, message: "No records found in the sheet to import" };
  }
  let upsertDataList = [];
  try {
    // Prepare data outside transaction
    dataRows.forEach((row, idx) => {
      // Skip completely empty rows
      if (!row || row.length === 0 || !row.some(cell => cell && typeof cell === 'string' && cell.trim())) return;
      const rowDict = {};
      Object.keys(columnMapping).forEach(key => {
        const sheetColName = columnMapping[key];
        const colIdx = headerMap[sheetColName];
        const val = row[colIdx];
        // Handle undefined/null as empty string
        if (val === undefined || val === null) {
          rowDict[key] = '';
        } else {
          const trimmed = val.toString().trim();
          rowDict[key] = trimmed; // Set '' for empty/trimmed-empty; avoids nulls for NOT NULL fields
        }
      });
      // Generate Code: acp00000001
      const codeNum = idx + 1;
      const code = `acp${codeNum.toString().padStart(8, '0')}`;
      // Ultra-robust safeInt: Force to number, default 0, log raw if suspicious
      const safeInt = (val, fieldName, rowIdx, code) => {
        let rawVal = val;
        if (val === undefined || val === null) rawVal = '';
        else rawVal = val.toString ? val.toString().trim() : String(val).trim();
        if (rawVal === '' || !rawVal) {
          if (idx < 5 || idx > dataRows.length - 6) console.log(`[ImportAnnexure] Defaulting ${fieldName} to 0 for row ${rowIdx + 1} (code: ${code}, raw: "${val}")`);
          return 0;
        }
        
        // Silently default spreadsheet errors like #N/A to 0
        if (rawVal.toUpperCase().startsWith('#N/A') || rawVal.toUpperCase().startsWith('#VALUE')) {
            return 0;
        }

        const parsed = parseInt(rawVal, 10);
        if (isNaN(parsed)) {
          console.warn(`[ImportAnnexure] Non-numeric ${fieldName} "${rawVal}" defaulted to 0 for row ${rowIdx + 1} (code: ${code})`);
          return 0;
        }
        return parsed;
      };
      const capacityRaw = rowDict.capacity;
      const sessionsRaw = rowDict.sessions;
      const rowData = {
        code,
        academic_year: rowDict.academic_year,
        batch: rowDict.batch,
        semester: rowDict.semester,
        course_code: rowDict.course_code,
        course_title: rowDict.course_title,
        credits: rowDict.credits,
        capacity: safeInt(capacityRaw, 'capacity', idx, code),
        year: rowDict.year,
        attribute: rowDict.attribute,
        category: rowDict.category,
        short_name: rowDict.short_name,
        department: rowDict.department,
        area: rowDict.area,
        course_type: rowDict.course_type,
        sessions: safeInt(sessionsRaw, 'sessions', idx, code),
      };
      // Force to number (belt-and-suspenders)
      rowData.capacity = Number(rowData.capacity) || 0;
      rowData.sessions = Number(rowData.sessions) || 0;
      // Pre-validate: Double-check
      if (typeof rowData.capacity !== 'number' || isNaN(rowData.capacity)) {
        console.error(`[ImportAnnexure] Skipping row ${idx + 1} (code: ${code}): Invalid capacity after safeInt (${rowData.capacity}, raw: "${capacityRaw}")`);
        return;
      }
      if (rowData.sessions !== undefined && (typeof rowData.sessions !== 'number' || isNaN(rowData.sessions))) {
        console.error(`[ImportAnnexure] Skipping row ${idx + 1} (code: ${code}): Invalid sessions after safeInt (${rowData.sessions}, raw: "${sessionsRaw}")`);
        return;
      }
      if (idx < 5 || idx === dataRows.length - 1) console.log(`[ImportAnnexure] Row ${idx + 1} prepared:`, JSON.stringify(rowData));
      upsertDataList.push(rowData);
    });
    console.log(`[ImportAnnexure] Prepared ${upsertDataList.length} rows for insert (skipped ${dataRows.length - upsertDataList.length} bad prep rows).`);

    // Run transaction with individual inserts for isolation/debugging
    const transactionResult = await sequelize.transaction(async (t) => {
      // Temporarily disable trigger to isolate if it's the cause (re-enable after)
      await sequelize.query('ALTER TABLE app.annexure DISABLE TRIGGER trg_annexure_document;', { transaction: t });
      
      // Clear existing Annexure records
      await Annexure.destroy({ where: {}, transaction: t });

      // Truncate all dependent cache tables so they don't hold stale data
      console.log('[ImportAnnexure] Truncating dependent cache tables...');
      await MandatoryCoursesCache.destroy({ where: {}, transaction: t });
      await FoundationCoursesCache.destroy({ where: {}, transaction: t });
      await PgCoreCourseMandatoryCache.destroy({ where: {}, transaction: t });
      await PgExperientialCoursesCache.destroy({ where: {}, transaction: t });
      await PrerequisitesCoursesCache.destroy({ where: {}, transaction: t });
      await PgLiberalEducationCache.destroy({ where: {}, transaction: t });
      await PgCapstoneCourseCache.destroy({ where: {}, transaction: t });
      await PgSpecializationCache.destroy({ where: {}, transaction: t });
      await PgExperientialLearningCache.destroy({ where: {}, transaction: t });
      await PgElectiveCourseCache.destroy({ where: {}, transaction: t });
      await PgValueAddedCache.destroy({ where: {}, transaction: t });
      await PgGraduationProjectCache.destroy({ where: {}, transaction: t });
      console.log('[ImportAnnexure] All dependent cache tables truncated.');

      let successCount = 0;
      let errorCount = 0;
      const errors = [];
      const MAX_ERRORS = Math.floor(upsertDataList.length * 0.1); // Rollback if >10% fail

      for (const rowData of upsertDataList) {
        try {
          await Annexure.create(rowData, { transaction: t });
          successCount++;
        } catch (rowError) {
          errorCount++;
          const errMsg = `Row code "${rowData.code}": ${rowError.message}`;
          console.error(`[ImportAnnexure] ${errMsg}. Row data:`, JSON.stringify({ ...rowData, course_title: rowData.course_title?.substring(0, 50) + '...' })); // Truncate long title for log
          errors.push(errMsg);
          if (errorCount > MAX_ERRORS) {
            throw new Error(`Too many errors (${errorCount}/${upsertDataList.length}); rolling back. First error: ${rowError.message}`);
          }
        }
      }

      // Re-enable trigger
      await sequelize.query('ALTER TABLE app.annexure ENABLE TRIGGER trg_annexure_document;', { transaction: t });

      // Temporarily skip dummy UPDATE to avoid potential issues; run manual tsvector update if needed post-import
      // if (successCount > 0) {
      //   await sequelize.query('UPDATE app.annexure SET updated_at = updated_at;', { transaction: t });
      // }

      const total = successCount + errorCount;
      if (errorCount > 0) {
        console.warn(`[ImportAnnexure] Import partial: ${successCount}/${total} succeeded; ${errorCount} skipped/errors logged.`);
        return { success: false, message: `Partial import: ${successCount}/${total} records added. Errors: ${errors.slice(0, 5).join('; ')}${errors.length > 5 ? '; ...' : ''}` };
      }
      return { success: true, message: `Successfully imported ${successCount} records.` };
    });
    // After successful import, asynchronously re-run all cron update functions
    // to repopulate caches from the fresh Annexure data
    if (transactionResult.success) {
      console.log('[ImportAnnexure] Import succeeded. Triggering background cache rebuilds...');
      Promise.all([
        updateMandatoryCoursesCache(),
        updateFoundationCoursesCache(),
        updatePgCoreCourses(),
        updatePgExperientialCoursesCache(),
        updatePrerequisitesCoursesCache(),
        updatePgLiberalEducationCourse(),
        updatePgCapstoneCourse(),
        updatePgSpecializationCourse(),
        updatePgExperientialLearningCourse(),
        updatePgElectiveCourse(),
        updatePgValueAddedCourse(),
        updatePgGraduationProjectCourse()
      ]).then(() => {
        console.log('[ImportAnnexure] All cache rebuilds completed successfully.');
      }).catch((err) => {
        console.error('[ImportAnnexure] Error during background cache rebuilds:', err.message);
      });
    }

    return transactionResult;
  } catch (e) {
    console.error('[ImportAnnexure] Transaction failed:', e.message, e.stack);
    return { success: false, message: `Failed to sync data into DB: ${e.message}` };
  }
}

module.exports = { importAnnexureData };