// server/controllers/commentAnalysisController.js
//
// Endpoints:
//   POST /api/comment-analysis/run        – analyse new comments only
//   POST /api/comment-analysis/rerun      – force re-analyse ALL comments
//   GET  /api/comment-analysis/stats      – sentiment breakdown (optionally filtered)
//   GET  /api/comment-analysis/status     – quick count of pending vs done rows
//   GET  /api/comment-analysis/by-feedback/:feedbackId  – single-row lookup

const { fn, col, Op } = require('sequelize');
const analyzeCommentSentiments   = require('../service/analyzeCommentSentiments');
const CommentAnalysis            = require('../models/CommentAnalysis');
const EndTermSemFacultyFeedback  = require('../models/EndTermSemFacultyFeedback');

// ── Shared admin guard ────────────────────────────────────────────────────────
function requireAdmin(req, res) {
  const role = (req.user?.role || '').toLowerCase();
  if (role !== 'admin') {
    console.error(`[commentAnalysisController] Access denied. User role: ${req.user?.role}`);
    return res.status(403).json({ message: 'Admin access required.' });
  }
  return true;
}

const commentAnalysisController = {

  // ── POST /api/comment-analysis/run ─────────────────────────────────────────
  // Kicks off analysis in the background; responds immediately so the HTTP
  // request doesn't time out on large datasets.
  async run(req, res) {
    if (!requireAdmin(req, res)) return;
    try {
      res.json({ message: 'Sentiment analysis started in background. Check /status for progress.' });
      // Fire-and-forget — don't await
      analyzeCommentSentiments({ forceRerun: false }).catch((err) =>
        console.error('[commentAnalysisController.run] background error:', err),
      );
    } catch (err) {
      console.error('[commentAnalysisController.run]', err);
      res.status(500).json({ message: 'Failed to start analysis.', error: err.message });
    }
  },

  // ── POST /api/comment-analysis/rerun ───────────────────────────────────────
  // Clears all existing analysis rows and re-analyses everything from scratch.
  async rerun(req, res) {
    if (!requireAdmin(req, res)) return;
    try {
      res.json({ message: 'Full rerun started in background. All prior results will be replaced.' });
      analyzeCommentSentiments({ forceRerun: true }).catch((err) =>
        console.error('[commentAnalysisController.rerun] background error:', err),
      );
    } catch (err) {
      console.error('[commentAnalysisController.rerun]', err);
      res.status(500).json({ message: 'Failed to start rerun.', error: err.message });
    }
  },

  // ── GET /api/comment-analysis/status ───────────────────────────────────────
  // Returns how many comments have been analysed vs total available.
  async status(req, res) {
    if (!requireAdmin(req, res)) return;
    try {
      const [totalWithComments, analysed] = await Promise.all([
        EndTermSemFacultyFeedback.count({
          where: {
            comments: {
              [Op.and]: [{ [Op.not]: null }, { [Op.ne]: '' }],
            },
          },
        }),
        CommentAnalysis.count(),
      ]);

      const pending = totalWithComments - analysed;

      res.json({
        total_with_comments: totalWithComments,
        analysed,
        pending,
        percent_complete: totalWithComments > 0
          ? Math.round((analysed / totalWithComments) * 100)
          : 100,
      });
    } catch (err) {
      console.error('[commentAnalysisController.status]', err);
      res.status(500).json({ message: 'Error fetching status.', error: err.message });
    }
  },

  // ── GET /api/comment-analysis/stats ────────────────────────────────────────
  // Returns sentiment breakdown counts.
  // Optional query params: term, department_account_name, primary_faculty_full_name
  // (all match against the parent feedback row via a JOIN).
  async stats(req, res) {
    if (!requireAdmin(req, res)) return;
    try {
      const { term, department_account_name, primary_faculty_full_name } = req.query;

      // If filters are requested we need a subquery to scope to matching feedback IDs
      let feedbackIdFilter = {};
      const feedbackWhere = {};

      if (term)                      feedbackWhere.term                      = term;
      if (department_account_name)   feedbackWhere.department_account_name   = department_account_name;
      if (primary_faculty_full_name) feedbackWhere.primary_faculty_full_name = { [Op.iLike]: `%${primary_faculty_full_name}%` };

      if (Object.keys(feedbackWhere).length > 0) {
        const matchingFeedback = await EndTermSemFacultyFeedback.findAll({
          attributes: ['id'],
          where:      feedbackWhere,
          raw:        true,
        });
        const ids = matchingFeedback.map((r) => r.id);
        feedbackIdFilter = { feedback_id: { [Op.in]: ids } };
      }

      // Count per sentiment label
      const rows = await CommentAnalysis.findAll({
        attributes: [
          'sentiment',
          [fn('COUNT', col('id')), 'count'],
        ],
        where:   feedbackIdFilter,
        group:   ['sentiment'],
        raw:     true,
      });

      // Normalise into a flat object with all three keys always present
      const breakdown = { positive: 0, neutral: 0, negative: 0 };
      rows.forEach((r) => {
        if (r.sentiment in breakdown) breakdown[r.sentiment] = parseInt(r.count, 10);
      });

      const total = breakdown.positive + breakdown.neutral + breakdown.negative;

      res.json({
        total,
        breakdown,
        percentages: {
          positive: total > 0 ? Math.round((breakdown.positive / total) * 100) : 0,
          neutral:  total > 0 ? Math.round((breakdown.neutral  / total) * 100) : 0,
          negative: total > 0 ? Math.round((breakdown.negative / total) * 100) : 0,
        },
        filters_applied: Object.keys(feedbackWhere),
      });
    } catch (err) {
      console.error('[commentAnalysisController.stats]', err);
      res.status(500).json({ message: 'Error fetching stats.', error: err.message });
    }
  },

  // ── GET /api/comment-analysis/by-feedback/:feedbackId ──────────────────────
  // Returns the analysis row for a single feedback record.
  // Accessible to admins and to the faculty member who owns the feedback row.
  async byFeedback(req, res) {
    try {
      const feedbackId = parseInt(req.params.feedbackId, 10);
      if (isNaN(feedbackId)) {
        return res.status(400).json({ message: 'feedbackId must be an integer.' });
      }

      // Non-admins: verify they own the feedback row
      if (req.user?.role !== 'admin') {
        const feedback = await EndTermSemFacultyFeedback.findByPk(feedbackId);
        if (!feedback) return res.status(404).json({ message: 'Feedback record not found.' });

        const User = require('../models/User');
        const user = await User.findByPk(req.user.userId);
        const name = user?.username ?? '';
        const owned =
          (feedback.primary_faculty_full_name   || '').toLowerCase().includes(name.toLowerCase()) ||
          (feedback.secondary_faculty_full_name || '').toLowerCase().includes(name.toLowerCase()) ||
          (feedback.third_faculty_full_name     || '').toLowerCase().includes(name.toLowerCase()) ||
          (feedback.fourth_faculty_full_name    || '').toLowerCase().includes(name.toLowerCase());

        if (!owned) return res.status(403).json({ message: 'Access denied.' });
      }

      const analysis = await CommentAnalysis.findOne({ where: { feedback_id: feedbackId } });
      if (!analysis) {
        return res.status(404).json({ message: 'No sentiment analysis found for this feedback record.' });
      }

      res.json(analysis);
    } catch (err) {
      console.error('[commentAnalysisController.byFeedback]', err);
      res.status(500).json({ message: 'Error fetching analysis.', error: err.message });
    }
  },
};

module.exports = commentAnalysisController;