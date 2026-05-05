// importEndTermSemFacultyFeedbackController.js
// Lean HTTP handler. All heavy work is delegated to feedbackImportWorker.js
// via BullMQ so the Express server is never blocked.
//
// POST /feedback/import
//   → 202 Accepted + { jobId, statusUrl }
//
// GET  /feedback/import/job/:id/status
//   → { jobId, state, progress, result?, error? }

'use strict';

const { enqueueFeedbackImport, getImportJob } = require('../queues/feedbackImportQueue');

// ---------------------------------------------------------------- -----------
// Handler: trigger import
// ---------------------------------------------------------------------------
const importEndTermSemFacultyFeedbackData = async (req, res) => {
  // Validate environment before queueing anything
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return res.status(400).json({
      message: 'Missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET in environment',
    });
  }

  try {
    const job = await enqueueFeedbackImport(req.user?.userId);

    return res.status(202).json({
      message:   'Feedback import job queued successfully',
      jobId:     job.id,
      statusUrl: `/feedback/import/job/${job.id}/status`,
    });
  } catch (e) {
    console.error('[Controller] Failed to enqueue feedback import:', e);
    return res.status(500).json({ message: 'Failed to queue import: ' + e.message });
  }
};

// ---------------------------------------------------------------------------
// Handler: poll job status  GET /feedback/import/job/:id/status
// ---------------------------------------------------------------------------
const getImportJobStatus = async (req, res) => {
  const { id } = req.params;
  if (!id) return res.status(400).json({ message: 'Job ID is required' });

  try {
    const job = await getImportJob(id);
    if (!job) return res.status(404).json({ message: `Job ${id} not found` });

    const state    = await job.getState();
    const progress = job.progress ?? 0;

    const response = { jobId: id, state, progress };

    if (state === 'completed') {
      response.result = job.returnvalue; // { success, totalImported, numQuestions, message }
    } else if (state === 'failed') {
      response.error = job.failedReason;
    }

    return res.json(response);
  } catch (e) {
    console.error('[Controller] getImportJobStatus error:', e);
    return res.status(500).json({ message: 'Error fetching job status: ' + e.message });
  }
};

// ---------------------------------------------------------------------------
module.exports = {
  importEndTermSemFacultyFeedbackData,
  getImportJobStatus,
};