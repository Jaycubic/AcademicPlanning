// server/controllers/departmentController.js
const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const Department = require('../models/Department');
const School = require('../models/School');
const redis = require('redis');
require('dotenv').config();

// Define associations
School.hasMany(Department, { foreignKey: 'school_id', as: 'department' });
Department.belongsTo(School, { foreignKey: 'school_id', as: 'school' });

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

const departmentController = {
  async getAllDepartments(req, res) {
    try {
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 100;
      const offset = (page - 1) * limit;
      const search = req.query.search || '';
      const sortField = req.query.sortField || 'id';
      const sortDir = req.query.sortDir || 'ASC';

      // Build filters
      const filters = {};

      // Global search on description
      if (search) {
        filters[Op.or] = [
          { description: { [Op.iLike]: `%${search}%` } },
        ];
      }

      // Column filters for school (exact matches)
      if (req.query.school) {
        const schoolIds = req.query.school.split(',').map(id => parseInt(id)).filter(id => !isNaN(id));
        if (schoolIds.length > 0) {
          filters.school_id = { [Op.in]: schoolIds };
        }
      }

      // Order
      const order = [[sortField, sortDir]];

      if (Object.keys(filters).length > 0 || search) {
        // If filters or search present, query DB
        const { count, rows } = await Department.findAndCountAll({
          where: filters,
          include: [{ 
            model: School, 
            as: 'school',
            attributes: [
              'id',
              [col('description'), 'name']
            ]
          }],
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
        const cachedTotal = await redisClient.get('totalDepartmentCount');
        const cachedPageData = await redisClient.get(`departments:page:${page}`);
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
          const { count, rows } = await Department.findAndCountAll({
            include: [{ 
              model: School, 
              as: 'school',
              attributes: [
                'id',
                [col('description'), 'name']
              ]
            }],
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
          // Trigger cache refresh in background (implement cacheDepartments if needed)
        }
      }
    } catch (error) {
      console.error('Error fetching departments:', error);
      res.status(500).json({ message: 'Error fetching departments', error: error.message });
    }
  },

  async getUnique(req, res) {
    try {
      const { column } = req.query;
      const allowedColumns = ['description'];
      if (!allowedColumns.includes(column)) {
        return res.status(400).json({ message: 'Invalid column' });
      }

      const values = await Department.findAll({
        attributes: [[fn('DISTINCT', col(column)), column]],
        where: { [column]: { [Op.not]: null } },
        raw: true,
      });

      const unique = values.map(v => v[column]);

      res.json(unique);
    } catch (error) {
      console.error('Error fetching unique values:', error);
      res.status(500).json({ message: 'Error fetching unique values', error: error.message });
    }
  },

  async createDepartment(req, res) {
    try {
      const { description, school_id } = req.body;
      if (!description) {
        return res.status(400).json({ message: 'Missing required field: description' });
      }

      const newDepartment = await Department.create({
        description,
        school_id,
      });

      res.status(201).json({ message: 'Department created successfully', department: newDepartment });
    } catch (error) {
      console.error('Error creating department:', error);
      res.status(500).json({ message: 'Error creating department', error: error.message });
    }
  },

  async getDepartmentById(req, res) {
    try {
      const { id } = req.params;
      const department = await Department.findByPk(id, { 
        include: [{ 
          model: School, 
          as: 'school',
          attributes: [
            'id',
            [col('description'), 'name']
          ]
        }] 
      });
      if (!department) {
        return res.status(404).json({ message: 'Department not found' });
      }
      res.json(department);
    } catch (error) {
      console.error('Error fetching department:', error);
      res.status(500).json({ message: 'Error fetching department', error: error.message });
    }
  },

  async updateDepartment(req, res) {
    try {
      const { id } = req.params;
      const { description, school_id } = req.body;

      const department = await Department.findByPk(id);
      if (!department) {
        return res.status(404).json({ message: 'Department not found' });
      }

      const updateData = {};
      if (description !== undefined) updateData.description = description;
      if (school_id !== undefined) updateData.school_id = school_id;

      await department.update(updateData);

      res.json({ message: 'Department updated successfully', department });
    } catch (error) {
      console.error('Error updating department:', error);
      res.status(500).json({ message: 'Error updating department', error: error.message });
    }
  },

  async deleteDepartment(req, res) {
    try {
      const { id } = req.params;
      const department = await Department.findByPk(id);
      if (!department) {
        return res.status(404).json({ message: 'Department not found' });
      }
      await department.destroy();

      res.json({ message: 'Department deleted successfully' });
    } catch (error) {
      console.error('Error deleting department:', error);
      res.status(500).json({ message: 'Error deleting department', error: error.message });
    }
  },
};

module.exports = departmentController;