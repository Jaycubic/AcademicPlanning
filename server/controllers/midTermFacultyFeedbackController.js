const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const MidTermSemFacultyFeedback = require('../models/MidTermSemFacultyFeedback');
const MidTermFeedbackQuestion = require('../models/MidTermFeedbackQuestion');
const redis = require('redis');
const cacheMidTermSemFacultyFeedback = require('../service/cacheMidTermSemFacultyFeedback'); // Import to trigger refresh on writes
require('dotenv').config();
const { importMidTermSemFacultyFeedbackData } = require('./importMidTermSemFacultyFeedbackController');

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

const midTermSemFacultyFeedbackController = {
  async getAllMidTermSemFacultyFeedback(req, res) {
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
          { m1: { [Op.iLike]: `%${search}%` } },
          { m2: { [Op.iLike]: `%${search}%` } },
          { m3: { [Op.iLike]: `%${search}%` } },
          { m4: { [Op.iLike]: `%${search}%` } },
          { m5: { [Op.iLike]: `%${search}%` } },
          { m6: { [Op.iLike]: `%${search}%` } },
          { m7: { [Op.iLike]: `%${search}%` } },
          { m8: { [Op.iLike]: `%${search}%` } },
          { m9: { [Op.iLike]: `%${search}%` } },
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
        const { count, rows } = await MidTermSemFacultyFeedback.findAndCountAll({
          where: filters,
          limit,
          offset,
          order,
        });
        // Fetch questions once
        const questions = await MidTermFeedbackQuestion.findAll({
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
        const cachedTotal = await redisClient.get('totalMidTermSemFacultyFeedbackCount');
        const cachedPageData = await redisClient.get(`midTermSemFacultyFeedback:page:${page}`);
        if (cachedTotal && cachedPageData) {
          const total = JSON.parse(cachedTotal).total;
          const data = JSON.parse(cachedPageData);
          // Fetch questions once
          const questions = await MidTermFeedbackQuestion.findAll({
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
          const { count, rows } = await MidTermSemFacultyFeedback.findAndCountAll({
            limit,
            offset,
            order,
          });
          // Fetch questions once
          const questions = await MidTermFeedbackQuestion.findAll({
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
          cacheMidTermSemFacultyFeedback();
        }
      }
    } catch (error) {
      console.error('Error fetching mid term sem faculty feedback:', error);
      res.status(500).json({ message: 'Error fetching mid term sem faculty feedback', error: error.message });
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

      const values = await MidTermSemFacultyFeedback.findAll({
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

  async createMidTermSemFacultyFeedback(req, res) {
    try {
      const { course_feedback_name, primary_faculty_full_name, pf_visiting, secondary_faculty_full_name, sf_visiting, third_faculty_full_name, tf_visiting, fourth_faculty_full_name, ff_visiting, m1, m2, m3, m4, m5, m6, m7, m8, m9, department_account_name, course_offering } = req.body;
      if (!course_offering) {
        return res.status(400).json({ message: 'Missing required fields' });
      }

      const newMidTermSemFacultyFeedback = await MidTermSemFacultyFeedback.create({
        course_feedback_name,
        primary_faculty_full_name,
        pf_visiting,
        secondary_faculty_full_name,
        sf_visiting,
        third_faculty_full_name,
        tf_visiting,
        fourth_faculty_full_name,
        ff_visiting,
        m1,
        m2,
        m3,
        m4,
        m5,
        m6,
        m7,
        m8,
        m9,
        department_account_name,
        course_offering,
      });

      // Refresh cache after write
      cacheMidTermSemFacultyFeedback();

      res.status(201).json({ message: 'Mid term sem faculty feedback created successfully', midTermSemFacultyFeedback: newMidTermSemFacultyFeedback });
    } catch (error) {
      console.error('Error creating mid term sem faculty feedback:', error);
      res.status(500).json({ message: 'Error creating mid term sem faculty feedback', error: error.message });
    }
  },

  async getMidTermSemFacultyFeedbackById(req, res) {
    try {
      const { id } = req.params;
      const midTermSemFacultyFeedback = await MidTermSemFacultyFeedback.findByPk(id);
      if (!midTermSemFacultyFeedback) {
        return res.status(404).json({ message: 'Mid term sem faculty feedback not found' });
      }
      res.json(midTermSemFacultyFeedback);
    } catch (error) {
      console.error('Error fetching mid term sem faculty feedback:', error);
      res.status(500).json({ message: 'Error fetching mid term sem faculty feedback', error: error.message });
    }
  },

  async updateMidTermSemFacultyFeedback(req, res) {
    try {
      const { id } = req.params;
      const updateData = req.body; // Assume partial updates

      const midTermSemFacultyFeedback = await MidTermSemFacultyFeedback.findByPk(id);
      if (!midTermSemFacultyFeedback) {
        return res.status(404).json({ message: 'Mid term sem faculty feedback not found' });
      }

      await midTermSemFacultyFeedback.update(updateData);

      // Refresh cache after write
      cacheMidTermSemFacultyFeedback();

      res.json({ message: 'Mid term sem faculty feedback updated successfully', midTermSemFacultyFeedback });
    } catch (error) {
      console.error('Error updating mid term sem faculty feedback:', error);
      res.status(500).json({ message: 'Error updating mid term sem faculty feedback', error: error.message });
    }
  },

  async deleteMidTermSemFacultyFeedback(req, res) {
    try {
      const { id } = req.params;
      const midTermSemFacultyFeedback = await MidTermSemFacultyFeedback.findByPk(id);
      if (!midTermSemFacultyFeedback) {
        return res.status(404).json({ message: 'Mid term sem faculty feedback not found' });
      }
      await midTermSemFacultyFeedback.destroy();

      // Refresh cache after write
      cacheMidTermSemFacultyFeedback();

      res.json({ message: 'Mid term sem faculty feedback deleted successfully' });
    } catch (error) {
      console.error('Error deleting mid term sem faculty feedback:', error);
      res.status(500).json({ message: 'Error deleting mid term sem faculty feedback', error: error.message });
    }
  },

  async importFromSheet(req, res) {
    try {
      const response = await importMidTermSemFacultyFeedbackData();
      if (response.success) {
        cacheMidTermSemFacultyFeedback();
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

module.exports = midTermSemFacultyFeedbackController;