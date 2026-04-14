// server/service/analyzeCommentSentiments.js
//
// Reads comments from end_term_sem_faculty_feedback, calls Gemini in batches
// of BATCH_SIZE, and upserts results into comment_analysis.
//
// Usage:
//   const analyzeCommentSentiments = require('./analyzeCommentSentiments');
//   await analyzeCommentSentiments({ forceRerun: false });

const { GoogleGenerativeAI } = require('@google/generative-ai');
const { Op }                  = require('sequelize');
const EndTermSemFacultyFeedback = require('../models/EndTermSemFacultyFeedback');
const CommentAnalysis           = require('../models/CommentAnalysis');

// ── Config ────────────────────────────────────────────────────────────────────
const BATCH_SIZE    = 50;   // comments per Gemini call
const BATCH_DELAY   = 1200; // ms between batches (stay inside free-tier rate limits)
const MODEL_NAME    = 'gemini-2.5-flash-lite';
const VALID_LABELS  = new Set(['positive', 'neutral', 'negative']);

// ── Helpers ───────────────────────────────────────────────────────────────────
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Strip markdown fences that Gemini sometimes wraps around JSON output.
 */
function stripFences(text) {
  return text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/,        '')
    .trim();
}

/**
 * Call Gemini with one batch and return a parsed array of
 * [{ id: number, sentiment: string }, ...].
 * Throws on HTTP error or unparseable JSON.
 */
async function callGemini(model, batch) {
  const prompt = `
You are classifying student feedback comments about university faculty and courses.
Analyse each comment and assign exactly one sentiment label.

Label definitions:
- "positive"  → praise, satisfaction, appreciation, gratitude
- "negative"  → complaints, dissatisfaction, frustration, strong criticism
- "neutral"   → factual statements, mixed feelings, no clear sentiment, very short/empty text

Rules:
1. Return ONLY a valid JSON array — no explanation, no markdown, no trailing text.
2. Each element must have exactly two keys: "id" (integer) and "sentiment" (one of the three strings above).
3. Every id in the input must appear in the output, even if the comment is empty (label it "neutral").

Input:
${JSON.stringify(batch.map((r) => ({ id: r.id, comment: r.comment })))}
`.trim();

  const result = await model.generateContent(prompt);
  const raw    = result.response.text();
  const clean  = stripFences(raw);

  let parsed;
  try {
    parsed = JSON.parse(clean);
  } catch (e) {
    throw new Error(`Gemini returned non-JSON: ${clean.slice(0, 200)}`);
  }

  if (!Array.isArray(parsed)) {
    throw new Error(`Gemini response is not an array: ${clean.slice(0, 200)}`);
  }

  return parsed;
}

// ── Main export ───────────────────────────────────────────────────────────────
/**
 * @param {object}  options
 * @param {boolean} options.forceRerun  – if true, delete existing analyses and redo all
 * @param {boolean} options.background  – if true, don't await (fire-and-forget caller pattern)
 * @returns {Promise<{ success: boolean, message: string, processed?: number, skipped?: number, errors?: number }>}
 */
async function analyzeCommentSentiments({ forceRerun = false } = {}) {
  const tag = '[analyzeCommentSentiments]';
  console.log(`${tag} Starting... forceRerun=${forceRerun}`);

  // ── Guard: API key ──────────────────────────────────────────────────────────
  if (!process.env.GEMINI_API_KEY) {
    const msg = 'GEMINI_API_KEY is not set in environment variables';
    console.error(`${tag} ${msg}`);
    return { success: false, message: msg };
  }

  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  const model = genAI.getGenerativeModel({ model: MODEL_NAME });

  // ── Step 1: fetch all feedback rows that have a non-blank comment ───────────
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
    return { success: true, message: 'No rows with comments found.', processed: 0, skipped: 0 };
  }

  // Map to { id, comment } (normalise field name from model's 'comments')
  let toProcess = allWithComments.map((r) => ({ id: r.id, comment: r.comments }));

  // ── Step 2: skip-or-wipe logic ──────────────────────────────────────────────
  let skippedCount = 0;

  if (forceRerun) {
    await CommentAnalysis.destroy({ where: {} });
    console.log(`${tag} Cleared all existing comment_analysis rows for full rerun`);
  } else {
    const done = await CommentAnalysis.findAll({ attributes: ['feedback_id'], raw: true });
    const doneSet = new Set(done.map((r) => r.feedback_id));
    const before  = toProcess.length;
    toProcess     = toProcess.filter((r) => !doneSet.has(r.id));
    skippedCount  = before - toProcess.length;
    console.log(`${tag} Skipping ${skippedCount} already-analysed rows; ${toProcess.length} to process`);
  }

  if (toProcess.length === 0) {
    return {
      success:   true,
      message:   'All comments already analysed — nothing to do. Use forceRerun to redo.',
      processed: 0,
      skipped:   skippedCount,
    };
  }

  // ── Step 3: chunk into batches ──────────────────────────────────────────────
  const batches = [];
  for (let i = 0; i < toProcess.length; i += BATCH_SIZE) {
    batches.push(toProcess.slice(i, i + BATCH_SIZE));
  }
  console.log(`${tag} ${batches.length} batch(es) of up to ${BATCH_SIZE}`);

  let totalProcessed = 0;
  let totalErrors    = 0;

  // ── Step 4: process each batch ─────────────────────────────────────────────
  for (let bIdx = 0; bIdx < batches.length; bIdx++) {
    const batch = batches[bIdx];
    console.log(`${tag} Batch ${bIdx + 1}/${batches.length} (${batch.length} rows)`);

    let results;
    try {
      results = await callGemini(model, batch);
    } catch (err) {
      console.error(`${tag} Batch ${bIdx + 1} Gemini call failed:`, err.message);
      totalErrors += batch.length;
      // Continue to next batch — partial import is better than full abort
      if (bIdx < batches.length - 1) await sleep(BATCH_DELAY);
      continue;
    }

    // Build lookup: feedback_id → original comment text (for snapshot storage)
    const commentMap = Object.fromEntries(batch.map((r) => [r.id, r.comment]));

    // Upsert each result row
    for (const item of results) {
      const { id, sentiment } = item;

      if (!VALID_LABELS.has(sentiment)) {
        console.warn(`${tag} Unrecognised sentiment "${sentiment}" for id ${id} — skipping`);
        continue;
      }

      try {
        await CommentAnalysis.upsert(
          {
            feedback_id:  id,
            comment:      commentMap[id] ?? null,
            sentiment,
            analyzed_at:  new Date(),
            model_used:   MODEL_NAME,
          },
          { conflictFields: ['feedback_id'] },
        );
        totalProcessed++;
      } catch (dbErr) {
        console.error(`${tag} DB upsert failed for feedback_id=${id}:`, dbErr.message);
        totalErrors++;
      }
    }

    // Throttle between batches to respect Gemini rate limits
    if (bIdx < batches.length - 1) {
      await sleep(BATCH_DELAY);
    }
  }

  const message =
    `Analysis complete. Processed: ${totalProcessed}, Skipped: ${skippedCount}, Errors: ${totalErrors}.`;
  console.log(`${tag} ${message}`);

  return {
    success:   totalErrors < toProcess.length, // partial success still counts
    message,
    processed: totalProcessed,
    skipped:   skippedCount,
    errors:    totalErrors,
  };
}

module.exports = analyzeCommentSentiments;