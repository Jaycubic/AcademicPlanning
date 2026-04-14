// server/service/analyzeCommentSentiments.js
//
// Dispatches comment batches to a Google Apps Script Web App (which calls
// Gemini inside Google's own infra — no VPS-level 403 issues).
// Results are returned asynchronously via webhook to /api/webhooks/sentiment.
//
// Required env vars:
//   APPS_SCRIPT_WEBHOOK_URL   – deployed Apps Script Web App URL
//   APP_WEBHOOK_CALLBACK_URL  – public URL of this server's webhook endpoint
//                               e.g. https://yourapp.com/api/webhooks/sentiment
//   WEBHOOK_SECRET            – shared secret to authenticate callbacks
//
// Usage:
//   const analyzeCommentSentiments = require('./analyzeCommentSentiments');
//   await analyzeCommentSentiments({ forceRerun: false });

const { Op }  = require('sequelize');
const { v4: uuidv4 } = require('uuid');
const EndTermSemFacultyFeedback = require('../models/EndTermSemFacultyFeedback');
const CommentAnalysis           = require('../models/CommentAnalysis');

// ── Config ────────────────────────────────────────────────────────────────────
const BATCH_SIZE  = 50;  // comments per Apps Script call (keep inside Gemini limits)
const BATCH_DELAY = 500; // ms between dispatches — we're not waiting for AI here, just HTTP sends

// ── Helpers ───────────────────────────────────────────────────────────────────
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── Main export ───────────────────────────────────────────────────────────────
/**
 * @param {object}  options
 * @param {boolean} options.forceRerun – if true, clears existing analyses then redispatches all
 * @returns {Promise<{
 *   success: boolean,
 *   message: string,
 *   dispatchedBatches?: number,
 *   totalComments?: number,
 *   skipped?: number,
 *   dispatchErrors?: number
 * }>}
 */
async function analyzeCommentSentiments({ forceRerun = false } = {}) {
  const tag = '[analyzeCommentSentiments]';
  console.log(`${tag} Starting... forceRerun=${forceRerun}`);

  // ── Guard: env vars ─────────────────────────────────────────────────────────
  const appsScriptUrl  = process.env.APPS_SCRIPT_WEBHOOK_URL;
  const callbackUrl    = process.env.APP_WEBHOOK_CALLBACK_URL;
  const webhookSecret  = process.env.WEBHOOK_SECRET;

  if (!appsScriptUrl || !callbackUrl || !webhookSecret) {
    const msg = 'Missing one or more required env vars: APPS_SCRIPT_WEBHOOK_URL, APP_WEBHOOK_CALLBACK_URL, WEBHOOK_SECRET';
    console.error(`${tag} ${msg}`);
    return { success: false, message: msg };
  }

  // ── Step 1: fetch all feedback rows with a non-blank comment ────────────────
  const allWithComments = await EndTermSemFacultyFeedback.findAll({
    attributes: ['id', 'comments'],
    where: {
      comments: {
        [Op.and]: [
          { [Op.not]: null },
          { [Op.ne]:  ''   },
        ],
      },
    },
    raw: true,
  });

  console.log(`${tag} ${allWithComments.length} rows have comments`);

  if (allWithComments.length === 0) {
    return { success: true, message: 'No rows with comments found.', dispatchedBatches: 0, skipped: 0 };
  }

  // Normalise field name ('comments' in model → 'comment' for processing)
  let toProcess = allWithComments.map((r) => ({ id: r.id, comment: r.comments }));
  let skippedCount = 0;

  // ── Step 2: skip-or-wipe logic ──────────────────────────────────────────────
  if (forceRerun) {
    await CommentAnalysis.destroy({ where: {} });
    console.log(`${tag} Cleared all existing comment_analysis rows for full rerun`);
  } else {
    const done    = await CommentAnalysis.findAll({ attributes: ['feedback_id'], raw: true });
    const doneSet = new Set(done.map((r) => r.feedback_id));
    const before  = toProcess.length;
    toProcess     = toProcess.filter((r) => !doneSet.has(r.id));
    skippedCount  = before - toProcess.length;
    console.log(`${tag} Skipping ${skippedCount} already-analysed; ${toProcess.length} to dispatch`);
  }

  if (toProcess.length === 0) {
    return {
      success:          true,
      message:          'All comments already analysed — nothing to do. Use forceRerun to redo.',
      dispatchedBatches: 0,
      skipped:          skippedCount,
    };
  }

  // ── Step 3: split into batches ──────────────────────────────────────────────
  const batches = [];
  for (let i = 0; i < toProcess.length; i += BATCH_SIZE) {
    batches.push(toProcess.slice(i, i + BATCH_SIZE));
  }
  console.log(`${tag} ${batches.length} batch(es) of up to ${BATCH_SIZE} to dispatch`);

  let dispatchedBatches = 0;
  let dispatchErrors    = 0;

  // ── Step 4: dispatch each batch to Apps Script ──────────────────────────────
  for (let bIdx = 0; bIdx < batches.length; bIdx++) {
    const batch   = batches[bIdx];
    const batchId = uuidv4(); // unique ID so the webhook can log/correlate per batch

    try {
      const response = await fetch(appsScriptUrl, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          batchId,
          callbackUrl,
          secret:   webhookSecret,
          comments: batch,           // [{ id, comment }, ...]
        }),
      });

      if (!response.ok) {
        const body = await response.text();
        throw new Error(`HTTP ${response.status}: ${body.slice(0, 300)}`);
      }

      const rawBody = await response.text();
      let respJson = {};
      try {
        respJson = JSON.parse(rawBody);
      } catch (e) {
        // Not JSON
      }

      console.log(
        `${tag} Batch ${bIdx + 1}/${batches.length} dispatched` +
        ` (batchId=${batchId}, size=${batch.length}, appsScriptOk=${respJson.ok ?? '?'})`
      );

      // DIAGNOSTIC LOG
      if (!respJson.ok) {
        console.warn(`${tag} [DIAGNOSTIC] Apps Script returned an error. RAW RESPONSE:`, rawBody.slice(0, 500));
        
        // If Gemini is rate-limiting us, we must wait and retry
        if (rawBody.includes('429') || rawBody.includes('Quota exceeded')) {
          console.warn(`${tag} Gemini Rate Limit hit ⚠️. Sleeping for 60 seconds and retrying this batch...`);
          await sleep(61000); // Wait just over 1 minute to clear the limit
          bIdx--; // Decrement index to strictly retry the SAME batch
          continue;
        } else {
          // If it's not a rate limit, throw so it logs as a dispatch error
          throw new Error('Apps Script Error: ' + rawBody.slice(0, 300));
        }
      }

      dispatchedBatches++;
    } catch (err) {
      console.error(`${tag} Batch ${bIdx + 1} dispatch failed:`, err.message);
      dispatchErrors++;
    }

    // Small delay between dispatches to avoid hammering Apps Script quotas
    if (bIdx < batches.length - 1) await sleep(BATCH_DELAY);
  }

  const message =
    `Dispatched ${dispatchedBatches}/${batches.length} batch(es) to Apps Script ` +
    `(${toProcess.length} comments). Skipped: ${skippedCount}. Dispatch errors: ${dispatchErrors}. ` +
    `Results will arrive asynchronously via webhook.`;

  console.log(`${tag} ${message}`);

  return {
    success:          dispatchErrors < batches.length,
    message,
    dispatchedBatches,
    totalComments:    toProcess.length,
    skipped:          skippedCount,
    dispatchErrors,
  };
}

module.exports = analyzeCommentSentiments;