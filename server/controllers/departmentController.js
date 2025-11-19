// server/controllers/departmentController.js
const { Op, fn, col } = require('sequelize');
const sequelizeInstance = require('../config/connection');
const Department = require('../models/Department');
const School = require('../models/School');
const redis = require('redis');
require('dotenv').config();
const db = require('../config/connection');
// Define associations
School.hasMany(Department, { foreignKey: 'school_id', as: 'departments' });
Department.belongsTo(School, { foreignKey: 'school_id', as: 'school' });
const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});
redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();
async function invalidateDepartmentCache() {
  await redisClient.del('totalDepartmentCount');
  const pageKeys = await redisClient.keys('departments:page:*');
  if (pageKeys.length > 0) {
    await redisClient.del(...pageKeys);
  }
}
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
      // Column filters
      if (req.query.name) {
        const names = req.query.name.split(',');
        filters.description = { [Op.in]: names };
      }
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
          attributes: [
            'id',
            ['description', 'name'],
            'school_id'
          ],
          include: [{
            model: School,
            as: 'school',
            attributes: [
              'id',
              ['description', 'name']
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
            attributes: [
              'id',
              ['description', 'name'],
              'school_id'
            ],
            include: [{
              model: School,
              as: 'school',
              attributes: [
                'id',
                ['description', 'name']
              ]
            }],
            limit,
            offset,
            order,
          });
          const plainRows = rows.map(row => row.get({ plain: true }));
          await redisClient.set('totalDepartmentCount', JSON.stringify({ total: count }));
          await redisClient.set(`departments:page:${page}`, JSON.stringify(plainRows));
          res.json({
            data: rows,
            total: count,
            page,
            pages: Math.ceil(count / limit),
          });
        }
      }
    } catch (error) {
      console.error('Error fetching departments:', error);
      res.status(500).json({ message: 'Error fetching departments', error: error.message });
    }
  },
  async getUnique(req, res) {
    try {
      const { column, search = '' } = req.query;
      let uniques = [];
      if (column === 'name') {
        const where = search ? { description: { [Op.iLike]: `%${search}%` } } : { description: { [Op.not]: null } };
        const values = await Department.findAll({
          attributes: [[fn('DISTINCT', col('description')), 'val']],
          where,
          raw: true,
        });
        const uniqueVals = [...new Set(values.map(v => v.val))].filter(Boolean).sort();
        uniques = uniqueVals.map(u => ({ value: u, label: u }));
      } else if (column === 'school') {
        // Fetch distinct school_ids from departments
        const distinctResults = await Department.findAll({
          attributes: [[fn('DISTINCT', col('school_id')), 'sid']],
          where: { school_id: { [Op.ne]: null } },
          raw: true,
        });
        const schoolIds = [...new Set(distinctResults.map(r => r.sid))].filter(id => id != null);
        if (schoolIds.length === 0) {
          return res.json([]);
        }
        // Fetch all schools with search filter
        const schoolWhere = search ? { description: { [Op.iLike]: `%${search}%` } } : {};
        const schools = await School.findAll({
          where: schoolWhere,
          attributes: [
            'id',
            [col('description'), 'name']
          ],
          order: [['description', 'ASC']],
        });
        // Filter to only those used in departments
        const usedSchools = schools.filter(s => schoolIds.includes(s.id));
        uniques = usedSchools.map(s => ({ value: s.id.toString(), label: s.name }));
      }
      res.json(uniques);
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
      await invalidateDepartmentCache();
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
        attributes: [
          'id',
          ['description', 'name'],
          'school_id'
        ],
        include: [{
          model: School,
          as: 'school',
          attributes: [
            'id',
            ['description', 'name']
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
      await invalidateDepartmentCache();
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
      await invalidateDepartmentCache();
      res.json({ message: 'Department deleted successfully' });
    } catch (error) {
      console.error('Error deleting department:', error);
      res.status(500).json({ message: 'Error deleting department', error: error.message });
    }
  },
};
module.exports = departmentController;