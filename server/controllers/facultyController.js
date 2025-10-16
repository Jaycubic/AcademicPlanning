// server/controllers/facultyController.js
const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const Faculty = require('../models/Faculty');
const School = require('../models/School');
const Department = require('../models/Department');
const Area = require('../models/Area');
const redis = require('redis');
require('dotenv').config();

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

const facultyController = {
  async getAllFaculty(req, res) {
    try {
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 100;
      const offset = (page - 1) * limit;
      const search = req.query.search || '';
      const sortField = req.query.sortField || 'id';
      const sortDir = req.query.sortDir || 'ASC';

      // Build filters
      const filters = {};

      // Global search on employee_id, name, designation, reporting_manager
      if (search) {
        filters[Op.or] = [
          { employee_id: { [Op.iLike]: `%${search}%` } },
          { name: { [Op.iLike]: `%${search}%` } },
          { designation: { [Op.iLike]: `%${search}%` } },
          { reporting_manager: { [Op.iLike]: `%${search}%` } },
        ];
      }

      // Column filters for active and designation (exact matches)
      const columns = ['active', 'designation'];
      for (const column of columns) {
        if (req.query[column]) {
          const vals = req.query[column].split(',');
          const colFilter = [];
          const hasBlank = vals.includes('');
          if (column === 'active') {
            // Special handling for boolean
            const boolVals = vals
              .filter(v => v !== '')
              .map(v => v.toLowerCase() === 'true');
            if (boolVals.length > 0) {
              colFilter.push({ [Op.in]: boolVals });
            }
            if (hasBlank) {
              colFilter.push({ [Op.is]: null });
            }
          } else {
            // Standard for strings
            const nonEmpty = vals.filter(v => v !== '');
            if (nonEmpty.length > 0) {
              colFilter.push({ [Op.in]: nonEmpty });
            }
            if (hasBlank) {
              colFilter.push({ [Op.is]: null });
            }
          }
          if (colFilter.length > 0) {
            filters[column] = { [Op.or]: colFilter };
          }
        }
      }

      // FK filters (school, department, area by ID)
      if (req.query.school) {
        const schoolIds = req.query.school.split(',').map(id => parseInt(id)).filter(id => !isNaN(id));
        if (schoolIds.length > 0) {
          filters.school_id = { [Op.in]: schoolIds };
        } else if (req.query.school.includes('')) {
          filters.school_id = { [Op.is]: null };
        }
      }
      if (req.query.department) {
        const deptIds = req.query.department.split(',').map(id => parseInt(id)).filter(id => !isNaN(id));
        if (deptIds.length > 0) {
          filters.department_id = { [Op.in]: deptIds };
        } else if (req.query.department.includes('')) {
          filters.department_id = { [Op.is]: null };
        }
      }
      if (req.query.area) {
        const areaIds = req.query.area.split(',').map(id => parseInt(id)).filter(id => !isNaN(id));
        if (areaIds.length > 0) {
          filters.area_id = { [Op.in]: areaIds };
        } else if (req.query.area.includes('')) {
          filters.area_id = { [Op.is]: null };
        }
      }

      // Order
      const order = [[sortField, sortDir]];

      if (Object.keys(filters).length > 0 || search) {
        // If filters or search present, query DB
        const { count, rows } = await Faculty.findAndCountAll({
          where: filters,
          include: [
            { model: School, as: 'school' },
            { model: Department, as: 'department' },
            { model: Area, as: 'area' },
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
        const cachedTotal = await redisClient.get('totalFacultyCount');
        const cachedPageData = await redisClient.get(`faculty:page:${page}`);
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
          const { count, rows } = await Faculty.findAndCountAll({
            include: [
              { model: School, as: 'school' },
              { model: Department, as: 'department' },
              { model: Area, as: 'area' },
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
          // Trigger cache refresh in background
          require('../service/cacheFaculty')();
        }
      }
    } catch (error) {
      console.error('Error fetching faculty:', error);
      res.status(500).json({ message: 'Error fetching faculty', error: error.message });
    }
  },

  async getUnique(req, res) {
    try {
      const { column, search = '' } = req.query;
      const allowedColumns = ['active', 'designation', 'school', 'department', 'area'];
      if (!allowedColumns.includes(column)) {
        return res.status(400).json({ message: 'Invalid column' });
      }

      let unique = [];
      if (column === 'active') {
        const values = await Faculty.findAll({
          attributes: [[col('active'), 'value']],
          where: { active: { [Op.ne]: null } },
          group: ['active'],
          raw: true,
        });
        unique = values.map(v => ({ value: v.value, label: v.value ? 'Active' : 'Inactive' }));
      } else if (column === 'designation') {
        const whereCond = { designation: { [Op.ne]: null } };
        if (search) {
          whereCond.designation = { ...whereCond.designation, [Op.iLike]: `%${search}%` };
        }
        const values = await Faculty.findAll({
          attributes: [[fn('DISTINCT', col('designation')), 'value']],
          where: whereCond,
          raw: true,
        });
        unique = values.map(v => ({ value: v.value, label: v.value }));
      } else if (column === 'school') {
        const whereCond = { 'school.id': { [Op.ne]: null } };
        if (search) {
          whereCond['school.name'] = { [Op.iLike]: `%${search}%` };
        }
        const values = await Faculty.findAll({
          attributes: [
            [fn('DISTINCT', col('school.id')), 'value'],
            [col('school.name'), 'label'],
          ],
          include: [{ model: School, as: 'school', required: true, attributes: [] }],
          where: whereCond,
          group: [col('school.id'), col('school.name')],
          raw: true,
        });
        unique = values.map(v => ({ value: parseInt(v.value), label: v.label }));
      } else if (column === 'department') {
        const whereCond = { 'department.id': { [Op.ne]: null } };
        if (search) {
          whereCond['department.name'] = { [Op.iLike]: `%${search}%` };
        }
        const values = await Faculty.findAll({
          attributes: [
            [fn('DISTINCT', col('department.id')), 'value'],
            [col('department.name'), 'label'],
          ],
          include: [{ model: Department, as: 'department', required: true, attributes: [] }],
          where: whereCond,
          group: [col('department.id'), col('department.name')],
          raw: true,
        });
        unique = values.map(v => ({ value: parseInt(v.value), label: v.label }));
      } else if (column === 'area') {
        const whereCond = { 'area.id': { [Op.ne]: null } };
        if (search) {
          whereCond['area.name'] = { [Op.iLike]: `%${search}%` };
        }
        const values = await Faculty.findAll({
          attributes: [
            [fn('DISTINCT', col('area.id')), 'value'],
            [col('area.name'), 'label'],
          ],
          include: [{ model: Area, as: 'area', required: true, attributes: [] }],
          where: whereCond,
          group: [col('area.id'), col('area.name')],
          raw: true,
        });
        unique = values.map(v => ({ value: parseInt(v.value), label: v.label }));
      }

      unique.sort((a, b) => a.label.localeCompare(b.label));
      res.json(unique);
    } catch (error) {
      console.error('Error fetching unique values:', error);
      res.status(500).json({ message: 'Error fetching unique values', error: error.message });
    }
  },

  async getAllSchools(req, res) {
    try {
      const schools = await School.findAll({ order: [['name', 'ASC']] });
      res.json(schools);
    } catch (error) {
      console.error('Error fetching schools:', error);
      res.status(500).json({ message: 'Error fetching schools', error: error.message });
    }
  },

  async getAllDepartments(req, res) {
    try {
      const departments = await Department.findAll({ order: [['name', 'ASC']] });
      res.json(departments);
    } catch (error) {
      console.error('Error fetching departments:', error);
      res.status(500).json({ message: 'Error fetching departments', error: error.message });
    }
  },

  async getAllAreas(req, res) {
    try {
      const areas = await Area.findAll({ order: [['name', 'ASC']] });
      res.json(areas);
    } catch (error) {
      console.error('Error fetching areas:', error);
      res.status(500).json({ message: 'Error fetching areas', error: error.message });
    }
  },

  async createFaculty(req, res) {
    try {
      const { employee_id, name, designation, school_id, reporting_manager, department_id, area_id, active } = req.body;
      if (!employee_id || !name || !designation || !reporting_manager || !active) {
        return res.status(400).json({ message: 'Missing required fields: employee_id, name, designation, reporting_manager, active' });
      }

      const existingFaculty = await Faculty.findOne({ where: { employee_id } });
      if (existingFaculty) {
        return res.status(400).json({ message: 'Employee ID already exists' });
      }

      const newFaculty = await Faculty.create({
        employee_id,
        name,
        designation,
        school_id,
        reporting_manager,
        department_id,
        area_id,
        active,
      });

      // Refresh cache after write
      require('../service/cacheFaculty')();

      res.status(201).json({ message: 'Faculty created successfully', faculty: newFaculty });
    } catch (error) {
      if (error.name === 'SequelizeUniqueConstraintError') {
        return res.status(400).json({ message: 'Employee ID already exists' });
      }
      console.error('Error creating faculty:', error);
      res.status(500).json({ message: 'Error creating faculty', error: error.message });
    }
  },

  async getFacultyById(req, res) {
    try {
      const { id } = req.params;
      const faculty = await Faculty.findByPk(id, {
        include: [
          { model: School, as: 'school' },
          { model: Department, as: 'department' },
          { model: Area, as: 'area' },
        ],
      });
      if (!faculty) {
        return res.status(404).json({ message: 'Faculty not found' });
      }
      res.json(faculty);
    } catch (error) {
      console.error('Error fetching faculty:', error);
      res.status(500).json({ message: 'Error fetching faculty', error: error.message });
    }
  },

  async updateFaculty(req, res) {
    try {
      const { id } = req.params;
      const { employee_id, name, designation, school_id, reporting_manager, department_id, area_id, active } = req.body;

      const faculty = await Faculty.findByPk(id);
      if (!faculty) {
        return res.status(404).json({ message: 'Faculty not found' });
      }

      const updateData = {};
      if (employee_id !== undefined) updateData.employee_id = employee_id;
      if (name !== undefined) updateData.name = name;
      if (designation !== undefined) updateData.designation = designation;
      if (school_id !== undefined) updateData.school_id = school_id;
      if (reporting_manager !== undefined) updateData.reporting_manager = reporting_manager;
      if (department_id !== undefined) updateData.department_id = department_id;
      if (area_id !== undefined) updateData.area_id = area_id;
      if (active !== undefined) updateData.active = active;

      await faculty.update(updateData);

      // Refresh cache after write
      require('../service/cacheFaculty')();

      res.json({ message: 'Faculty updated successfully', faculty });
    } catch (error) {
      if (error.name === 'SequelizeUniqueConstraintError') {
        return res.status(400).json({ message: 'Employee ID already exists' });
      }
      console.error('Error updating faculty:', error);
      res.status(500).json({ message: 'Error updating faculty', error: error.message });
    }
  },

  async deleteFaculty(req, res) {
    try {
      const { id } = req.params;
      const faculty = await Faculty.findByPk(id);
      if (!faculty) {
        return res.status(404).json({ message: 'Faculty not found' });
      }
      await faculty.destroy();

      // Refresh cache after write
      require('../service/cacheFaculty')();

      res.json({ message: 'Faculty deleted successfully' });
    } catch (error) {
      console.error('Error deleting faculty:', error);
      res.status(500).json({ message: 'Error deleting faculty', error: error.message });
    }
  },
};

module.exports = facultyController;