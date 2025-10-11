// server/controllers/studentsMajorMinorController.js
const { Op } = require('sequelize');
const StudentsMajorMinor = require('../models/StudentsMajorMinor');
const redis = require('redis');
const cacheStudents = require('../service/cacheStudents'); // Import to trigger refresh on writes
require('dotenv').config();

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

      // Build filters (excluding email and student_name as per instructions)
      const filters = {};
      if (req.query.student_id) {
        filters.student_id = req.query.student_id; // Exact match for ID
      }
      if (req.query.major) {
        filters.major = { [Op.iLike]: `%${req.query.major}%` }; // Case-insensitive like
      }
      if (req.query.minor) {
        filters.minor = { [Op.iLike]: `%${req.query.minor}%` };
      }
      if (req.query.degree) {
        filters.degree = { [Op.iLike]: `%${req.query.degree}%` };
      }
      if (req.query.batch) {
        filters.batch = req.query.batch; // Exact match for batch
      }

      if (Object.keys(filters).length > 0) {
        // If filters present, always query DB (flexible narrowing)
        const { count, rows } = await StudentsMajorMinor.findAndCountAll({
          where: filters,
          limit,
          offset,
          order: [['id', 'ASC']],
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
            order: [['id', 'ASC']],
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

  async createStudent(req, res) {
    try {
      const { student_id, student_name, email, major, minor, degree, batch } = req.body;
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
      const { student_id, student_name, email, major, minor, degree, batch } = req.body;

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
};

module.exports = studentsMajorMinorController;