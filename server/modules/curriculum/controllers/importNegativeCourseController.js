// server/controllers/importNegativeCourseController.js
const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const sequelize = require('../../../config/connection');
const { QueryTypes } = require('sequelize');
const NegativePrerequisite = require('../../../models/NegativePrerequisite');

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

async function importNegativeCourseData({ persist = true } = {}) {
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
        return { success: false, message: "Missing GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET in env" };
    }
    const userRow = await findUserRowWithRefreshToken();
    if (!userRow) {
        return { success: false, message: "No user row with refresh_token found in DB" };
    }
    const refreshTok = userRow.refresh_token;
    if (!refreshTok) {
        return { success: false, message: "Found user row but refresh_token is NULL" };
    }
    const oAuth2Client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
    oAuth2Client.setCredentials({ refresh_token: refreshTok });
    try {
        await oAuth2Client.getAccessToken();
    } catch (e) {
        return { success: false, message: `Failed to refresh credentials: ${e.message}` };
    }
    const sheets = google.sheets({ version: 'v4', auth: oAuth2Client });
    let values;
    try {
        const result = await sheets.spreadsheets.values.get({
            spreadsheetId: '1xEXmdzQXYjnxtqgs8hmmcw6o_RNZWdaKkh3w8FUSINI',
            range: "NegativeCrossListing!A:Z",
        });
        values = result.data.values;
    } catch (e) {
        return { success: false, message: `Failed to fetch sheet data: ${e.message}` };
    }
    if (!values || values.length === 0) {
        return { success: false, message: "No data found in the sheet" };
    }
    const headers = values[0].map(h => h.trim());
    const headerMap = {};
    headers.forEach((h, i) => headerMap[h] = i);

    const columnMapping = {
        batch: "Batch",
        major: "Major",
        minor: "Minor",
        course_code: "Course_code",
        negative_prerequisites: "NegativePrerequisites"
    };

    const missingColumns = Object.values(columnMapping).filter(c => headerMap[c] === undefined);
    if (missingColumns.length > 0) {
        return { success: false, message: `The following required columns are missing: ${missingColumns.join(', ')}.` };
    }

    const dataRows = values.slice(1);
    if (dataRows.length === 0) {
        return { success: false, message: "No records found in the sheet to import" };
    }

    let upsertDataList = [];
    dataRows.forEach((row, idx) => {
        if (!row || row.length === 0 || !row.some(cell => cell && typeof cell === 'string' && cell.trim())) return;
        const rowDict = {};
        Object.keys(columnMapping).forEach(key => {
            const sheetColName = columnMapping[key];
            const colIdx = headerMap[sheetColName];
            const val = row[colIdx];
            rowDict[key] = (val === undefined || val === null) ? '' : val.toString().trim();
        });
        upsertDataList.push(rowDict);
    });

    if (upsertDataList.length === 0) {
        return { success: false, message: "No valid records found in the sheet to import" };
    }

    // Ensure bidirectional / vice-versa reciprocal entries
    const rowMap = new Map();
    for (const r of upsertDataList) {
        const cleanCourse = (r.course_code || '').trim().toUpperCase();
        if (!cleanCourse) continue;
        const key = `${r.batch || ''}::${r.major || ''}::${r.minor || ''}::${cleanCourse}`.toUpperCase();
        const conflicts = (r.negative_prerequisites || '').split(/[,/]/).map(c => c.trim().toUpperCase()).filter(Boolean);
        if (rowMap.has(key)) {
            const existing = rowMap.get(key);
            const merged = Array.from(new Set([
                ...(existing.negative_prerequisites || '').split(/[,/]/).map(c => c.trim().toUpperCase()).filter(Boolean),
                ...conflicts,
            ])).join(', ');
            existing.negative_prerequisites = merged;
        } else {
            rowMap.set(key, { ...r, course_code: cleanCourse, negative_prerequisites: conflicts.join(', ') });
        }
    }

    // Generate reciprocal rules: for MKTG201 -> ADBR201, also create ADBR201 -> MKTG201
    const entries = Array.from(rowMap.values());
    for (const r of entries) {
        const mainCode = (r.course_code || '').trim().toUpperCase();
        const conflicts = (r.negative_prerequisites || '').split(/[,/]/).map(c => c.trim().toUpperCase()).filter(Boolean);
        for (const conflict of conflicts) {
            if (conflict === mainCode) continue;
            const recipKey = `${r.batch || ''}::${r.major || ''}::${r.minor || ''}::${conflict}`.toUpperCase();
            if (rowMap.has(recipKey)) {
                const existing = rowMap.get(recipKey);
                const existingConflicts = (existing.negative_prerequisites || '').split(/[,/]/).map(c => c.trim().toUpperCase()).filter(Boolean);
                if (!existingConflicts.includes(mainCode)) {
                    existingConflicts.push(mainCode);
                    existing.negative_prerequisites = existingConflicts.join(', ');
                }
            } else {
                rowMap.set(recipKey, {
                    batch: r.batch,
                    major: r.major || '',
                    minor: r.minor || '',
                    course_code: conflict,
                    negative_prerequisites: mainCode,
                });
            }
        }
    }
    upsertDataList = Array.from(rowMap.values());

    if (!persist) {
        return {
            success: true,
            message: `Successfully fetched ${upsertDataList.length} records from the sheet.`,
            records: upsertDataList,
        };
    }

    try {
        const transactionResult = await sequelize.transaction(async (t) => {
            // Clear existing records
            await NegativePrerequisite.destroy({ where: {}, transaction: t });

            let successCount = 0;
            for (const rowData of upsertDataList) {
                await NegativePrerequisite.create(rowData, { transaction: t });
                successCount++;
            }
            return { success: true, message: `Successfully imported ${successCount} records.` };
        });
        return transactionResult;
    } catch (e) {
        console.error('[ImportNegativeCourse] Transaction failed:', e.message);
        return { success: false, message: `Failed to sync data into DB: ${e.message}` };
    }
}

module.exports = { importNegativeCourseData };
