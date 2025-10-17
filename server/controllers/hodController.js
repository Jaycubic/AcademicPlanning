// server/controllers/hodController.js
const { Op, fn, col } = require('sequelize');
const Hod = require('../models/Hod');
const Department = require('../models/Department');
const redis = require('redis');
require('dotenv').config();

// Define associations
Department.hasMany(Hod, { foreignKey: 'department_id', as: 'hod' });
Hod.belongsTo(Department, { foreignKey: 'department_id', as: 'department' });

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

const hodController = {
  async getAllHods(req, res) {
    try {
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 100;
      const offset = (page - 1) * limit;
      const search = req.query.search || '';
      const sortField = req.query.sortField || 'id';
      const sortDir = req.query.sortDir || 'ASC';

      // Build filters
      const filters = {};

      // Global search on name, email
      if (search) {
        filters[Op.or] = [
          { name: { [Op.iLike]: `%${search}%` } },
          { email: { [Op.iLike]: `%${search}%` } },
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
      if (req.query.active) {
        const vals = req.query.active.split(',');
        const bools = vals.map(v => v === 'true');
        if (bools.length > 0) {
          filters.active = { [Op.in]: bools };
        }
      }

      // Order
      const order = [[sortField, sortDir]];

      if (Object.keys(filters).length > 0 || search) {
        // If filters or search present, query DB
        const { count, rows } = await Hod.findAndCountAll({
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
        const cachedTotal = await redisClient.get('totalHodCount');
        const cachedPageData = await redisClient.get(`hods:page:${page}`);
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
          const { count, rows } = await Hod.findAndCountAll({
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
          // Trigger cache refresh in background (implement cacheHods if needed)
        }
      }
    } catch (error) {
      console.error('Error fetching HODs:', error);
      res.status(500).json({ message: 'Error fetching HODs', error: error.message });
    }
  },

  async getUnique(req, res) {
    try {
      const { column, search = '' } = req.query;
      let uniques = [];

      if (column === 'name') {
        const where = search ? { name: { [Op.iLike]: `%${search}%` } } : { name: { [Op.not]: null } };
        const values = await Hod.findAll({
          attributes: [[fn('DISTINCT', col('name')), 'val']],
          where,
          raw: true,
        });
        const uniqueVals = [...new Set(values.map(v => v.val))].filter(Boolean).sort();
        uniques = uniqueVals.map(u => ({ value: u, label: u }));
      } else if (column === 'department') {
        const deptWhere = search ? { description: { [Op.iLike]: `%${search}%` } } : {};
        const depts = await Department.findAll({
          attributes: ['id', [col('description'), 'name']],
          where: deptWhere,
          order: [[col('description'), 'ASC']],
        });
        uniques = depts.map(d => ({ value: d.id.toString(), label: d.name }));
      } else if (column === 'active') {
        const values = await Hod.findAll({
          attributes: [[fn('DISTINCT', col('active')), 'val']],
          where: { active: { [Op.not]: null } },
          raw: true,
        });
        const uniqueVals = [...new Set(values.map(v => v.val))];
        uniques = uniqueVals.map(av => ({ value: av.toString(), label: av ? 'Active' : 'Inactive' }));
      }

      res.json(uniques);
    } catch (error) {
      console.error('Error fetching unique values:', error);
      res.status(500).json({ message: 'Error fetching unique values', error: error.message });
    }
  },

  async createHod(req, res) {
    try {
      const { name, email, department_id, active } = req.body;
      if (!name || !email || active === undefined) {
        return res.status(400).json({ message: 'Missing required fields: name, email, active' });
      }

      const newHod = await Hod.create({
        name,
        email,
        department_id,
        active,
      });

      res.status(201).json({ message: 'HOD created successfully', hod: newHod });
    } catch (error) {
      console.error('Error creating HOD:', error);
      res.status(500).json({ message: 'Error creating HOD', error: error.message });
    }
  },

  async getHodById(req, res) {
    try {
      const { id } = req.params;
      const hod = await Hod.findByPk(id, { 
        include: [{ 
          model: Department, 
          as: 'department',
          attributes: [
            'id',
            [col('description'), 'name']
          ]
        }] 
      });
      if (!hod) {
        return res.status(404).json({ message: 'HOD not found' });
      }
      res.json(hod);
    } catch (error) {
      console.error('Error fetching HOD:', error);
      res.status(500).json({ message: 'Error fetching HOD', error: error.message });
    }
  },

  async updateHod(req, res) {
    try {
      const { id } = req.params;
      const { name, email, department_id, active } = req.body;

      const hod = await Hod.findByPk(id);
      if (!hod) {
        return res.status(404).json({ message: 'HOD not found' });
      }

      const updateData = {};
      if (name !== undefined) updateData.name = name;
      if (email !== undefined) updateData.email = email;
      if (department_id !== undefined) updateData.department_id = department_id;
      if (active !== undefined) updateData.active = active;

      await hod.update(updateData);

      res.json({ message: 'HOD updated successfully', hod });
    } catch (error) {
      console.error('Error updating HOD:', error);
      res.status(500).json({ message: 'Error updating HOD', error: error.message });
    }
  },

  async deleteHod(req, res) {
    try {
      const { id } = req.params;
      const hod = await Hod.findByPk(id);
      if (!hod) {
        return res.status(404).json({ message: 'HOD not found' });
      }
      await hod.destroy();

      res.json({ message: 'HOD deleted successfully' });
    } catch (error) {
      console.error('Error deleting HOD:', error);
      res.status(500).json({ message: 'Error deleting HOD', error: error.message });
    }
  },
};

module.exports = hodController;