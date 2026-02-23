// server/controllers/studyAbroadImportController.js
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { Op, QueryTypes } = require('sequelize');
const sequelize = require('../config/connection');
const StudyAbroad = require('../models/StudyAbroad');

// Configure multer for file uploads
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const tempDir = path.join(__dirname, '../temp/uploads');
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
            const pythonScript = path.join(__dirname, '../scripts/study_abroad_bulk_import.py');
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
    }
};

module.exports = studyAbroadImportController;
