// server/controllers/schoolController.js
const { Op, fn, col, sequelize } = require('sequelize');
const School = require('../models/School');
const { importSDAH } = require('./importSDAHController');
const redis = require('redis');
require('dotenv').config();

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

const schoolController = {
  async getAllSchools(req, res) {
    try {
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 100;
      const offset = (page - 1) * limit;
      const search = req.query.search || '';
      const sortField = req.query.sortField || 'id';
      const sortDir = req.query.sortDir || 'ASC';

      // Build filters
      const filters = {};

      // Global search on code, description, dean, email_id
      if (search) {
        filters[Op.or] = [
          { code: { [Op.iLike]: `%${search}%` } },
          { description: { [Op.iLike]: `%${search}%` } },
          { dean: { [Op.iLike]: `%${search}%` } },
          { email_id: { [Op.iLike]: `%${search}%` } },
        ];
      }

      // Column filters
      if (req.query.code) {
        const codes = req.query.code.split(',');
        filters.code = { [Op.in]: codes };
      }
      if (req.query.name) {
        const names = req.query.name.split(',');
        filters.description = { [Op.in]: names };
      }
      if (req.query.dean) {
        const deans = req.query.dean.split(',');
        filters.dean = { [Op.in]: deans };
      }
      if (req.query.email_id) {
        const emails = req.query.email_id.split(',');
        filters.email_id = { [Op.in]: emails };
      }

      // Order
      const order = [[sortField, sortDir]];

      if (Object.keys(filters).length > 0 || search) {
        // If filters or search present, query DB
        const { count, rows } = await School.findAndCountAll({
          where: filters,
          attributes: [
            'id',
            'code',
            [col('description'), 'name'],
            'dean',
            'email_id'
          ],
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
        const cachedTotal = await redisClient.get('totalSchoolCount');
        const cachedPageData = await redisClient.get(`schools:page:${page}`);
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
          const { count, rows } = await School.findAndCountAll({
            attributes: [
              'id',
              'code',
              [col('description'), 'name'],
              'dean',
              'email_id'
            ],
            limit,
            offset,
            order,
          });
          // Cache the fresh data
          await redisClient.set('totalSchoolCount', JSON.stringify({ total: count }), 'EX', 300); // Expire in 5 minutes
          await redisClient.set(`schools:page:${page}`, JSON.stringify(rows), 'EX', 300); // Expire in 5 minutes
          res.json({
            data: rows,
            total: count,
            page,
            pages: Math.ceil(count / limit),
          });
        }
      }
    } catch (error) {
      console.error('Error fetching schools:', error);
      res.status(500).json({ message: 'Error fetching schools', error: error.message });
    }
  },

  async getUnique(req, res) {
    try {
      const { column, search = '' } = req.query;
      let uniques = [];

      const where = search ? { [column]: { [Op.iLike]: `%${search}%` } } : {};
      const dbColumn = column === 'name' ? 'description' : column;

      const values = await School.findAll({
        attributes: [[fn('DISTINCT', col(dbColumn)), 'val']],
        where: { ...where, [dbColumn]: { [Op.not]: null } },
        raw: true,
      });

      const uniqueVals = [...new Set(values.map(v => v.val))].filter(Boolean).sort();
      uniques = uniqueVals.map(u => ({ value: u, label: u }));

      res.json(uniques);
    } catch (error) {
      console.error('Error fetching unique values:', error);
      res.status(500).json({ message: 'Error fetching unique values', error: error.message });
    }
  },

  async createSchool(req, res) {
    try {
      const { code, description, dean, email_id } = req.body;
      if (!code || !description) {
        return res.status(400).json({ message: 'Missing required fields: code, description' });
      }

      const existingSchool = await School.findOne({ where: { code } });
      if (existingSchool) {
        return res.status(400).json({ message: 'School code already exists' });
      }

      const newSchool = await School.create({
        code,
        description,
        dean,
        email_id,
      });

      // Invalidate cache after create
      await redisClient.del('totalSchoolCount');
      await redisClient.keys('schools:page:*').then(keys => redisClient.del(keys));

      res.status(201).json({ message: 'School created successfully', school: newSchool });
    } catch (error) {
      if (error.name === 'SequelizeUniqueConstraintError') {
        return res.status(400).json({ message: 'School code already exists' });
      }
      console.error('Error creating school:', error);
      res.status(500).json({ message: 'Error creating school', error: error.message });
    }
  },

  async getSchoolById(req, res) {
    try {
      const { id } = req.params;
      const school = await School.findByPk(id, {
        attributes: [
          'id',
          'code',
          [col('description'), 'name'],
          'dean',
          'email_id'
        ]
      });
      if (!school) {
        return res.status(404).json({ message: 'School not found' });
      }
      res.json(school);
    } catch (error) {
      console.error('Error fetching school:', error);
      res.status(500).json({ message: 'Error fetching school', error: error.message });
    }
  },

  async updateSchool(req, res) {
    try {
      const { id } = req.params;
      const { code, description, dean, email_id } = req.body;

      const school = await School.findByPk(id);
      if (!school) {
        return res.status(404).json({ message: 'School not found' });
      }

      const updateData = {};
      if (code !== undefined) updateData.code = code;
      if (description !== undefined) updateData.description = description;
      if (dean !== undefined) updateData.dean = dean;
      if (email_id !== undefined) updateData.email_id = email_id;

      await school.update(updateData);

      // Invalidate cache after update
      await redisClient.del('totalSchoolCount');
      await redisClient.keys('schools:page:*').then(keys => redisClient.del(keys));

      res.json({ message: 'School updated successfully', school });
    } catch (error) {
      if (error.name === 'SequelizeUniqueConstraintError') {
        return res.status(400).json({ message: 'School code already exists' });
      }
      console.error('Error updating school:', error);
      res.status(500).json({ message: 'Error updating school', error: error.message });
    }
  },

  async deleteSchool(req, res) {
    try {
      const { id } = req.params;
      const school = await School.findByPk(id);
      if (!school) {
        return res.status(404).json({ message: 'School not found' });
      }
      await school.destroy();

      // Invalidate cache after delete
      await redisClient.del('totalSchoolCount');
      await redisClient.keys('schools:page:*').then(keys => redisClient.del(keys));

      res.json({ message: 'School deleted successfully' });
    } catch (error) {
      console.error('Error deleting school:', error);
      res.status(500).json({ message: 'Error deleting school', error: error.message });
    }
  },

  async importSDAHFromSheet(req, res) {
    try {
      const response = await importSDAH();
      if (response.success) {
        // Invalidate cache after import
        await redisClient.del('totalSchoolCount');
        await redisClient.keys('schools:page:*').then(keys => redisClient.del(keys));
        res.json({ message: response.message });
      } else {
        res.status(400).json({ message: response.message });
      }
    } catch (error) {
      console.error('Error importing SDAH from sheet:', error);
      res.status(500).json({ message: 'Error importing SDAH from sheet', error: error.message });
    }
  },
};

module.exports = schoolController;