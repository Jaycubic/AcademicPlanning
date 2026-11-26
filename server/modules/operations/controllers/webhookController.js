// server/controllers/webhookController.js
//
// Receives asynchronous sentiment results posted back by the Google Apps Script
// agent after it has called Gemini inside Google's own infrastructure.
//
// POST /api/webhooks/sentiment
//   Body: { secret, batchId, results: [{ id, sentiment, comment }, ...] }
//
// Security: shared WEBHOOK_SECRET validated on every request.
// The response is sent immediately (HTTP 202) and DB writes happen async
// so Apps Script is never kept waiting.

const CommentAnalysis = require('../../../models/CommentAnalysis');
const { safeEqual } = require('../../../utils/safeEqual');

const VALID_LABELS = new Set(['positive', 'neutral', 'negative']);

// ── POST /api/webhooks/sentiment ──────────────────────────────────────────────
async function handleSentimentCallback(req, res) {
  const tag = '[webhook.sentiment]';

  const { secret, batchId, results } = req.body ?? {};

  // ── 1. Authenticate ─────────────────────────────────────────────────────────
  if (!safeEqual(secret, process.env.WEBHOOK_SECRET)) {
    console.warn(`${tag} Unauthorized callback — batchId=${batchId ?? 'none'}`);
    return res.status(401).json({ error: 'Unauthorized' });
  }

  // ── 2. Basic payload validation ─────────────────────────────────────────────
  if (!Array.isArray(results) || results.length === 0) {
    console.warn(`${tag} Invalid payload — results must be a non-empty array (batchId=${batchId})`);
    return res.status(400).json({ error: 'results must be a non-empty array' });
  }

  console.log(`${tag} Received batchId=${batchId}, ${results.length} result(s)`);

  // ── 3. Acknowledge immediately — do not block the Apps Script caller ─────────
  res.status(202).json({ received: true, batchId, count: results.length });

  // ── 4. Persist results asynchronously ───────────────────────────────────────
  let saved   = 0;
  let skipped = 0;
  let errors  = 0;

  for (const item of results) {
    const { id, sentiment, comment } = item;

    if (typeof id === 'undefined' || id === null) {
      console.warn(`${tag} Item missing id — skipping:`, JSON.stringify(item));
      skipped++;
      continue;
    }

    if (!VALID_LABELS.has(sentiment)) {
      console.warn(`${tag} Unrecognised sentiment "${sentiment}" for feedback_id=${id} — skipping`);
      skipped++;
      continue;
    }

    try {
      await CommentAnalysis.upsert(
        {
          feedback_id:  id,
          comment:      comment ?? null,
          sentiment,
          analyzed_at:  new Date(),
          model_used:   'gemini-via-apps-script',
        },
        { conflictFields: ['feedback_id'] }
      );
      saved++;
    } catch (dbErr) {
      console.error(`${tag} DB upsert failed for feedback_id=${id}:`, dbErr.message);
      errors++;
    }
  }

  console.log(
    `${tag} Batch ${batchId} complete — saved=${saved}, skipped=${skipped}, errors=${errors}`
  );
}

module.exports = { handleSentimentCallback };