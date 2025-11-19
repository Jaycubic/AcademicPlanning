const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const MidTermFacultyFeedback = require('../models/MidTermFacultyFeedback');
const FeedbackQuestion = require('../models/FeedbackQuestion');
const redis = require('redis');
const cacheMidTermFacultyFeedback = require('../service/cacheMidTermFacultyFeedback'); // Import to trigger refresh on writes
require('dotenv').config();
const { importMidTermFacultyFeedbackData } = require('./importMidTermFacultyFeedbackController');

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

const midTermFacultyFeedbackController = {
  async getAllMidTermFacultyFeedback(req, res) {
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
          { course_offering: { [Op.iLike]: `%${search}%` } },
          { department_account_name: { [Op.iLike]: `%${search}%` } },
          { primary_faculty_full_name: { [Op.iLike]: `%${search}%` } },
          { secondary_faculty_full_name: { [Op.iLike]: `%${search}%` } },
          { third_faculty_full_name: { [Op.iLike]: `%${search}%` } },
          { fourth_faculty_full_name: { [Op.iLike]: `%${search}%` } },
          { q6: { [Op.iLike]: `%${search}%` } },
          { q7: { [Op.iLike]: `%${search}%` } },
          { q8: { [Op.iLike]: `%${search}%` } },
          { q9: { [Op.iLike]: `%${search}%` } },
        ];
      }

      // Column filters (exact matches) - efficient use of indexes via Op.in
      const columns = ['department_account_name', 'pf_visiting', 'primary_faculty_full_name', 'course_offering'];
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
        const { count, rows } = await MidTermFacultyFeedback.findAndCountAll({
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
        const cachedTotal = await redisClient.get('totalMidTermFacultyFeedbackCount');
        const cachedPageData = await redisClient.get(`midTermFacultyFeedback:page:${page}`);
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
          const { count, rows } = await MidTermFacultyFeedback.findAndCountAll({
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
          cacheMidTermFacultyFeedback();
        }
      }
    } catch (error) {
      console.error('Error fetching mid term faculty feedback:', error);
      res.status(500).json({ message: 'Error fetching mid term faculty feedback', error: error.message });
    }
  },

  async getUnique(req, res) {
    try {
      const { column } = req.query;
      const search = req.query.search || '';
      const allowedColumns = ['department_account_name', 'pf_visiting', 'primary_faculty_full_name', 'course_offering'];
      if (!allowedColumns.includes(column)) {
        return res.status(400).json({ message: 'Invalid column' });
      }

      const where = { [column]: { [Op.not]: null } };
      if (search) {
        where[column][Op.iLike] = `%${search}%`;
      }

      const values = await MidTermFacultyFeedback.findAll({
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

  async createMidTermFacultyFeedback(req, res) {
    try {
      const { course_feedback_name, course_offering, primary_faculty_full_name /* add all other fields as needed */ } = req.body;
      if (!course_feedback_name || !course_offering) {
        return res.status(400).json({ message: 'Missing required fields' });
      }

      const newMidTermFacultyFeedback = await MidTermFacultyFeedback.create({
        course_feedback_name,
        course_offering,
        primary_faculty_full_name,
        // ... map other body fields
      });

      // Refresh cache after write
      cacheMidTermFacultyFeedback();

      res.status(201).json({ message: 'Mid term faculty feedback created successfully', midTermFacultyFeedback: newMidTermFacultyFeedback });
    } catch (error) {
      console.error('Error creating mid term faculty feedback:', error);
      res.status(500).json({ message: 'Error creating mid term faculty feedback', error: error.message });
    }
  },

  async getMidTermFacultyFeedbackById(req, res) {
    try {
      const { id } = req.params;
      const midTermFacultyFeedback = await MidTermFacultyFeedback.findByPk(id);
      if (!midTermFacultyFeedback) {
        return res.status(404).json({ message: 'Mid term faculty feedback not found' });
      }
      res.json(midTermFacultyFeedback);
    } catch (error) {
      console.error('Error fetching mid term faculty feedback:', error);
      res.status(500).json({ message: 'Error fetching mid term faculty feedback', error: error.message });
    }
  },

  async updateMidTermFacultyFeedback(req, res) {
    try {
      const { id } = req.params;
      const updateData = req.body; // Assume partial updates

      const midTermFacultyFeedback = await MidTermFacultyFeedback.findByPk(id);
      if (!midTermFacultyFeedback) {
        return res.status(404).json({ message: 'Mid term faculty feedback not found' });
      }

      await midTermFacultyFeedback.update(updateData);

      // Refresh cache after write
      cacheMidTermFacultyFeedback();

      res.json({ message: 'Mid term faculty feedback updated successfully', midTermFacultyFeedback });
    } catch (error) {
      console.error('Error updating mid term faculty feedback:', error);
      res.status(500).json({ message: 'Error updating mid term faculty feedback', error: error.message });
    }
  },

  async deleteMidTermFacultyFeedback(req, res) {
    try {
      const { id } = req.params;
      const midTermFacultyFeedback = await MidTermFacultyFeedback.findByPk(id);
      if (!midTermFacultyFeedback) {
        return res.status(404).json({ message: 'Mid term faculty feedback not found' });
      }
      await midTermFacultyFeedback.destroy();

      // Refresh cache after write
      cacheMidTermFacultyFeedback();

      res.json({ message: 'Mid term faculty feedback deleted successfully' });
    } catch (error) {
      console.error('Error deleting mid term faculty feedback:', error);
      res.status(500).json({ message: 'Error deleting mid term faculty feedback', error: error.message });
    }
  },

  async importFromSheet(req, res) {
    try {
      const response = await importMidTermFacultyFeedbackData();
      if (response.success) {
        cacheMidTermFacultyFeedback();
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

module.exports = midTermFacultyFeedbackController;