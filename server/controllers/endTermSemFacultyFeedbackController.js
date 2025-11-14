const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const EndTermSemFacultyFeedback = require('../models/EndTermSemFacultyFeedback');
const FeedbackQuestion = require('../models/FeedbackQuestion');
const redis = require('redis');
const cacheEndTermSemFacultyFeedback = require('../service/cacheEndTermSemFacultyFeedback'); // Import to trigger refresh on writes
require('dotenv').config();
const { importEndTermSemFacultyFeedbackData } = require('./importEndTermSemFacultyFeedbackController');

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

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
};

module.exports = endTermSemFacultyFeedbackController;