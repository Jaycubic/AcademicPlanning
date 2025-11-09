// server/controllers/classroomMasterController.js
const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const ClassroomMaster = require('../models/ClassroomMaster');
const redis = require('redis');
const cacheClassroomMaster = require('../service/cacheClassroomMaster'); // Import to trigger refresh on writes
require('dotenv').config();
const { importClassroomMasterData } = require('./importClassroomMasterController');

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

const classroomMasterController = {
  async getAllClassroomMaster(req, res) {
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
          { building_name: { [Op.iLike]: `%${search}%` } },
          { classroom_code: { [Op.iLike]: `%${search}%` } },
          { classroom_desc: { [Op.iLike]: `%${search}%` } },
          { capacity: { [Op.iLike]: `%${search}%` } },
          { classroom_type: { [Op.iLike]: `%${search}%` } },
        ];
      }

      // Column filters (exact matches) - efficient use of indexes via Op.in
      const columns = ['building_name', 'classroom_code', 'classroom_desc', 'capacity', 'classroom_type'];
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
        const { count, rows } = await ClassroomMaster.findAndCountAll({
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
        const cachedTotal = await redisClient.get('totalClassroomMasterCount');
        const cachedPageData = await redisClient.get(`classroomMaster:page:${page}`);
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
          const { count, rows } = await ClassroomMaster.findAndCountAll({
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
          cacheClassroomMaster();
        }
      }
    } catch (error) {
      console.error('Error fetching classroom master:', error);
      res.status(500).json({ message: 'Error fetching classroom master', error: error.message });
    }
  },

  async getUnique(req, res) {
    try {
      const { column } = req.query;
      const search = req.query.search || '';
      const allowedColumns = ['building_name', 'classroom_code', 'classroom_desc', 'capacity', 'classroom_type'];
      if (!allowedColumns.includes(column)) {
        return res.status(400).json({ message: 'Invalid column' });
      }

      const where = { [column]: { [Op.not]: null } };
      if (search) {
        where[column][Op.iLike] = `%${search}%`;
      }

      const values = await ClassroomMaster.findAll({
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

  async createClassroomMaster(req, res) {
    try {
      const { building_name, classroom_code, classroom_desc, capacity, classroom_type } = req.body;
      if (!building_name || !classroom_code || !capacity || !classroom_type) {
        return res.status(400).json({ message: 'Missing required fields' });
      }

      const newClassroomMaster = await ClassroomMaster.create({
        building_name,
        classroom_code,
        classroom_desc,
        capacity,
        classroom_type,
      });

      // Refresh cache after write
      cacheClassroomMaster();

      res.status(201).json({ message: 'Classroom master created successfully', classroomMaster: newClassroomMaster });
    } catch (error) {
      console.error('Error creating classroom master:', error);
      res.status(500).json({ message: 'Error creating classroom master', error: error.message });
    }
  },

  async getClassroomMasterById(req, res) {
    try {
      const { id } = req.params;
      const classroomMaster = await ClassroomMaster.findByPk(id);
      if (!classroomMaster) {
        return res.status(404).json({ message: 'Classroom master not found' });
      }
      res.json(classroomMaster);
    } catch (error) {
      console.error('Error fetching classroom master:', error);
      res.status(500).json({ message: 'Error fetching classroom master', error: error.message });
    }
  },

  async updateClassroomMaster(req, res) {
    try {
      const { id } = req.params;
      const { building_name, classroom_code, classroom_desc, capacity, classroom_type } = req.body;

      const classroomMaster = await ClassroomMaster.findByPk(id);
      if (!classroomMaster) {
        return res.status(404).json({ message: 'Classroom master not found' });
      }

      const updateData = {};
      if (building_name !== undefined) updateData.building_name = building_name;
      if (classroom_code !== undefined) updateData.classroom_code = classroom_code;
      if (classroom_desc !== undefined) updateData.classroom_desc = classroom_desc;
      if (capacity !== undefined) updateData.capacity = capacity;
      if (classroom_type !== undefined) updateData.classroom_type = classroom_type;

      await classroomMaster.update(updateData);

      // Refresh cache after write
      cacheClassroomMaster();

      res.json({ message: 'Classroom master updated successfully', classroomMaster });
    } catch (error) {
      console.error('Error updating classroom master:', error);
      res.status(500).json({ message: 'Error updating classroom master', error: error.message });
    }
  },

  async deleteClassroomMaster(req, res) {
    try {
      const { id } = req.params;
      const classroomMaster = await ClassroomMaster.findByPk(id);
      if (!classroomMaster) {
        return res.status(404).json({ message: 'Classroom master not found' });
      }
      await classroomMaster.destroy();

      // Refresh cache after write
      cacheClassroomMaster();

      res.json({ message: 'Classroom master deleted successfully' });
    } catch (error) {
      console.error('Error deleting classroom master:', error);
      res.status(500).json({ message: 'Error deleting classroom master', error: error.message });
    }
  },

  async importFromSheet(req, res) {
    try {
      const response = await importClassroomMasterData();
      if (response.success) {
        cacheClassroomMaster();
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

module.exports = classroomMasterController;