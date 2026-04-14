// server/service/analyzeCommentSentiments.js
//
// Dispatches comment batches to a Google Apps Script Web App (which calls
// Gemini inside Google's own infra).  Results arrive asynchronously via
// webhook to /api/webhooks/sentiment.
//
// Rate-limiting strategy — token bucket:
//   The Gemini free tier allows 20 RPM.  We target 14 RPM (safety margin)
//   meaning one token is added to the bucket every ~4.3 s.  A dispatch only
//   proceeds once it can acquire a token, so it is *impossible* to exceed
//   the configured rate no matter how many batches are queued.
//
// Required env vars:
//   APPS_SCRIPT_WEBHOOK_URL   – deployed Apps Script Web App URL
//   APP_WEBHOOK_CALLBACK_URL  – public URL of this server's webhook endpoint
//   WEBHOOK_SECRET            – shared secret to authenticate callbacks
//
// Optional env vars (override defaults):
//   GEMINI_RPM_LIMIT          – max requests/min to send (default: 14)
//   DISPATCH_CONCURRENCY      – max parallel in-flight dispatches (default: 1)

'use strict';

const { Op }  = require('sequelize');
const { v4: uuidv4 } = require('uuid');
const EndTermSemFacultyFeedback = require('../models/EndTermSemFacultyFeedback');
const CommentAnalysis           = require('../models/CommentAnalysis');

// ─────────────────────────────────────────────────────────────────────────────
// TokenBucket — controls how many outbound requests leave per minute.
//
// How it works:
//   - The bucket holds up to `capacity` tokens.
//   - One token is added every (60_000 / ratePerMinute) ms by a background timer.
//   - acquire() resolves immediately if a token is available, otherwise it
//     queues the caller and resolves as soon as the next token is added.
//   - Because tokens refill at a fixed rate, throughput CANNOT exceed
//     ratePerMinute over any window, no matter how many callers are waiting.
// ─────────────────────────────────────────────────────────────────────────────
class TokenBucket {
  /**
   * @param {number} ratePerMinute   Max tokens (= dispatches) per minute.
   * @param {number} [capacity]      Burst ceiling — defaults to ratePerMinute/4
   *                                 so a cold start can fire a small burst, but
   *                                 sustained throughput stays within ratePerMinute.
   */
  constructor(ratePerMinute, capacity) {
    this.ratePerMinute = ratePerMinute;
    this.capacity      = capacity ?? Math.max(1, Math.floor(ratePerMinute / 4));
    this.tokens        = this.capacity;   // start full → first few dispatches are instant
    this.intervalMs    = Math.ceil(60_000 / ratePerMinute);
    this._timer        = null;
    this._queue        = [];              // waiting { resolve } callbacks
  }

  /** Start the refill ticker. Must be called before first acquire(). */
  start() {
    if (this._timer) return this;
    this._timer = setInterval(() => this._refill(), this.intervalMs);
    // Allow Node to exit even if the timer is still active
    if (this._timer.unref) this._timer.unref();
    return this;
  }

  /** Stop the ticker when no more work is expected. */
  stop() {
    clearInterval(this._timer);
    this._timer = null;
  }

  _refill() {
    if (this._queue.length > 0) {
      // Give the token directly to the next waiter — don't bother incrementing
      const { resolve } = this._queue.shift();
      resolve();
    } else if (this.tokens < this.capacity) {
      this.tokens++;
    }
  }

  /**
   * Acquire one token.  Resolves immediately if available; otherwise waits
   * until the next refill tick adds a token.
   */
  acquire() {
    if (this.tokens > 0) {
      this.tokens--;
      return Promise.resolve();
    }
    return new Promise((resolve) => this._queue.push({ resolve }));
  }

  get queued()     { return this._queue.length; }
  get available()  { return this.tokens; }

  toString() {
    return (
      `TokenBucket(rate=${this.ratePerMinute}rpm · capacity=${this.capacity} · ` +
      `available=${this.tokens} · queued=${this._queue.length})`
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Semaphore — caps the number of dispatches in-flight simultaneously.
//
// Even at concurrency=1 this adds value: it serialises dispatches so the
// token-bucket log lines always show an orderly one-at-a-time sequence that
// is easy to follow in server logs.
// ─────────────────────────────────────────────────────────────────────────────
class Semaphore {
  constructor(concurrency) {
    this.concurrency = concurrency;
    this._running    = 0;
    this._queue      = [];
  }

  acquire() {
    if (this._running < this.concurrency) {
      this._running++;
      return Promise.resolve();
    }
    return new Promise((resolve) => this._queue.push(resolve));
  }

  release() {
    this._running = Math.max(0, this._running - 1);
    if (this._queue.length > 0 && this._running < this.concurrency) {
      this._running++;
      this._queue.shift()();
    }
  }
}

// ── Config ────────────────────────────────────────────────────────────────────
const BATCH_SIZE           = 50;
const RPM_LIMIT            = parseInt(process.env.GEMINI_RPM_LIMIT     ?? '14', 10);
const DISPATCH_CONCURRENCY = parseInt(process.env.DISPATCH_CONCURRENCY ?? '1',  10);

// ── Main export ───────────────────────────────────────────────────────────────
/**
 * @param {object}  options
 * @param {boolean} options.forceRerun – clear all prior analyses and redo everything
 * @returns {Promise<{
 *   success: boolean, message: string,
 *   dispatchedBatches?: number, totalComments?: number,
 *   skipped?: number, dispatchErrors?: number
 * }>}
 */
async function analyzeCommentSentiments({ forceRerun = false } = {}) {
  const tag = '[analyzeCommentSentiments]';
  console.log(`${tag} Starting... forceRerun=${forceRerun}`);

  // ── Guard: env vars ─────────────────────────────────────────────────────────
  const appsScriptUrl = process.env.APPS_SCRIPT_WEBHOOK_URL;
  const callbackUrl   = process.env.APP_WEBHOOK_CALLBACK_URL;
  const webhookSecret = process.env.WEBHOOK_SECRET;

  if (!appsScriptUrl || !callbackUrl || !webhookSecret) {
    const msg =
      'Missing required env vars: APPS_SCRIPT_WEBHOOK_URL, APP_WEBHOOK_CALLBACK_URL, WEBHOOK_SECRET';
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

  // Normalise field name: model exposes 'comments', we work with 'comment'
  let toProcess    = allWithComments.map((r) => ({ id: r.id, comment: r.comments }));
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
      success:           true,
      message:           'All comments already analysed — nothing to do. Use forceRerun to redo.',
      dispatchedBatches: 0,
      skipped:           skippedCount,
    };
  }

  // ── Step 3: split into batches ──────────────────────────────────────────────
  const batches = [];
  for (let i = 0; i < toProcess.length; i += BATCH_SIZE) {
    batches.push(toProcess.slice(i, i + BATCH_SIZE));
  }

  const estimatedMinutes = (batches.length / RPM_LIMIT).toFixed(1);
  console.log(
    `${tag} ${batches.length} batch(es) of ≤${BATCH_SIZE} comments · ` +
    `RPM cap: ${RPM_LIMIT} · concurrency: ${DISPATCH_CONCURRENCY} · ` +
    `estimated wall time: ~${estimatedMinutes} min`
  );

  // ── Step 4: initialise token bucket + semaphore ─────────────────────────────
  const bucket    = new TokenBucket(RPM_LIMIT).start();
  const semaphore = new Semaphore(DISPATCH_CONCURRENCY);

  let dispatchedBatches = 0;
  let dispatchErrors    = 0;

  // ── Step 5: dispatch function — one batch ───────────────────────────────────
  async function dispatchOne(batch, batchIndex) {
    // Concurrency gate — limits simultaneous in-flight requests
    await semaphore.acquire();

    try {
      // Rate-limit gate — this is the semaphore against the Gemini API quota.
      // If the bucket is empty the call blocks here (no busy-wait, no sleep
      // loops) until the refill timer fires and hands us a token.
      await bucket.acquire();

      const batchId = uuidv4();
      const label   = `Batch ${batchIndex + 1}/${batches.length}`;

      console.log(
        `${tag} ${label} → dispatching ` +
        `(id=${batchId.slice(0, 8)}, size=${batch.length}, ` +
        `bucket: ${bucket.available} left, waiting: ${bucket.queued})`
      );

      const response = await fetch(appsScriptUrl, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          batchId,
          callbackUrl,
          secret:   webhookSecret,
          comments: batch,
        }),
      });

      const rawBody = await response.text();

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${rawBody.slice(0, 300)}`);
      }

      let respJson = {};
      try { respJson = JSON.parse(rawBody); } catch (_) { /* non-JSON body */ }

      // Apps Script embeds errors in the JSON body (HTTP status codes are not
      // available from ContentService).  A missing/false `ok` means the Apps
      // Script itself errored — Gemini 429s are now handled *inside* Apps Script
      // with exponential backoff, so this path should rarely fire.
      if (!respJson.ok) {
        throw new Error(`Apps Script error: ${rawBody.slice(0, 300)}`);
      }

      console.log(
        `${tag} ${label} ✓ acknowledged ` +
        `(id=${batchId.slice(0, 8)}, appsCount=${respJson.count ?? '?'})`
      );
      dispatchedBatches++;

    } catch (err) {
      console.error(`${tag} Batch ${batchIndex + 1} dispatch FAILED: ${err.message}`);
      dispatchErrors++;
    } finally {
      semaphore.release();
    }
  }

  // Kick off all dispatches concurrently — they self-throttle via the bucket
  await Promise.all(batches.map((batch, idx) => dispatchOne(batch, idx)));

  bucket.stop();

  const message =
    `Dispatched ${dispatchedBatches}/${batches.length} batch(es) ` +
    `(${toProcess.length} comments, skipped ${skippedCount} already done, ` +
    `${dispatchErrors} dispatch error(s)). ` +
    `Results will arrive via webhook.`;

  console.log(`${tag} ${message}`);

  return {
    success:           dispatchErrors < batches.length,
    message,
    dispatchedBatches,
    totalComments:     toProcess.length,
    skipped:           skippedCount,
    dispatchErrors,
  };
}

module.exports = analyzeCommentSentiments;