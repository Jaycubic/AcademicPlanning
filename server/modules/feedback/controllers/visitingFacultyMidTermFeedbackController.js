// server/controllers/visitingFacultyMidTermFeedbackController.js
// Read-only controller: Visiting Faculty sees their own mid-term feedback;
// Admin views feedback for a specific visiting faculty (per-faculty dashboard).

const { Op, fn, col } = require('sequelize');
const User                      = require('../../../models/User');
const Faculty                   = require('../../../models/Faculty');
const MidTermSemFacultyFeedback = require('../../../models/MidTermSemFacultyFeedback');
const MidTermFeedbackQuestion   = require('../../../models/MidTermFeedbackQuestion');

// ── Helper: resolve faculty full name from JWT user id ───────────────────────
async function resolveFacultyName(userId) {
  const user = await User.findByPk(userId);
  if (!user) return { error: 'User not found', status: 404 };

  // Prioritize username as it contains the Full Name in this system
  if (!user.username) {
    return { error: 'No name/username linked to your account', status: 404 };
  }

  return { name: user.username };
}

// ── Helper: WHERE clause matching any faculty slot ───────────────────────────
function buildNameWhere(facultyName) {
  const trimmed = facultyName.trim();
  const search = `%${trimmed}%`;
  return {
    [Op.or]: [
      { primary_faculty_full_name:   { [Op.iLike]: search } },
      { secondary_faculty_full_name: { [Op.iLike]: search } },
      { third_faculty_full_name:     { [Op.iLike]: search } },
      { fourth_faculty_full_name:    { [Op.iLike]: search } },
    ],
  };
}

// ── Helper: optional column filters ─────────────────────────────────────────
function appendColumnFilters(where, query) {
  for (const c of ['course_offering', 'department_account_name']) {
    if (query[c]) where[c] = { [Op.iLike]: `%${query[c]}%` };
  }
}

// ── Helper: fetch ordered questions ─────────────────────────────────────────
async function fetchQuestions() {
  return MidTermFeedbackQuestion.findAll({
    order: [['question_order', 'ASC']],
    raw:   true,
  });
}

const visitingFacultyMidTermFeedbackController = {

  // ── GET /api/visiting-faculty-feedback
  // Visiting Faculty: all feedback rows that mention their name in any slot.
  async getFeedbackForSelf(req, res) {
    try {
      const page   = parseInt(req.query.page)  || 1;
      const limit  = parseInt(req.query.limit) || 500; // load all courses in one shot for dashboard
      const offset = (page - 1) * limit;

      const resolved = await resolveFacultyName(req.user.userId);
      if (resolved.error) return res.status(resolved.status).json({ message: resolved.error });

      const where = buildNameWhere(resolved.name);
      appendColumnFilters(where, req.query);

      const { count, rows } = await MidTermSemFacultyFeedback.findAndCountAll({
        where,
        limit,
        offset,
        order: [['course_offering', 'ASC']],
      });

      const questions = await fetchQuestions();

      return res.json({
        data:        rows,
        total:       count,
        page,
        pages:       Math.ceil(count / limit),
        questions,
        facultyName: resolved.name,
      });
    } catch (err) {
      console.error('getFeedbackForSelf error:', err);
      return res.status(500).json({ message: 'Server error', error: err.message });
    }
  },

  // ── GET /api/visiting-faculty-feedback/admin
  // Admin only: feedback for ONE specific visiting faculty.
  // Requires ?faculty_name= – returns 400 if omitted.
  async getFeedbackForFacultyAdmin(req, res) {
    try {
      if (req.user.role !== 'admin') {
        return res.status(403).json({ message: 'Access denied. Admin privileges required.' });
      }

      const facultyName = req.query.faculty_name?.trim();
      if (!facultyName) {
        return res.status(400).json({ message: 'faculty_name query parameter is required.' });
      }

      const page   = parseInt(req.query.page)  || 1;
      const limit  = parseInt(req.query.limit) || 500;
      const offset = (page - 1) * limit;

      const where = buildNameWhere(facultyName);
      appendColumnFilters(where, req.query);

      const { count, rows } = await MidTermSemFacultyFeedback.findAndCountAll({
        where,
        limit,
        offset,
        order: [['course_offering', 'ASC']],
      });

      const questions = await fetchQuestions();

      return res.json({
        data:        rows,
        total:       count,
        page,
        pages:       Math.ceil(count / limit),
        questions,
        facultyName,
      });
    } catch (err) {
      console.error('getFeedbackForFacultyAdmin error:', err);
      return res.status(500).json({ message: 'Server error', error: err.message });
    }
  },

  // ── GET /api/visiting-faculty-feedback/admin/faculty-list
  // Admin only: all distinct visiting-faculty names across all four slots.
  async getVisitingFacultyList(req, res) {
    try {
      if (req.user.role !== 'admin') {
        return res.status(403).json({ message: 'Access denied. Admin privileges required.' });
      }

      const [primary, secondary, tertiary, fourth] = await Promise.all([
        MidTermSemFacultyFeedback.findAll({
          attributes: [[fn('DISTINCT', col('primary_faculty_full_name')), 'name']],
          where: { pf_visiting: true, primary_faculty_full_name: { [Op.not]: null } },
          raw: true,
        }),
        MidTermSemFacultyFeedback.findAll({
          attributes: [[fn('DISTINCT', col('secondary_faculty_full_name')), 'name']],
          where: { sf_visiting: true, secondary_faculty_full_name: { [Op.not]: null } },
          raw: true,
        }),
        MidTermSemFacultyFeedback.findAll({
          attributes: [[fn('DISTINCT', col('third_faculty_full_name')), 'name']],
          where: { tf_visiting: true, third_faculty_full_name: { [Op.not]: null } },
          raw: true,
        }),
        MidTermSemFacultyFeedback.findAll({
          attributes: [[fn('DISTINCT', col('fourth_faculty_full_name')), 'name']],
          where: { ff_visiting: true, fourth_faculty_full_name: { [Op.not]: null } },
          raw: true,
        }),
      ]);

      const unique = [
        ...new Set(
          [...primary, ...secondary, ...tertiary, ...fourth]
            .map(r => r.name)
            .filter(Boolean)
        ),
      ].sort();

      return res.json({ visitingFaculties: unique });
    } catch (err) {
      console.error('getVisitingFacultyList error:', err);
      return res.status(500).json({ message: 'Server error', error: err.message });
    }
  },

  // ── GET /api/visiting-faculty-feedback/filter-values
  // Dropdown options scoped to the requester's role.
  async getFilterValues(req, res) {
    try {
      let where = {};

      if (req.user.role === 'admin') {
        const facultyName = req.query.faculty_name?.trim();
        where = facultyName
          ? buildNameWhere(facultyName)
          : { [Op.or]: [{ pf_visiting: true }, { sf_visiting: true }, { tf_visiting: true }, { ff_visiting: true }] };
      } else {
        const resolved = await resolveFacultyName(req.user.userId);
        if (resolved.error) return res.status(resolved.status).json({ message: resolved.error });
        where = buildNameWhere(resolved.name);
      }

      const [courses, departments] = await Promise.all([
        MidTermSemFacultyFeedback.findAll({
          attributes: [[fn('DISTINCT', col('course_offering')), 'course_offering']],
          where: { ...where, course_offering: { [Op.not]: null } },
          order: [['course_offering', 'ASC']],
          raw: true,
        }),
        MidTermSemFacultyFeedback.findAll({
          attributes: [[fn('DISTINCT', col('department_account_name')), 'department_account_name']],
          where: { ...where, department_account_name: { [Op.not]: null } },
          order: [['department_account_name', 'ASC']],
          raw: true,
        }),
      ]);

      return res.json({
        courseOfferings: courses.map(r => r.course_offering).filter(Boolean),
        departments:     departments.map(r => r.department_account_name).filter(Boolean),
      });
    } catch (err) {
      console.error('getFilterValues error:', err);
      return res.status(500).json({ message: 'Server error', error: err.message });
    }
  },
};

module.exports = visitingFacultyMidTermFeedbackController;