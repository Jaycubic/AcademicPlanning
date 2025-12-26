// server/controllers/foundationCorePlanningController.js
const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const FoundationCorePlanning = require('../models/FoundationCorePlanning');
const redis = require('redis');
const cacheFoundationCorePlanning = require('../service/cacheFoundationCorePlanning'); // Import to trigger refresh on writes
require('dotenv').config();
const { importFoundationCorePlanningData } = require('./importFoundationCorePlanningController');

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

const foundationCorePlanningController = {
  async getAllFoundationCorePlanning(req, res) {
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
          { academic_year: { [Op.iLike]: `%${search}%` } },
          { batch: { [Op.iLike]: `%${search}%` } },
          { semester: { [Op.iLike]: `%${search}%` } },
          { course_code: { [Op.iLike]: `%${search}%` } },
          { course_title: { [Op.iLike]: `%${search}%` } },
          { credits: { [Op.iLike]: `%${search}%` } },
          { section_id: { [Op.iLike]: `%${search}%` } },
          { capacity: { [Op.iLike]: `%${search}%` } },
          { major: { [Op.iLike]: `%${search}%` } },
          { minor: { [Op.iLike]: `%${search}%` } },
          { faculty_name: { [Op.iLike]: `%${search}%` } },
          { regular_visiting: { [Op.iLike]: `%${search}%` } },
          { department: { [Op.iLike]: `%${search}%` } },
          { area: { [Op.iLike]: `%${search}%` } },
          { school: { [Op.iLike]: `%${search}%` } },
        ];
      }

      // Column filters (exact matches)
      const columns = ['academic_year', 'batch', 'semester', 'course_code', 'course_title', 'credits', 'section_id', 'capacity', 'major', 'minor', 'faculty_name', 'regular_visiting', 'department', 'area', 'school'];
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
        const { count, rows } = await FoundationCorePlanning.findAndCountAll({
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
        const cachedTotal = await redisClient.get('totalFoundationCorePlanningCount');
        const cachedPageData = await redisClient.get(`foundationcoreplanning:page:${page}`);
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
          const { count, rows } = await FoundationCorePlanning.findAndCountAll({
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
          cacheFoundationCorePlanning();
        }
      }
    } catch (error) {
      console.error('Error fetching foundation core planning:', error);
      res.status(500).json({ message: 'Error fetching foundation core planning', error: error.message });
    }
  },

  async getUnique(req, res) {
    try {
      const { column } = req.query;
      const search = req.query.search || '';
      const allowedColumns = ['academic_year', 'batch', 'semester', 'course_code', 'course_title', 'credits', 'section_id', 'capacity', 'major', 'minor', 'faculty_name', 'regular_visiting', 'department', 'area', 'school'];
      if (!allowedColumns.includes(column)) {
        return res.status(400).json({ message: 'Invalid column' });
      }

      const where = { [column]: { [Op.not]: null } };
      if (search) {
        where[column][Op.iLike] = `%${search}%`;
      }

      const values = await FoundationCorePlanning.findAll({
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

  async createFoundationCorePlanning(req, res) {
    try {
      const { academic_year, batch, semester, course_code, course_title, credits, major, course_offering_id, section_id, capacity, minor, faculty_name, regular_visiting, department, area, school } = req.body;
      if (!academic_year || !batch || !semester || !course_code || !course_title || !credits || !major) {
        return res.status(400).json({ message: 'Missing required fields' });
      }

      const newFoundationCorePlanning = await FoundationCorePlanning.create({
        academic_year,
        batch,
        semester,
        course_code,
        course_title,
        credits,
        major,
        course_offering_id,
        section_id,
        capacity,
        minor,
        faculty_name,
        regular_visiting,
        department,
        area,
        school,
      });

      // Refresh cache after write
      cacheFoundationCorePlanning();

      res.status(201).json({ message: 'Foundation core planning created successfully', foundationCorePlanning: newFoundationCorePlanning });
    } catch (error) {
      console.error('Error creating foundation core planning:', error);
      res.status(500).json({ message: 'Error creating foundation core planning', error: error.message });
    }
  },

  async getFoundationCorePlanningById(req, res) {
    try {
      const { id } = req.params;
      const foundationCorePlanning = await FoundationCorePlanning.findByPk(id);
      if (!foundationCorePlanning) {
        return res.status(404).json({ message: 'Foundation core planning not found' });
      }
      res.json(foundationCorePlanning);
    } catch (error) {
      console.error('Error fetching foundation core planning:', error);
      res.status(500).json({ message: 'Error fetching foundation core planning', error: error.message });
    }
  },

  async updateFoundationCorePlanning(req, res) {
    try {
      const { id } = req.params;
      const { faculty_name, regular_visiting } = req.body;  // Only allow editing these

      const foundationCorePlanning = await FoundationCorePlanning.findByPk(id);
      if (!foundationCorePlanning) {
        return res.status(404).json({ message: 'Foundation core planning not found' });
      }

      const updateData = {};
      if (faculty_name !== undefined) updateData.faculty_name = faculty_name;
      if (regular_visiting !== undefined) updateData.regular_visiting = regular_visiting;

      await foundationCorePlanning.update(updateData);

      // Refresh cache after write
      cacheFoundationCorePlanning();

      res.json({ message: 'Foundation core planning updated successfully', foundationCorePlanning });
    } catch (error) {
      console.error('Error updating foundation core planning:', error);
      res.status(500).json({ message: 'Error updating foundation core planning', error: error.message });
    }
  },

  async deleteFoundationCorePlanning(req, res) {
    try {
      const { id } = req.params;
      const foundationCorePlanning = await FoundationCorePlanning.findByPk(id);
      if (!foundationCorePlanning) {
        return res.status(404).json({ message: 'Foundation core planning not found' });
      }
      await foundationCorePlanning.destroy();

      // Refresh cache after write
      cacheFoundationCorePlanning();

      res.json({ message: 'Foundation core planning deleted successfully' });
    } catch (error) {
      console.error('Error deleting foundation core planning:', error);
      res.status(500).json({ message: 'Error deleting foundation core planning', error: error.message });
    }
  },

  async importFromSheet(req, res) {
    try {
      const response = await importFoundationCorePlanningData();
      if (response.success) {
        cacheFoundationCorePlanning();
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

module.exports = foundationCorePlanningController;