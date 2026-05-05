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

// ── GET /api/visiting-faculty-payment  (paginated list) ──────────────────────
async function getPayments(req, res) {
  try {
    const page   = Math.max(1, parseInt(req.query.page)  || 1);
    const limit  = Math.min(500, parseInt(req.query.limit) || 100);
    const offset = (page - 1) * limit;
    const search = (req.query.search || '').trim();

    // Build WHERE clauses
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

    // Column filters (comma-separated values from frontend)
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
        // Build IN clause with per-value parameters
        const paramKeys = vals.map((_, i) => `:filter_${jsKey}_${i}`);
        vals.forEach((v, i) => { replacements[`filter_${jsKey}_${i}`] = v === '' ? null : v; });
        conditions.push(`${dbCol} IN (${paramKeys.join(', ')})`);
      }
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    // Sort
    const sortField = req.query.sortField || 'sn';
    const sortDir   = req.query.sortDir === 'desc' ? 'DESC' : 'ASC';
    const orderCol  = SORT_MAP[sortField] || '"S.N."';
    const orderClause = `ORDER BY ${orderCol} ${sortDir}`;

    const dataSql  = `SELECT ${SELECT_COLS} FROM app.visiting_faculty_payment ${whereClause} ${orderClause} LIMIT :limit OFFSET :offset`;
    const countSql = `SELECT COUNT(*) AS total FROM app.visiting_faculty_payment ${whereClause}`;

    const [rows, countRows] = await Promise.all([
      sequelize.query(dataSql,  { replacements, type: QueryTypes.SELECT }),
      sequelize.query(countSql, { replacements, type: QueryTypes.SELECT }),
    ]);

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
// Required because DB columns have spaces/capitals and sequelize.col() does NOT
// translate via the model's `field` mapping — it uses the literal string given.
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

    const dbCol = FIELD_MAP[column]; // e.g. '"School"' or '"Program Manager"'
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
    let values;
    try {
      const result = await sheets.spreadsheets.values.get({
        spreadsheetId: '1xEXmdzQXYjnxtqgs8hmmcw6o_RNZWdaKkh3w8FUSINI',
        range: 'Visiting Faculty Payment!A:AV',
      });
      values = result.data.values;
    } catch (e) {
      return res.status(500).json({ success: false, message: `Failed to fetch sheet data: ${e.message}` });
    }

    if (!values || values.length === 0) {
      return res.status(400).json({ success: false, message: 'No data found in the sheet' });
    }

    // Use positional column mapping to handle duplicate headers (two "TDS 10%")
    // Expected column order (0-indexed):
    // 0:S.N. 1:Payment Date 2:Faculty Name 3:Name as per Bank record
    // 4:Semester 5:Course Code 6:Section 7:Course Offering ID 8:Course Title
    // 9:Undergraduate/Postgraduate 10:Area 11:Duration 12:Course Level
    // 13:Credits 14:Sessions 15:Min Sessions 16:Honorarium Per Session
    // 17:Number of Actual Sessions Conducted
    // 18:No of Actual Sessions Conducted for partial Payment
    // 19:Honorarium 20:GST Applicable 21:GST 18% 22:Total Honorarium
    // 23:Actual Convenience 24:Convenience 25:Total Amount to be Paid
    // 26:TDS 10% 27:Amount Credited to Bank
    // 28:Number of sessions for Final Payment
    // 29:Honorarium(F) 30:GST 18%(F) 31:Total Honorarium(F) 32:Convenience(F)
    // 33:Total Amount to be Paid(F) 34:Petrol Invoice
    // 35:TDS 10% (second -> TDS 10%.1) 36:Total Amount credited to Bank
    // 37:As per Account Department 38:Faculty Coming From
    // 39:Signing Authorities Name 40:Designation 41:School
    // 42:Program Manager 43:Type of Payment 44:Remarks 45:Email

    const COL = {
      sn: 0,
      payment_date: 1,
      faculty_name: 2,
      name_as_per_bank: 3,
      semester: 4,
      course_code: 5,
      section: 6,
      course_offering_id: 7,
      course_title: 8,
      ug_pg: 9,
      area: 10,
      duration: 11,
      course_level: 12,
      credits: 13,
      sessions: 14,
      min_sessions: 15,
      honorarium_per_session: 16,
      actual_sessions_conducted: 17,
      partial_payment_sessions: 18,
      honorarium: 19,
      gst_applicable: 20,
      gst_18: 21,
      total_honorarium: 22,
      actual_convenience: 23,
      convenience: 24,
      total_amount_to_be_paid: 25,
      tds_10: 26,
      amount_credited_to_bank: 27,
      final_payment_sessions: 28,
      honorarium_f: 29,
      gst_18_f: 30,
      total_honorarium_f: 31,
      convenience_f: 32,
      total_amount_f: 33,
      petrol_invoice: 34,
      tds_10_1: 35,
      total_amount_credited: 36,
      as_per_account: 37,
      faculty_coming_from: 38,
      signing_authority: 39,
      designation: 40,
      school: 41,
      program_manager: 42,
      type_of_payment: 43,
      remarks: 44,
    };

    const get = (row, idx) => {
      const val = row[idx];
      if (val === undefined || val === null) return '';
      return val.toString().trim();
    };

    const dataRows = values.slice(1);
    if (dataRows.length === 0) {
      return res.status(400).json({ success: false, message: 'No records found in the sheet to import' });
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

    console.log(`[VFPayment] Prepared ${records.length} rows for import.`);

    await sequelize.transaction(async (t) => {
      // Use TRUNCATE instead of DELETE to avoid Postgres REPLICA IDENTITY errors on tables without PKs
      await sequelize.query('TRUNCATE TABLE app.visiting_faculty_payment;', { transaction: t });
      await VisitingFacultyPayment.bulkCreate(records, { transaction: t });
    });

    console.log(`[VFPayment] Successfully imported ${records.length} records.`);
    return res.json({ success: true, message: `Successfully imported ${records.length} records.` });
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
    
    // Sort
    const sortField = req.query.sortField || 'payment_date';
    const sortDir   = req.query.sortDir === 'desc' ? 'DESC' : 'ASC';
    const orderCol  = SORT_MAP[sortField] || '"Payment Date"';
    const orderClause = `ORDER BY ${orderCol} ${sortDir}`;

    const dataSql  = `SELECT ${SELECT_COLS} FROM app.visiting_faculty_payment ${whereClause} ${orderClause} LIMIT :limit OFFSET :offset`;
    const countSql = `SELECT COUNT(*) AS total FROM app.visiting_faculty_payment ${whereClause}`;

    const [rows, countRows] = await Promise.all([
      sequelize.query(dataSql,  { replacements, type: QueryTypes.SELECT }),
      sequelize.query(countSql, { replacements, type: QueryTypes.SELECT }),
    ]);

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

module.exports = { getPayments, getUniqueValues, importFromSheet, getPaymentsForSelf };
