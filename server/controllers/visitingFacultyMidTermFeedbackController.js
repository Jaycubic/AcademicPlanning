// server/controllers/visitingFacultyMidTermFeedbackController.js
// Read-only controller: lets a Visiting Faculty see their own mid-term course feedback,
// and lets an Admin see feedback for any/all visiting faculty.
// Name matching: logged-in user email → Faculty.name → filter MidTermSemFacultyFeedback
// (primary_faculty_full_name | secondary_faculty_full_name |
//  third_faculty_full_name   | fourth_faculty_full_name)

const { Op, fn, col } = require('sequelize');
const User = require('../models/User');
const Faculty = require('../models/Faculty');
const MidTermSemFacultyFeedback = require('../models/MidTermSemFacultyFeedback');
const MidTermFeedbackQuestion = require('../models/MidTermFeedbackQuestion');

// ─── Helper: resolve faculty full name from JWT user id ─────────────────────
async function resolveFacultyName(userId) {
  const user = await User.findByPk(userId);
  if (!user || !user.email) {
    return { error: 'User or email not found', status: 404 };
  }
  const faculty = await Faculty.findOne({ where: { email: user.email } });
  if (!faculty) {
    return { error: 'No Faculty record linked to your account email', status: 404 };
  }
  return { name: faculty.name };
}

// ─── Helper: build WHERE clause for any-slot name match ─────────────────────
function buildNameWhere(facultyName) {
  return {
    [Op.or]: [
      { primary_faculty_full_name:   { [Op.iLike]: facultyName } },
      { secondary_faculty_full_name: { [Op.iLike]: facultyName } },
      { third_faculty_full_name:     { [Op.iLike]: facultyName } },
      { fourth_faculty_full_name:    { [Op.iLike]: facultyName } },
    ],
  };
}

// ─── Helper: append optional column filters ──────────────────────────────────
function appendColumnFilters(where, query) {
  const filterable = ['course_offering', 'department_account_name'];
  for (const col of filterable) {
    if (query[col]) {
      where[col] = { [Op.iLike]: `%${query[col]}%` };
    }
  }
}

// ─── Helper: fetch question labels ───────────────────────────────────────────
async function fetchQuestions() {
  return MidTermFeedbackQuestion.findAll({
    order: [['question_order', 'ASC']],
    raw: true,
  });
}

const visitingFacultyMidTermFeedbackController = {
  // ── GET /api/visiting-faculty-feedback
  // Visiting Faculty: see feedback rows that mention their own name in any slot.
  async getFeedbackForSelf(req, res) {
    try {
      const page  = parseInt(req.query.page)  || 1;
      const limit = parseInt(req.query.limit) || 100;
      const offset = (page - 1) * limit;

      // Resolve this user's faculty name
      const resolved = await resolveFacultyName(req.user.userId);
      if (resolved.error) {
        return res.status(resolved.status).json({ message: resolved.error });
      }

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
        data:      rows,
        total:     count,
        page,
        pages:     Math.ceil(count / limit),
        questions,
        facultyName: resolved.name,
      });
    } catch (err) {
      console.error('visitingFacultyMidTermFeedbackController.getFeedbackForSelf error:', err);
      return res.status(500).json({ message: 'Server error', error: err.message });
    }
  },

  // ── GET /api/visiting-faculty-feedback/admin
  // Admin: see all visiting-faculty feedback, optionally filtered by a specific faculty name.
  // Also supports ?course_offering= and ?department_account_name= filters.
  async getFeedbackForFacultyAdmin(req, res) {
    try {
      if (req.user.role !== 'admin') {
        return res.status(403).json({ message: 'Access denied. Admin privileges required.' });
      }

      const page  = parseInt(req.query.page)  || 1;
      const limit = parseInt(req.query.limit) || 100;
      const offset = (page - 1) * limit;

      let where = {};

      // If a specific faculty name is requested, filter by it across all slots
      if (req.query.faculty_name && req.query.faculty_name.trim() !== '') {
        where = buildNameWhere(req.query.faculty_name.trim());
      } else {
        // Default: only rows where at least one visiting flag is true
        where = {
          [Op.or]: [
            { pf_visiting: true },
            { sf_visiting: true },
            { tf_visiting: true },
            { ff_visiting: true },
          ],
        };
      }

      appendColumnFilters(where, req.query);

      const { count, rows } = await MidTermSemFacultyFeedback.findAndCountAll({
        where,
        limit,
        offset,
        order: [['primary_faculty_full_name', 'ASC'], ['course_offering', 'ASC']],
      });

      const questions = await fetchQuestions();

      return res.json({
        data:  rows,
        total: count,
        page,
        pages: Math.ceil(count / limit),
        questions,
      });
    } catch (err) {
      console.error('visitingFacultyMidTermFeedbackController.getFeedbackForFacultyAdmin error:', err);
      return res.status(500).json({ message: 'Server error', error: err.message });
    }
  },

  // ── GET /api/visiting-faculty-feedback/filter-values
  // Returns distinct course_offering and department_account_name values
  // scoped to the requester (visiting faculty = only their rows; admin = all visiting rows).
  async getFilterValues(req, res) {
    try {
      let where = {};

      if (req.user.role === 'admin') {
        // Admin: all visiting rows
        where = {
          [Op.or]: [
            { pf_visiting: true },
            { sf_visiting: true },
            { tf_visiting: true },
            { ff_visiting: true },
          ],
        };
        // If admin also specifies a faculty name, scope to that
        if (req.query.faculty_name && req.query.faculty_name.trim() !== '') {
          where = buildNameWhere(req.query.faculty_name.trim());
        }
      } else {
        // Visiting Faculty: scope to their own name
        const resolved = await resolveFacultyName(req.user.userId);
        if (resolved.error) {
          return res.status(resolved.status).json({ message: resolved.error });
        }
        where = buildNameWhere(resolved.name);
      }

      const [courses, departments, facultyNames] = await Promise.all([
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
        // Only needed by admin to populate faculty selector
        req.user.role === 'admin'
          ? MidTermSemFacultyFeedback.findAll({
              attributes: [[fn('DISTINCT', col('primary_faculty_full_name')), 'primary_faculty_full_name']],
              where: {
                [Op.or]: [
                  { pf_visiting: true },
                  { sf_visiting: true },
                  { tf_visiting: true },
                  { ff_visiting: true },
                ],
                primary_faculty_full_name: { [Op.not]: null },
              },
              order: [['primary_faculty_full_name', 'ASC']],
              raw: true,
            })
          : Promise.resolve([]),
      ]);

      return res.json({
        courseOfferings:   courses.map(r => r.course_offering).filter(Boolean),
        departments:       departments.map(r => r.department_account_name).filter(Boolean),
        visitingFaculties: facultyNames.map(r => r.primary_faculty_full_name).filter(Boolean),
      });
    } catch (err) {
      console.error('visitingFacultyMidTermFeedbackController.getFilterValues error:', err);
      return res.status(500).json({ message: 'Server error', error: err.message });
    }
  },
};

module.exports = visitingFacultyMidTermFeedbackController;
