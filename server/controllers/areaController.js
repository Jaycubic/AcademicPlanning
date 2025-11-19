// server/controllers/areaController.js
const { Op, fn, col } = require('sequelize');
const Area = require('../models/Area');
const Department = require('../models/Department');
const redis = require('redis');
require('dotenv').config();
const db = require('../config/connection');
// Define associations
Department.hasMany(Area, { foreignKey: 'department_id', as: 'area' });
Area.belongsTo(Department, { foreignKey: 'department_id', as: 'department' });
const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});
redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();
const areaController = {
  async getAllAreas(req, res) {
    try {
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 100;
      const offset = (page - 1) * limit;
      const search = req.query.search || '';
      const sortField = req.query.sortField || 'id';
      const sortDir = req.query.sortDir || 'ASC';
      // Build filters
      const filters = {};
      // Global search on name
      if (search) {
        filters[Op.or] = [
          { name: { [Op.iLike]: `%${search}%` } },
        ];
      }
      // Column filters
      if (req.query.name) {
        const names = req.query.name.split(',');
        filters.name = { [Op.in]: names };
      }
      if (req.query.department) {
        const deptIds = req.query.department.split(',').map(id => parseInt(id)).filter(id => !isNaN(id));
        if (deptIds.length > 0) {
          filters.department_id = { [Op.in]: deptIds };
        }
      }
      // Order
      const order = [[sortField, sortDir]];
      if (Object.keys(filters).length > 0 || search) {
        // If filters or search present, query DB
        const { count, rows } = await Area.findAndCountAll({
          where: filters,
          include: [{
            model: Department,
            as: 'department',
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
        const cachedTotal = await redisClient.get('totalAreaCount');
        const cachedPageData = await redisClient.get(`areas:page:${page}`);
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
          const { count, rows } = await Area.findAndCountAll({
            include: [{
              model: Department,
              as: 'department',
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
          // Trigger cache refresh in background (implement cacheAreas if needed)
        }
      }
    } catch (error) {
      console.error('Error fetching areas:', error);
      res.status(500).json({ message: 'Error fetching areas', error: error.message });
    }
  },
  async getUnique(req, res) {
    try {
      const { column, search = '' } = req.query;
      let uniques = [];
      if (column === 'name') {
        const where = search ? { name: { [Op.iLike]: `%${search}%` } } : { name: { [Op.not]: null } };
        const values = await Area.findAll({
          attributes: [[fn('DISTINCT', col('name')), 'val']],
          where,
          raw: true,
        });
        const uniqueVals = [...new Set(values.map(v => v.val))].filter(Boolean).sort();
        uniques = uniqueVals.map(u => ({ value: u, label: u }));
      } else if (column === 'department') {
        // Fetch distinct department_ids from areas
        const distinctResults = await Area.findAll({
          attributes: [[fn('DISTINCT', col('department_id')), 'did']],
          where: { department_id: { [Op.ne]: null } },
          raw: true,
        });
        const deptIds = [...new Set(distinctResults.map(r => r.did))].filter(id => id != null);
        if (deptIds.length === 0) {
          return res.json([]);
        }
        // Fetch all departments with search filter
        const deptWhere = search ? { description: { [Op.iLike]: `%${search}%` } } : {};
        const depts = await Department.findAll({
          where: deptWhere,
          attributes: [
            'id',
            [col('description'), 'name']
          ],
          order: [['description', 'ASC']],
        });
        // Filter to only those used in areas
        const usedDepts = depts.filter(d => deptIds.includes(d.id));
        uniques = usedDepts.map(d => ({ value: d.id.toString(), label: d.name }));
      }
      res.json(uniques);
    } catch (error) {
      console.error('Error fetching unique values:', error);
      res.status(500).json({ message: 'Error fetching unique values', error: error.message });
    }
  },
  async createArea(req, res) {
    try {
      const { name, department_id } = req.body;
      if (!name) {
        return res.status(400).json({ message: 'Missing required field: name' });
      }
      const newArea = await Area.create({
        name,
        department_id,
      });
      res.status(201).json({ message: 'Area created successfully', area: newArea });
    } catch (error) {
      console.error('Error creating area:', error);
      res.status(500).json({ message: 'Error creating area', error: error.message });
    }
  },
  async getAreaById(req, res) {
    try {
      const { id } = req.params;
      const area = await Area.findByPk(id, {
        include: [{
          model: Department,
          as: 'department',
          attributes: [
            'id',
            [col('description'), 'name']
          ]
        }]
      });
      if (!area) {
        return res.status(404).json({ message: 'Area not found' });
      }
      res.json(area);
    } catch (error) {
      console.error('Error fetching area:', error);
      res.status(500).json({ message: 'Error fetching area', error: error.message });
    }
  },
  async updateArea(req, res) {
    try {
      const { id } = req.params;
      const { name, department_id } = req.body;
      const area = await Area.findByPk(id);
      if (!area) {
        return res.status(404).json({ message: 'Area not found' });
      }
      const updateData = {};
      if (name !== undefined) updateData.name = name;
      if (department_id !== undefined) updateData.department_id = department_id;
      await area.update(updateData);
      res.json({ message: 'Area updated successfully', area });
    } catch (error) {
      console.error('Error updating area:', error);
      res.status(500).json({ message: 'Error updating area', error: error.message });
    }
  },
  async deleteArea(req, res) {
    try {
      const { id } = req.params;
      const area = await Area.findByPk(id);
      if (!area) {
        return res.status(404).json({ message: 'Area not found' });
      }
      await area.destroy();
      res.json({ message: 'Area deleted successfully' });
    } catch (error) {
      console.error('Error deleting area:', error);
      res.status(500).json({ message: 'Error deleting area', error: error.message });
    }
  },
};
module.exports = areaController;