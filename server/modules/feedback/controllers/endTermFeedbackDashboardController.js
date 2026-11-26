// server/controllers/endTermFeedbackDashboardController.js
// Admin-only analytics dashboard for end-term faculty feedback.
// Provides aggregated KPI stats, per-course ratings, question averages,
// department-level booked vs responded counts, and course detail table.

const { Op, fn, col, literal } = require('sequelize');
const sequelize = require('../../../config/connection');
const EndTermSemFacultyFeedback = require('../../../models/EndTermSemFacultyFeedback');
require('dotenv').config();

// ── Helper: admin-only guard ──────────────────────────────────────────────────
function requireAdmin(req, res) {
  if (req.user?.role !== 'admin') {
    res.status(403).json({ message: 'Access denied. Admin privileges required.' });
    return false;
  }
  return true;
}

// ── Question groupings ────────────────────────────────────────────────────────
// Q1–Q15: Teaching Effectiveness (instructor-related)
// Q16–Q22: Student Learning Outcomes
const TEACHING_Q_KEYS = ['q1','q2','q3','q4','q5','q6','q7','q8','q9','q10','q11','q12','q13','q14','q15'];
const LEARNING_Q_KEYS = ['q16','q17','q18','q19','q20','q21','q22'];

// Short radar labels (teaching effectiveness, Q1..Q15 mapped to 12 radar axes)
const RADAR_LABELS = [
  'Diverse perspectives',    // q1
  'Subject significance',    // q2
  'Timely feedback',         // q3
  'Intellectual stimulation',// q4
  'Clear explanation',       // q5
  'Motivating ideas',        // q6
  'Real-world examples',     // q7
  'Goal inspiration',        // q8
  'Creative assignments',     // q9
  'Out-of-class interaction',// q10
  'Overall instructor',      // q14
  'Overall course',          // q15
];
const RADAR_Q_KEYS = ['q1','q2','q3','q4','q5','q6','q7','q8','q9','q10','q14','q15'];

const LEARNING_LABELS = [
  'Critical evaluation',     // q16
  'Subject understanding',   // q17
  'Communication skills',    // q18
  'Resource use',            // q19
  'Real-life application',   // q20
  'Creative capacities',     // q21
  'Professional skills',     // q22
];

// ── GET /api/end-term-feedback-dashboard/terms ────────────────────────────────
// Returns all distinct terms so the frontend can populate the term selector.
async function getTerms(req, res) {
  try {
    if (!requireAdmin(req, res)) return;

    const rows = await EndTermSemFacultyFeedback.findAll({
      attributes: [[fn('DISTINCT', col('term')), 'term']],
      where: { term: { [Op.not]: null } },
      order: [['term', 'DESC']],
      raw: true,
    });

    return res.json({ terms: rows.map(r => r.term).filter(Boolean) });
  } catch (err) {
    console.error('getTerms error:', err);
    return res.status(500).json({ message: 'Server error', error: err.message });
  }
}

// ── GET /api/end-term-feedback-dashboard/departments ─────────────────────────
// Returns distinct departments, optionally filtered by ?term=...
async function getDepartments(req, res) {
  try {
    if (!requireAdmin(req, res)) return;

    const where = { department_account_name: { [Op.not]: null } };
    if (req.query.term) where.term = req.query.term;

    const rows = await EndTermSemFacultyFeedback.findAll({
      attributes: [[fn('DISTINCT', col('department_account_name')), 'department_account_name']],
      where,
      order: [['department_account_name', 'ASC']],
      raw: true,
    });

    return res.json({ departments: rows.map(r => r.department_account_name).filter(Boolean) });
  } catch (err) {
    console.error('getDepartments error:', err);
    return res.status(500).json({ message: 'Server error', error: err.message });
  }
}

// ── GET /api/end-term-feedback-dashboard/kpis ────────────────────────────────
// Returns top-level KPI stats: courses offered, avg instructor rating,
// avg course rating, total responses, total booked places.
// Query params: term (required), department (optional, 'All' = no filter)
async function getKpis(req, res) {
  try {
    if (!requireAdmin(req, res)) return;

    const { term, department } = req.query;
    if (!term) return res.status(400).json({ message: 'term query parameter is required.' });

    const where = { term };
    if (department && department !== 'All') where.department_account_name = department;

    const rows = await EndTermSemFacultyFeedback.findAll({ where, raw: true });

    const coursesOffered = rows.length;
    const totalResponses = rows.reduce((s, r) => s + (Number(r.primary_endterm_response_count) || 0), 0);
    const totalBooked = rows.reduce((s, r) => s + (Number(r.booked_places) || 0), 0);

    // Instructor average: average of primary_endterm_instructor_average across all rows
    const instrVals = rows.map(r => Number(r.primary_endterm_instructor_average)).filter(v => !isNaN(v) && v > 0);
    const avgInstructor = instrVals.length > 0 ? instrVals.reduce((a, b) => a + b, 0) / instrVals.length : null;

    // Course average: average of primary_endterm_course_average across all rows
    const courseVals = rows.map(r => Number(r.primary_endterm_course_average)).filter(v => !isNaN(v) && v > 0);
    const avgCourse = courseVals.length > 0 ? courseVals.reduce((a, b) => a + b, 0) / courseVals.length : null;

    return res.json({
      coursesOffered,
      avgInstructor: avgInstructor != null ? Math.round(avgInstructor * 100) / 100 : null,
      avgCourse: avgCourse != null ? Math.round(avgCourse * 100) / 100 : null,
      totalResponses,
      totalBooked,
    });
  } catch (err) {
    console.error('getKpis error:', err);
    return res.status(500).json({ message: 'Server error', error: err.message });
  }
}

// ── GET /api/end-term-feedback-dashboard/course-ratings ──────────────────────
// Returns per-course instructor avg and course avg for the bar chart.
// Query params: term (required), department (optional)
async function getCourseRatings(req, res) {
  try {
    if (!requireAdmin(req, res)) return;

    const { term, department } = req.query;
    if (!term) return res.status(400).json({ message: 'term query parameter is required.' });

    const where = { term };
    if (department && department !== 'All') where.department_account_name = department;

    const rows = await EndTermSemFacultyFeedback.findAll({
      where,
      attributes: [
        'course_offering',
        'primary_endterm_instructor_average',
        'primary_endterm_course_average',
        'primary_endterm_response_count',
        'booked_places',
        'credits',
        'primary_faculty_full_name',
        'department_account_name',
      ],
      raw: true,
    });

    const courses = rows.map(r => ({
      courseId: r.course_offering,
      instructor: r.primary_faculty_full_name || '—',
      department: r.department_account_name || '—',
      instructorAvg: r.primary_endterm_instructor_average != null ? Math.round(Number(r.primary_endterm_instructor_average) * 100) / 100 : null,
      courseAvg: r.primary_endterm_course_average != null ? Math.round(Number(r.primary_endterm_course_average) * 100) / 100 : null,
      responses: r.primary_endterm_response_count || 0,
      booked: r.booked_places || 0,
      credits: r.credits || 0,
    }));

    return res.json({ courses });
  } catch (err) {
    console.error('getCourseRatings error:', err);
    return res.status(500).json({ message: 'Server error', error: err.message });
  }
}

// ── GET /api/end-term-feedback-dashboard/question-averages ───────────────────
// Returns average per-question scores for the radar + learning outcome charts.
// Query params: term (required), department (optional)
async function getQuestionAverages(req, res) {
  try {
    if (!requireAdmin(req, res)) return;

    const { term, department } = req.query;
    if (!term) return res.status(400).json({ message: 'term query parameter is required.' });

    const where = { term };
    if (department && department !== 'All') where.department_account_name = department;

    const rows = await EndTermSemFacultyFeedback.findAll({ where, raw: true });

    // Helper: compute avg for a list of question keys across all rows
    function avgForKeys(keys) {
      return keys.map(key => {
        const vals = rows.map(r => Number(r[key])).filter(v => !isNaN(v) && v > 0);
        return vals.length > 0 ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100 : null;
      });
    }

    const radarAverages = avgForKeys(RADAR_Q_KEYS);
    const learningAverages = avgForKeys(LEARNING_Q_KEYS);

    return res.json({
      radar: {
        labels: RADAR_LABELS,
        data: radarAverages,
      },
      learning: {
        labels: LEARNING_LABELS,
        data: learningAverages,
      },
    });
  } catch (err) {
    console.error('getQuestionAverages error:', err);
    return res.status(500).json({ message: 'Server error', error: err.message });
  }
}

// ── GET /api/end-term-feedback-dashboard/department-participation ─────────────
// Returns booked vs responded counts per department for the grouped bar chart.
// Query params: term (required)
async function getDepartmentParticipation(req, res) {
  try {
    if (!requireAdmin(req, res)) return;

    const { term } = req.query;
    if (!term) return res.status(400).json({ message: 'term query parameter is required.' });

    const rows = await EndTermSemFacultyFeedback.findAll({
      where: { term, department_account_name: { [Op.not]: null } },
      attributes: ['department_account_name', 'booked_places', 'primary_endterm_response_count'],
      raw: true,
    });

    // Aggregate by department
    const deptMap = {};
    for (const r of rows) {
      const dept = r.department_account_name;
      if (!deptMap[dept]) deptMap[dept] = { booked: 0, responded: 0 };
      deptMap[dept].booked += Number(r.booked_places) || 0;
      deptMap[dept].responded += Number(r.primary_endterm_response_count) || 0;
    }

    const departments = Object.entries(deptMap).map(([name, vals]) => ({
      name,
      booked: vals.booked,
      responded: vals.responded,
    }));

    return res.json({ departments });
  } catch (err) {
    console.error('getDepartmentParticipation error:', err);
    return res.status(500).json({ message: 'Server error', error: err.message });
  }
}

const endTermFeedbackDashboardController = {
  getTerms,
  getDepartments,
  getKpis,
  getCourseRatings,
  getQuestionAverages,
  getDepartmentParticipation,
};

module.exports = endTermFeedbackDashboardController;
