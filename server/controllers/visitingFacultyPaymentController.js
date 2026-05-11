// server/controllers/visitingFacultyPaymentController.js
const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const sequelize = require('../config/connection');
const { Op, QueryTypes } = require('sequelize');
const VisitingFacultyPayment = require('../models/VisitingFacultyPayment');
const User = require('../models/User');

// ── Helper: resolve faculty full name from JWT user id ───────────────────────
async function resolveFacultyName(userId) {
  const user = await User.findByPk(userId);
  if (!user) return { error: 'User not found', status: 404 };
  if (!user.username) return { error: 'No name/username linked to your account', status: 404 };
  return { name: user.username };
}

// ── Helper: find OAuth refresh token ─────────────────────────────────────────
async function findUserRowWithRefreshToken() {
  const sql = `SELECT refresh_token FROM app.users WHERE email = :email AND refresh_token IS NOT NULL ORDER BY id DESC LIMIT 1`;
  const replacements = { email: 'sandeep.yadav@flame.edu.in' };
  try {
    const rows = await sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
    if (rows.length === 0) {
      console.error('[VFPayment] No user found with refresh_token for email:', replacements.email);
      return null;
    }
    return rows[0];
  } catch (error) {
    console.error('[VFPayment] Error querying for refresh_token:', error);
    return null;
  }
}

// ── Full column SELECT list (quoted DB names → JS alias) ─────────────────────
const SELECT_COLS = `
  "S.N."                                                  AS sn,
  "Payment Date"                                          AS payment_date,
  "Faculty Name"                                          AS faculty_name,
  "Name as per Bank record"                               AS name_as_per_bank,
  "Semester"                                              AS semester,
  "Course Code"                                           AS course_code,
  "Section"                                               AS section,
  "Course Offering ID"                                    AS course_offering_id,
  "Course Title"                                          AS course_title,
  "Undergraduate/Postgraduate"                            AS ug_pg,
  "Area"                                                  AS area,
  "Duration"                                              AS duration,
  "Course Level"                                          AS course_level,
  "Credits"                                               AS credits,
  "Sessions"                                              AS sessions,
  "Min Sessions"                                          AS min_sessions,
  "Honorarium Per Session"                                AS honorarium_per_session,
  "Number of Actual Sessions Conducted"                   AS actual_sessions_conducted,
  "No of Actual Sessions Conducted for partial Payment"   AS partial_payment_sessions,
  "Honorarium"                                            AS honorarium,
  "GST Applicable"                                        AS gst_applicable,
  "GST 18%"                                               AS gst_18,
  "Total Honorarium"                                      AS total_honorarium,
  "Actual Convenience"                                    AS actual_convenience,
  "Convenience"                                           AS convenience,
  "Total Amount to be Paid"                               AS total_amount_to_be_paid,
  "TDS 10%"                                               AS tds_10,
  "Amount Credited to Bank"                               AS amount_credited_to_bank,
  "Number of sessions for Final Payment"                  AS final_payment_sessions,
  "Honorarium(F)"                                         AS honorarium_f,
  "GST 18%(F)"                                            AS gst_18_f,
  "Total Honorarium(F)"                                   AS total_honorarium_f,
  "Convenience(F)"                                        AS convenience_f,
  "Total Amount to be Paid(F)"                            AS total_amount_f,
  "Petrol Invoice"                                        AS petrol_invoice,
  "TDS 10%.1"                                             AS tds_10_1,
  "Total Amount credited to Bank"                         AS total_amount_credited,
  "As per Account Department"                             AS as_per_account,
  "Faculty Coming From"                                   AS faculty_coming_from,
  "Signing Authorities Name"                              AS signing_authority,
  "Designation"                                           AS designation,
  "School"                                                AS school,
  "Program Manager"                                       AS program_manager,
  "Type of Payment"                                       AS type_of_payment,
  "Remarks"                                               AS remarks
`.trim();

// Allowed sort columns (JS alias → quoted DB col)
const SORT_MAP = {
  sn:             '"S.N."',
  faculty_name:   '"Faculty Name"',
  semester:       '"Semester"',
  course_code:    '"Course Code"',
  course_title:   '"Course Title"',
  payment_date:   '"Payment Date"',
  school:         '"School"',
  type_of_payment:'"Type of Payment"',
};

// ── Helper: enrich rows with academic_year + reference_number ────────────────
// Tries both quoted-space and snake_case column name conventions since we
// don't control how the user created visting_faculty_course_details.
async function enrichWithCourseDetails(rows) {
  if (!rows || rows.length === 0) return rows;
  try {
    const ids = [...new Set(rows.map(r => r.course_offering_id).filter(Boolean))];
    if (ids.length === 0) return rows;

    // Try to fetch from the course details table
    const cdRows = await sequelize.query(
      `SELECT * FROM app.visting_faculty_course_details WHERE "Course Offering ID" = ANY(:ids) OR course_offering_id = ANY(:ids)`,
      { replacements: { ids }, type: QueryTypes.SELECT }
    );

    // Build lookup map — handle any case convention
    const cdMap = {};
    for (const cd of cdRows) {
      const idKey = Object.keys(cd).find(k => k.toLowerCase().replace(/_/g, ' ') === 'course offering id');
      const ayKey = Object.keys(cd).find(k => k.toLowerCase().replace(/_/g, ' ') === 'academic year');
      const rnKey = Object.keys(cd).find(k => k.toLowerCase().replace(/_/g, ' ') === 'reference number');
      
      const key = idKey ? cd[idKey] : '';
      if (key) {
        cdMap[key] = {
          academic_year: ayKey ? cd[ayKey] : null,
          reference_number: rnKey ? cd[rnKey] : null,
        };
      }
    }

    return rows.map(r => ({
      ...r,
      academic_year:    cdMap[r.course_offering_id]?.academic_year    || null,
      reference_number: cdMap[r.course_offering_id]?.reference_number || null,
    }));
  } catch (err) {
    console.warn('[VFPayment] Could not enrich with course details:', err.message);
    return rows; // graceful degradation — rows won't have academic_year/reference_number
  }
}


// ── GET /api/visiting-faculty-payment  (paginated list) ──────────────────────
async function getPayments(req, res) {
  try {
    const page   = Math.max(1, parseInt(req.query.page)  || 1);
    const limit  = Math.min(500, parseInt(req.query.limit) || 100);
    const offset = (page - 1) * limit;
    const search = (req.query.search || '').trim();

    const conditions = [];
    const replacements = { limit, offset };

    if (search) {
      conditions.push(`(
        "Faculty Name"    ILIKE :search OR
        "Course Code"     ILIKE :search OR
        "Course Title"    ILIKE :search OR
        "Semester"        ILIKE :search OR
        "Section"         ILIKE :search OR
        "School"          ILIKE :search OR
        "Type of Payment" ILIKE :search
      )`);
      replacements.search = `%${search}%`;
    }

    const FILTER_COL_MAP = {
      faculty_name:        '"Faculty Name"',
      semester:            '"Semester"',
      course_code:         '"Course Code"',
      section:             '"Section"',
      ug_pg:               '"Undergraduate/Postgraduate"',
      area:                '"Area"',
      course_level:        '"Course Level"',
      school:              '"School"',
      type_of_payment:     '"Type of Payment"',
      program_manager:     '"Program Manager"',
      designation:         '"Designation"',
      faculty_coming_from: '"Faculty Coming From"',
      gst_applicable:      '"GST Applicable"',
    };
    for (const [jsKey, dbCol] of Object.entries(FILTER_COL_MAP)) {
      if (req.query[jsKey]) {
        const vals = req.query[jsKey].split(',');
        const paramKeys = vals.map((_, i) => `:filter_${jsKey}_${i}`);
        vals.forEach((v, i) => { replacements[`filter_${jsKey}_${i}`] = v === '' ? null : v; });
        conditions.push(`${dbCol} IN (${paramKeys.join(', ')})`);
      }
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const sortField = req.query.sortField || 'sn';
    const sortDir   = req.query.sortDir === 'desc' ? 'DESC' : 'ASC';
    const orderCol  = SORT_MAP[sortField] || '"S.N."';
    const orderClause = `ORDER BY ${orderCol} ${sortDir}`;

    const dataSql  = `SELECT ${SELECT_COLS} FROM app.visiting_faculty_payment ${whereClause} ${orderClause} LIMIT :limit OFFSET :offset`;
    const countSql = `SELECT COUNT(*) AS total FROM app.visiting_faculty_payment ${whereClause}`;

    let [rows, countRows] = await Promise.all([
      sequelize.query(dataSql,  { replacements, type: QueryTypes.SELECT }),
      sequelize.query(countSql, { replacements, type: QueryTypes.SELECT }),
    ]);

    rows = await enrichWithCourseDetails(rows);
    const total = parseInt(countRows[0]?.total || 0);

    return res.json({
      data:  rows,
      total,
      page,
      pages: Math.ceil(total / limit) || 1,
    });
  } catch (err) {
    console.error('[VFPayment] getPayments error:', err);
    return res.status(500).json({ message: 'Server error', error: err.message });
  }
}

// ── Mapping from JS attribute name → actual quoted DB column name ─────────────
const FIELD_MAP = {
  faculty_name:        '"Faculty Name"',
  semester:            '"Semester"',
  course_code:         '"Course Code"',
  section:             '"Section"',
  ug_pg:               '"Undergraduate/Postgraduate"',
  area:                '"Area"',
  course_level:        '"Course Level"',
  school:              '"School"',
  type_of_payment:     '"Type of Payment"',
  program_manager:     '"Program Manager"',
  designation:         '"Designation"',
  faculty_coming_from: '"Faculty Coming From"',
  gst_applicable:      '"GST Applicable"',
};

// ── GET /api/visiting-faculty-payment/unique  (distinct values for filters) ──
async function getUniqueValues(req, res) {
  try {
    const { column, search } = req.query;
    if (!FIELD_MAP[column]) {
      return res.status(400).json({ message: 'Invalid column' });
    }

    const dbCol = FIELD_MAP[column];
    let sql = `SELECT DISTINCT ${dbCol} AS val FROM app.visiting_faculty_payment WHERE ${dbCol} IS NOT NULL`;
    const replacements = {};

    if (search) {
      sql += ` AND ${dbCol} ILIKE :search`;
      replacements.search = `%${search}%`;
    }
    sql += ` ORDER BY ${dbCol} ASC`;

    const rows = await sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
    return res.json(rows.map(r => r.val));
  } catch (err) {
    console.error('[VFPayment] getUniqueValues error:', err);
    return res.status(500).json({ message: 'Server error', error: err.message });
  }
}

// ── GET /api/visiting-faculty-payment/total-credited  (dashboard stat) ───────
async function getTotalCreditedToBank(req, res) {
  try {
    const sql = `
      SELECT
        SUM(CASE WHEN "Amount Credited to Bank" ~ '^[0-9.]+$' THEN "Amount Credited to Bank"::numeric ELSE 0 END) +
        SUM(CASE WHEN "Total Amount credited to Bank" ~ '^[0-9.]+$' THEN "Total Amount credited to Bank"::numeric ELSE 0 END)
        AS total_credited
      FROM app.visiting_faculty_payment
    `;
    const rows = await sequelize.query(sql, { type: QueryTypes.SELECT });
    return res.json({ total_credited: parseFloat(rows[0]?.total_credited || 0) });
  } catch (err) {
    console.error('[VFPayment] getTotalCreditedToBank error:', err);
    return res.status(500).json({ message: 'Server error', error: err.message });
  }
}

// ── POST /api/visiting-faculty-payment/import  (sync from Google Sheet) ──────
async function importFromSheet(req, res) {
  try {
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
      return res.status(500).json({ success: false, message: 'Missing GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET in env' });
    }
    const userRow = await findUserRowWithRefreshToken();
    if (!userRow || !userRow.refresh_token) {
      return res.status(500).json({ success: false, message: 'No refresh_token found in DB' });
    }

    const oAuth2Client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
    oAuth2Client.setCredentials({ refresh_token: userRow.refresh_token });
    try {
      await oAuth2Client.getAccessToken();
    } catch (e) {
      return res.status(500).json({ success: false, message: `Failed to refresh credentials: ${e.message}` });
    }

    const sheets = google.sheets({ version: 'v4', auth: oAuth2Client });
    const SPREADSHEET_ID = '1xEXmdzQXYjnxtqgs8hmmcw6o_RNZWdaKkh3w8FUSINI';

    // ── Fetch Visiting Faculty Payment sheet ──────────────────────────────────
    let paymentValues;
    try {
      const result = await sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID,
        range: 'Visiting Faculty Payment!A:AV',
      });
      paymentValues = result.data.values;
    } catch (e) {
      return res.status(500).json({ success: false, message: `Failed to fetch payment sheet data: ${e.message}` });
    }

    if (!paymentValues || paymentValues.length === 0) {
      return res.status(400).json({ success: false, message: 'No data found in the payment sheet' });
    }

    // ── Fetch VF Course Details sheet ─────────────────────────────────────────
    let courseDetailsValues;
    try {
      const result = await sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID,
        range: 'VF Course Details!A:Z',
      });
      courseDetailsValues = result.data.values;
    } catch (e) {
      console.warn('[VFPayment] Could not fetch VF Course Details sheet:', e.message);
      courseDetailsValues = null;
    }

    // ── Build payment records ─────────────────────────────────────────────────
    // Robust header detection: look for the row that contains "Faculty Name"
    let headerRowIndex = 0;
    for (let i = 0; i < Math.min(paymentValues.length, 5); i++) {
      if (paymentValues[i].some(cell => cell && cell.toString().toLowerCase().includes('faculty name'))) {
        headerRowIndex = i;
        break;
      }
    }

    const rawHeaders = paymentValues[headerRowIndex].map(h => (h || '').toString().trim());
    const normalizedHeaders = rawHeaders.map(h => h.toLowerCase().replace(/[^a-z0-9]/g, ''));

    const getCol = (searchNames, useLast = false) => {
      if (!Array.isArray(searchNames)) searchNames = [searchNames];
      const searchNormalized = searchNames.map(s => s.toLowerCase().replace(/[^a-z0-9]/g, ''));
      
      let bestIdx = -1;
      for (const name of searchNormalized) {
        const idx = useLast ? normalizedHeaders.lastIndexOf(name) : normalizedHeaders.indexOf(name);
        if (idx !== -1) {
          bestIdx = idx;
          break;
        }
      }
      return bestIdx === -1 ? null : bestIdx;
    };

    const COL = {
      sn: getCol(['S.N.', 'SN']),
      payment_date: getCol('Payment Date'),
      faculty_name: getCol('Faculty Name'),
      name_as_per_bank: getCol('Name as per Bank record'),
      semester: getCol('Semester'),
      course_code: getCol('Course Code'),
      section: getCol('Section'),
      course_offering_id: getCol('Course Offering ID'),
      course_title: getCol('Course Title'),
      ug_pg: getCol(['Undergraduate/Postgraduate', 'UG/PG']),
      area: getCol('Area'),
      duration: getCol('Duration'),
      course_level: getCol('Course Level'),
      credits: getCol('Credits'),
      sessions: getCol(['Sessions', 'Sessions Planned']),
      min_sessions: getCol('Min Sessions'),
      honorarium_per_session: getCol('Honorarium Per Session'),
      actual_sessions_conducted: getCol('Number of Actual Sessions Conducted'),
      partial_payment_sessions: getCol('No of Actual Sessions Conducted for partial Payment'),
      honorarium: getCol('Honorarium'),
      gst_applicable: getCol('GST Applicable'),
      gst_18: getCol('GST 18%'),
      total_honorarium: getCol('Total Honorarium'),
      actual_convenience: getCol('Actual Convenience'),
      convenience: getCol('Convenience'),
      total_amount_to_be_paid: getCol('Total Amount to be Paid'),
      tds_10: getCol('TDS 10%'), // first occurrence
      amount_credited_to_bank: getCol('Amount Credited to Bank'),
      final_payment_sessions: getCol('Number of sessions for Final Payment'),
      honorarium_f: getCol('Honorarium(F)'),
      gst_18_f: getCol('GST 18%(F)'),
      total_honorarium_f: getCol('Total Honorarium(F)'),
      convenience_f: getCol('Convenience(F)'),
      total_amount_f: getCol('Total Amount to be Paid(F)'),
      petrol_invoice: getCol('Petrol Invoice', true), // last occurrence
      tds_10_1: getCol(['TDS 10%', 'TDS 10%.1'], true), // last occurrence
      total_amount_credited: getCol(['Total Amount credited to Bank', 'Total Credited']),
      as_per_account: getCol('As per Account Department'),
      faculty_coming_from: getCol('Faculty Coming From'),
      signing_authority: getCol(['Signing Authorities Name', 'Signing Authority']),
      designation: getCol('Designation'),
      school: getCol('School'),
      program_manager: getCol('Program Manager'),
      type_of_payment: getCol('Type of Payment'),
      remarks: getCol('Remarks'),
    };

    const get = (row, idx) => {
      if (idx === null || idx === undefined || idx < 0) return null;
      const val = row[idx];
      if (val === undefined || val === null) return null;
      return val.toString().trim();
    };

    const dataRows = paymentValues.slice(headerRowIndex + 1);
    if (dataRows.length === 0) {
      return res.status(400).json({ success: false, message: 'No records found in the payment sheet after header' });
    }

    const records = [];
    for (const row of dataRows) {
      if (!row || row.length === 0 || !row.some(c => c && c.toString().trim())) continue;
      records.push({
        sn: parseInt(get(row, COL.sn)) || null,
        payment_date: get(row, COL.payment_date),
        faculty_name: get(row, COL.faculty_name),
        name_as_per_bank: get(row, COL.name_as_per_bank),
        semester: get(row, COL.semester),
        course_code: get(row, COL.course_code),
        section: get(row, COL.section),
        course_offering_id: get(row, COL.course_offering_id),
        course_title: get(row, COL.course_title),
        ug_pg: get(row, COL.ug_pg),
        area: get(row, COL.area),
        duration: get(row, COL.duration),
        course_level: get(row, COL.course_level),
        credits: get(row, COL.credits),
        sessions: get(row, COL.sessions),
        min_sessions: get(row, COL.min_sessions),
        honorarium_per_session: get(row, COL.honorarium_per_session),
        actual_sessions_conducted: get(row, COL.actual_sessions_conducted),
        partial_payment_sessions: get(row, COL.partial_payment_sessions),
        honorarium: get(row, COL.honorarium),
        gst_applicable: get(row, COL.gst_applicable),
        gst_18: get(row, COL.gst_18),
        total_honorarium: get(row, COL.total_honorarium),
        actual_convenience: get(row, COL.actual_convenience),
        convenience: get(row, COL.convenience),
        total_amount_to_be_paid: get(row, COL.total_amount_to_be_paid),
        tds_10: get(row, COL.tds_10),
        amount_credited_to_bank: get(row, COL.amount_credited_to_bank),
        final_payment_sessions: get(row, COL.final_payment_sessions),
        honorarium_f: get(row, COL.honorarium_f),
        gst_18_f: get(row, COL.gst_18_f),
        total_honorarium_f: get(row, COL.total_honorarium_f),
        convenience_f: get(row, COL.convenience_f),
        total_amount_f: get(row, COL.total_amount_f),
        petrol_invoice: get(row, COL.petrol_invoice),
        tds_10_1: get(row, COL.tds_10_1),
        total_amount_credited: get(row, COL.total_amount_credited),
        as_per_account: get(row, COL.as_per_account),
        faculty_coming_from: get(row, COL.faculty_coming_from),
        signing_authority: get(row, COL.signing_authority),
        designation: get(row, COL.designation),
        school: get(row, COL.school),
        program_manager: get(row, COL.program_manager),
        type_of_payment: get(row, COL.type_of_payment),
        remarks: get(row, COL.remarks),
      });
    }

    // ── Build VF Course Details records ───────────────────────────────────────
    let courseDetailRecords = [];
    if (courseDetailsValues && courseDetailsValues.length > 0) {
      // Robust header detection for course details
      let cdHeaderIdx = 0;
      for (let i = 0; i < Math.min(courseDetailsValues.length, 5); i++) {
        if (courseDetailsValues[i].some(cell => cell && cell.toString().toLowerCase().includes('faculty name'))) {
          cdHeaderIdx = i;
          break;
        }
      }

      const rawCdHeaders = courseDetailsValues[cdHeaderIdx].map(h => (h || '').toString().trim());
      const normalizedCdHeaders = rawCdHeaders.map(h => h.toLowerCase().replace(/[^a-z0-9]/g, ''));

      const getCdCol = (colName) => {
        const normalized = colName.toLowerCase().replace(/[^a-z0-9]/g, '');
        const idx = normalizedCdHeaders.indexOf(normalized);
        return idx;
      };

      const COL_CD = {
        coid: getCdCol('Course Offering ID'),
        fname: getCdCol('Faculty Name'),
        ayear: getCdCol('Academic Year'),
        rnum: getCdCol('Reference Number'),
        sem: getCdCol('Semester'),
        ccode: getCdCol('Course Code'),
        ctitle: getCdCol('Course Title'),
        sec: getCdCol('Section'),
      };

      for (const row of courseDetailsValues.slice(cdHeaderIdx + 1)) {
        if (!row || row.length === 0 || !row.some(c => c && c.toString().trim())) continue;
        const courseOfferingId = get(row, COL_CD.coid);
        if (!courseOfferingId) continue;
        courseDetailRecords.push({
          course_offering_id: courseOfferingId,
          faculty_name:       get(row, COL_CD.fname),
          academic_year:      get(row, COL_CD.ayear),
          reference_number:   get(row, COL_CD.rnum),
          semester:           get(row, COL_CD.sem),
          course_code:        get(row, COL_CD.ccode),
          course_title:       get(row, COL_CD.ctitle),
          section:            get(row, COL_CD.sec),
        });
      }
    }

    console.log(`[VFPayment] Prepared ${records.length} payment rows and ${courseDetailRecords.length} course detail rows for import.`);

    await sequelize.transaction(async (t) => {
      await sequelize.query('TRUNCATE TABLE app.visiting_faculty_payment;', { transaction: t });
      await VisitingFacultyPayment.bulkCreate(records, { transaction: t });

      if (courseDetailRecords.length > 0) {
        await sequelize.query('TRUNCATE TABLE app.visting_faculty_course_details;', { transaction: t });
        // Build upsert-style bulk insert
        const cols = [
          '"Course Offering ID"', '"Faculty Name"', '"Academic Year"',
          '"Reference Number"', '"Semester"', '"Course Code"', '"Course Title"', '"Section"'
        ].join(', ');
        const valuePlaceholders = courseDetailRecords.map((_, i) =>
          `(:coid_${i}, :fn_${i}, :ay_${i}, :rn_${i}, :sem_${i}, :cc_${i}, :ct_${i}, :sec_${i})`
        ).join(', ');
        const cdReplacements = {};
        courseDetailRecords.forEach((r, i) => {
          cdReplacements[`coid_${i}`] = r.course_offering_id || null;
          cdReplacements[`fn_${i}`]   = r.faculty_name || null;
          cdReplacements[`ay_${i}`]   = r.academic_year || null;
          cdReplacements[`rn_${i}`]   = r.reference_number || null;
          cdReplacements[`sem_${i}`]  = r.semester || null;
          cdReplacements[`cc_${i}`]   = r.course_code || null;
          cdReplacements[`ct_${i}`]   = r.course_title || null;
          cdReplacements[`sec_${i}`]  = r.section || null;
        });
        await sequelize.query(
          `INSERT INTO app.visting_faculty_course_details (${cols}) VALUES ${valuePlaceholders}`,
          { replacements: cdReplacements, transaction: t }
        );
      }
    });

    console.log(`[VFPayment] Successfully imported ${records.length} payment records and ${courseDetailRecords.length} course detail records.`);
    return res.json({
      success: true,
      message: `Successfully imported ${records.length} payment records and ${courseDetailRecords.length} course detail records.`
    });
  } catch (err) {
    console.error('[VFPayment] importFromSheet error:', err);
    return res.status(500).json({ success: false, message: `Import failed: ${err.message}` });
  }
}

// ── GET /api/visiting-faculty-payment/me  (paginated list for logged-in faculty)
async function getPaymentsForSelf(req, res) {
  try {
    const resolved = await resolveFacultyName(req.user.userId);
    if (resolved.error) return res.status(resolved.status).json({ message: resolved.error });
    const facultyName = resolved.name;

    const page   = Math.max(1, parseInt(req.query.page)  || 1);
    const limit  = Math.min(500, parseInt(req.query.limit) || 100);
    const offset = (page - 1) * limit;

    const conditions = [`"Faculty Name" ILIKE :facultyName`];
    const replacements = { limit, offset, facultyName: `%${facultyName}%` };

    const whereClause = `WHERE ${conditions.join(' AND ')}`;

    const sortField = req.query.sortField || 'payment_date';
    const sortDir   = req.query.sortDir === 'desc' ? 'DESC' : 'ASC';
    const orderCol  = SORT_MAP[sortField] || '"Payment Date"';
    const orderClause = `ORDER BY ${orderCol} ${sortDir}`;

    const dataSql  = `SELECT ${SELECT_COLS} FROM app.visiting_faculty_payment ${whereClause} ${orderClause} LIMIT :limit OFFSET :offset`;
    const countSql = `SELECT COUNT(*) AS total FROM app.visiting_faculty_payment ${whereClause}`;

    let [rows, countRows] = await Promise.all([
      sequelize.query(dataSql,  { replacements, type: QueryTypes.SELECT }),
      sequelize.query(countSql, { replacements, type: QueryTypes.SELECT }),
    ]);

    rows = await enrichWithCourseDetails(rows);
    const total = parseInt(countRows[0]?.total || 0);

    return res.json({
      data:  rows,
      total,
      page,
      pages: Math.ceil(total / limit) || 1,
      facultyName,
    });
  } catch (err) {
    console.error('[VFPayment] getPaymentsForSelf error:', err);
    return res.status(500).json({ message: 'Server error', error: err.message });
  }
}

module.exports = { getPayments, getUniqueValues, importFromSheet, getPaymentsForSelf, getTotalCreditedToBank };
