// server/controllers/annexureStudentCoursesStudentsController.js
//
// The main grid used to show one row per (student, course) pair. The
// dashboard now shows one row per *student*, with the full course list
// available on demand via right-click -> "View Full Details". This
// controller backs both of those views.
const { QueryTypes } = require('sequelize');
const sequelize = require('../../../config/connection');
const {
  buildFilterWhereClause,
  CREDITS_NUMERIC_SQL,
  IS_CORE_SQL,
} = require('../../../utils/annexureStudentCoursesQueryBuilder');

const TABLE = 'app.annexurestudentcourses';

// Only allow sorting by columns that actually exist in the grouped query,
// to keep the ORDER BY clause injection-safe.
const SORTABLE_FIELDS = {
  student_id: 'student_id',
  student_name: 'student_name',
  batch: 'batch',
  department_count: 'department_count',
  course_count: 'course_count',
  total_credits: 'total_credits',
  core_credits: 'core_credits',
};

const annexureStudentCoursesStudentsController = {
  // GET /api/annexurestudentcourses/students
  // One row per unique student_id, respecting search + column filters,
  // paginated and sortable — this is what renders in the main table.
  async getStudentsSummary(req, res) {
    try {
      const page = parseInt(req.query.page, 10) || 1;
      const limit = parseInt(req.query.limit, 10) || 50;
      const offset = (page - 1) * limit;

      const sortFieldRaw = req.query.sortField || 'student_name';
      const sortField = SORTABLE_FIELDS[sortFieldRaw] || 'student_name';
      const sortDir = (req.query.sortDir || 'ASC').toUpperCase() === 'DESC' ? 'DESC' : 'ASC';

      const { whereSql, replacements } = buildFilterWhereClause(req.query);
      replacements.limit = limit;
      replacements.offset = offset;

      const countQuery = `
        SELECT COUNT(*) AS count FROM (
          SELECT student_id
          FROM ${TABLE}
          ${whereSql}
          GROUP BY student_id
        ) sub
      `;
      const [countResult] = await sequelize.query(countQuery, { replacements, type: QueryTypes.SELECT });
      const total = parseInt(countResult.count, 10);

      if (total === 0) {
        return res.json({ data: [], total: 0, page, pages: 1 });
      }

      // Deduplicate by (student_id, course_code, semester) first so the same
      // course in the same semester is only counted once per student.
      const dataQuery = `
        SELECT
          student_id,
          student_name,
          batch,
          course_count,
          department_count,
          departments,
          areas,
          academic_years,
          total_credits,
          core_credits,
          core_course_count,
          (course_count - core_course_count) AS elective_course_count
        FROM (
          SELECT
            student_id,
            MAX(student_name) AS student_name,
            MAX(batch) AS batch,
            COUNT(DISTINCT course_code || '||' || semester) AS course_count,
            COUNT(DISTINCT department) AS department_count,
            STRING_AGG(DISTINCT department, ', ') AS departments,
            STRING_AGG(DISTINCT area, ', ') AS areas,
            STRING_AGG(DISTINCT academic_year, ', ') AS academic_years,
            COALESCE(SUM(deduped_credits), 0) AS total_credits,
            COALESCE(SUM(CASE WHEN is_core THEN deduped_credits ELSE 0 END), 0) AS core_credits,
            COUNT(*) FILTER (WHERE is_core) AS core_course_count
          FROM (
            SELECT DISTINCT ON (student_id, course_code, semester)
              student_id,
              student_name,
              batch,
              department,
              area,
              academic_year,
              semester,
              course_code,
              ${CREDITS_NUMERIC_SQL} AS deduped_credits,
              (${IS_CORE_SQL}) AS is_core
            FROM ${TABLE}
            ${whereSql}
            ORDER BY student_id, course_code, semester
          ) deduped
          GROUP BY student_id
        ) summary
        ORDER BY ${sortField} ${sortDir}
        LIMIT :limit OFFSET :offset
      `;
      const rows = await sequelize.query(dataQuery, { replacements, type: QueryTypes.SELECT });

      const data = rows.map(r => ({
        student_id: r.student_id,
        student_name: r.student_name,
        batch: r.batch,
        course_count: parseInt(r.course_count, 10),
        department_count: parseInt(r.department_count, 10),
        departments: r.departments,
        areas: r.areas,
        academic_years: r.academic_years,
        total_credits: parseFloat(r.total_credits),
        core_credits: parseFloat(r.core_credits),
        core_course_count: parseInt(r.core_course_count, 10),
        elective_course_count: parseInt(r.elective_course_count, 10),
      }));

      res.json({ data, total, page, pages: Math.ceil(total / limit) });
    } catch (error) {
      console.error('Error fetching annexure student summary:', {
        message: error.message,
        stack: error.stack,
        params: req.query,
      });
      res.status(500).json({ message: 'Error fetching student summary', error: error.message });
    }
  },

  // GET /api/annexurestudentcourses/students/:studentId/courses
  // Returns every course row for one student, unfiltered. The detail modal
  // applies semester / academic year / year filters client-side against
  // this payload so toggling those controls is instant (no round-trip).
  async getStudentCourses(req, res) {
    try {
      const { studentId } = req.params;
      if (!studentId) {
        return res.status(400).json({ message: 'studentId is required' });
      }

      const rows = await sequelize.query(`
        SELECT *
        FROM ${TABLE}
        WHERE student_id = :studentId
        ORDER BY academic_year ASC, semester ASC, course_code ASC
      `, { replacements: { studentId }, type: QueryTypes.SELECT });

      if (rows.length === 0) {
        return res.status(404).json({ message: 'No courses found for this student' });
      }

      res.json({
        student_id: studentId,
        student_name: rows[0].student_name,
        batch: rows[0].batch,
        courses: rows,
      });
    } catch (error) {
      console.error('Error fetching student courses:', {
        message: error.message,
        stack: error.stack,
        studentId: req.params.studentId,
      });
      res.status(500).json({ message: 'Error fetching student courses', error: error.message });
    }
  },
};

module.exports = annexureStudentCoursesStudentsController;