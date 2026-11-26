// server/controllers/studyAbroadImportController.js
const { spawn } = require('child_process');
const path = require('path');
const { CONTROLLERS_DIR } = require('../runtime/paths'); // was __dirname (server/controllers)
const fs = require('fs');
const multer = require('multer');
const { Op, QueryTypes } = require('sequelize');
const sequelize = require('../config/connection');
const StudyAbroad = require('../models/StudyAbroad');
const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');

async function findUserRowWithRefreshToken() {
    const sql = `SELECT refresh_token FROM app.users WHERE email = :email AND refresh_token IS NOT NULL ORDER BY id DESC LIMIT 1`;
    const replacements = { email: "sandeep.yadav@flame.edu.in" };
    try {
        const rows = await sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
        if (rows.length === 0) {
            console.error('[StudyAbroadSheet] No user found with refresh_token for email:', replacements.email);
            return null;
        }
        return rows[0];
    } catch (error) {
        console.error('[StudyAbroadSheet] Error querying for refresh_token:', error);
        return null;
    }
}


// Configure multer for file uploads
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const tempDir = path.join(CONTROLLERS_DIR, '../temp/uploads');
        if (!fs.existsSync(tempDir)) {
            fs.mkdirSync(tempDir, { recursive: true });
        }
        cb(null, tempDir);
    },
    filename: (req, file, cb) => {
        cb(null, `study_abroad_${Date.now()}_${file.originalname}`);
    }
});

const upload = multer({ 
    storage,
    limits: { fileSize: 100 * 1024 * 1024 } // 100MB limit
}).single('file');

const studyAbroadImportController = {
    async importExcel(req, res) {
        upload(req, res, async (err) => {
            if (err) {
                console.error('Upload Error:', err);
                return res.status(500).json({ message: 'File upload failed', error: err.message });
            }

            if (!req.file) {
                return res.status(400).json({ message: 'No file uploaded' });
            }

            const filePath = req.file.path;
            const pythonScript = path.join(CONTROLLERS_DIR, '../scripts/study_abroad_bulk_import.py');
            const pythonCmd = process.platform === 'win32' ? 'python' : 'python3';

            console.log(`[StudyAbroadImport] Starting process for file: ${filePath}`);

            const pythonProcess = spawn(pythonCmd, [pythonScript, filePath], {
                env: {
                    ...process.env,
                    PYTHONIOENCODING: 'utf-8'
                }
            });

            let output = '';
            let errorOutput = '';

            pythonProcess.stdout.on('data', (data) => {
                output += data.toString();
                console.log(`[StudyAbroad Python]: ${data.toString().trim()}`);
            });

            pythonProcess.stderr.on('data', (data) => {
                const str = data.toString();
                errorOutput += str;
                console.error(`[StudyAbroad Python Error]: ${str.trim()}`);
            });

            pythonProcess.on('error', (err) => {
                console.error(`[StudyAbroad] Failed to start Python process:`, err);
                errorOutput += `\nFailed to start Python process: ${err.message}`;
            });

            pythonProcess.on('close', (code) => {
                try {
                    fs.unlinkSync(filePath);
                } catch (e) {
                    console.warn(`[StudyAbroad] Failed to cleanup file: ${filePath}`);
                }

                if (code === 0) {
                    res.json({ 
                        success: true, 
                        message: 'Study Abroad bulk import completed successfully. Records appended.', 
                        output: output.trim().split('\n')
                    });
                } else {
                    res.status(500).json({ 
                        success: false, 
                        message: `Bulk import failed (Exit Code ${code})`, 
                        error: errorOutput.trim(),
                    });
                }
            });
        });
    },

    async getAllStudyAbroad(req, res) {
        try {
            const page = parseInt(req.query.page) || 1;
            const limit = parseInt(req.query.limit) || 100;
            const offset = (page - 1) * limit;
            const search = req.query.search || '';
            const sortField = req.query.sortField || 'id';
            const sortDir = req.query.sortDir || 'DESC';

            let whereClause = '';
            const replacements = {};

            if (search) {
                whereClause += ' WHERE (LOWER("student_id") LIKE LOWER(:search) OR LOWER("course_code") LIKE LOWER(:search))';
                replacements.search = `%${search}%`;
            }

            // Exact match filters
            const columns = ['course_code', 'category', 'flame_course_mapped', 'batch'];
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

            const orderBy = ` ORDER BY "${sortField}" ${sortDir}`;
            const countQuery = `SELECT COUNT(*) as count FROM "app"."study_abroad" ${whereClause}`;
            const rowsQuery = `SELECT * FROM "app"."study_abroad" ${whereClause}${orderBy} LIMIT ${limit} OFFSET ${offset}`;

            const [countResult] = await sequelize.query(countQuery, { replacements, type: QueryTypes.SELECT });
            const rows = await sequelize.query(rowsQuery, { replacements, type: QueryTypes.SELECT });
            
            const count = parseInt(countResult.count);
            
            res.json({
                data: rows,
                total: count,
                page,
                pages: Math.ceil(count / limit),
            });

        } catch (error) {
            console.error('Error fetching study abroad data:', error);
            res.status(500).json({ message: 'Error fetching study abroad data', error: error.message });
        }
    },

    async getUnique(req, res) {
        try {
            const { column, search = '' } = req.query;
            const allowedColumns = ['course_code', 'category', 'flame_course_mapped', 'batch'];
            
            if (!allowedColumns.includes(column)) {
                return res.status(400).json({ message: 'Invalid column' });
            }
            
            let whereCond = `"${column}" IS NOT NULL`;
            const replacements = {};
            if (search) {
                whereCond += ` AND LOWER("${column}") LIKE LOWER(:search)`;
                replacements.search = `%${search}%`;
            }
            
            const query = `SELECT DISTINCT "${column}" as value FROM "app"."study_abroad" WHERE ${whereCond} ORDER BY "${column}"`;
            const values = await sequelize.query(query, { replacements, type: QueryTypes.SELECT });
            
            const unique = values.map(v => ({ value: v.value, label: v.value }));
            res.json(unique);
        } catch (error) {
            console.error('Error fetching unique values:', error);
            res.status(500).json({ message: 'Error fetching unique values', error: error.message });
        }
    },

    async importFromSheet(req, res) {
        try {
            if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
                return res.status(400).json({ success: false, message: "Missing GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET in env" });
            }

            const userRow = await findUserRowWithRefreshToken();
            if (!userRow) {
                return res.status(400).json({ success: false, message: "No user row with refresh_token found in DB" });
            }

            const refreshTok = userRow.refresh_token;
            if (!refreshTok) {
                return res.status(400).json({ success: false, message: "Found user row but refresh_token is NULL" });
            }

            const oAuth2Client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
            oAuth2Client.setCredentials({ refresh_token: refreshTok });

            try {
                await oAuth2Client.getAccessToken();
            } catch (e) {
                return res.status(400).json({ success: false, message: `Failed to refresh credentials: ${e.message}` });
            }

            const sheets = google.sheets({ version: 'v4', auth: oAuth2Client });
            let values;
            try {
                const result = await sheets.spreadsheets.values.get({
                    spreadsheetId: '1xEXmdzQXYjnxtqgs8hmmcw6o_RNZWdaKkh3w8FUSINI',
                    range: "StudyAbroad!A:Z",
                });
                values = result.data.values;
            } catch (e) {
                return res.status(400).json({ success: false, message: `Failed to fetch sheet data: ${e.message}` });
            }

            if (!values || values.length === 0) {
                return res.status(400).json({ success: false, message: "No data found in the sheet" });
            }

            const headers = values[0].map(h => h.trim());
            const headerMap = {};
            headers.forEach((h, i) => headerMap[h] = i);

            const columnMapping = {
                student_id: "Student ID",
                course_id: "Course ID",
                batch: "Batch",
                course_code: "Course Code",
                course_name: "Course Name",
                credits: "Credits",
                flame_course_mapped: "FLAME Course Mapped",
                category: "Category",
            };

            const missingColumns = Object.values(columnMapping).filter(c => headerMap[c] === undefined);
            if (missingColumns.length > 0) {
                return res.status(400).json({ success: false, message: `Missing required columns in sheet: ${missingColumns.join(', ')}` });
            }

            const dataRows = values.slice(1);
            if (dataRows.length === 0) {
                return res.status(400).json({ success: false, message: "No records found in the sheet to import" });
            }

            // Prepare data
            const rowsToInsert = [];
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

                // student_id is required
                if (!rowDict.student_id) return;

                rowsToInsert.push(rowDict);
            });

            console.log(`[StudyAbroadSheet] Prepared ${rowsToInsert.length} rows for insert.`);

            // Run in transaction: truncate then insert
            const transactionResult = await sequelize.transaction(async (t) => {
                // Truncate existing records
                await StudyAbroad.destroy({ where: {}, transaction: t });
                console.log('[StudyAbroadSheet] Existing records truncated.');

                let successCount = 0;
                let errorCount = 0;
                const errors = [];
                const MAX_ERRORS = Math.floor(rowsToInsert.length * 0.1);

                for (const rowData of rowsToInsert) {
                    try {
                        await StudyAbroad.create(rowData, { transaction: t });
                        successCount++;
                    } catch (rowError) {
                        errorCount++;
                        const errMsg = `Row student_id "${rowData.student_id}": ${rowError.message}`;
                        console.error(`[StudyAbroadSheet] ${errMsg}`);
                        errors.push(errMsg);
                        if (errorCount > MAX_ERRORS) {
                            throw new Error(`Too many errors (${errorCount}/${rowsToInsert.length}); rolling back. First error: ${errors[0]}`);
                        }
                    }
                }

                const total = successCount + errorCount;
                if (errorCount > 0) {
                    console.warn(`[StudyAbroadSheet] Partial: ${successCount}/${total} succeeded; ${errorCount} errors.`);
                    return { success: false, message: `Partial import: ${successCount}/${total} records. Errors: ${errors.slice(0, 5).join('; ')}` };
                }
                return { success: true, message: `Successfully imported ${successCount} records from Google Sheet.` };
            });

            if (transactionResult.success) {
                res.json(transactionResult);
            } else {
                res.status(400).json(transactionResult);
            }
        } catch (error) {
            console.error('[StudyAbroadSheet] Import failed:', error.message);
            res.status(500).json({ success: false, message: `Google Sheet import failed: ${error.message}` });
        }
    }
};

module.exports = studyAbroadImportController;
