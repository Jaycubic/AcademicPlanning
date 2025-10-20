// server/controllers/studentsMajorMinorController.js
const { Op, fn, col, literal } = require('sequelize');
const sequelize = require('../config/connection');
const StudentsMajorMinor = require('../models/StudentsMajorMinor');
const redis = require('redis');
const cacheStudents = require('../service/cacheStudents'); // Import to trigger refresh on writes
require('dotenv').config();
const { importData } = require('./importController');

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

const studentsMajorMinorController = {
  async getAllStudents(req, res) {
    try {
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 100;
      const offset = (page - 1) * limit;
      const search = req.query.search || '';
      const sortField = req.query.sortField || 'id';
      const sortDir = req.query.sortDir || 'ASC';

      // Build filters
      const filters = {};

      // Global search on student_id, student_name, email
      if (search) {
        filters[Op.or] = [
          { student_id: { [Op.iLike]: `%${search}%` } },
          { student_name: { [Op.iLike]: `%${search}%` } },
          { email: { [Op.iLike]: `%${search}%` } },
        ];
      }

      // Column filters for major, minor, degree, batch (exact matches)
      const columns = ['major', 'minor', 'degree', 'batch', 'secondary_major', 'discipline', 'discipline_description'];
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
        const { count, rows } = await StudentsMajorMinor.findAndCountAll({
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
        const cachedTotal = await redisClient.get('totalStudentsCount');
        const cachedPageData = await redisClient.get(`students:page:${page}`);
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
          const { count, rows } = await StudentsMajorMinor.findAndCountAll({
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
          cacheStudents();
        }
      }
    } catch (error) {
      console.error('Error fetching students:', error);
      res.status(500).json({ message: 'Error fetching students', error: error.message });
    }
  },

  async getUnique(req, res) {
    try {
      const { column } = req.query;
      const allowedColumns = ['major', 'minor', 'degree', 'batch', 'secondary_major', 'discipline', 'discipline_description'];
      if (!allowedColumns.includes(column)) {
        return res.status(400).json({ message: 'Invalid column' });
      }

      const values = await StudentsMajorMinor.findAll({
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

  async createStudent(req, res) {
    try {
      const { student_id, student_name, email, major, minor, degree, batch, secondary_major, discipline, discipline_description } = req.body;
      if (!student_id || !student_name || !email || !batch) {
        return res.status(400).json({ message: 'Missing required fields: student_id, student_name, email, batch' });
      }

      const existingStudent = await StudentsMajorMinor.findOne({ where: { student_id } });
      if (existingStudent) {
        return res.status(400).json({ message: 'Student ID already exists' });
      }

      const newStudent = await StudentsMajorMinor.create({
        student_id,
        student_name,
        email,
        major,
        minor,
        degree,
        batch,
        secondary_major,
        discipline,
        discipline_description,
      });

      // Refresh cache after write for near real-time update
      cacheStudents();

      res.status(201).json({ message: 'Student created successfully', student: newStudent });
    } catch (error) {
      if (error.name === 'SequelizeUniqueConstraintError') {
        return res.status(400).json({ message: 'Student ID already exists' });
      }
      console.error('Error creating student:', error);
      res.status(500).json({ message: 'Error creating student', error: error.message });
    }
  },

  async getStudentById(req, res) {
    try {
      const { id } = req.params;
      const student = await StudentsMajorMinor.findByPk(id);
      if (!student) {
        return res.status(404).json({ message: 'Student not found' });
      }
      res.json(student);
    } catch (error) {
      console.error('Error fetching student:', error);
      res.status(500).json({ message: 'Error fetching student', error: error.message });
    }
  },

  async updateStudent(req, res) {
    try {
      const { id } = req.params;
      const { student_id, student_name, email, major, minor, degree, batch, secondary_major, discipline, discipline_description } = req.body;

      const student = await StudentsMajorMinor.findByPk(id);
      if (!student) {
        return res.status(404).json({ message: 'Student not found' });
      }

      const updateData = {};
      if (student_id !== undefined) updateData.student_id = student_id;
      if (student_name !== undefined) updateData.student_name = student_name;
      if (email !== undefined) updateData.email = email;
      if (major !== undefined) updateData.major = major;
      if (minor !== undefined) updateData.minor = minor;
      if (degree !== undefined) updateData.degree = degree;
      if (batch !== undefined) updateData.batch = batch;
      if (secondary_major !== undefined) updateData.secondary_major = secondary_major;
      if (discipline !== undefined) updateData.discipline = discipline;
      if (discipline_description !== undefined) updateData.discipline_description = discipline_description;

      await student.update(updateData);

      // Refresh cache after write for near real-time update
      cacheStudents();

      res.json({ message: 'Student updated successfully', student });
    } catch (error) {
      if (error.name === 'SequelizeUniqueConstraintError') {
        return res.status(400).json({ message: 'Student ID already exists' });
      }
      console.error('Error updating student:', error);
      res.status(500).json({ message: 'Error updating student', error: error.message });
    }
  },

  async deleteStudent(req, res) {
    try {
      const { id } = req.params;
      const student = await StudentsMajorMinor.findByPk(id);
      if (!student) {
        return res.status(404).json({ message: 'Student not found' });
      }
      await student.destroy();

      // Refresh cache after write for near real-time update
      cacheStudents();

      res.json({ message: 'Student deleted successfully' });
    } catch (error) {
      console.error('Error deleting student:', error);
      res.status(500).json({ message: 'Error deleting student', error: error.message });
    }
  },

  async importFromSheet(req, res) {
    try {
      const response = await importData();
      if (response.success) {
        cacheStudents();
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

module.exports = studentsMajorMinorController;