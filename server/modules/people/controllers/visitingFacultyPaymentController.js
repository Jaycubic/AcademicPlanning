// server/controllers/visitingFacultyPaymentController.js
const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const sequelize = require('../../../config/connection');
const { Op, QueryTypes } = require('sequelize');
const VisitingFacultyPayment = require('../../../models/VisitingFacultyPayment');
const User = require('../../../models/User');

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

// ── Full column SELECT list ───────────────────────────────────────────────────
// NOTE: The payment CSV has two columns named "TDS 10%" (partial + final).
// PostgreSQL renames the second duplicate to "TDS 10%.1" on import.
// The payment CSV has one "Petrol Invoice" column (final payment only, col 35).
// academic_year and reference_number are joined from visting_faculty_course_details.
const SELECT_COLS = `
  p."S.N."                                                  AS sn,
  p."Payment Date"                                          AS payment_date,
  p."Faculty Name"                                          AS faculty_name,
  p."Name as per Bank record"                               AS name_as_per_bank,
  p."Semester"                                              AS semester,
  p."Course Code"                                           AS course_code,
  p."Section"                                               AS section,
  p."Course Offering ID"                                    AS course_offering_id,
  p."Course Title"                                          AS course_title,
  p."Undergraduate/Postgraduate"                            AS ug_pg,
  p."Area"                                                  AS area,
  p."Duration"                                              AS duration,
  p."Course Level"                                          AS course_level,
  p."Credits"                                               AS credits,
  p."Sessions"                                              AS sessions,
  p."Min Sessions"                                          AS min_sessions,
  p."Honorarium Per Session"                                AS honorarium_per_session,
  p."Number of Actual Sessions Conducted"                   AS actual_sessions_conducted,
  p."No of Actual Sessions Conducted for partial Payment"   AS partial_payment_sessions,
  p."Honorarium"                                            AS honorarium,
  p."GST Applicable"                                        AS gst_applicable,
  p."GST 18%"                                               AS gst_18,
  p."Total Honorarium"                                      AS total_honorarium,
  p."Actual Convenience"                                    AS actual_convenience,
  p."Convenience"                                           AS convenience,
  p."Total Amount to be Paid"                               AS total_amount_to_be_paid,
  p."TDS 10%"                                               AS tds_10,
  p."Amount Credited to Bank"                               AS amount_credited_to_bank,
  p."Number of sessions for Final Payment"                  AS final_payment_sessions,
  p."Honorarium(F)"                                         AS honorarium_f,
  p."GST 18%(F)"                                            AS gst_18_f,
  p."Total Honorarium(F)"                                   AS total_honorarium_f,
  p."Convenience(F)"                                        AS convenience_f,
  p."Total Amount to be Paid(F)"                            AS total_amount_f,
  p."Petrol Invoice"                                        AS petrol_invoice,
  p."TDS 10%.1"                                             AS tds_10_1,
  p."Total Amount credited to Bank"                         AS total_amount_credited,
  p."As per Account Department"                             AS as_per_account,
  p."Faculty Coming From"                                   AS faculty_coming_from,
  p."Signing Authorities Name"                              AS signing_authority,
  p."Designation"                                           AS designation,
  p."School"                                                AS school,
  p."Program Manager"                                       AS program_manager,
  p."Type of Payment"                                       AS type_of_payment,
  p."Remarks"                                               AS remarks,
  cd."Academic Year"                                        AS academic_year,
  cd."Reference No"                                         AS reference_number
`.trim();

// FROM clause with LEFT JOIN to course details
const FROM_CLAUSE = `
  FROM app.visiting_faculty_payment p
  LEFT JOIN app.visting_faculty_course_details cd
    ON p."Course Offering ID" = cd."Course Offering ID"
`.trim();

// Allowed sort columns (JS alias → quoted DB col)
const SORT_MAP = {
  sn: 'p."S.N."',
  faculty_name: 'p."Faculty Name"',
  semester: 'p."Semester"',
  course_code: 'p."Course Code"',
  course_title: 'p."Course Title"',
  payment_date: 'p."Payment Date"',
  school: 'p."School"',
  type_of_payment: 'p."Type of Payment"',
  academic_year: 'cd."Academic Year"',
};

// ── GET /api/visiting-faculty-payment  (paginated list) ──────────────────────
async function getPayments(req, res) {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(500, parseInt(req.query.limit) || 100);
    const offset = (page - 1) * limit;
    const search = (req.query.search || '').trim();

    const conditions = [];
    const replacements = { limit, offset };

    if (search) {
      conditions.push(`(
        p."Faculty Name"    ILIKE :search OR
        p."Course Code"     ILIKE :search OR
        p."Course Title"    ILIKE :search OR
        p."Semester"        ILIKE :search OR
        p."Section"         ILIKE :search OR
        p."School"          ILIKE :search OR
        p."Type of Payment" ILIKE :search
      )`);
      replacements.search = `%${search}%`;
    }

    const FILTER_COL_MAP = {
      faculty_name: 'p."Faculty Name"',
      semester: 'p."Semester"',
      course_code: 'p."Course Code"',
      section: 'p."Section"',
      ug_pg: 'p."Undergraduate/Postgraduate"',
      area: 'p."Area"',
      course_level: 'p."Course Level"',
      school: 'p."School"',
      type_of_payment: 'p."Type of Payment"',
      program_manager: 'p."Program Manager"',
      designation: 'p."Designation"',
      faculty_coming_from: 'p."Faculty Coming From"',
      gst_applicable: 'p."GST Applicable"',
      academic_year: 'cd."Academic Year"',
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
    const sortDir = req.query.sortDir === 'desc' ? 'DESC' : 'ASC';
    const orderCol = SORT_MAP[sortField] || 'p."S.N."';
    const orderClause = `ORDER BY ${orderCol} ${sortDir}`;

    const dataSql = `SELECT ${SELECT_COLS} ${FROM_CLAUSE} ${whereClause} ${orderClause} LIMIT :limit OFFSET :offset`;
    const countSql = `SELECT COUNT(*) AS total ${FROM_CLAUSE} ${whereClause}`;

    const [rows, countRows] = await Promise.all([
      sequelize.query(dataSql, { replacements, type: QueryTypes.SELECT }),
      sequelize.query(countSql, { replacements, type: QueryTypes.SELECT }),
    ]);

    const total = parseInt(countRows[0]?.total || 0);

    return res.json({
      data: rows,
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
  faculty_name: 'p."Faculty Name"',
  semester: 'p."Semester"',
  course_code: 'p."Course Code"',
  section: 'p."Section"',
  ug_pg: 'p."Undergraduate/Postgraduate"',
  area: 'p."Area"',
  course_level: 'p."Course Level"',
  school: 'p."School"',
  type_of_payment: 'p."Type of Payment"',
  program_manager: 'p."Program Manager"',
  designation: 'p."Designation"',
  faculty_coming_from: 'p."Faculty Coming From"',
  gst_applicable: 'p."GST Applicable"',
  academic_year: 'cd."Academic Year"',
};

// ── GET /api/visiting-faculty-payment/unique  (distinct values for filters) ──
async function getUniqueValues(req, res) {
  try {
    const { column, search } = req.query;
    if (!FIELD_MAP[column]) {
      return res.status(400).json({ message: 'Invalid column' });
    }

    const dbCol = FIELD_MAP[column];
    let sql = `SELECT DISTINCT ${dbCol} AS val ${FROM_CLAUSE} WHERE ${dbCol} IS NOT NULL`;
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
    // Find header row (contains "Faculty Name")
    let headerRowIndex = 0;
    for (let i = 0; i < Math.min(paymentValues.length, 5); i++) {
      if (paymentValues[i].some(cell => cell && cell.toString().toLowerCase().includes('faculty name'))) {
        headerRowIndex = i;
        break;
      }
    }

    const rawHeaders = paymentValues[headerRowIndex].map(h => (h || '').toString().trim());

    // Use positional index mapping instead of name lookup to handle duplicate column names.
    // Column order from the CSV (0-based):
    // 0:S.N., 1:Payment Date, 2:Faculty Name, 3:Name as per Bank record, 4:Semester,
    // 5:Course Code, 6:Section, 7:Course Offering ID, 8:Course Title,
    // 9:Undergraduate/Postgraduate, 10:Area, 11:Duration, 12:Course Level, 13:Credits,
    // 14:Sessions, 15:Min Sessions, 16:Honorarium Per Session,
    // 17:Number of Actual Sessions Conducted,
    // 18:No of Actual Sessions Conducted for partial Payment,
    // 19:Honorarium, 20:GST Applicable, 21:GST 18%, 22:Total Honorarium,
    // 23:Actual Convenience, 24:Convenience, 25:Total Amount to be Paid,
    // 26:TDS 10% (partial), 27:Amount Credited to Bank,
    // 28:Number of sessions for Final Payment, 29:Honorarium(F), 30:GST 18%(F),
    // 31:Total Honorarium(F), 32:Convenience(F), 33:Total Amount to be Paid(F),
    // 34:Petrol Invoice, 35:TDS 10% (final), 36:Total Amount credited to Bank,
    // 37:As per Account Department, 38:Faculty Coming From,
    // 39:Signing Authorities Name, 40:Designation, 41:School, 42:Program Manager,
    // 43:Type of Payment, 44:Remarks

    // Helper: find first or last index of a header name (normalized)
    const normalizedHeaders = rawHeaders.map(h => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
    const findCol = (name, useLast = false) => {
      const n = name.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (useLast) {
        for (let i = normalizedHeaders.length - 1; i >= 0; i--) {
          if (normalizedHeaders[i] === n) return i;
        }
      } else {
        for (let i = 0; i < normalizedHeaders.length; i++) {
          if (normalizedHeaders[i] === n) return i;
        }
      }
      return -1;
    };

    // Map columns by position — duplicate columns resolved by first/last occurrence
    const COL = {
      sn: findCol('SN'),
      payment_date: findCol('PaymentDate'),
      faculty_name: findCol('FacultyName'),
      name_as_per_bank: findCol('NameasperBankrecord'),
      semester: findCol('Semester'),
      course_code: findCol('CourseCode'),
      section: findCol('Section'),
      course_offering_id: findCol('CourseOfferingID'),
      course_title: findCol('CourseTitle'),
      ug_pg: findCol('UndergraduatePostgraduate'),
      area: findCol('Area'),
      duration: findCol('Duration'),
      course_level: findCol('CourseLevel'),
      credits: findCol('Credits'),
      sessions: findCol('Sessions'),
      min_sessions: findCol('MinSessions'),
      honorarium_per_session: findCol('HonorariumPerSession'),
      actual_sessions_conducted: findCol('NumberofActualSessionsConducted'),
      partial_payment_sessions: findCol('NoofActualSessionsConductedforpartialPayment'),
      honorarium: findCol('Honorarium'),
      gst_applicable: findCol('GSTApplicable'),
      gst_18: findCol('GST18'),          // first occurrence
      total_honorarium: findCol('TotalHonorarium'), // first occurrence
      actual_convenience: findCol('ActualConvenience'),
      convenience: findCol('Convenience'),
      total_amount_to_be_paid: findCol('TotalAmounttobePaid'), // first occurrence
      tds_10: findCol('TDS10'),           // first occurrence = partial
      amount_credited_to_bank: findCol('AmountCreditedtoBank'),
      final_payment_sessions: findCol('NumberofsessionsforFinalPayment'),
      honorarium_f: findCol('HonorariumF'),
      gst_18_f: findCol('GST18F'),
      total_honorarium_f: findCol('TotalHonorariumF'),
      convenience_f: findCol('ConvenienceF'),
      total_amount_f: findCol('TotalAmounttobePaidF'),
      petrol_invoice: findCol('PetrolInvoice', true), // last occurrence
      tds_10_1: findCol('TDS10', true),    // last occurrence = final
      total_amount_credited: findCol('TotalAmountcreditedtoBank'),
      as_per_account: findCol('AsperAccountDepartment'),
      faculty_coming_from: findCol('FacultyComingFrom'),
      signing_authority: findCol('SigningAuthoritiesName'),
      designation: findCol('Designation'),
      school: findCol('School'),
      program_manager: findCol('ProgramManager'),
      type_of_payment: findCol('TypeofPayment'),
      remarks: findCol('Remarks'),
    };

    const get = (row, idx) => {
      if (idx === null || idx === undefined || idx < 0) return null;
      const val = row[idx];
      if (val === undefined || val === null) return null;
      const str = val.toString().trim();
      return str === '' ? null : str;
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
    // DB columns in app.visting_faculty_course_details:
    // "S.N.", "Academic Year", "Reference No", "Date", "Faculty Name",
    // "Name as per Bank record", "Sem", "Course Code", "Section",
    // "Course Offering ID", "Course Title", "Undergraduate/Postgraduate",
    // "Area", "Duration", "Course Level", "Credits", "Sessions Planned",
    // "Min Sessions", "Honorarium Per Session", "Honorarium", "Convenience",
    // "GST Applicable", "Faculty Coming From", "Signing Authorities Name",
    // "Designation", "School", "Program Manager"
    let courseDetailRecords = [];
    if (courseDetailsValues && courseDetailsValues.length > 0) {
      // Find header row
      let cdHeaderIdx = 0;
      for (let i = 0; i < Math.min(courseDetailsValues.length, 5); i++) {
        if (courseDetailsValues[i].some(cell => cell && cell.toString().toLowerCase().includes('faculty name'))) {
          cdHeaderIdx = i;
          break;
        }
      }

      const rawCdHeaders = courseDetailsValues[cdHeaderIdx].map(h => (h || '').toString().trim());
      const normalizedCdHeaders = rawCdHeaders.map(h => h.toLowerCase().replace(/[^a-z0-9]/g, ''));

      const getCdCol = (name) => {
        const n = name.toLowerCase().replace(/[^a-z0-9]/g, '');
        return normalizedCdHeaders.indexOf(n);
      };

      // Map exactly to the sheet headers:
      // S.N., Academic Year, Reference No, Date, Faculty Name,
      // Name as per Bank record, Sem, Course Code, Section, Course Offering ID,
      // Course Title, Undergraduate/Postgraduate, Area, Duration, Course Level,
      // Credits, Sessions Planned, Min Sessions, Honorarium Per Session,
      // Honorarium, Convenience, GST Applicable, Faculty Coming From,
      // Signing Authorities Name, Designation, School, Program Manager
      const COL_CD = {
        sn: getCdCol('SN'),
        academic_year: getCdCol('AcademicYear'),
        reference_no: getCdCol('ReferenceNo'),   // MUST be "Reference No" not "Reference Number"
        date: getCdCol('Date'),
        faculty_name: getCdCol('FacultyName'),
        name_as_per_bank: getCdCol('NameasperBankrecord'),
        sem: getCdCol('Sem'),
        course_code: getCdCol('CourseCode'),
        section: getCdCol('Section'),
        course_offering_id: getCdCol('CourseOfferingID'),
        course_title: getCdCol('CourseTitle'),
        ug_pg: getCdCol('UndergraduatePostgraduate'),
        area: getCdCol('Area'),
        duration: getCdCol('Duration'),
        course_level: getCdCol('CourseLevel'),
        credits: getCdCol('Credits'),
        sessions_planned: getCdCol('SessionsPlanned'),
        min_sessions: getCdCol('MinSessions'),
        honorarium_per_session: getCdCol('HonorariumPerSession'),
        honorarium: getCdCol('Honorarium'),
        convenience: getCdCol('Convenience'),
        gst_applicable: getCdCol('GSTApplicable'),
        faculty_coming_from: getCdCol('FacultyComingFrom'),
        signing_authority: getCdCol('SigningAuthoritiesName'),
        designation: getCdCol('Designation'),
        school: getCdCol('School'),
        program_manager: getCdCol('ProgramManager'),
      };

      for (const row of courseDetailsValues.slice(cdHeaderIdx + 1)) {
        if (!row || row.length === 0 || !row.some(c => c && c.toString().trim())) continue;
        const courseOfferingId = get(row, COL_CD.course_offering_id);
        if (!courseOfferingId) continue;

        courseDetailRecords.push({
          sn: parseInt(get(row, COL_CD.sn)) || null,
          academic_year: get(row, COL_CD.academic_year),
          reference_no: get(row, COL_CD.reference_no),
          date: get(row, COL_CD.date),
          faculty_name: get(row, COL_CD.faculty_name),
          name_as_per_bank: get(row, COL_CD.name_as_per_bank),
          sem: get(row, COL_CD.sem),
          course_code: get(row, COL_CD.course_code),
          section: get(row, COL_CD.section),
          course_offering_id: courseOfferingId,
          course_title: get(row, COL_CD.course_title),
          ug_pg: get(row, COL_CD.ug_pg),
          area: get(row, COL_CD.area),
          duration: get(row, COL_CD.duration),
          course_level: get(row, COL_CD.course_level),
          credits: get(row, COL_CD.credits),
          sessions_planned: get(row, COL_CD.sessions_planned),
          min_sessions: get(row, COL_CD.min_sessions),
          honorarium_per_session: get(row, COL_CD.honorarium_per_session),
          honorarium: get(row, COL_CD.honorarium),
          convenience: get(row, COL_CD.convenience),
          gst_applicable: get(row, COL_CD.gst_applicable),
          faculty_coming_from: get(row, COL_CD.faculty_coming_from),
          signing_authority: get(row, COL_CD.signing_authority),
          designation: get(row, COL_CD.designation),
          school: get(row, COL_CD.school),
          program_manager: get(row, COL_CD.program_manager),
        });
      }
    }

    console.log(`[VFPayment] Prepared ${records.length} payment rows and ${courseDetailRecords.length} course detail rows for import.`);

    await sequelize.transaction(async (t) => {
      // ── Import payment records ──────────────────────────────────────────────
      await sequelize.query('TRUNCATE TABLE app.visiting_faculty_payment;', { transaction: t });
      await VisitingFacultyPayment.bulkCreate(records, { transaction: t });

      // ── Import course detail records ────────────────────────────────────────
      if (courseDetailRecords.length > 0) {
        await sequelize.query('TRUNCATE TABLE app.visting_faculty_course_details;', { transaction: t });

        // Insert in batches of 50 to avoid parameter limits
        const BATCH = 50;
        for (let b = 0; b < courseDetailRecords.length; b += BATCH) {
          const batch = courseDetailRecords.slice(b, b + BATCH);

          const cols = [
            '"S.N."', '"Academic Year"', '"Reference No"', '"Date"',
            '"Faculty Name"', '"Name as per Bank record"', '"Sem"',
            '"Course Code"', '"Section"', '"Course Offering ID"', '"Course Title"',
            '"Undergraduate/Postgraduate"', '"Area"', '"Duration"', '"Course Level"',
            '"Credits"', '"Sessions Planned"', '"Min Sessions"',
            '"Honorarium Per Session"', '"Honorarium"', '"Convenience"',
            '"GST Applicable"', '"Faculty Coming From"', '"Signing Authorities Name"',
            '"Designation"', '"School"', '"Program Manager"'
          ].join(', ');

          const valuePlaceholders = batch.map((_, i) =>
            `(:sn_${b + i}, :ay_${b + i}, :rn_${b + i}, :dt_${b + i}, :fn_${b + i}, ` +
            `:nb_${b + i}, :sm_${b + i}, :cc_${b + i}, :sec_${b + i}, :coid_${b + i}, ` +
            `:ct_${b + i}, :ugpg_${b + i}, :area_${b + i}, :dur_${b + i}, :cl_${b + i}, ` +
            `:cr_${b + i}, :sp_${b + i}, :ms_${b + i}, :hps_${b + i}, :hon_${b + i}, ` +
            `:conv_${b + i}, :gst_${b + i}, :fcf_${b + i}, :sa_${b + i}, ` +
            `:des_${b + i}, :sch_${b + i}, :pm_${b + i})`
          ).join(', ');

          const cdReplacements = {};
          batch.forEach((r, i) => {
            const idx = b + i;
            cdReplacements[`sn_${idx}`] = r.sn;
            cdReplacements[`ay_${idx}`] = r.academic_year;
            cdReplacements[`rn_${idx}`] = r.reference_no;
            cdReplacements[`dt_${idx}`] = r.date;
            cdReplacements[`fn_${idx}`] = r.faculty_name;
            cdReplacements[`nb_${idx}`] = r.name_as_per_bank;
            cdReplacements[`sm_${idx}`] = r.sem;
            cdReplacements[`cc_${idx}`] = r.course_code;
            cdReplacements[`sec_${idx}`] = r.section;
            cdReplacements[`coid_${idx}`] = r.course_offering_id;
            cdReplacements[`ct_${idx}`] = r.course_title;
            cdReplacements[`ugpg_${idx}`] = r.ug_pg;
            cdReplacements[`area_${idx}`] = r.area;
            cdReplacements[`dur_${idx}`] = r.duration;
            cdReplacements[`cl_${idx}`] = r.course_level;
            cdReplacements[`cr_${idx}`] = r.credits;
            cdReplacements[`sp_${idx}`] = r.sessions_planned;
            cdReplacements[`ms_${idx}`] = r.min_sessions;
            cdReplacements[`hps_${idx}`] = r.honorarium_per_session;
            cdReplacements[`hon_${idx}`] = r.honorarium;
            cdReplacements[`conv_${idx}`] = r.convenience;
            cdReplacements[`gst_${idx}`] = r.gst_applicable;
            cdReplacements[`fcf_${idx}`] = r.faculty_coming_from;
            cdReplacements[`sa_${idx}`] = r.signing_authority;
            cdReplacements[`des_${idx}`] = r.designation;
            cdReplacements[`sch_${idx}`] = r.school;
            cdReplacements[`pm_${idx}`] = r.program_manager;
          });

          await sequelize.query(
            `INSERT INTO app.visting_faculty_course_details (${cols}) VALUES ${valuePlaceholders}`,
            { replacements: cdReplacements, transaction: t }
          );
        }
      }
    });

    console.log(`[VFPayment] Successfully imported ${records.length} payment records and ${courseDetailRecords.length} course detail records.`);
    return res.json({
      success: true,
      message: `Successfully imported ${records.length} payment records and ${courseDetailRecords.length} course detail records.`,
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

    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(500, parseInt(req.query.limit) || 100);
    const offset = (page - 1) * limit;

    const conditions = [`p."Faculty Name" ILIKE :facultyName`];
    const replacements = { limit, offset, facultyName: `%${facultyName}%` };

    const whereClause = `WHERE ${conditions.join(' AND ')}`;

    const sortField = req.query.sortField || 'payment_date';
    const sortDir = req.query.sortDir === 'desc' ? 'DESC' : 'ASC';
    const orderCol = SORT_MAP[sortField] || 'p."Payment Date"';
    const orderClause = `ORDER BY ${orderCol} ${sortDir}`;

    const dataSql = `SELECT ${SELECT_COLS} ${FROM_CLAUSE} ${whereClause} ${orderClause} LIMIT :limit OFFSET :offset`;
    const countSql = `SELECT COUNT(*) AS total ${FROM_CLAUSE} ${whereClause}`;

    const [rows, countRows] = await Promise.all([
      sequelize.query(dataSql, { replacements, type: QueryTypes.SELECT }),
      sequelize.query(countSql, { replacements, type: QueryTypes.SELECT }),
    ]);

    const total = parseInt(countRows[0]?.total || 0);

    return res.json({
      data: rows,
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