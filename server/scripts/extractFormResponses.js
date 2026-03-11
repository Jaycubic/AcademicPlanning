#!/usr/bin/env node
// server/scripts/extractFormResponses.js
//
// Standalone script to:
//   1) Discover all Google Forms you own (via Drive API) — helps find the lost Form ID
//   2) Fetch all responses from a specific form (via Forms API)
//   3) Export responses to a timestamped .xlsx file (via exceljs)
//
// Usage:
//   node scripts/extractFormResponses.js                  # Phase 1: list all your forms
//   node scripts/extractFormResponses.js <FORM_ID>        # Phase 2: fetch responses & export xlsx
//
// Prerequisites:
//   - .env with GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, DB creds
//   - Google Forms API enabled in your Cloud Console
//   - Refresh token in the DB (app.users table)

require('dotenv').config();
const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const sequelize = require('../config/connection');
const { QueryTypes } = require('sequelize');
const ExcelJS = require('exceljs');
const path = require('path');
const https = require('https');

// ─── CONFIG ──────────────────────────────────────────────────────────────────
// The published form URL (used to try to resolve the real form ID)
const PUBLISHED_FORM_URL =
  'https://docs.google.com/forms/d/e/1FAIpQLScMGQtD0kN3dv6GlmLeRQHlStYwyiVC1vW01dOnCt6eETUAOg/viewform';

// ─── HELPERS ─────────────────────────────────────────────────────────────────

async function getRefreshToken() {
  const sql = `SELECT refresh_token FROM app.users WHERE email = :email AND refresh_token IS NOT NULL ORDER BY id DESC LIMIT 1`;
  const replacements = { email: 'jofrey.joseph@flame.edu.in' };
  const rows = await sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
  if (rows.length === 0) throw new Error('No user found with refresh_token');
  if (!rows[0].refresh_token) throw new Error('refresh_token is NULL');
  return rows[0].refresh_token;
}

function buildAuthClient(refreshToken) {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    throw new Error('Missing GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET in .env');
  }
  const client = new OAuth2Client(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET
  );
  client.setCredentials({ refresh_token: refreshToken });
  return client;
}

/**
 * Try to resolve the real Form ID from the published /e/... URL.
 * Google's published form page contains the real ID in the page source.
 */
async function tryResolveFormId() {
  return new Promise((resolve) => {
    console.log('\n🔍 Attempting to resolve real Form ID from published URL...');
    console.log(`   ${PUBLISHED_FORM_URL}\n`);

    https.get(PUBLISHED_FORM_URL, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (res) => {
      // Follow redirects
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        const redirectUrl = res.headers.location;
        console.log(`   Redirected to: ${redirectUrl}`);
        // Try to extract form ID from redirect URL
        const match = redirectUrl.match(/\/forms\/d\/([a-zA-Z0-9_-]+)/);
        if (match) {
          console.log(`   ✅ Resolved Form ID from redirect: ${match[1]}`);
          resolve(match[1]);
          return;
        }
      }

      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        // Try multiple patterns to find the real form ID in the HTML source
        const patterns = [
          /\/forms\/d\/([a-zA-Z0-9_-]{20,})\//,
          /"formId"\s*:\s*"([a-zA-Z0-9_-]{20,})"/,
          /FB_PUBLIC_LOAD_DATA_\s*=\s*.*?"([a-zA-Z0-9_-]{20,})"/,
          /data-formid="([a-zA-Z0-9_-]{20,})"/,
        ];
        for (const pattern of patterns) {
          const match = body.match(pattern);
          if (match) {
            console.log(`   ✅ Resolved Form ID from page source: ${match[1]}`);
            resolve(match[1]);
            return;
          }
        }
        console.log('   ❌ Could not resolve Form ID from published URL.');
        console.log('      Will fall back to listing all your forms via Drive API.\n');
        resolve(null);
      });
    }).on('error', (err) => {
      console.log(`   ❌ HTTP error: ${err.message}`);
      resolve(null);
    });
  });
}

// ─── PHASE 1: LIST ALL FORMS ────────────────────────────────────────────────

async function listAllForms(authClient) {
  console.log('\n📋 PHASE 1: Listing all Google Forms you own (via Drive API)...\n');
  const drive = google.drive({ version: 'v3', auth: authClient });

  let allFiles = [];
  let pageToken = null;

  do {
    const res = await drive.files.list({
      q: "mimeType='application/vnd.google-apps.form'",
      fields: 'nextPageToken, files(id, name, createdTime, modifiedTime, webViewLink)',
      pageSize: 100,
      orderBy: 'modifiedTime desc',
      pageToken: pageToken || undefined,
    });
    allFiles = allFiles.concat(res.data.files || []);
    pageToken = res.data.nextPageToken;
  } while (pageToken);

  if (allFiles.length === 0) {
    console.log('   No Google Forms found in your Drive.');
    return;
  }

  console.log(`   Found ${allFiles.length} Google Form(s):\n`);
  console.log('   ┌─────┬──────────────────────────────────────────────┬──────────────────────────────────────────────────┬────────────────────┐');
  console.log('   │  #  │ Form ID                                      │ Title                                            │ Last Modified      │');
  console.log('   ├─────┼──────────────────────────────────────────────┼──────────────────────────────────────────────────┼────────────────────┤');

  allFiles.forEach((f, i) => {
    const num = String(i + 1).padStart(3);
    const id = (f.id || '').padEnd(44);
    const name = (f.name || '').substring(0, 48).padEnd(48);
    const modified = (f.modifiedTime || '').substring(0, 18);
    console.log(`   │ ${num} │ ${id} │ ${name} │ ${modified} │`);
  });

  console.log('   └─────┴──────────────────────────────────────────────┴──────────────────────────────────────────────────┴────────────────────┘');
  console.log('\n   👉 Copy the Form ID from the table above and re-run:');
  console.log('      node scripts/extractFormResponses.js <FORM_ID>\n');
}

// ─── PHASE 2: FETCH RESPONSES & EXPORT XLSX ─────────────────────────────────

async function fetchAndExport(authClient, formId) {
  console.log(`\n📥 PHASE 2: Fetching responses for form: ${formId}\n`);

  const forms = google.forms({ version: 'v1', auth: authClient });

  // Step 1: Get form structure (questions)
  console.log('   Fetching form structure...');
  let formData;
  try {
    const formRes = await forms.forms.get({ formId });
    formData = formRes.data;
  } catch (err) {
    if (err.message && err.message.includes('not enabled')) {
      console.error('\n   ❌ Google Forms API is NOT enabled in your Cloud project.');
      console.error('      Enable it here: https://console.cloud.google.com/apis/library/forms.googleapis.com');
      process.exit(1);
    }
    throw err;
  }

  console.log(`   Form title: "${formData.info?.title || 'Untitled'}"`);

  // Build question map: questionId -> question title
  const questionMap = new Map(); // questionId -> { title, index }
  const orderedQuestionIds = [];

  if (formData.items) {
    formData.items.forEach((item, idx) => {
      if (item.questionItem) {
        const qId = item.questionItem.question?.questionId;
        if (qId) {
          questionMap.set(qId, {
            title: item.title || `Question ${idx + 1}`,
            index: idx,
          });
          orderedQuestionIds.push(qId);
        }
      }
      // Handle question groups (grids)
      if (item.questionGroupItem) {
        const questions = item.questionGroupItem.questions || [];
        questions.forEach((q, qIdx) => {
          const qId = q.questionId;
          if (qId) {
            const rowLabel = q.rowQuestion?.title || `Row ${qIdx + 1}`;
            questionMap.set(qId, {
              title: `${item.title || 'Grid'} - ${rowLabel}`,
              index: idx,
            });
            orderedQuestionIds.push(qId);
          }
        });
      }
    });
  }

  console.log(`   Found ${questionMap.size} question(s) in the form.`);

  // Step 2: Fetch all responses (with pagination)
  console.log('   Fetching responses...');
  let allResponses = [];
  let nextPageToken = null;

  do {
    const params = { formId, pageSize: 5000 };
    if (nextPageToken) params.pageToken = nextPageToken;

    const respRes = await forms.forms.responses.list(params);
    const responses = respRes.data.responses || [];
    allResponses = allResponses.concat(responses);
    nextPageToken = respRes.data.nextPageToken;
    console.log(`   ... fetched ${allResponses.length} response(s) so far`);
  } while (nextPageToken);

  if (allResponses.length === 0) {
    console.log('\n   ⚠️  No responses found for this form.');
    console.log('      The form may have never received responses, or they may have been deleted.');
    process.exit(0);
  }

  console.log(`\n   ✅ Total responses: ${allResponses.length}`);

  // Step 3: Build Excel
  console.log('   Building Excel file...');

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Form Responses');

  // Build headers: Timestamp, Respondent Email, then each question
  const headers = ['Timestamp', 'Respondent Email'];
  orderedQuestionIds.forEach((qId) => {
    headers.push(questionMap.get(qId).title);
  });

  // Also collect any question IDs that appear in responses but not in the form structure
  const extraQuestionIds = new Set();
  allResponses.forEach((resp) => {
    if (resp.answers) {
      Object.keys(resp.answers).forEach((qId) => {
        if (!questionMap.has(qId)) {
          extraQuestionIds.add(qId);
        }
      });
    }
  });
  extraQuestionIds.forEach((qId) => {
    headers.push(`Unknown Question (${qId})`);
    orderedQuestionIds.push(qId);
  });

  // Style header row
  const headerRow = sheet.addRow(headers);
  headerRow.font = { bold: true, size: 11 };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF4285F4' },
  };
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };

  // Add data rows
  allResponses.forEach((resp) => {
    const row = [];

    // Timestamp
    const ts = resp.lastSubmittedTime || resp.createTime || '';
    row.push(ts ? new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '');

    // Respondent email
    row.push(resp.respondentEmail || '');

    // Answers
    orderedQuestionIds.forEach((qId) => {
      const answer = resp.answers?.[qId];
      if (!answer) {
        row.push('');
        return;
      }

      // Extract text answers
      const textAnswers = answer.textAnswers?.answers || [];
      const values = textAnswers.map((a) => a.value || '').filter(Boolean);

      if (values.length === 0) {
        // Try file upload answers
        const fileAnswers = answer.fileUploadAnswers?.answers || [];
        const fileValues = fileAnswers.map((a) => a.fileId || a.fileName || '').filter(Boolean);
        row.push(fileValues.join(', '));
      } else {
        row.push(values.join(', '));
      }
    });

    sheet.addRow(row);
  });

  // Auto-fit column widths
  sheet.columns.forEach((column) => {
    let maxLength = 10;
    column.eachCell({ includeEmpty: true }, (cell) => {
      const len = cell.value ? String(cell.value).length : 0;
      if (len > maxLength) maxLength = Math.min(len, 60);
    });
    column.width = maxLength + 2;
  });

  // Freeze header row
  sheet.views = [{ state: 'frozen', ySplit: 1 }];

  // Save
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19);
  const filename = `form_responses_${timestamp}.xlsx`;
  const outputPath = path.join(__dirname, filename);

  await workbook.xlsx.writeFile(outputPath);
  console.log(`\n   📁 File saved: ${outputPath}`);
  console.log(`   📊 ${allResponses.length} responses × ${questionMap.size} questions`);
  console.log('\n   ✅ Done!\n');
}

// ─── MAIN ────────────────────────────────────────────────────────────────────

async function main() {
  try {
    // Auth
    console.log('🔑 Fetching refresh token from DB...');
    const refreshToken = await getRefreshToken();
    console.log('   ✅ Refresh token obtained.');

    const authClient = buildAuthClient(refreshToken);
    console.log('   Refreshing access token...');
    await authClient.getAccessToken();
    console.log('   ✅ Access token ready.\n');

    let formId = process.argv[2] || null;

    // If no form ID provided, try to resolve from published URL first
    if (!formId) {
      formId = await tryResolveFormId();
    }

    if (!formId) {
      // Fall back to listing all forms
      await listAllForms(authClient);
      await sequelize.close();
      process.exit(0);
    }

    // We have a form ID — fetch responses
    console.log(`   Using Form ID: ${formId}`);
    await fetchAndExport(authClient, formId);
    await sequelize.close();
    process.exit(0);
  } catch (err) {
    console.error('\n❌ Fatal error:', err.message);
    console.error(err.stack);
    await sequelize.close().catch(() => {});
    process.exit(1);
  }
}

main();
