// server/controllers/commentAnalysisController.js
//
// Handles all /api/comment-analysis/* routes.
// Sentiment processing is delegated to the Apps Script agent via
// analyzeCommentSentiments.js; this controller manages trigger endpoints
// and query endpoints for the front-end dashboard.

const { Op, fn, col } = require('sequelize');
const CommentAnalysis           = require('../../../models/CommentAnalysis');
const EndTermSemFacultyFeedback = require('../../../models/EndTermSemFacultyFeedback');
const analyzeCommentSentiments  = require('../../../service/analyzeCommentSentiments');

// ── POST /api/comment-analysis/run ───────────────────────────────────────────
// Dispatches only the comments not yet analysed to Apps Script.
async function run(req, res) {
  try {
    const result = await analyzeCommentSentiments({ forceRerun: false });
    res.json(result);
  } catch (err) {
    console.error('[commentAnalysisCtrl.run]', err);
    res.status(500).json({ success: false, message: err.message });
  }
}

// ── POST /api/comment-analysis/rerun ─────────────────────────────────────────
// Clears all prior results and redispatches everything.
async function rerun(req, res) {
  try {
    const result = await analyzeCommentSentiments({ forceRerun: true });
    res.json(result);
  } catch (err) {
    console.error('[commentAnalysisCtrl.rerun]', err);
    res.status(500).json({ success: false, message: err.message });
  }
}

// ── GET /api/comment-analysis/status ─────────────────────────────────────────
// Returns pending vs analysed counts so the UI can show a progress indicator.
async function status(req, res) {
  try {
    const totalWithComments = await EndTermSemFacultyFeedback.count({
      where: {
        comments: {
          [Op.and]: [
            { [Op.not]: null },
            { [Op.ne]:  ''   },
          ],
        },
      },
    });

    const analysed = await CommentAnalysis.count();

    res.json({
      total_with_comments: totalWithComments,
      analysed,
      pending: Math.max(0, totalWithComments - analysed),
      complete: totalWithComments > 0 && totalWithComments === analysed,
    });
  } catch (err) {
    console.error('[commentAnalysisCtrl.status]', err);
    res.status(500).json({ success: false, message: err.message });
  }
}

// ── GET /api/comment-analysis/stats ──────────────────────────────────────────
// Returns sentiment breakdown.  Optional query params: ?term=&faculty=
async function stats(req, res) {
  try {
    const { term, faculty } = req.query;

    // Build optional WHERE clause on the joined feedback table
    const feedbackWhere = {};
    if (term)    feedbackWhere.term = term;
    if (faculty) {
      feedbackWhere[Op.or] = [
        { primary_faculty_full_name:   { [Op.iLike]: `%${faculty}%` } },
        { secondary_faculty_full_name: { [Op.iLike]: `%${faculty}%` } },
        { third_faculty_full_name:     { [Op.iLike]: `%${faculty}%` } },
        { fourth_faculty_full_name:    { [Op.iLike]: `%${faculty}%` } },
      ];
    }

    const hasFilter = Object.keys(feedbackWhere).length > 0;

    const rows = await CommentAnalysis.findAll({
      attributes: [
        'sentiment',
        [fn('COUNT', col('CommentAnalysis.sentiment')), 'count'],
      ],
      include: [
        {
          model:      EndTermSemFacultyFeedback,
          as:         'feedback',
          attributes: [],
          where:      hasFilter ? feedbackWhere : undefined,
          required:   hasFilter,
        },
      ],
      group: ['CommentAnalysis.sentiment'],
      raw:   true,
    });

    const breakdown = { positive: 0, neutral: 0, negative: 0 };
    rows.forEach((r) => {
      breakdown[r.sentiment] = parseInt(r.count, 10);
    });

    const total = breakdown.positive + breakdown.neutral + breakdown.negative;

    res.json({
      total,
      breakdown,
      filters: { term: term ?? null, faculty: faculty ?? null },
    });
  } catch (err) {
    console.error('[commentAnalysisCtrl.stats]', err);
    res.status(500).json({ success: false, message: err.message });
  }
}

// ── GET /api/comment-analysis/by-feedback/:feedbackId ────────────────────────
// Returns the analysis row for a single feedback record.
async function byFeedback(req, res) {
  try {
    const row = await CommentAnalysis.findOne({
      where: { feedback_id: req.params.feedbackId },
    });
    if (!row) return res.status(404).json({ error: 'Analysis not found for this feedback ID' });
    res.json(row);
  } catch (err) {
    console.error('[commentAnalysisCtrl.byFeedback]', err);
    res.status(500).json({ success: false, message: err.message });
  }
}

module.exports = { run, rerun, status, stats, byFeedback };