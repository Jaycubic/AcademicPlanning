// server/controllers/annexureController.js
const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const Annexure = require('../models/Annexure');
const redis = require('redis');
const cacheAnnexure = require('../service/cacheAnnexure'); // Import to trigger refresh on writes
require('dotenv').config();
const { importAnnexureData } = require('./importAnnexureController');

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

const annexureController = {
  async getAllAnnexure(req, res) {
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
          { code: { [Op.iLike]: `%${search}%` } },
          { academic_year: { [Op.iLike]: `%${search}%` } },
          { batch: { [Op.iLike]: `%${search}%` } },
          { semester: { [Op.iLike]: `%${search}%` } },
          { course_code: { [Op.iLike]: `%${search}%` } },
          { course_title: { [Op.iLike]: `%${search}%` } },
          { credits: { [Op.iLike]: `%${search}%` } },
          { capacity: { [Op.iLike]: `%${search}%` } },
          { year: { [Op.iLike]: `%${search}%` } },
          { attribute: { [Op.iLike]: `%${search}%` } },
          { category: { [Op.iLike]: `%${search}%` } },
          { short_name: { [Op.iLike]: `%${search}%` } },
          { department: { [Op.iLike]: `%${search}%` } },
          { area: { [Op.iLike]: `%${search}%` } },
          { course_type: { [Op.iLike]: `%${search}%` } },
          { sessions: { [Op.iLike]: `%${search}%` } },
        ];
      }

      // Column filters (exact matches)
      const columns = ['code', 'academic_year', 'batch', 'semester', 'course_code', 'course_title', 'credits', 'capacity', 'year', 'attribute', 'category', 'short_name', 'department', 'area', 'course_type', 'sessions'];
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

      // Order
      const order = [[sortField, sortDir]];

      if (Object.keys(filters).length > 0 || search) {
        // If filters or search present, query DB
        const { count, rows } = await Annexure.findAndCountAll({
          where: filters,
          limit,
          offset,
          order,
        });
        res.json({
          data: rows,
          total: count,
          page,
          pages: Math.ceil(count / limit),
        });
      } else {
        // No filters: Try Redis first
        const cachedTotal = await redisClient.get('totalAnnexureCount');
        const cachedPageData = await redisClient.get(`annexure:page:${page}`);
        if (cachedTotal && cachedPageData) {
          const total = JSON.parse(cachedTotal).total;
          const data = JSON.parse(cachedPageData);
          res.json({
            data,
            total,
            page,
            pages: Math.ceil(total / limit),
          });
        } else {
          // Fallback to DB if cache miss
          const { count, rows } = await Annexure.findAndCountAll({
            limit,
            offset,
            order,
          });
          res.json({
            data: rows,
            total: count,
            page,
            pages: Math.ceil(count / limit),
          });
          // Trigger cache refresh in background
          cacheAnnexure();
        }
      }
    } catch (error) {
      console.error('Error fetching annexure:', error);
      res.status(500).json({ message: 'Error fetching annexure', error: error.message });
    }
  },

  async getUnique(req, res) {
    try {
      const { column } = req.query;
      const search = req.query.search || '';
      const allowedColumns = ['code', 'academic_year', 'batch', 'semester', 'course_code', 'course_title', 'credits', 'capacity', 'year', 'attribute', 'category', 'short_name', 'department', 'area', 'course_type', 'sessions'];
      if (!allowedColumns.includes(column)) {
        return res.status(400).json({ message: 'Invalid column' });
      }

      const where = { [column]: { [Op.not]: null } };
      if (search) {
        where[column][Op.iLike] = `%${search}%`;
      }

      const values = await Annexure.findAll({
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

  async createAnnexure(req, res) {
    try {
      const { code, academic_year, batch, semester, course_code, course_title, credits, capacity, year, attribute, category, short_name, department, area, course_type, sessions } = req.body;
      if (!code || !academic_year || !batch || !semester || !course_code || !course_title || !credits || !capacity || !department || !area) {
        return res.status(400).json({ message: 'Missing required fields' });
      }

      const newAnnexure = await Annexure.create({
        code,
        academic_year,
        batch,
        semester,
        course_code,
        course_title,
        credits,
        capacity,
        year,
        attribute,
        category,
        short_name,
        department,
        area,
        course_type,
        sessions,
      });

      // Refresh cache after write
      cacheAnnexure();

      res.status(201).json({ message: 'Annexure created successfully', annexure: newAnnexure });
    } catch (error) {
      console.error('Error creating annexure:', error);
      res.status(500).json({ message: 'Error creating annexure', error: error.message });
    }
  },

  async getAnnexureById(req, res) {
    try {
      const { id } = req.params;
      const annexure = await Annexure.findByPk(id);
      if (!annexure) {
        return res.status(404).json({ message: 'Annexure not found' });
      }
      res.json(annexure);
    } catch (error) {
      console.error('Error fetching annexure:', error);
      res.status(500).json({ message: 'Error fetching annexure', error: error.message });
    }
  },

  async updateAnnexure(req, res) {
    try {
      const { id } = req.params;
      const { code, academic_year, batch, semester, course_code, course_title, credits, capacity, year, attribute, category, short_name, department, area, course_type, sessions } = req.body;

      const annexure = await Annexure.findByPk(id);
      if (!annexure) {
        return res.status(404).json({ message: 'Annexure not found' });
      }

      const updateData = {};
      if (code !== undefined) updateData.code = code;
      if (academic_year !== undefined) updateData.academic_year = academic_year;
      if (batch !== undefined) updateData.batch = batch;
      if (semester !== undefined) updateData.semester = semester;
      if (course_code !== undefined) updateData.course_code = course_code;
      if (course_title !== undefined) updateData.course_title = course_title;
      if (credits !== undefined) updateData.credits = credits;
      if (capacity !== undefined) updateData.capacity = capacity;
      if (year !== undefined) updateData.year = year;
      if (attribute !== undefined) updateData.attribute = attribute;
      if (category !== undefined) updateData.category = category;
      if (short_name !== undefined) updateData.short_name = short_name;
      if (department !== undefined) updateData.department = department;
      if (area !== undefined) updateData.area = area;
      if (course_type !== undefined) updateData.course_type = course_type;
      if (sessions !== undefined) updateData.sessions = sessions;

      await annexure.update(updateData);

      // Refresh cache after write
      cacheAnnexure();

      res.json({ message: 'Annexure updated successfully', annexure });
    } catch (error) {
      console.error('Error updating annexure:', error);
      res.status(500).json({ message: 'Error updating annexure', error: error.message });
    }
  },

  async deleteAnnexure(req, res) {
    try {
      const { id } = req.params;
      const annexure = await Annexure.findByPk(id);
      if (!annexure) {
        return res.status(404).json({ message: 'Annexure not found' });
      }
      await annexure.destroy();

      // Refresh cache after write
      cacheAnnexure();

      res.json({ message: 'Annexure deleted successfully' });
    } catch (error) {
      console.error('Error deleting annexure:', error);
      res.status(500).json({ message: 'Error deleting annexure', error: error.message });
    }
  },

  async importFromSheet(req, res) {
    try {
      const response = await importAnnexureData();
      if (response.success) {
        cacheAnnexure();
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

module.exports = annexureController;