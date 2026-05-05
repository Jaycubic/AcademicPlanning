// server/controllers/certificatesController.js
const path = require('path');
const fs = require('fs');
const { PDFDocument, StandardFonts, rgb, TextAlignment } = require('pdf-lib');
const fontkit = require('fontkit'); // Import fontkit
const { Op, QueryTypes } = require('sequelize');
const sequelize = require('../config/connection');
const StudentCertificates = require('../models/StudentCertificates');
const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');

// --- Helper function to format date to "Month, DayOrdinal Year" ---
const formatDate = (dateInput) => {
  if (!dateInput) return 'N/A';
  let d;
  if (typeof dateInput === 'string') {
    d = new Date(dateInput);
  } else if (dateInput instanceof Date) {
    d = dateInput;
  } else {
    return 'N/A';
  }
  if (isNaN(d.getTime())) return 'N/A';

  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const month = months[d.getMonth()];
  const day = d.getDate();
  const year = d.getFullYear();

  const getOrdinal = (n) => {
    if (n > 3 && n < 21) return 'th';
    switch (n % 10) {
      case 1: return 'st';
      case 2: return 'nd';
      case 3: return 'rd';
      default: return 'th';
    }
  };

  const ordinal = getOrdinal(day);
  return `${month} ${day}${ordinal}, ${year}`;
};

// --- Google Sheets Import ---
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

const importCertificatesData = async (req, res) => {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return res.status(400).json({ message: "Missing GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET in env" });
  }
  const userRow = await findUserRowWithRefreshToken();
  if (!userRow) {
    return res.status(400).json({ message: "No user row with refresh_token found in DB" });
  }
  const refreshTok = userRow.refresh_token;
  if (!refreshTok) {
    return res.status(400).json({ message: "Found user row but refresh_token is NULL" });
  }
  const oAuth2Client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
  oAuth2Client.setCredentials({ refresh_token: refreshTok });
  try {
    await oAuth2Client.getAccessToken();
  } catch (e) {
    return res.status(400).json({ message: `Failed to refresh credentials: ${e.message}` });
  }
  const sheets = google.sheets({ version: 'v4', auth: oAuth2Client });
  let values;
  try {
    const result = await sheets.spreadsheets.values.get({
      spreadsheetId: '1xEXmdzQXYjnxtqgs8hmmcw6o_RNZWdaKkh3w8FUSINI',
      range: "DeanCertificates!A:Z",
    });
    values = result.data.values;
  } catch (e) {
    return res.status(400).json({ message: `Failed to fetch sheet data: ${e.message}` });
  }
  if (!values || values.length === 0) {
    return res.status(400).json({ message: "No data found in the sheet" });
  }
  
  const headers = values[0].map(h => h.trim());
  const headerMap = {};
  headers.forEach((h, i) => headerMap[h] = i);
  const columnMapping = {
    StudentNum: "Student Num",
    Gender: "Gender",
    Name: "Name",
    Degree: "Degree",
    Rank: "Rank",
    AcademicYear: "AcademicYear",
    Semester: "Semester",
    Dean: "Dean",
    Design: "Designation",
    Date: "Date"
  };
  const missingColumns = Object.values(columnMapping).filter(c => headerMap[c] === undefined);
  if (missingColumns.length > 0) {
    return res.status(400).json({ message: `The following required columns are missing: ${missingColumns.join(', ')}.` });
  }
  
  const dataRows = values.slice(1);
  if (dataRows.length === 0) {
    return res.status(400).json({ message: "No records found in the sheet to import" });
  }
  
  let upsertDataList = [];
  dataRows.forEach((row, idx) => {
    if (!row || row.length === 0 || !row.some(cell => cell && typeof cell === 'string' && cell.trim())) return;
    const rowDict = {};
    Object.keys(columnMapping).forEach(key => {
      const sheetColName = columnMapping[key];
      const colIdx = headerMap[sheetColName];
      const val = row[colIdx];
      if (val === undefined || val === null) {
        rowDict[key] = '';
      } else {
        rowDict[key] = val.toString().trim();
      }
    });
    
    let dateStr = null;
    if (rowDict.Date) {
      // Remove ordinal suffixes like 'th', 'st' so JS Date can parse "May 15th, 2026"
      let cleanDate = rowDict.Date.replace(/(\d+)(st|nd|rd|th)/i, '$1');
      let parsed = new Date(cleanDate);
      if (!isNaN(parsed.getTime())) {
        const year = parsed.getFullYear();
        const month = String(parsed.getMonth() + 1).padStart(2, '0');
        const day = String(parsed.getDate()).padStart(2, '0');
        dateStr = `${year}-${month}-${day}`;
      }
    }
    
    const record = {
      Rank: rowDict.Rank || '',
      StudentNum: rowDict.StudentNum || '',
      Name: rowDict.Name || '',
      Degree: rowDict.Degree || null,
      AcademicYear: rowDict.AcademicYear || null,
      Semester: rowDict.Semester || null,
      Dean: rowDict.Dean || null,
      Gender: rowDict.Gender || null,
      Date: dateStr,
      Design: rowDict.Design || null,
    };
    upsertDataList.push(record);
  });
  
  try {
    const transactionResult = await sequelize.transaction(async (t) => {
      await StudentCertificates.destroy({ where: {}, transaction: t });
      
      let successCount = 0;
      for (const rowData of upsertDataList) {
        await StudentCertificates.create(rowData, { transaction: t });
        successCount++;
      }
      return { success: true, message: `Successfully imported ${successCount} records.` };
    });
    return res.status(200).json(transactionResult);
  } catch (e) {
    console.error('Import transaction failed:', e);
    return res.status(500).json({ message: `Failed to sync data into DB: ${e.message}` });
  }
};

// --- Handler: get certificates (paginated with search and degree filter) ---
const getCertificates = async (req, res) => {
  try {
    const { page = 1, search = '', degree = '', date = '' } = req.query;
    const limit = 100;
    const offset = (page - 1) * limit;
    const where = {};
    if (search) {
      where[Op.or] = [
        { Name: { [Op.like]: `%${search}%` } },
        { StudentNum: { [Op.like]: `%${search}%` } },
        { Degree: { [Op.like]: `%${search}%` } },
        { AcademicYear: { [Op.like]: `%${search}%` } },
        { Semester: { [Op.like]: `%${search}%` } },
        { Gender: { [Op.like]: `%${search}%` } },
        { Rank: { [Op.like]: `%${search}%` } },
      ];
    }
    if (degree) {
      where.Degree = degree;
    }
    if (date) {
      where.Date = date;
    }
    const certificates = await StudentCertificates.findAll({
      where,
      limit,
      offset,
      order: [['id', 'ASC']],
    });
    const uniqueDegreesQuery = await StudentCertificates.findAll({
      attributes: [[sequelize.fn('DISTINCT', sequelize.col('Degree')), 'Degree']],
      where: { Degree: { [Op.not]: null } },
      order: [['Degree', 'ASC']],
    });
    const uniqueDegrees = uniqueDegreesQuery.map(d => d.Degree);
    
    const uniqueDatesQuery = await StudentCertificates.findAll({
      attributes: [[sequelize.fn('DISTINCT', sequelize.col('Date')), 'Date']],
      where: { Date: { [Op.not]: null } },
      order: [['Date', 'DESC']],
    });
    const uniqueDates = uniqueDatesQuery.map(d => d.Date);

    res.json({ certificates, uniqueDegrees, uniqueDates });
  } catch (error) {
    console.error('Error fetching certificates:', error);
    res.status(500).json({ message: 'Error fetching certificates: ' + error.message });
  }
};

// --- Handler: get total count (with search and degree filter) ---
const getTotalCount = async (req, res) => {
  try {
    const { search = '', degree = '', date = '' } = req.query;
    const where = {};
    if (search) {
      where[Op.or] = [
        { Name: { [Op.like]: `%${search}%` } },
        { StudentNum: { [Op.like]: `%${search}%` } },
        { Degree: { [Op.like]: `%${search}%` } },
        { AcademicYear: { [Op.like]: `%${search}%` } },
        { Semester: { [Op.like]: `%${search}%` } },
        { Gender: { [Op.like]: `%${search}%` } },
        { Rank: { [Op.like]: `%${search}%` } },
      ];
    }
    if (degree) {
      where.Degree = degree;
    }
    if (date) {
      where.Date = date;
    }
    const count = await StudentCertificates.count({ where });
    res.json({ count });
  } catch (error) {
    console.error('Error fetching count:', error);
    res.status(500).json({ message: 'Error fetching total count: ' + error.message });
  }
};

// --- Handler: get unique degrees ---
const getUniqueDegrees = async (req, res) => {
  try {
    const degrees = await StudentCertificates.findAll({
      attributes: [[sequelize.fn('DISTINCT', sequelize.col('Degree')), 'Degree']],
      where: { Degree: { [Op.not]: null } },
      order: [['Degree', 'ASC']],
    });
    res.json(degrees.map(d => d.Degree));
  } catch (error) {
    console.error('Error fetching unique degrees:', error);
    res.status(500).json({ message: 'Error fetching unique degrees: ' + error.message });
  }
};

// --- Handler: trigger certificate generation (creates PDF) ---
const triggerCertificateGeneration = async (req, res) => {
  try {
    const { studentIds } = req.body;
    if (!Array.isArray(studentIds) || studentIds.length === 0) {
      return res.status(400).json({ message: 'Student IDs are required and must be an array' });
    }

    const ids = studentIds.map(Number).filter(n => !isNaN(n));
    if (ids.length === 0) {
      return res.status(400).json({ message: 'All student IDs must be valid numbers' });
    }

    const students = await StudentCertificates.findAll({ where: { id: { [Op.in]: ids } } });
    if (!students.length) {
      return res.status(404).json({ message: 'No students found for those IDs' });
    }

    // Group students by Degree
    const degreeGroups = {};
    students.forEach(s => {
      const degree = s.Degree || 'Unknown';
      
      if (!degreeGroups[degree]) {
        degreeGroups[degree] = [];
      }
      degreeGroups[degree].push(s);
    });

    // Template mapping
    const degreeTemplates = {
      "Master of Business Administration (Communications Management)": '/opt/View/AcademicPlanning/server/controllers/MasterBACA.pdf',
      "Bachelor of Design": '/opt/View/AcademicPlanning/server/controllers/BDES.pdf',
      "Master of Business Administration": '/opt/View/AcademicPlanning/server/controllers/MasterBA.pdf',
      "Bachelor of Arts": '/opt/View/AcademicPlanning/server/controllers/BA.pdf',
      "Bachelor of Arts (Honours)": '/opt/View/AcademicPlanning/server/controllers/BA_H.pdf',
      "Bachelor of Science": '/opt/View/AcademicPlanning/server/controllers/Bsc.pdf',
      "Bachelor of Science (Honours)": '/opt/View/AcademicPlanning/server/controllers/Bsc_H.pdf',
      "Bachelor of Business Administration": '/opt/View/AcademicPlanning/server/controllers/BBA.pdf',
      "Bachelor of Business Administration (Honours)": '/opt/View/AcademicPlanning/server/controllers/BBA_H.pdf',
      "Bachelor of Business Administration (Communications Management)": '/opt/View/AcademicPlanning/server/controllers/BBACA.pdf',
      "Bachelor of Business Administration (Communications Management) (Honours)": '/opt/View/AcademicPlanning/server/controllers/BBACA_H.pdf',
      "UnderGraduate": '/opt/View/AcademicPlanning/server/controllers/UG.pdf',
      "Postgraduate Diploma in Interdisciplinary Studies and Research": '/opt/View/AcademicPlanning/server/controllers/FSPP.pdf',
      "Post Graduate Program in Entrepreneurship and Innovation": '/opt/View/AcademicPlanning/server/controllers/PGPEI.pdf'
    };

    const unsupportedDegrees = [];
    let hasValidPages = false;
    const finalDoc = await PDFDocument.create();
    const regularFontBytes = fs.readFileSync('/usr/share/fonts/truetype/msttcorefonts/Times_New_Roman.ttf');
    const italicFontBytes = fs.readFileSync('/usr/share/fonts/truetype/msttcorefonts/Times_New_Roman_Italic.ttf');
    const boldFontBytes = fs.readFileSync('/usr/share/fonts/truetype/msttcorefonts/Times_New_Roman_Bold.ttf');
    const boldItalicFontBytes = fs.readFileSync('/usr/share/fonts/truetype/msttcorefonts/Times_New_Roman_Bold_Italic.ttf');

    for (const [degree, group] of Object.entries(degreeGroups)) {
      const templatePath = degreeTemplates[degree];
      if (!templatePath || !fs.existsSync(templatePath)) {
        unsupportedDegrees.push(degree);
        console.warn(`No template for degree: ${degree}`);
        continue;
      }

      const templateBytes = fs.readFileSync(templatePath);
      hasValidPages = true;

      for (const s of group) {
        const pdf = await PDFDocument.load(templateBytes);
        pdf.registerFontkit(fontkit);
        const timesNewRomanFont = await pdf.embedFont(regularFontBytes);
        const timesNewRomanItalicFont = await pdf.embedFont(italicFontBytes);
        const timesNewRomanBoldFont = await pdf.embedFont(boldFontBytes);
        const timesNewRomanBoldItalicFont = await pdf.embedFont(boldItalicFontBytes);
        const form = pdf.getForm();
        const page = pdf.getPages()[0];

        // Map Gender to He/She
        const upperGender = s.Gender ? s.Gender.toUpperCase() : '';
        const genderValue = upperGender === 'MALE' ? 'He' : (upperGender === 'FEMALE' ? 'She' : (s.Gender || 'N/A'));

        // Determine Gender 2 based on genderValue
        let gender2Value = '';
        if (genderValue.toLowerCase() === 'she') {
          gender2Value = 'her';
        } else if (genderValue.toLowerCase() === 'he') {
          gender2Value = 'his';
        }

        // Format Date to "September, 16th 2025"
        const dateValue = formatDate(s.Date);

        const fields = [
          { label: 'Name', value: s.Name || 'N/A', fontSize: 28 },
          { label: 'Rank', value: s.Rank || 'N/A', fontSize: 28 },
          { label: 'Semester', value: s.Semester || 'N/A', fontSize: 28 },
          { label: 'AcademicYear', value: s.AcademicYear || 'N/A', fontSize: 28 },
          { label: 'Gender', value: genderValue, fontSize: 18 },
          { label: 'Gender 2', value: gender2Value, fontSize: 18 },
          { label: 'Date', value: dateValue, fontSize: 7 }
        ];

        for (const fieldInfo of fields) {
          try {
            const field = form.getTextField(fieldInfo.label);
            field.setText(fieldInfo.value);
            field.setFontSize(fieldInfo.fontSize);
            let fontToUse;
            if (fieldInfo.label === 'Name') {
              fontToUse = timesNewRomanBoldFont;
            } else if (fieldInfo.label === 'Semester' || fieldInfo.label === 'AcademicYear') {
              fontToUse = timesNewRomanBoldItalicFont;
            } else if (fieldInfo.label === 'Gender' || fieldInfo.label === 'Gender 2') {
              fontToUse = timesNewRomanItalicFont;
            } else {
              fontToUse = timesNewRomanBoldItalicFont;
            }
            if (['Name', 'Rank', 'Semester'].includes(fieldInfo.label)) {
              field.setAlignment(TextAlignment.Center);
            }
            field.updateAppearances(fontToUse);
          } catch (e) {
            console.warn(`Field ${fieldInfo.label} not found or error:`, e);
          }
        }

        form.flatten();
        const [copiedPage] = await finalDoc.copyPages(pdf, [0]);
        finalDoc.addPage(copiedPage);
      }
    }

    if (!hasValidPages) {
      const message = unsupportedDegrees.length > 0
        ? `Currently There are No certificate Template For the Selected Degree: ${unsupportedDegrees.join(', ')}. Please Contact Administrator For Further Settings`
        : 'No valid students found for PDF generation';
      return res.status(400).json({ message });
    }

    const outputDir = '/opt/View/StudentTrackingSystem/server/generated_pdfs';
    if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
    const outputPath = path.join(outputDir, `student_certificates_${Date.now()}.pdf`);

    const pdfBytes = await finalDoc.save();
    fs.writeFileSync(outputPath, pdfBytes);
    console.log(`PDF saved to ${outputPath}`);

    const pdfUrl = `/generated_pdfs/${path.basename(outputPath)}`;
    let message = 'Certificates generated successfully';
    if (unsupportedDegrees.length > 0) {
      message += `. Note: Certificates could not be generated for degrees: ${unsupportedDegrees.join(', ')} due to missing templates. Please contact administrator.`;
    }
    res.json({ message, path: pdfUrl });

    // NOTE: Email sending has been removed. If you want to re-enable email reports later,
    // add a mailer and call it here.
    if (req.user?.userId) {
      console.log(`Certificate generation completed for user ${req.user.userId}. Email sending is disabled in this build.`);
    } else {
      console.error('User not authenticated');
    }
  } catch (error) {
    console.error('Error in triggerCertificateGeneration:', error);
    res.status(500).json({ message: 'Failed to generate certificates: ' + error.message });
  }
};

module.exports = {
  importCertificatesData,
  triggerCertificateGeneration,
  getCertificates,
  getTotalCount,
  getUniqueDegrees
};
