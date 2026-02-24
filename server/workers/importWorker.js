// server/workers/importWorker.js
const { Worker } = require('bullmq');
const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const format = require('fast-csv');
const sequelize = require('../config/connection');
const { QueryTypes } = require('sequelize');
const redis = require('redis');
const repairQueue = require('../queues/repairQueue');
require('dotenv').config();

const connection = {
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379'),
  password: process.env.REDIS_PASSWORD || undefined,
};

const redisClient = redis.createClient({
  url: `redis://${connection.host}:${connection.port}`,
  password: connection.password,
});
redisClient.connect().catch(err => console.error('Worker Redis Error:', err));

async function invalidateCache() {
  await redisClient.del('totalDegreeProgressAuditCount');
  const pageKeys = await redisClient.keys('degreeprogressaudit:page:*');
  if (pageKeys.length > 0) {
    await redisClient.del(...pageKeys);
  }
}

const worker = new Worker('importQueue', async (job) => {
  const { refreshToken, spreadsheetId, sheetName, fieldToHeader, dbFields } = job.data;
  
  console.log(`Starting import job ${job.id}`);
  await job.updateProgress(5);

  const oAuth2Client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
  oAuth2Client.setCredentials({ refresh_token: refreshToken });

  const sheets = google.sheets({ version: 'v4', auth: oAuth2Client });
  
  // 1. Fetch data from Google Sheets (Streaming rows isn't directly supported by Google Sheets API v4 easily without pagination)
  // We'll fetch the full range but the key optimization requested is streaming the CSV to disk.
  console.log(`[ImportWorker] Fetching data from range ${sheetName}!A:ZZ...`);
  const result = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${sheetName}!A:ZZ`,
  });

  const values = result.data.values || [];
  console.log(`[ImportWorker] Fetched ${values.length} rows (including headers)`);
  if (values.length === 0) throw new Error('No data found in sheet');

  await job.updateProgress(20);

  const headersOriginal = values[0];
  const headerMap = {};
  headersOriginal.forEach((h, i) => {
    const norm = h ? h.toString().trim().toLowerCase().replace(/[:\(\)\-\.\/\\]/g, ' ').replace(/\s+/g, ' ').trim() : '';
    if (norm) headerMap[norm] = i;
  });

  const rows = values.slice(1);
  await job.updateProgress(30);

  // 2. Stream to CSV
  const tempDir = path.join(__dirname, '../temp');
  if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
  const csvPath = path.join(tempDir, `degree_audit_job_${job.id}_${Date.now()}.csv`);
  
  const writeStream = fs.createWriteStream(csvPath);
  const csvStream = format.format({ headers: dbFields });
  csvStream.pipe(writeStream);

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const fullRowData = {};
    
    dbFields.forEach(dbField => {
      const headerKey = fieldToHeader[dbField];
      const expectedNorm = headerKey.toLowerCase().replace(/[:\(\)\-\.\/\\]/g, ' ').replace(/\s+/g, ' ').trim();
      const idx = headerMap[expectedNorm];
      
      if (idx !== undefined && row[idx] !== undefined && row[idx] !== null) {
        let val = row[idx].toString().trim();
        // Conversions
        if (['admission_date', 'start_date', 'end_date'].includes(dbField)) {
          const date = new Date(val);
          fullRowData[dbField] = isNaN(date.getTime()) ? '' : date.toISOString().split('T')[0];
        } else if (['gpa', 'cumulative_gpa', 'term_gpa', 'grade_points_course', 'program_grade_points', 'program_quality_points', 'cumulative_quality_points', 'quality_points', 'quality_points_transcript', 'term_grade_points', 'previous_quality_points'].includes(dbField)) {
          const parsed = parseFloat(val);
          fullRowData[dbField] = isNaN(parsed) ? '' : parsed;
        } else if (['total_required_credits', 'remaining_credits_required', 'program_credits_attempted', 'program_credits_earned', 'term_credits_attempted', 'term_credits_earned', 'term_credits_enrolled', 'cumulative_credits_attempted', 'previous_credits_attempted', 'course_credits_attempted', 'course_credits_earned', 'credits_offered'].includes(dbField)) {
          const parsed = parseInt(val, 10);
          fullRowData[dbField] = isNaN(parsed) ? '' : parsed;
        } else if (['ignore_credits_earned', 'ignore_gpa_calc', 'retake', 'manual_override'].includes(dbField)) {
          fullRowData[dbField] = val.toLowerCase() === 'true' ? 't' : 'f';
        } else {
          fullRowData[dbField] = val;
        }
      } else {
        if (['ignore_credits_earned', 'ignore_gpa_calc', 'retake', 'manual_override'].includes(dbField)) {
          fullRowData[dbField] = 'f';
        } else {
          fullRowData[dbField] = '';
        }
      }
    });
    
    // SKIP row if student_id or student_name is missing to avoid Not-Null violations (e.g. metadata/banner rows)
    if (!fullRowData.student_id || fullRowData.student_id.toString().trim() === '' || 
        !fullRowData.student_name || fullRowData.student_name.toString().trim() === '') {
      console.log(`Skipping row ${i} due to missing student_id or student_name`);
      continue;
    }
    
    csvStream.write(fullRowData);
    if (i % 200 === 0 || i === rows.length - 1) {
       const progressPercent = 30 + Math.floor((i / rows.length) * 50);
       await job.updateProgress({
         percent: progressPercent,
         processed: i + 1,
         total: rows.length,
         stage: 'Streaming to CSV'
       });
    }
  }

  csvStream.end();

  await new Promise((resolve, reject) => {
    writeStream.on('finish', resolve);
    writeStream.on('error', reject);
  });
  console.log(`[ImportWorker] CSV file created at: ${csvPath}. Size: ${fs.statSync(csvPath).size} bytes`);

  await job.updateProgress(75);

  // 3. Truncate and Import via Python
  const isPg = job.name === 'importPgDegreeAudit';
  const tableName = isPg ? 'app.pg_degree_progress_audit' : 'app.degreeprogressaudit';
  const pythonScriptBase = isPg ? 'pg_bulk_import.py' : 'bulk_import.py';
  
  console.log(`[ImportWorker] Truncating table ${tableName}...`);
  await sequelize.query(`TRUNCATE TABLE ${tableName} CASCADE;`);
  
  const pythonScript = path.join(__dirname, `../scripts/${pythonScriptBase}`);
  console.log(`[ImportWorker] Starting Python bulk import script: ${pythonScript}`);
  // Use python on Windows if python3 fails or just use python
  const pythonCmd = process.platform === 'win32' ? 'python' : 'python3';
  const pythonProcess = spawn(pythonCmd, [pythonScript, csvPath]);

  let pythonError = '';
  pythonProcess.stderr.on('data', (data) => {
    pythonError += data.toString();
    console.error(`Python stderr: ${data}`);
  });

  const exitCode = await new Promise((resolve) => {
    pythonProcess.on('close', resolve);
  });
  console.log(`[ImportWorker] Python process exited with code ${exitCode}`);

  if (exitCode !== 0) {
    throw new Error(`Python bulk import failed with code ${exitCode}. Error: ${pythonError}`);
  }

  // Cleanup: Delete the temp CSV file
  try {
    fs.unlinkSync(csvPath);
    console.log(`[ImportWorker] Cleaned up temp CSV file: ${csvPath}`);
  } catch (e) {
    console.warn(`[ImportWorker] Failed to delete temp CSV: ${e.message}`);
  }

  if (fs.existsSync(csvPath)) fs.unlinkSync(csvPath);

  await job.updateProgress(95);

  // 4. Cache Invalidation
  if (isPg) {
    await redisClient.del('totalPgDegreeProgressAuditCount');
    const pageKeys = await redisClient.keys('pgdegreeprogressaudit:page:*');
    if (pageKeys.length > 0) await redisClient.del(...pageKeys);
  } else {
    await invalidateCache();
  }

  // Trigger Academic Year Update based on job type
  try {
    if (isPg) {
      const { updatePgBatchAcademicYears } = require('../service/updatePgBatchAcademicYears');
      await updatePgBatchAcademicYears();
      console.log('[ImportWorker] Triggered PG BatchAcademicYears update successfully.');
    } else {
      const { updateBatchAcademicYears } = require('../service/updateBatchAcademicYears');
      await updateBatchAcademicYears();
      console.log('[ImportWorker] Triggered UG BatchAcademicYears update successfully.');
    }
  } catch (serviceErr) {
    console.warn(`[ImportWorker] Could not trigger ${isPg ? 'PG' : 'UG'} BatchAcademicYears update:`, serviceErr.message);
  }
  
  // Trigger cache refresh
  try {
    const startCacheJob = require('../service/cacheDegreeProgressAudit');
    if (typeof startCacheJob === 'function') {
      // The service file exports startCronJob by default, but we can call the cache function if exposed.
      // For now, the implementation plan says to refactor it.
    }
    } catch (e) {
      console.warn('Failed to trigger cache refresh:', e.message);
    }

    /*
    // Trigger Specialization Repair in background
    await repairQueue.add('repairSpecializationMapping', {});
    console.log('[ImportWorker] Triggered Specialization Repair job.');
    */

  console.log(`Import job ${job.id} completed successfully`);
  return { importedCount: rows.length };

}, { connection });

worker.on('active', (job) => {
  console.log(`[ImportWorker] Job ${job.id} is now ACTIVE`);
});

worker.on('completed', (job, returnvalue) => {
  console.log(`[ImportWorker] Job ${job.id} COMPLETED. Result:`, returnvalue);
});

worker.on('failed', (job, failedReason) => {
  console.error(`[ImportWorker] Job ${job.id} FAILED. Reason:`, failedReason);
});

worker.on('progress', (job, progress) => {
  if (typeof progress === 'object') {
     console.log(`[ImportWorker] Job ${job.id} Progress: ${progress.percent}% - ${progress.stage} (${progress.processed || 0}/${progress.total || '?'})`);
  } else {
     console.log(`[ImportWorker] Job ${job.id} Progress: ${progress}%`);
  }
});

console.log('BullMQ Import Worker started and listening for jobs...');

module.exports = worker;
