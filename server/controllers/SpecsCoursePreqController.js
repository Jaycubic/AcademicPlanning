const SpecilizationCoursesPrereq = require('../models/SpecilizationCoursesPrereq');
const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const path = require('path');
const { CONTROLLERS_DIR } = require('../runtime/paths'); // was __dirname (server/controllers)
const fs = require('fs');
const { spawn } = require('child_process');
const { Op, QueryTypes } = require('sequelize');
const sequelize = require('../config/connection');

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


class SpecsCoursePreqController {
    async getPrereqs(req, res) {
        try {
            const { page = 1, limit = 100, search = '' } = req.query;
            const offset = (page - 1) * limit;

            const where = {};
            if (search) {
                where.course_code = { [Op.iLike]: `%${search}%` };
            }

            const { count, rows } = await SpecilizationCoursesPrereq.findAndCountAll({
                where,
                limit: parseInt(limit),
                offset: parseInt(offset),
                order: [['created_at', 'DESC']]
            });

            return res.status(200).json({
                data: rows,
                total: count,
                page: parseInt(page),
                pages: Math.ceil(count / limit)
            });
        } catch (error) {
            console.error('Error fetching specs prereqs:', error);
            return res.status(500).json({ message: 'Internal server error' });
        }
    }

    async importFromSheet(req, res) {
        try {
            if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
                return res.status(500).json({ message: "Missing GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET in env" });
            }
            const userRow = await findUserRowWithRefreshToken();
            if (!userRow) {
                return res.status(500).json({ message: "No user row with refresh_token found in DB" });
            }
            const refreshTok = userRow.refresh_token;
            if (!refreshTok) {
                return res.status(500).json({ message: "Found user row but refresh_token is NULL" });
            }

            const oAuth2Client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
            oAuth2Client.setCredentials({ refresh_token: refreshTok });

            try {
                await oAuth2Client.getAccessToken();
            } catch (e) {
                return res.status(500).json({ message: `Failed to refresh credentials: ${e.message}` });
            }

            const sheets = google.sheets({ version: 'v4', auth: oAuth2Client });

            const spreadsheetId = process.env.GOOGLE_SHEET_ID; // Ensure this is set
            const range = 'CoreCoursePrereq!A2:I'; // Assuming A1 is header

            const response = await sheets.spreadsheets.values.get({
                spreadsheetId,
                range,
            });

            const rows = response.data.values;
            if (!rows || rows.length === 0) {
                return res.status(404).json({ message: 'No data found in sheet' });
            }

            // Transform rows to CSV for bulk import
            const csvContent = rows.map(row => {
                // Map columns: Batch, Semester, Course Code, Course Name, Credits, Major, Minor, Pre-required Course, Area
                const paddedRow = [];
                for(let i = 0; i < 9; i++) {
                    const cell = row[i] || '';
                    paddedRow.push(`"${cell.replace(/"/g, '""')}"`);
                }
                return paddedRow.join(',');
            }).join('\n');

            const tempFilePath = path.join(CONTROLLERS_DIR, '../temp_import_specs.csv');
            fs.writeFileSync(tempFilePath, csvContent);

            // Trigger Python bulk import
            const scriptPath = path.join(CONTROLLERS_DIR, '../scripts/bulk_import_specs_prereq.py');
            
            // Clear existing data first? User didn't specify, but usually import replaces or appends.
            // For now, let's append as it's safer, but usually these sheets are source of truth.
            const pythonCmd = process.platform === 'win32' ? 'python' : 'python3';
            const pythonProcess = spawn(pythonCmd, [scriptPath, tempFilePath], {
                env: { ...process.env, PYTHONIOENCODING: 'utf-8' }
            });

            let output = '';
            let errorOutput = '';

            pythonProcess.stdout.on('data', (data) => {
                output += data.toString();
            });

            pythonProcess.stderr.on('data', (data) => {
                errorOutput += data.toString();
            });

            pythonProcess.on('close', (code) => {
                // Cleanup temp file
                if (fs.existsSync(tempFilePath)) fs.unlinkSync(tempFilePath);

                if (code === 0) {
                    return res.status(200).json({ 
                        message: 'Data imported successfully', 
                        details: output.trim().split('\n') 
                    });
                } else {
                    console.error('Bulk import execution error:', errorOutput);
                    return res.status(500).json({ 
                        message: `Bulk import failed (Code ${code})`, 
                        error: errorOutput.trim() || 'Unknown python error',
                        details: output.trim() || null
                    });
                }
            });

        } catch (error) {
            console.error('Error importing from sheet:', error);
            return res.status(500).json({ message: 'Internal server error' });
        }
    }

    async updatePrereq(req, res) {
        try {
            const { id } = req.params;
            const updateData = req.body;
            
            const prereq = await SpecilizationCoursesPrereq.findByPk(id);
            if (!prereq) {
                return res.status(404).json({ message: 'Record not found' });
            }

            await prereq.update(updateData);
            return res.status(200).json({ message: 'Record updated successfully', data: prereq });
        } catch (error) {
            console.error('Error updating specs prereq:', error);
            return res.status(500).json({ message: 'Internal server error' });
        }
    }
}

module.exports = new SpecsCoursePreqController();
