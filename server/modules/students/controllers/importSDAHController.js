// server/controllers/importSDAHController.js
const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const sequelize = require('../../../config/connection');
const { QueryTypes } = require('sequelize');
const School = require('../../../models/School');
const Department = require('../../../models/Department');
const Area = require('../../../models/Area');
const Hod = require('../../../models/Hod');

const USER_EMAIL = 'sandeep.yadav@flame.edu.in';

async function findUserRowWithRefreshToken() {
  const sql = `SELECT refresh_token FROM app.users WHERE email = :email AND refresh_token IS NOT NULL ORDER BY id DESC LIMIT 1`;
  const replacements = { email: USER_EMAIL };
  try {
    const rows = await sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
    if (rows.length === 0) {
      console.error('No user found with refresh_token for email:', USER_EMAIL);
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
      range: `${sheetName}!A:Z`,
    });
    console.log(`Raw result for ${sheetName}:`, JSON.stringify(result, null, 2)); // Debug raw response
    const values = result?.data?.values || result?.values || [];
    console.log(`Fetched data for ${sheetName}:`, values.length > 0 ? `Values length: ${values.length}` : 'No data');
    if (values.length === 0) {
      console.warn(`No values in response for ${sheetName}`);
    }
    return values;
  } catch (e) {
    if (e.message.includes('This operation is not supported for this document')) {
      throw new Error(`Failed to read '${sheetName}' - likely a Google Doc instead of a Sheet. Open https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit and ensure it's a proper Google Sheets file with tabs named School, Department, Area, HOD. Error: ${e.message}`);
    }
    console.error(`Detailed error for ${sheetName}:`, e);
    throw new Error(`Failed to fetch ${sheetName} sheet data: ${e.message}`);
  }
}

async function importSDAH() {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return { success: false, message: "Missing GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET in env" };
  }
  if (!process.env.SHEET_ID) {
    return { success: false, message: "Missing SHEET_ID in env. Set it to '1xEXmdzQXYjnxtqgs8hmmcw6o_RNZWdaKkh3w8FUSINI' or your working spreadsheet ID." };
  }

  const spreadsheetId = process.env.SHEET_ID; // Use env var like the working importController.js

  const userRow = await findUserRowWithRefreshToken();
  if (!userRow) {
    return { success: false, message: "No user row with refresh_token found in DB" };
  }

  const refreshToken = userRow.refresh_token;
  if (!refreshToken) {
    return { success: false, message: "Found user row but refresh_token is NULL" };
  }

  const oAuth2Client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
  oAuth2Client.setCredentials({ refresh_token: refreshToken });

  try {
    await oAuth2Client.getAccessToken();
    console.log('Access token refreshed successfully');
  } catch (e) {
    console.error('Failed to get access token:', e);
    return { success: false, message: `Failed to refresh credentials: ${e.message}` };
  }

  // Fetch and log available sheet names for debugging
  let availableSheets;
  try {
    availableSheets = await getSheetNames(oAuth2Client, spreadsheetId);
  } catch (e) {
    return { success: false, message: e.message };
  }

  const requiredSheets = ['School', 'Department', 'Area', 'HOD'];
  const missingSheets = requiredSheets.filter(name => !availableSheets.includes(name));
  if (missingSheets.length > 0) {
    return { success: false, message: `Missing required sheet tabs in the spreadsheet: ${missingSheets.join(', ')}. Available sheets: ${availableSheets.join(', ')}. Check https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit for exact tab names (case-sensitive, no extra spaces). Ensure you've added the new tabs to this working sheet.` };
  }

  // Read all sheets
  let schoolData, departmentData, areaData, hodData;
  try {
    [schoolData, departmentData, areaData, hodData] = await Promise.all([
      readSheetData(oAuth2Client, spreadsheetId, 'School'),
      readSheetData(oAuth2Client, spreadsheetId, 'Department'),
      readSheetData(oAuth2Client, spreadsheetId, 'Area'),
      readSheetData(oAuth2Client, spreadsheetId, 'HOD')
    ]);
  } catch (e) {
    return { success: false, message: e.message };
  }

  if (!schoolData || schoolData.length === 0) {
    return { success: false, message: "No data found in the School sheet" };
  }
  if (!departmentData || departmentData.length === 0) {
    return { success: false, message: "No data found in the Department sheet" };
  }
  if (!areaData || areaData.length === 0) {
    return { success: false, message: "No data found in the Area sheet" };
  }
  if (!hodData || hodData.length === 0) {
    return { success: false, message: "No data found in the HOD sheet" };
  }

  const schoolHeaders = schoolData[0];
  const departmentHeaders = departmentData[0];
  const areaHeaders = areaData[0];
  const hodHeaders = hodData[0];

  const schoolRows = schoolData.slice(1);
  const departmentRows = departmentData.slice(1);
  const areaRows = areaData.slice(1);
  const hodRows = hodData.slice(1);

  if (schoolRows.length === 0 && departmentRows.length === 0 && areaRows.length === 0 && hodRows.length === 0) {
    return { success: false, message: "No records found in the sheets to import" };
  }

  // Validate required columns
  const schoolReq = ['code', 'description', 'dean', 'email_id'];
  const missingSchool = schoolReq.filter(c => !schoolHeaders.includes(c));
  if (missingSchool.length > 0) {
    return { success: false, message: `Missing required columns in School sheet: ${missingSchool.join(', ')}` };
  }

  const deptReq = ['description', 'school.description'];
  const missingDept = deptReq.filter(c => !departmentHeaders.includes(c));
  if (missingDept.length > 0) {
    return { success: false, message: `Missing required columns in Department sheet: ${missingDept.join(', ')}` };
  }

  const areaReq = ['name', 'department.description'];
  const missingArea = areaReq.filter(c => !areaHeaders.includes(c));
  if (missingArea.length > 0) {
    return { success: false, message: `Missing required columns in Area sheet: ${missingArea.join(', ')}` };
  }

  const hodReq = ['name', 'email', 'department.description', 'active'];
  const missingHod = hodReq.filter(c => !hodHeaders.includes(c));
  if (missingHod.length > 0) {
    return { success: false, message: `Missing required columns in HOD sheet: ${missingHod.join(', ')}` };
  }

  // Validate rows and collect maps for matching
  const errors = [];
  const schoolMap = {}; // description -> row for validation
  schoolRows.forEach((row, idx) => {
    const rowDict = {};
    schoolHeaders.forEach((h, i) => rowDict[h] = row[i] || null);
    if (!rowDict.code || !rowDict.description || !rowDict.dean || !rowDict.email_id) {
      errors.push(`Row ${idx + 2} in School sheet: Required fields code, description, dean, or email_id cannot be null.`);
    }
    schoolMap[rowDict.description] = rowDict;
  });

  const deptMap = {}; // description -> row
  departmentRows.forEach((row, idx) => {
    const rowDict = {};
    departmentHeaders.forEach((h, i) => rowDict[h] = row[i] || null);
    if (!rowDict.description || !rowDict['school.description']) {
      errors.push(`Row ${idx + 2} in Department sheet: Required fields description or school.description cannot be null.`);
    } else if (!schoolMap[rowDict['school.description']]) {
      errors.push(`Row ${idx + 2} in Department sheet: The value "${rowDict['school.description']}" for school.description does not exist in the School sheet. Please add the school first or check spelling.`);
    }
    deptMap[rowDict.description] = rowDict;
  });

  areaRows.forEach((row, idx) => {
    const rowDict = {};
    areaHeaders.forEach((h, i) => rowDict[h] = row[i] || null);
    if (!rowDict.name || !rowDict['department.description']) {
      errors.push(`Row ${idx + 2} in Area sheet: Required fields name or department.description cannot be null.`);
    } else if (!deptMap[rowDict['department.description']]) {
      errors.push(`Row ${idx + 2} in Area sheet: The value "${rowDict['department.description']}" for department.description does not exist in the Department sheet. Please add the department first or check spelling.`);
    }
  });

  const hodEmails = new Set();
  hodRows.forEach((row, idx) => {
    const rowDict = {};
    hodHeaders.forEach((h, i) => rowDict[h] = row[i] || null);
    if (!rowDict.name || !rowDict.email || !rowDict['department.description'] || rowDict.active === null || rowDict.active === undefined) {
      errors.push(`Row ${idx + 2} in HOD sheet: Required fields name, email, department.description, or active cannot be null.`);
    } else if (!deptMap[rowDict['department.description']]) {
      errors.push(`Row ${idx + 2} in HOD sheet: The value "${rowDict['department.description']}" for department.description does not exist in the Department sheet. Please add the department first or check spelling.`);
    } else if (hodEmails.has(rowDict.email)) {
      errors.push(`Row ${idx + 2} in HOD sheet: Duplicate email "${rowDict.email}". Emails must be unique in HOD.`);
    }
    hodEmails.add(rowDict.email);
  });

  if (errors.length > 0) {
    return { success: false, message: errors.join('\n') };
  }

  // Proceed to import in transaction
  try {
    await sequelize.transaction(async (t) => {
      // Truncate tables to clear existing data
      await sequelize.query("TRUNCATE TABLE app.school RESTART IDENTITY CASCADE", { transaction: t });
      await sequelize.query("TRUNCATE TABLE app.department RESTART IDENTITY CASCADE", { transaction: t });
      await sequelize.query("TRUNCATE TABLE app.area RESTART IDENTITY CASCADE", { transaction: t });
      await sequelize.query("TRUNCATE TABLE app.hod RESTART IDENTITY CASCADE", { transaction: t });

      console.log('Tables truncated successfully');

      // Insert Schools
      for (const row of schoolRows) {
        const rowDict = {};
        schoolHeaders.forEach((h, i) => rowDict[h] = row[i] || null);
        await School.create({
          code: rowDict.code,
          description: rowDict.description,
          dean: rowDict.dean,
          email_id: rowDict.email_id,
        }, { transaction: t });
      }

      // Get inserted schools map: description -> id
      const insertedSchools = await School.findAll({ transaction: t, order: [['id', 'ASC']] });
      const schoolIdMap = {};
      insertedSchools.forEach(s => schoolIdMap[s.description] = s.id);

      // Insert Departments
      for (const row of departmentRows) {
        const rowDict = {};
        departmentHeaders.forEach((h, i) => rowDict[h] = row[i] || null);
        const schoolId = schoolIdMap[rowDict['school.description']];
        await Department.create({
          description: rowDict.description,
          school_id: schoolId,
        }, { transaction: t });
      }

      // Get inserted departments map
      const insertedDepts = await Department.findAll({ transaction: t, order: [['id', 'ASC']] });
      const deptIdMap = {};
      insertedDepts.forEach(d => deptIdMap[d.description] = d.id);

      // Insert Areas
      for (const row of areaRows) {
        const rowDict = {};
        areaHeaders.forEach((h, i) => rowDict[h] = row[i] || null);
        const deptId = deptIdMap[rowDict['department.description']];
        await Area.create({
          name: rowDict.name,
          department_id: deptId,
        }, { transaction: t });
      }

      // Insert HODs
      for (const row of hodRows) {
        const rowDict = {};
        hodHeaders.forEach((h, i) => rowDict[h] = row[i] || null);
        const deptId = deptIdMap[rowDict['department.description']];
        await Hod.create({
          name: rowDict.name,
          email: rowDict.email,
          department_id: deptId,
          active: rowDict.active,  // Keep as string from sheet (e.g., 'Yes' or 'No') since DB column is text
        }, { transaction: t });
      }

      console.log('Data inserted successfully');
    });

    const total = schoolRows.length + departmentRows.length + areaRows.length + hodRows.length;
    return { success: true, message: `Successfully imported ${total} records across all tables after truncating existing data.` };
  } catch (e) {
    console.error('Transaction error:', e);
    return { success: false, message: `Failed to import into DB: ${e.message}` };
  }
}

module.exports = { importSDAH };