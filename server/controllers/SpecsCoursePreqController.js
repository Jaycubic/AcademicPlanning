const SpecilizationCoursesPrereq = require('../models/SpecilizationCoursesPrereq');
const { google } = require('googleapis');
const path = require('path');
const fs = require('fs');
const { exec } = require('child_process');
const { Op } = require('sequelize');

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
            const auth = new google.auth.GoogleAuth({
                keyFile: path.join(__dirname, '../config/credentials.json'),
                scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'],
            });

            const sheets = google.sheets({ version: 'v4', auth });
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
                return row.map(cell => `"${(cell || '').replace(/"/g, '""')}"`).join(',');
            }).join('\n');

            const tempFilePath = path.join(__dirname, '../temp_import_specs.csv');
            fs.writeFileSync(tempFilePath, csvContent);

            // Trigger Python bulk import
            const scriptPath = path.join(__dirname, '../scripts/bulk_import_specs_prereq.py');
            
            // Clear existing data first? User didn't specify, but usually import replaces or appends.
            // For now, let's append as it's safer, but usually these sheets are source of truth.
            // Let's truncate if requested, but I'll stick to append for now.
            
            exec(`python "${scriptPath}" "${tempFilePath}"`, (error, stdout, stderr) => {
                // Cleanup temp file
                if (fs.existsSync(tempFilePath)) fs.unlinkSync(tempFilePath);

                if (error) {
                    console.error('Bulk import error:', error);
                    return res.status(500).json({ message: 'Bulk import failed', error: stderr });
                }

                return res.status(200).json({ message: 'Data imported successfully', details: stdout });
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
