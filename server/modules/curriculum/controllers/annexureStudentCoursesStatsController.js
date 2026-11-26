// server/controllers/annexureStudentCoursesStatsController.js
//
// Powers the top "Statistics" strip on the dashboard. Every aggregate here
// respects whatever search/column filters are currently applied, so the
// numbers always describe exactly what's in the (filtered) grid below them —
// the same contract a Salesforce list-view + pivot would give you.
const { QueryTypes } = require('sequelize');
const sequelize = require('../../../config/connection');
const {
  buildFilterWhereClause,
  CREDITS_NUMERIC_SQL,
  IS_CORE_SQL,
} = require('../../../utils/annexureStudentCoursesQueryBuilder');

const TABLE = 'app.annexurestudentcourses';

const annexureStudentCoursesStatsController = {
  // GET /api/annexurestudentcourses/stats
  async getStats(req, res) {
    try {
      const { whereSql, replacements } = buildFilterWhereClause(req.query);
      const coreWhereSql = whereSql ? `${whereSql} AND ${IS_CORE_SQL}` : ` WHERE ${IS_CORE_SQL}`;

      const [
        studentsByDepartment,
        classSizeByCourse,
        studentsByArea,
        studentsByBatch,
        coreCreditsRows,
        totalsRows,
      ] = await Promise.all([
        // 1. Students per department
        sequelize.query(`
          SELECT department, COUNT(DISTINCT student_id) AS student_count
          FROM ${TABLE}
          ${whereSql}
          GROUP BY department
          ORDER BY student_count DESC, department ASC
        `, { replacements, type: QueryTypes.SELECT }),

        // 2. Class size per unique course code / course title
        sequelize.query(`
          SELECT course_code, course_title, COUNT(DISTINCT student_id) AS class_size
          FROM ${TABLE}
          ${whereSql}
          GROUP BY course_code, course_title
          ORDER BY class_size DESC, course_code ASC
        `, { replacements, type: QueryTypes.SELECT }),

        // 4. Students per area
        sequelize.query(`
          SELECT area, COUNT(DISTINCT student_id) AS student_count
          FROM ${TABLE}
          ${whereSql}
          GROUP BY area
          ORDER BY student_count DESC, area ASC
        `, { replacements, type: QueryTypes.SELECT }),

        // 5. Students per batch
        sequelize.query(`
          SELECT batch, COUNT(DISTINCT student_id) AS student_count
          FROM ${TABLE}
          ${whereSql}
          GROUP BY batch
          ORDER BY student_count DESC, batch ASC
        `, { replacements, type: QueryTypes.SELECT }),

        // 3. Total credits, CORE courses only (attribute = 'Core')
        sequelize.query(`
          SELECT
            COALESCE(SUM(${CREDITS_NUMERIC_SQL}), 0) AS total_core_credits,
            COUNT(*) AS core_record_count,
            COUNT(DISTINCT student_id) AS core_student_count
          FROM ${TABLE}
          ${coreWhereSql}
        `, { replacements, type: QueryTypes.SELECT }),

        // Headline totals for the strip
        sequelize.query(`
          SELECT
            COUNT(DISTINCT student_id) AS total_students,
            COUNT(DISTINCT department) AS total_departments,
            COUNT(DISTINCT course_code) AS total_courses,
            COUNT(DISTINCT area) AS total_areas,
            COUNT(DISTINCT batch) AS total_batches,
            COUNT(*) AS total_records
          FROM ${TABLE}
          ${whereSql}
        `, { replacements, type: QueryTypes.SELECT }),
      ]);

      const coreRow = coreCreditsRows[0] || {};
      const totals = totalsRows[0] || {};

      res.json({
        studentsByDepartment: studentsByDepartment.map(r => ({
          department: r.department,
          studentCount: parseInt(r.student_count, 10),
        })),
        classSizeByCourse: classSizeByCourse.map(r => ({
          courseCode: r.course_code,
          courseTitle: r.course_title,
          classSize: parseInt(r.class_size, 10),
        })),
        studentsByArea: studentsByArea.map(r => ({
          area: r.area,
          studentCount: parseInt(r.student_count, 10),
        })),
        studentsByBatch: studentsByBatch.map(r => ({
          batch: r.batch,
          studentCount: parseInt(r.student_count, 10),
        })),
        coreCredits: {
          totalCredits: parseFloat(coreRow.total_core_credits || 0),
          recordCount: parseInt(coreRow.core_record_count || 0, 10),
          studentCount: parseInt(coreRow.core_student_count || 0, 10),
        },
        totals: {
          totalStudents: parseInt(totals.total_students || 0, 10),
          totalDepartments: parseInt(totals.total_departments || 0, 10),
          totalCourses: parseInt(totals.total_courses || 0, 10),
          totalAreas: parseInt(totals.total_areas || 0, 10),
          totalBatches: parseInt(totals.total_batches || 0, 10),
          totalRecords: parseInt(totals.total_records || 0, 10),
        },
      });
    } catch (error) {
      console.error('Error computing annexure student courses stats:', {
        message: error.message,
        stack: error.stack,
        params: req.query,
      });
      res.status(500).json({ message: 'Error computing statistics', error: error.message });
    }
  },
};

module.exports = annexureStudentCoursesStatsController;