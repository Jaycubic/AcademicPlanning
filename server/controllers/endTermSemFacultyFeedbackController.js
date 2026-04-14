// server/controllers/endTermSemFacultyFeedbackController.js
const { Op, fn, col } = require('sequelize');
const redisClient = require('../utils/redisClient');
const sequelize = require('../config/connection');
const EndTermSemFacultyFeedback = require('../models/EndTermSemFacultyFeedback');
const FeedbackQuestion = require('../models/FeedbackQuestion');
const User = require('../models/User');
const cacheEndTermSemFacultyFeedback = require('../service/cacheEndTermSemFacultyFeedback'); // Import to trigger refresh on writes
require('dotenv').config();
const { importEndTermSemFacultyFeedbackData } = require('./importEndTermSemFacultyFeedbackController');

// ── Helper: resolve faculty full name from JWT user id ───────────────────────
async function resolveFacultyName(userId) {
  const user = await User.findByPk(userId);
  if (!user) return { error: 'User not found', status: 404 };
  if (!user.username) return { error: 'No name/username linked to your account', status: 404 };
  return { name: user.username };
}

// ── Helper: WHERE clause matching any of the four faculty-name slots ──────────
function buildNameWhere(facultyName) {
  const search = `%${facultyName.trim()}%`;
  return {
    [Op.or]: [
      { primary_faculty_full_name:   { [Op.iLike]: search } },
      { secondary_faculty_full_name: { [Op.iLike]: search } },
      { third_faculty_full_name:     { [Op.iLike]: search } },
      { fourth_faculty_full_name:    { [Op.iLike]: search } },
    ],
  };
}

// ── Helper: fetch end-term feedback questions ordered ─────────────────────────
async function fetchQuestions() {
  return FeedbackQuestion.findAll({
    order: [['question_order', 'ASC']],
    raw:   true,
  });
}

const endTermSemFacultyFeedbackController = {
  async getAllEndTermSemFacultyFeedback(req, res) {
    try {
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 100;
      const offset = (page - 1) * limit;
      const search = req.query.search || '';
      const sortField = req.query.sortField || 'id';
      const sortDir = req.query.sortDir || 'ASC';

      // Build filters
      const filters = {};

      // Global search across all text columns
      if (search) {
        filters[Op.or] = [
          { term: { [Op.iLike]: `%${search}%` } },
          { course_offering: { [Op.iLike]: `%${search}%` } },
          { department_account_name: { [Op.iLike]: `%${search}%` } },
          { primary_faculty_full_name: { [Op.iLike]: `%${search}%` } },
          { secondary_faculty_full_name: { [Op.iLike]: `%${search}%` } },
          { third_faculty_full_name: { [Op.iLike]: `%${search}%` } },
          { fourth_faculty_full_name: { [Op.iLike]: `%${search}%` } },
          { comments: { [Op.iLike]: `%${search}%` } },
        ];
      }

      // Column filters (exact matches) - efficient use of indexes via Op.in
      const columns = ['term', 'department_account_name', 'pf_visiting', 'primary_faculty_full_name', 'course_offering'];
      for (const column of columns) {
        if (req.query[column]) {
          const vals = req.query[column].split(',');
          const nonEmpty = vals.filter(v => v !== '');
          const hasBlank = vals.includes('');
          const colFilter = [];
          if (nonEmpty.length > 0) {
            colFilter.push({ [Op.in]: nonEmpty });
          }
          if (hasBlank) {
            colFilter.push({ [Op.is]: null });
          }
          if (colFilter.length > 0) {
            filters[column] = { [Op.or]: colFilter };
          }
        }
      }

      // Order - leverage indexes
      const order = [[sortField, sortDir]];

      if (Object.keys(filters).length > 0 || search) {
        // If filters or search present, query DB directly (efficient with indexes)
        const { count, rows } = await EndTermSemFacultyFeedback.findAndCountAll({
          where: filters,
          limit,
          offset,
          order,
        });
        // Fetch questions once
        const questions = await FeedbackQuestion.findAll({
          order: [['question_order', 'ASC']],
          raw: true,
        });
        res.json({
          data: rows,
          total: count,
          page,
          pages: Math.ceil(count / limit),
          questions,
        });
      } else {
        // No filters: Try Redis first
        const cachedTotal = await redisClient.get('totalEndTermSemFacultyFeedbackCount');
        const cachedPageData = await redisClient.get(`endTermSemFacultyFeedback:page:${page}`);
        if (cachedTotal && cachedPageData) {
          const total = JSON.parse(cachedTotal).total;
          const data = JSON.parse(cachedPageData);
          // Fetch questions once
          const questions = await FeedbackQuestion.findAll({
            order: [['question_order', 'ASC']],
            raw: true,
          });
          res.json({
            data,
            total,
            page,
            pages: Math.ceil(total / limit),
            questions,
          });
        } else {
          // Fallback to DB if cache miss
          const { count, rows } = await EndTermSemFacultyFeedback.findAndCountAll({
            limit,
            offset,
            order,
          });
          // Fetch questions once
          const questions = await FeedbackQuestion.findAll({
            order: [['question_order', 'ASC']],
            raw: true,
          });
          res.json({
            data: rows,
            total: count,
            page,
            pages: Math.ceil(count / limit),
            questions,
          });
          // Trigger cache refresh in background
          cacheEndTermSemFacultyFeedback();
        }
      }
    } catch (error) {
      console.error('Error fetching end term sem faculty feedback:', error);
      res.status(500).json({ message: 'Error fetching end term sem faculty feedback', error: error.message });
    }
  },

  async getUnique(req, res) {
    try {
      const { column } = req.query;
      const search = req.query.search || '';
      const allowedColumns = ['term', 'department_account_name', 'pf_visiting', 'primary_faculty_full_name', 'course_offering'];
      if (!allowedColumns.includes(column)) {
        return res.status(400).json({ message: 'Invalid column' });
      }

      const where = { [column]: { [Op.not]: null } };
      if (search) {
        where[column][Op.iLike] = `%${search}%`;
      }

      const values = await EndTermSemFacultyFeedback.findAll({
        attributes: [[fn('DISTINCT', col(column)), column]],
        where,
        order: [[column, 'ASC']],
        raw: true,
      });

      const unique = values.map(v => v[column]).filter(val => val !== '');

      res.json(unique);
    } catch (error) {
      console.error('Error fetching unique values:', error);
      res.status(500).json({ message: 'Error fetching unique values', error: error.message });
    }
  },

  async createEndTermSemFacultyFeedback(req, res) {
    try {
      const { term, booked_places, course_offering, credits, department_account_name, pf_visiting, primary_faculty_full_name /* add all other fields as needed */ } = req.body;
      if (!term || !course_offering || !credits) {
        return res.status(400).json({ message: 'Missing required fields' });
      }

      const newEndTermSemFacultyFeedback = await EndTermSemFacultyFeedback.create({
        term,
        booked_places,
        course_offering,
        credits,
        department_account_name,
        pf_visiting,
        primary_faculty_full_name,
        // ... map other body fields
      });

      // Refresh cache after write
      cacheEndTermSemFacultyFeedback();

      res.status(201).json({ message: 'End term sem faculty feedback created successfully', endTermSemFacultyFeedback: newEndTermSemFacultyFeedback });
    } catch (error) {
      console.error('Error creating end term sem faculty feedback:', error);
      res.status(500).json({ message: 'Error creating end term sem faculty feedback', error: error.message });
    }
  },

  async getEndTermSemFacultyFeedbackById(req, res) {
    try {
      const { id } = req.params;
      const endTermSemFacultyFeedback = await EndTermSemFacultyFeedback.findByPk(id);
      if (!endTermSemFacultyFeedback) {
        return res.status(404).json({ message: 'End term sem faculty feedback not found' });
      }
      res.json(endTermSemFacultyFeedback);
    } catch (error) {
      console.error('Error fetching end term sem faculty feedback:', error);
      res.status(500).json({ message: 'Error fetching end term sem faculty feedback', error: error.message });
    }
  },

  async updateEndTermSemFacultyFeedback(req, res) {
    try {
      const { id } = req.params;
      const updateData = req.body; // Assume partial updates

      const endTermSemFacultyFeedback = await EndTermSemFacultyFeedback.findByPk(id);
      if (!endTermSemFacultyFeedback) {
        return res.status(404).json({ message: 'End term sem faculty feedback not found' });
      }

      await endTermSemFacultyFeedback.update(updateData);

      // Refresh cache after write
      cacheEndTermSemFacultyFeedback();

      res.json({ message: 'End term sem faculty feedback updated successfully', endTermSemFacultyFeedback });
    } catch (error) {
      console.error('Error updating end term sem faculty feedback:', error);
      res.status(500).json({ message: 'Error updating end term sem faculty feedback', error: error.message });
    }
  },

  async deleteEndTermSemFacultyFeedback(req, res) {
    try {
      const { id } = req.params;
      const endTermSemFacultyFeedback = await EndTermSemFacultyFeedback.findByPk(id);
      if (!endTermSemFacultyFeedback) {
        return res.status(404).json({ message: 'End term sem faculty feedback not found' });
      }
      await endTermSemFacultyFeedback.destroy();

      // Refresh cache after write
      cacheEndTermSemFacultyFeedback();

      res.json({ message: 'End term sem faculty feedback deleted successfully' });
    } catch (error) {
      console.error('Error deleting end term sem faculty feedback:', error);
      res.status(500).json({ message: 'Error deleting end term sem faculty feedback', error: error.message });
    }
  },

  async importFromSheet(req, res) {
    try {
      const response = await importEndTermSemFacultyFeedbackData();
      if (response.success) {
        cacheEndTermSemFacultyFeedback();
        res.json({ message: response.message });
      } else {
        res.status(400).json({ message: response.message });
      }
    } catch (error) {
      console.error('Error importing from sheet:', error);
      res.status(500).json({ message: 'Error importing from sheet', error: error.message });
    }
  },

  // ── GET /api/end-term-sem-faculty-feedback/my-feedback
  // Faculty: all end-term feedback rows that mention their name in any slot.
  async getFeedbackForSelf(req, res) {
    try {
      const resolved = await resolveFacultyName(req.user.userId);
      if (resolved.error) return res.status(resolved.status).json({ message: resolved.error });

      const where = buildNameWhere(resolved.name);

      // Apply multi-value term / course_offering filters
      if (req.query.terms) {
        const vals = req.query.terms.split(',').filter(Boolean);
        if (vals.length) where.term = { [Op.in]: vals };
      }
      if (req.query.course_offerings) {
        const vals = req.query.course_offerings.split(',').filter(Boolean);
        if (vals.length) where.course_offering = { [Op.in]: vals };
      }

      const { count, rows } = await EndTermSemFacultyFeedback.findAndCountAll({
        where,
        limit: 500,
        offset: 0,
        order: [['course_offering', 'ASC']],
      });

      const questions = await fetchQuestions();

      return res.json({
        data:        rows,
        total:       count,
        page:        1,
        pages:       1,
        questions,
        facultyName: resolved.name,
      });
    } catch (err) {
      console.error('getFeedbackForSelf error:', err);
      return res.status(500).json({ message: 'Server error', error: err.message });
    }
  },

  // ── GET /api/end-term-sem-faculty-feedback/admin
  // Admin only: end-term feedback for ONE specific faculty.
  async getFeedbackForFacultyAdmin(req, res) {
    try {
      if (req.user.role !== 'admin') {
        return res.status(403).json({ message: 'Access denied. Admin privileges required.' });
      }

      const facultyName = req.query.faculty_name?.trim();
      if (!facultyName) {
        return res.status(400).json({ message: 'faculty_name query parameter is required.' });
      }

      const where = buildNameWhere(facultyName);

      if (req.query.terms) {
        const vals = req.query.terms.split(',').filter(Boolean);
        if (vals.length) where.term = { [Op.in]: vals };
      }
      if (req.query.course_offerings) {
        const vals = req.query.course_offerings.split(',').filter(Boolean);
        if (vals.length) where.course_offering = { [Op.in]: vals };
      }

      const { count, rows } = await EndTermSemFacultyFeedback.findAndCountAll({
        where,
        limit: 500,
        offset: 0,
        order: [['course_offering', 'ASC']],
      });

      const questions = await fetchQuestions();

      return res.json({
        data:        rows,
        total:       count,
        page:        1,
        pages:       1,
        questions,
        facultyName,
      });
    } catch (err) {
      console.error('getFeedbackForFacultyAdmin error:', err);
      return res.status(500).json({ message: 'Server error', error: err.message });
    }
  },

  // ── GET /api/end-term-sem-faculty-feedback/admin/faculty-list
  // Admin only: all distinct faculty names across all four slots.
  async getFacultyList(req, res) {
    try {
      if (req.user.role !== 'admin') {
        return res.status(403).json({ message: 'Access denied. Admin privileges required.' });
      }

      const [primary, secondary, tertiary, fourth] = await Promise.all([
        EndTermSemFacultyFeedback.findAll({
          attributes: [[fn('DISTINCT', col('primary_faculty_full_name')), 'name']],
          where: { primary_faculty_full_name: { [Op.not]: null } },
          raw: true,
        }),
        EndTermSemFacultyFeedback.findAll({
          attributes: [[fn('DISTINCT', col('secondary_faculty_full_name')), 'name']],
          where: { secondary_faculty_full_name: { [Op.not]: null } },
          raw: true,
        }),
        EndTermSemFacultyFeedback.findAll({
          attributes: [[fn('DISTINCT', col('third_faculty_full_name')), 'name']],
          where: { third_faculty_full_name: { [Op.not]: null } },
          raw: true,
        }),
        EndTermSemFacultyFeedback.findAll({
          attributes: [[fn('DISTINCT', col('fourth_faculty_full_name')), 'name']],
          where: { fourth_faculty_full_name: { [Op.not]: null } },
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

      return res.json({ faculties: unique });
    } catch (err) {
      console.error('getFacultyList error:', err);
      return res.status(500).json({ message: 'Server error', error: err.message });
    }
  },

  // ── GET /api/end-term-sem-faculty-feedback/filter-values
  // Returns distinct terms and course offerings scoped to the faculty.
  async getFilterValues(req, res) {
    try {
      let where = {};

      if (req.user.role === 'admin') {
        const facultyName = req.query.faculty_name?.trim();
        if (facultyName) {
          where = buildNameWhere(facultyName);
        }
      } else {
        const resolved = await resolveFacultyName(req.user.userId);
        if (resolved.error) return res.status(resolved.status).json({ message: resolved.error });
        where = buildNameWhere(resolved.name);
      }

      const [terms, courseOfferings] = await Promise.all([
        EndTermSemFacultyFeedback.findAll({
          attributes: [[fn('DISTINCT', col('term')), 'term']],
          where: { ...where, term: { [Op.not]: null } },
          order: [['term', 'ASC']],
          raw: true,
        }),
        EndTermSemFacultyFeedback.findAll({
          attributes: [[fn('DISTINCT', col('course_offering')), 'course_offering']],
          where: { ...where, course_offering: { [Op.not]: null } },
          order: [['course_offering', 'ASC']],
          raw: true,
        }),
      ]);

      return res.json({
        terms:           terms.map(r => r.term).filter(Boolean),
        courseOfferings: courseOfferings.map(r => r.course_offering).filter(Boolean),
      });
    } catch (err) {
      console.error('getFilterValues error:', err);
      return res.status(500).json({ message: 'Server error', error: err.message });
    }
  },

  // ── GET /api/end-term-sem-faculty-feedback/analytics
  // Returns per-row analytics data for a faculty member across all (or filtered) terms.
  // Admin: requires faculty_name query param.
  // Faculty: resolves name from their own JWT.
  // Optional filter: ?terms=T1,T2
  async getDashboardAnalytics(req, res) {
    try {
      let facultyName;

      if (req.user.role === 'admin') {
        facultyName = req.query.faculty_name?.trim();
        if (!facultyName) {
          return res.status(400).json({ message: 'faculty_name query parameter is required for admin.' });
        }
      } else {
        const resolved = await resolveFacultyName(req.user.userId);
        if (resolved.error) return res.status(resolved.status).json({ message: resolved.error });
        facultyName = resolved.name;
      }

      const where = buildNameWhere(facultyName);

      if (req.query.terms) {
        const vals = req.query.terms.split(',').filter(Boolean);
        if (vals.length) where.term = { [Op.in]: vals };
      }

      const rows = await EndTermSemFacultyFeedback.findAll({
        where,
        order: [['term', 'ASC'], ['course_offering', 'ASC']],
      });

      // Helper: find which slot this faculty is in for a given row
      const detectSlot = (row) => {
        const n = facultyName.toLowerCase().trim();
        if ((row.primary_faculty_full_name   || '').toLowerCase().includes(n)) return 'primary';
        if ((row.secondary_faculty_full_name || '').toLowerCase().includes(n)) return 'secondary';
        if ((row.third_faculty_full_name     || '').toLowerCase().includes(n)) return 'third';
        if ((row.fourth_faculty_full_name    || '').toLowerCase().includes(n)) return 'fourth';
        return null;
      };

      // Build per-row analytics
      const analyticsRows = [];
      let totalResponses = 0;
      let totalStudents = 0;
      let instrTotal = 0, instrCount = 0;
      let weightedTotal = 0, weightedCount = 0, weightedSum = 0;
      let creditsSet = new Set();

      for (const row of rows) {
        const slot = detectSlot(row);
        if (!slot) continue;

        const prefix = slot === 'third' ? 'third' : slot === 'fourth' ? 'fourth' : slot === 'secondary' ? 'secondary' : 'primary';
        const instructorAvg  = row[`${prefix}_endterm_instructor_average`];
        const courseAvg      = row[`${prefix}_endterm_course_average`];
        const responseCount  = row[`${prefix}_endterm_response_count`];
        const credits        = row[`${prefix}_faculty_credits`];
        const weightedAvg    = row[`${prefix}_instructor_weighted_average`];
        const bookedPlaces   = row.booked_places;
        const responsePct    = bookedPlaces && responseCount ? Math.round((Number(responseCount) / Number(bookedPlaces)) * 100) : null;

        analyticsRows.push({
          id:              row.id,
          term:            row.term,
          course_offering: row.course_offering,
          slot,
          credits:         credits != null ? credits : null,
          instructorAvg:   instructorAvg != null ? Number(instructorAvg) : null,
          courseAvg:       courseAvg != null ? Number(courseAvg) : null,
          responseCount:   responseCount != null ? Number(responseCount) : null,
          weightedAvg:     weightedAvg != null ? Number(weightedAvg) : null,
          bookedPlaces:    bookedPlaces != null ? Number(bookedPlaces) : null,
          responsePct,
        });

        if (responseCount != null) totalResponses += Number(responseCount);
        if (bookedPlaces  != null) totalStudents  += Number(bookedPlaces);
        if (instructorAvg != null) { instrTotal += Number(instructorAvg); instrCount++; }
        if (weightedAvg   != null && !isNaN(Number(weightedAvg))) {
          weightedTotal += Number(weightedAvg);
          weightedSum   += Number(weightedAvg);
          weightedCount++;
        }
        if (credits != null) creditsSet.add(Number(credits));
      }

      const aggregate = {
        totalRows:       analyticsRows.length,
        totalResponses,
        totalStudents,
        overallResponsePct: totalStudents > 0 ? Math.round((totalResponses / totalStudents) * 100) : null,
        avgInstructor:   instrCount > 0 ? (instrTotal / instrCount) : null,
        weightedAvg:     weightedCount > 0 ? (weightedTotal / weightedCount) : null,
        weightedSum:     weightedCount > 0 ? weightedSum : null,
        credits:         creditsSet.size > 0 ? [...creditsSet] : null,
      };

      const terms = await EndTermSemFacultyFeedback.findAll({
        attributes: [[fn('DISTINCT', col('term')), 'term']],
        where: buildNameWhere(facultyName),
        order: [['term', 'ASC']],
        raw: true,
      });

      return res.json({
        facultyName,
        rows: analyticsRows,
        aggregate,
        allTerms: terms.map(r => r.term).filter(Boolean),
      });
    } catch (err) {
      console.error('getDashboardAnalytics error:', err);
      return res.status(500).json({ message: 'Server error', error: err.message });
    }
  },
};

module.exports = endTermSemFacultyFeedbackController;