// server/controllers/facultyController.js
const { Op, fn, col } = require('sequelize');
const redisClient = require('../utils/redisClient');
const sequelize = require('../config/connection');
const { DataTypes } = require('sequelize');
const Faculty = require('../models/Faculty');
const School = require('../models/School');
const Department = require('../models/Department');
const Area = require('../models/Area');
const { importSDAH } = require('./importSDAHController');
const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const { QueryTypes } = require('sequelize');
require('dotenv').config();
async function findUserRowWithRefreshToken() {
  const sql = `SELECT refresh_token FROM app.users WHERE email = :email AND refresh_token IS NOT NULL ORDER BY id DESC LIMIT 1`;
  const replacements = { email: 'sandeep.yadav@flame.edu.in' };
  try {
    const rows = await sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
    if (rows.length === 0) {
      console.error('No user found with refresh_token for email: sandeep.yadav@flame.edu.in');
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
    console.log(`Raw result for ${sheetName}:`, JSON.stringify(result, null, 2));
    const values = result?.data?.values || result?.values || [];
    console.log(`Fetched data for ${sheetName}:`, values.length > 0 ? `Values length: ${values.length}` : 'No data');
    if (values.length === 0) {
      console.warn(`No values in response for ${sheetName}`);
    }
    return values;
  } catch (e) {
    if (e.message.includes('This operation is not supported for this document')) {
      throw new Error(`Failed to read '${sheetName}' - likely a Google Doc instead of a Sheet. Open https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit and ensure it's a proper Google Sheets file with tabs named School, Department, Area, HOD, Faculty. Error: ${e.message}`);
    }
    console.error(`Detailed error for ${sheetName}:`, e);
    throw new Error(`Failed to fetch ${sheetName} sheet data: ${e.message}`);
  }
}
async function invalidateFacultyCache() {
  await redisClient.del('totalFacultyCount');
  const pageKeys = await redisClient.keys('faculty:page:*');
  if (pageKeys.length > 0) {
    await redisClient.del(...pageKeys);
  }
}
async function enrichFacultyRow(row) {
  const school = await School.findByPk(row.school_id);
  const department = await Department.findByPk(row.department_id);
  const area = await Area.findByPk(row.area_id);
  return {
    ...row.get ? row.get({ plain: true }) : row,
    school: school ? { id: school.id, name: school.description } : null,
    department: department ? { id: department.id, name: department.description } : null,
    area: area ? { id: area.id, name: area.name } : null,
  };
}
async function enrichFacultyRows(rows) {
  return await Promise.all(rows.map(enrichFacultyRow));
}
const facultyController = {
  async getAllFaculty(req, res) {
    try {
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 100;
      const offset = (page - 1) * limit;
      const search = req.query.search || '';
      const sortField = req.query.sortField || 'id';
      const sortDir = req.query.sortDir || 'ASC';
      // Build filters
      const filters = {};
      // Global search on employee_id, name, designation, reporting_manager
      if (search) {
        filters[Op.or] = [
          { employee_id: { [Op.iLike]: `%${search}%` } },
          { name: { [Op.iLike]: `%${search}%` } },
          { designation: { [Op.iLike]: `%${search}%` } },
          { reporting_manager: { [Op.iLike]: `%${search}%` } },
        ];
      }
      // Column filters for active, designation, and new ones: regular_visiting, address, workload (exact matches)
      const columns = ['active', 'designation', 'regular_visiting', 'address', 'workload'];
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
      // FK filters (school, department, area by ID)
      if (req.query.school) {
        const vals = req.query.school.split(',');
        const schoolIds = vals.map(id => parseInt(id)).filter(id => !isNaN(id));
        const hasBlank = vals.includes('');
        const colFilter = [];
        if (schoolIds.length > 0) {
          colFilter.push({ [Op.in]: schoolIds });
        }
        if (hasBlank) {
          colFilter.push({ [Op.is]: null });
        }
        if (colFilter.length > 0) {
          filters.school_id = { [Op.or]: colFilter };
        }
      }
      if (req.query.department) {
        const vals = req.query.department.split(',');
        const deptIds = vals.map(id => parseInt(id)).filter(id => !isNaN(id));
        const hasBlank = vals.includes('');
        const colFilter = [];
        if (deptIds.length > 0) {
          colFilter.push({ [Op.in]: deptIds });
        }
        if (hasBlank) {
          colFilter.push({ [Op.is]: null });
        }
        if (colFilter.length > 0) {
          filters.department_id = { [Op.or]: colFilter };
        }
      }
      if (req.query.area) {
        const vals = req.query.area.split(',');
        const areaIds = vals.map(id => parseInt(id)).filter(id => !isNaN(id));
        const hasBlank = vals.includes('');
        const colFilter = [];
        if (areaIds.length > 0) {
          colFilter.push({ [Op.in]: areaIds });
        }
        if (hasBlank) {
          colFilter.push({ [Op.is]: null });
        }
        if (colFilter.length > 0) {
          filters.area_id = { [Op.or]: colFilter };
        }
      }
      // Order
      const order = [[sortField, sortDir]];
      // Always query DB and enrich to ensure names are displayed
      const { count, rows } = await Faculty.findAndCountAll({
        where: filters,
        limit,
        offset,
        order,
      });
      const enrichedRows = await enrichFacultyRows(rows);
      res.json({
        data: enrichedRows,
        total: count,
        page,
        pages: Math.ceil(count / limit),
      });
      // Trigger cache refresh in background if no filters/search
      if (Object.keys(filters).length === 0 && !search) {
        require('../service/cacheFaculty')();
      }
    } catch (error) {
      console.error('Error fetching faculty:', error);
      res.status(500).json({ message: 'Error fetching faculty', error: error.message });
    }
  },
  async getUnique(req, res) {
    try {
      const { column, search = '' } = req.query;
      const allowedColumns = ['active', 'designation', 'school', 'department', 'area', 'regular_visiting', 'address', 'workload'];
      if (!allowedColumns.includes(column)) {
        return res.status(400).json({ message: 'Invalid column' });
      }
      let unique = [];
      if (column === 'active') {
        const values = await Faculty.findAll({
          attributes: [[col('active'), 'value']],
          raw: true,
        });
        const distinctValues = [...new Set(values.map(v => v.value))];
        unique = distinctValues.map(v => ({ value: v, label: v === 'true' ? 'Active' : 'Inactive' }));
      } else if (['designation', 'regular_visiting', 'address', 'workload'].includes(column)) {
        const conds = [{ [column]: { [Op.ne]: null } }];
        if (search) {
          if (column === 'workload') {
            conds.push(sequelize.where(sequelize.cast(sequelize.col(column), 'varchar'), { [Op.iLike]: `%${search}%` }));
          } else {
            conds.push({ [column]: { [Op.iLike]: `%${search}%` } });
          }
        }
        const values = await Faculty.findAll({
          attributes: [[fn('DISTINCT', col(column)), 'value']],
          where: { [Op.and]: conds },
          raw: true,
        });
        unique = values.map(v => ({ value: v.value, label: String(v.value) }));
      } else if (column === 'school') {
        if (search) {
          const values = await sequelize.query(`
            SELECT DISTINCT s.id as value, s.description as label
            FROM app.school s
            INNER JOIN app.faculty f ON f.school_id = s.id
            WHERE s.description ILIKE :search
            ORDER BY s.description
          `, {
            replacements: { search: `%${search}%` },
            type: QueryTypes.SELECT
          });
          unique = values.map(v => ({ value: parseInt(v.value), label: v.label }));
        } else {
          const values = await sequelize.query(`
            SELECT DISTINCT s.id as value, s.description as label
            FROM app.school s
            INNER JOIN app.faculty f ON f.school_id = s.id
            ORDER BY s.description
          `, {
            type: QueryTypes.SELECT
          });
          unique = values.map(v => ({ value: parseInt(v.value), label: v.label }));
        }
      } else if (column === 'department') {
        if (search) {
          const values = await sequelize.query(`
            SELECT DISTINCT d.id as value, d.description as label
            FROM app.department d
            INNER JOIN app.faculty f ON f.department_id = d.id
            WHERE d.description ILIKE :search
            ORDER BY d.description
          `, {
            replacements: { search: `%${search}%` },
            type: QueryTypes.SELECT
          });
          unique = values.map(v => ({ value: parseInt(v.value), label: v.label }));
        } else {
          const values = await sequelize.query(`
            SELECT DISTINCT d.id as value, d.description as label
            FROM app.department d
            INNER JOIN app.faculty f ON f.department_id = d.id
            ORDER BY d.description
          `, {
            type: QueryTypes.SELECT
          });
          unique = values.map(v => ({ value: parseInt(v.value), label: v.label }));
        }
      } else if (column === 'area') {
        if (search) {
          const values = await sequelize.query(`
            SELECT DISTINCT a.id as value, a.name as label
            FROM app.area a
            INNER JOIN app.faculty f ON f.area_id = a.id
            WHERE a.name ILIKE :search
            ORDER BY a.name
          `, {
            replacements: { search: `%${search}%` },
            type: QueryTypes.SELECT
          });
          unique = values.map(v => ({ value: parseInt(v.value), label: v.label }));
        } else {
          const values = await sequelize.query(`
            SELECT DISTINCT a.id as value, a.name as label
            FROM app.area a
            INNER JOIN app.faculty f ON f.area_id = a.id
            ORDER BY a.name
          `, {
            type: QueryTypes.SELECT
          });
          unique = values.map(v => ({ value: parseInt(v.value), label: v.label }));
        }
      }
      unique.sort((a, b) => a.label.localeCompare(b.label));
      res.json(unique);
    } catch (error) {
      console.error('Error fetching unique values:', error);
      res.status(500).json({ message: 'Error fetching unique values', error: error.message });
    }
  },
  async getAllSchools(req, res) {
    try {
      const schools = await School.findAll({
        attributes: ['id', [col('description'), 'name']],
        order: [[col('description'), 'ASC']],
      });
      res.json(schools);
    } catch (error) {
      console.error('Error fetching schools:', error);
      res.status(500).json({ message: 'Error fetching schools', error: error.message });
    }
  },
  async getAllDepartments(req, res) {
    try {
      const departments = await Department.findAll({
        attributes: ['id', [col('description'), 'name']],
        order: [[col('description'), 'ASC']],
      });
      res.json(departments);
    } catch (error) {
      console.error('Error fetching departments:', error);
      res.status(500).json({ message: 'Error fetching departments', error: error.message });
    }
  },
  async getAllAreas(req, res) {
    try {
      const areas = await Area.findAll({
        attributes: ['id', 'name'],
        order: [['name', 'ASC']]
      });
      res.json(areas);
    } catch (error) {
      console.error('Error fetching areas:', error);
      res.status(500).json({ message: 'Error fetching areas', error: error.message });
    }
  },
  async createFaculty(req, res) {
    try {
      const {
        employee_id, name, designation, school_id, reporting_manager, department_id, area_id, active,
        sfdcid, email, mobile, regular_visiting, pan_card_number, pan_card_attachment,
        aadhar_card_number, aadhar_card_attachment, gst_number, company_name, self_photo,
        address, cancel_cheque_copy, workload
      } = req.body;
      if (!employee_id || !name || !designation || !reporting_manager || active === undefined) {
        return res.status(400).json({ message: 'Missing required fields: employee_id, name, designation, reporting_manager, active' });
      }
      const existingFaculty = await Faculty.findOne({ where: { employee_id } });
      if (existingFaculty) {
        return res.status(400).json({ message: 'Employee ID already exists' });
      }
      const newFaculty = await Faculty.create({
        employee_id,
        name,
        designation,
        school_id,
        reporting_manager,
        department_id,
        area_id,
        active: active ? 'true' : 'false',
        // New optional fields
        sfdcid,
        email,
        mobile,
        regular_visiting,
        pan_card_number,
        pan_card_attachment,
        aadhar_card_number,
        aadhar_card_attachment,
        gst_number,
        company_name,
        self_photo,
        address,
        cancel_cheque_copy,
        workload,
      });
      // Refresh cache after write
      require('../service/cacheFaculty')();
      res.status(201).json({ message: 'Faculty created successfully', faculty: newFaculty });
    } catch (error) {
      if (error.name === 'SequelizeUniqueConstraintError') {
        return res.status(400).json({ message: 'Employee ID already exists' });
      }
      console.error('Error creating faculty:', error);
      res.status(500).json({ message: 'Error creating faculty', error: error.message });
    }
  },
  async getFacultyById(req, res) {
    try {
      const { id } = req.params;
      const faculty = await Faculty.findByPk(id);
      if (!faculty) {
        return res.status(404).json({ message: 'Faculty not found' });
      }
      const enriched = await enrichFacultyRow(faculty);
      res.json(enriched);
    } catch (error) {
      console.error('Error fetching faculty:', error);
      res.status(500).json({ message: 'Error fetching faculty', error: error.message });
    }
  },
  async updateFaculty(req, res) {
    try {
      const { id } = req.params;
      const {
        employee_id, name, designation, school_id, reporting_manager, department_id, area_id, active,
        sfdcid, email, mobile, regular_visiting, pan_card_number, pan_card_attachment,
        aadhar_card_number, aadhar_card_attachment, gst_number, company_name, self_photo,
        address, cancel_cheque_copy, workload
      } = req.body;
      const faculty = await Faculty.findByPk(id);
      if (!faculty) {
        return res.status(404).json({ message: 'Faculty not found' });
      }
      const updateData = {};
      if (employee_id !== undefined) updateData.employee_id = employee_id;
      if (name !== undefined) updateData.name = name;
      if (designation !== undefined) updateData.designation = designation;
      if (school_id !== undefined) updateData.school_id = school_id;
      if (reporting_manager !== undefined) updateData.reporting_manager = reporting_manager;
      if (department_id !== undefined) updateData.department_id = department_id;
      if (area_id !== undefined) updateData.area_id = area_id;
      if (active !== undefined) updateData.active = active ? 'true' : 'false';
      // New optional fields
      if (sfdcid !== undefined) updateData.sfdcid = sfdcid;
      if (email !== undefined) updateData.email = email;
      if (mobile !== undefined) updateData.mobile = mobile;
      if (regular_visiting !== undefined) updateData.regular_visiting = regular_visiting;
      if (pan_card_number !== undefined) updateData.pan_card_number = pan_card_number;
      if (pan_card_attachment !== undefined) updateData.pan_card_attachment = pan_card_attachment;
      if (aadhar_card_number !== undefined) updateData.aadhar_card_number = aadhar_card_number;
      if (aadhar_card_attachment !== undefined) updateData.aadhar_card_attachment = aadhar_card_attachment;
      if (gst_number !== undefined) updateData.gst_number = gst_number;
      if (company_name !== undefined) updateData.company_name = company_name;
      if (self_photo !== undefined) updateData.self_photo = self_photo;
      if (address !== undefined) updateData.address = address;
      if (cancel_cheque_copy !== undefined) updateData.cancel_cheque_copy = cancel_cheque_copy;
      if (workload !== undefined) updateData.workload = workload;
      await faculty.update(updateData);
      // Refresh cache after write
      require('../service/cacheFaculty')();
      const updated = await Faculty.findByPk(id);
      const enriched = await enrichFacultyRow(updated);
      res.json({ message: 'Faculty updated successfully', faculty: enriched });
    } catch (error) {
      if (error.name === 'SequelizeUniqueConstraintError') {
        return res.status(400).json({ message: 'Employee ID already exists' });
      }
      console.error('Error updating faculty:', error);
      res.status(500).json({ message: 'Error updating faculty', error: error.message });
    }
  },
  async deleteFaculty(req, res) {
    try {
      const { id } = req.params;
      const faculty = await Faculty.findByPk(id);
      if (!faculty) {
        return res.status(404).json({ message: 'Faculty not found' });
      }
      await faculty.destroy();
      // Refresh cache after write
      require('../service/cacheFaculty')();
      res.json({ message: 'Faculty deleted successfully' });
    } catch (error) {
      console.error('Error deleting faculty:', error);
      res.status(500).json({ message: 'Error deleting faculty', error: error.message });
    }
  },
  async importFacultySheet(req, res) {
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
      return res.status(400).json({ message: "Missing GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET in env" });
    }
    if (!process.env.SHEET_ID) {
      return res.status(400).json({ message: "Missing SHEET_ID in env. Set it to '1xEXmdzQXYjnxtqgs8hmmcw6o_RNZWdaKkh3w8FUSINI' or your working spreadsheet ID." });
    }
    const spreadsheetId = process.env.SHEET_ID;
    try {
      // Check if supporting tables have data
      const schoolCount = await School.count();
      const deptCount = await Department.count();
      const areaCount = await Area.count();
      if (schoolCount === 0 && deptCount === 0 && areaCount === 0) {
        console.log('No data in supporting tables, importing SDAH first...');
        const sdaResponse = await importSDAH();
        if (!sdaResponse.success) {
          return res.status(400).json({ message: sdaResponse.message });
        }
      }
      // Get maps for references with case-insensitive keys
      const schools = await School.findAll({ attributes: ['id', 'description'], raw: true });
      const schoolMap = {};
      schools.forEach(s => {
        const desc = s.description ? s.description.toString().trim().toLowerCase() : '';
        if (desc) schoolMap[desc] = s.id;
      });
      const depts = await Department.findAll({ attributes: ['id', 'description'], raw: true });
      const deptMap = {};
      depts.forEach(d => {
        const desc = d.description ? d.description.toString().trim().toLowerCase() : '';
        if (desc) deptMap[desc] = d.id;
      });
      const areas = await Area.findAll({ attributes: ['id', 'name'], raw: true });
      const areaMap = {};
      areas.forEach(a => {
        const name = a.name ? a.name.toString().trim().toLowerCase() : '';
        if (name) areaMap[name] = a.id;
      });
      // Get current faculty names for mapping
      const currentFaculty = await Faculty.findAll({ attributes: ['name'], raw: true });
      const nameMap = {};
      currentFaculty.forEach(f => {
        const key = f.name ? f.name.toString().trim().toLowerCase() : '';
        if (key) nameMap[key] = f.name;
      });
      console.log('School map keys count:', Object.keys(schoolMap).length);
      console.log('First few school map keys:', Object.keys(schoolMap).slice(0, 5));
      console.log('Department map keys count:', Object.keys(deptMap).length);
      console.log('First few department map keys:', Object.keys(deptMap).slice(0, 5));
      console.log('Area map keys count:', Object.keys(areaMap).length);
      console.log('First few area map keys:', Object.keys(areaMap).slice(0, 5));
      console.log('Name map keys count:', Object.keys(nameMap).length);
      if (Object.keys(schoolMap).length === 0 || Object.keys(deptMap).length === 0 || Object.keys(areaMap).length === 0) {
        return res.status(400).json({ message: 'Supporting tables are empty after import attempt.' });
      }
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
      // Fetch and log available sheet names for debugging
      let availableSheets;
      try {
        availableSheets = await getSheetNames(oAuth2Client, spreadsheetId);
      } catch (e) {
        return res.status(400).json({ message: e.message });
      }
      const requiredSheets = ['Faculty'];
      const missingSheets = requiredSheets.filter(name => !availableSheets.includes(name));
      if (missingSheets.length > 0) {
        return res.status(400).json({ message: `Missing required sheet tabs in the spreadsheet: ${missingSheets.join(', ')}. Available sheets: ${availableSheets.join(', ')}. Check https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit for exact tab names (case-sensitive, no extra spaces).` });
      }
      // Read Faculty sheet
      let facultyData;
      try {
        facultyData = await readSheetData(oAuth2Client, spreadsheetId, 'Faculty');
      } catch (e) {
        return res.status(400).json({ message: e.message });
      }
      if (!facultyData || facultyData.length === 0) {
        return res.status(400).json({ message: "No data found in the Faculty sheet" });
      }
      const facultyHeadersOriginal = facultyData[0];
      const headerMap = {};
      facultyHeadersOriginal.forEach((h, i) => {
        const trimmedLower = h ? h.toString().trim().toLowerCase() : '';
        headerMap[trimmedLower] = i;
      });
      const facultyRows = facultyData.slice(1);
      if (facultyRows.length === 0) {
        return res.status(400).json({ message: "No records found in the Faculty sheet to import" });
      }
      // Define field to header mapping
      const fieldToHeader = {
        employee_id: 'employeeid',
        name: 'faculty name',
        designation: 'designation',
        school: 'school',
        reporting_manager: 'reporting manager',
        department: 'department',
        area: 'area',
        sfdcid: 'sfdcid',
        email: 'email',
        mobile: 'mobile',
        regular_visiting: 'regular/visiting',
        pan_card_number: 'pan card number',
        pan_card_attachment: 'pan card attachment',
        aadhar_card_number: 'aadhar card number',
        aadhar_card_attachment: 'aadhar card attachment',
        gst_number: 'gst number',
        company_name: 'company name',
        self_photo: 'self photo',
        address: 'address',
        cancel_cheque_copy: 'cancel cheque copy',
        active: 'active',
        workload: 'workload',
      };
      // Validate required columns
      const requiredFields = ['employee_id', 'name', 'designation', 'school', 'reporting_manager', 'department', 'area', 'active'];
      const missingFaculty = requiredFields.filter(c => headerMap[fieldToHeader[c]] === undefined);
      if (missingFaculty.length > 0) {
        console.error('Missing Faculty columns:', missingFaculty);
        return res.status(400).json({ message: `Missing required columns in Faculty sheet: ${missingFaculty.join(', ')}. Available columns: ${facultyHeadersOriginal.map(h => h ? h.toString().trim() : '').join(', ')}` });
      }
      // Validate rows, collect errors
      const errors = [];
      for (const [idx, row] of facultyRows.entries()) {
        const rowDict = {};
        requiredFields.forEach(c => {
          const headerKey = fieldToHeader[c];
          const i = headerMap[headerKey];
          const val = row[i];
          rowDict[c] = val ? val.toString().trim() : '';
        });
        const employee_id = rowDict.employee_id;
        const name = rowDict.name;
        const designation = rowDict.designation;
        const schoolVal = rowDict.school;
        const reporting_manager = rowDict.reporting_manager;
        const departmentVal = rowDict.department;
        const areaVal = rowDict.area;
        const activeVal = rowDict.active;
        const rowNum = idx + 2;
        let rowValid = true;
        if (!employee_id || !name || !designation || !schoolVal || !reporting_manager || !departmentVal || !areaVal || !activeVal) {
          errors.push(`Row ${rowNum} in Faculty sheet: Required fields cannot be null or empty.`);
          rowValid = false;
        } else {
          const lowerSchool = schoolVal.toLowerCase().trim();
          const lowerDept = departmentVal.toLowerCase().trim();
          const lowerArea = areaVal.toLowerCase().trim();
          if (!schoolMap[lowerSchool]) {
            errors.push(`Row ${rowNum} in Faculty sheet: The value "${schoolVal}" for school does not exist.`);
            rowValid = false;
          } else if (!deptMap[lowerDept]) {
            errors.push(`Row ${rowNum} in Faculty sheet: The value "${departmentVal}" for department does not exist.`);
            rowValid = false;
          } else if (!areaMap[lowerArea]) {
            errors.push(`Row ${rowNum} in Faculty sheet: The value "${areaVal}" for area does not exist.`);
            rowValid = false;
          }
        }
      }
      if (errors.length > 0) {
        // Return validation errors without proceeding to DB operations
        console.error('Validation errors:', errors);
        return res.status(400).json({
          message: `Validation failed. ${errors.length} error(s) found. Import aborted.`,
          errors // Send errors array for frontend display
        });
      }
      console.log(`${facultyRows.length} rows validated successfully. Proceeding to upsert.`);
      // Proceed to upsert in transaction (no truncate)
      let insertedCount = 0;
      let updatedCount = 0;
      await sequelize.transaction(async (t) => {
        for (const [idx, row] of facultyRows.entries()) {
          // Build full row data
          const fullRowData = {};
          Object.keys(fieldToHeader).forEach(dbField => {
            const headerKey = fieldToHeader[dbField];
            const i = headerMap[headerKey];
            if (i !== undefined) {
              const val = row[i];
              fullRowData[dbField] = val ? val.toString().trim() : null;
            } else {
              fullRowData[dbField] = null;
            }
          });
          // Standardize name using mapping
          if (fullRowData.name) {
            const lowerName = fullRowData.name.toLowerCase().trim();
            fullRowData.name = nameMap[lowerName] || fullRowData.name;
          }
          // Standardize reporting_manager using mapping
          if (fullRowData.reporting_manager) {
            const lowerRM = fullRowData.reporting_manager.toLowerCase().trim();
            fullRowData.reporting_manager = nameMap[lowerRM] || fullRowData.reporting_manager;
          }
          // Map FKs
          const lowerSchool = fullRowData.school ? fullRowData.school.toLowerCase().trim() : null;
          const school_id = lowerSchool ? schoolMap[lowerSchool] : null;
          const lowerDept = fullRowData.department ? fullRowData.department.toLowerCase().trim() : null;
          const department_id = lowerDept ? deptMap[lowerDept] : null;
          const lowerArea = fullRowData.area ? fullRowData.area.toLowerCase().trim() : null;
          const area_id = lowerArea ? areaMap[lowerArea] : null;
          // Handle active
          fullRowData.active = fullRowData.active ? (['y', 'yes'].includes(fullRowData.active.toLowerCase()) ? 'true' : 'false') : 'false';
          // Prepare upsert data
          const upsertData = {
            employee_id: fullRowData.employee_id,
            name: fullRowData.name,
            designation: fullRowData.designation,
            school_id,
            reporting_manager: fullRowData.reporting_manager,
            department_id,
            area_id,
            active: fullRowData.active,
            sfdcid: fullRowData.sfdcid,
            email: fullRowData.email,
            mobile: fullRowData.mobile,
            regular_visiting: fullRowData.regular_visiting,
            pan_card_number: fullRowData.pan_card_number,
            pan_card_attachment: fullRowData.pan_card_attachment,
            aadhar_card_number: fullRowData.aadhar_card_number,
            aadhar_card_attachment: fullRowData.aadhar_card_attachment,
            gst_number: fullRowData.gst_number,
            company_name: fullRowData.company_name,
            self_photo: fullRowData.self_photo,
            address: fullRowData.address,
            cancel_cheque_copy: fullRowData.cancel_cheque_copy,
            workload: fullRowData.workload,
          };
          try {
            console.log(`Upserting row ${idx + 2}: employee_id=${upsertData.employee_id}, school_id=${school_id}, dept_id=${department_id}, area_id=${area_id}`);
            const result = await Faculty.upsert(upsertData, { transaction: t });
            const isNew = result[1];
            if (isNew) {
              insertedCount++;
            } else {
              updatedCount++;
            }
          } catch (upsertError) {
            console.error(`Specific error upserting row ${idx + 2} (employee_id: ${upsertData.employee_id}):`, upsertError);
            throw new Error(`Failed to upsert row ${idx + 2} (employee_id: ${upsertData.employee_id}): ${upsertError.message}. Check if foreign key constraints are violated or data types match.`);
          }
        }
      });
      console.log(`Successfully upserted: ${insertedCount} inserted, ${updatedCount} updated.`);
      console.log('Transaction committed successfully.');
      await invalidateFacultyCache();
      require('../service/cacheFaculty')();
      const response = {
        message: `Successfully upserted Faculty records: ${insertedCount} inserted, ${updatedCount} updated.`,
        inserted: insertedCount,
        updated: updatedCount,
        total: insertedCount + updatedCount,
        skipped: 0
      };
      res.json(response);
    } catch (e) {
      console.error('Import error in facultyController.importFacultySheet:', e);
      res.status(500).json({ message: `Failed to import Faculty: ${e.message}` });
    }
  },
};
module.exports = facultyController;