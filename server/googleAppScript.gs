// ╔══════════════════════════════════════════════════════════════════════════╗
// ║  Google Apps Script — Code.gs                                           ║
// ║                                                                          ║
// ║  This script IS the "Workspace Studio Agent".                            ║
// ║  It runs entirely inside Google's infrastructure, so Gemini calls        ║
// ║  never go through your VPS — no 403 issues.                              ║
// ║                                                                          ║
// ║  SETUP (one-time):                                                       ║
// ║    1. Open script.google.com → New project → paste this file             ║
// ║    2. Project Settings → Script Properties → add GEMINI_API_KEY          ║
// ║    3. Deploy → New deployment → Web App                                  ║
// ║         Execute as: Me                                                   ║
// ║         Who has access: Anyone                                           ║
// ║    4. Copy the Web App URL → set as APPS_SCRIPT_WEBHOOK_URL in .env      ║
// ╚══════════════════════════════════════════════════════════════════════════╝

const MODEL = 'gemini-2.5-flash';

// ---------------------------------------------------------------------------
// doPost — entry point for all POST requests from your Node.js service
// ---------------------------------------------------------------------------
function doPost(e) {
  try {
    const payload = JSON.parse(e.postData.contents);
    const { batchId, callbackUrl, secret, comments } = payload;

    // Basic validation
    if (!batchId || !callbackUrl || !secret || !Array.isArray(comments) || comments.length === 0) {
      return jsonResponse({ error: 'Invalid payload — required: batchId, callbackUrl, secret, comments[]' }, 400);
    }

    Logger.log(`doPost — batchId=${batchId}, comments=${comments.length}`);

    // Call Gemini (synchronous — Apps Script has a 6-min execution limit per
    // invocation, but 50-row batches complete well within a few seconds)
    const results = callGemini(comments);

    Logger.log(`doPost — Gemini returned ${results.length} results for batchId=${batchId}`);

    // POST results back to the Node.js webhook
    const callbackPayload = JSON.stringify({ batchId, secret, results });

    const callbackResp = UrlFetchApp.fetch(callbackUrl, {
      method:          'post',
      contentType:     'application/json',
      payload:         callbackPayload,
      muteHttpExceptions: true,
    });

    Logger.log(`Callback to Node.js — HTTP ${callbackResp.getResponseCode()}`);

    return jsonResponse({ ok: true, batchId, count: results.length });

  } catch (err) {
    Logger.log('doPost ERROR: ' + err.message + '\n' + err.stack);
    return jsonResponse({ error: err.message }, 500);
  }
}

// ---------------------------------------------------------------------------
// doGet — health check (lets you verify deployment is live)
// ---------------------------------------------------------------------------
function doGet(e) {
  return jsonResponse({ status: 'ok', model: MODEL, ts: new Date().toISOString() });
}

// ---------------------------------------------------------------------------
// callGemini — sends one batch to the Gemini API and returns labelled results
// ---------------------------------------------------------------------------
function callGemini(comments) {
  const apiKey = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
  if (!apiKey) throw new Error('GEMINI_API_KEY not set in Script Properties');

  const prompt = [
    'You are classifying student feedback comments about university faculty and courses.',
    'Analyse each comment and assign exactly one sentiment label.',
    '',
    'Label definitions:',
    '- "positive"  → praise, satisfaction, appreciation, gratitude',
    '- "negative"  → complaints, dissatisfaction, frustration, strong criticism',
    '- "neutral"   → factual statements, mixed feelings, no clear sentiment, very short/empty text',
    '',
    'Rules:',
    '1. Return ONLY a valid JSON array — no explanation, no markdown, no trailing text.',
    '2. Each element must have exactly two keys: "id" (integer) and "sentiment" (one of the three strings above).',
    '3. Every id in the input must appear in the output, even if the comment is empty (label it "neutral").',
    '',
    'Input:',
    JSON.stringify(comments.map(function(r) { return { id: r.id, comment: r.comment }; })),
  ].join('\n');

  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + MODEL + ':generateContent?key=' + apiKey;

  const response = UrlFetchApp.fetch(url, {
    method:          'post',
    contentType:     'application/json',
    payload:         JSON.stringify({
      contents:        [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.1, maxOutputTokens: 8192 },
    }),
    muteHttpExceptions: true,
  });

  if (response.getResponseCode() !== 200) {
    throw new Error('Gemini HTTP ' + response.getResponseCode() + ': ' + response.getContentText().slice(0, 400));
  }

  const json  = JSON.parse(response.getContentText());
  const raw   = json.candidates[0].content.parts[0].text;
  const clean = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim();

  var parsed;
  try {
    parsed = JSON.parse(clean);
  } catch (e) {
    throw new Error('Gemini returned non-JSON: ' + clean.slice(0, 300));
  }

  if (!Array.isArray(parsed)) {
    throw new Error('Gemini response is not an array: ' + clean.slice(0, 300));
  }

  // Attach the original comment text to each result so Node.js can snapshot it
  // without a DB join on write
  var commentMap = {};
  comments.forEach(function(r) { commentMap[r.id] = r.comment; });

  return parsed.map(function(item) {
    return {
      id:        item.id,
      sentiment: item.sentiment,
      comment:   commentMap[item.id] || null,
    };
  });
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function jsonResponse(data, statusCode) {
  // Apps Script ContentService doesn't support custom HTTP status codes,
  // but we embed the status in the JSON body for the caller to check.
  var body = JSON.stringify(Object.assign({ _status: statusCode || 200 }, data));
  return ContentService
    .createTextOutput(body)
    .setMimeType(ContentService.MimeType.JSON);
}