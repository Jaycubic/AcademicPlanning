// server/controllers/courseAreaMasterController.js
const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const CourseAreaMaster = require('../models/CourseAreaMaster');
const redis = require('redis');
const cacheCourseAreaMaster = require('../services/cacheCourseAreaMaster'); // Import to trigger refresh on writes
require('dotenv').config();
const { importCourseAreaMasterData } = require('./importCourseAreaMasterController');

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

const courseAreaMasterController = {
  async getAllCourseAreaMaster(req, res) {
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
          { area: { [Op.iLike]: `%${search}%` } },
          { course_code: { [Op.iLike]: `%${search}%` } },
          { transcript_course_name: { [Op.iLike]: `%${search}%` } },
          { level: { [Op.iLike]: `%${search}%` } },
          { active: { [Op.iLike]: `%${search}%` } },
          { course_id: { [Op.iLike]: `%${search}%` } },
          { credits_for_area: { [Op.iLike]: `%${search}%` } },
        ];
      }

      // Column filters (exact matches) - efficient use of indexes via Op.in
      const columns = ['area', 'course_code', 'transcript_course_name', 'level', 'active', 'course_id', 'credits_for_area'];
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
        const { count, rows } = await CourseAreaMaster.findAndCountAll({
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
        const cachedTotal = await redisClient.get('totalCourseAreaMasterCount');
        const cachedPageData = await redisClient.get(`courseAreaMaster:page:${page}`);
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
          const { count, rows } = await CourseAreaMaster.findAndCountAll({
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
          cacheCourseAreaMaster();
        }
      }
    } catch (error) {
      console.error('Error fetching course area master:', error);
      res.status(500).json({ message: 'Error fetching course area master', error: error.message });
    }
  },

  async getUnique(req, res) {
    try {
      const { column } = req.query;
      const search = req.query.search || '';
      const allowedColumns = ['area', 'course_code', 'transcript_course_name', 'level', 'active', 'course_id', 'credits_for_area'];
      if (!allowedColumns.includes(column)) {
        return res.status(400).json({ message: 'Invalid column' });
      }

      const where = { [column]: { [Op.not]: null } };
      if (search) {
        where[column][Op.iLike] = `%${search}%`;
      }

      const values = await CourseAreaMaster.findAll({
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

  async createCourseAreaMaster(req, res) {
    try {
      const { area, course_code, transcript_course_name, level, active, course_id, credits_for_area } = req.body;
      if (!area || !course_code || !transcript_course_name || !level || !active || !course_id || !credits_for_area) {
        return res.status(400).json({ message: 'Missing required fields' });
      }

      const newCourseAreaMaster = await CourseAreaMaster.create({
        area,
        course_code,
        transcript_course_name,
        level,
        active,
        course_id,
        credits_for_area,
      });

      // Refresh cache after write
      cacheCourseAreaMaster();

      res.status(201).json({ message: 'Course area master created successfully', courseAreaMaster: newCourseAreaMaster });
    } catch (error) {
      console.error('Error creating course area master:', error);
      res.status(500).json({ message: 'Error creating course area master', error: error.message });
    }
  },

  async getCourseAreaMasterById(req, res) {
    try {
      const { id } = req.params;
      const courseAreaMaster = await CourseAreaMaster.findByPk(id);
      if (!courseAreaMaster) {
        return res.status(404).json({ message: 'Course area master not found' });
      }
      res.json(courseAreaMaster);
    } catch (error) {
      console.error('Error fetching course area master:', error);
      res.status(500).json({ message: 'Error fetching course area master', error: error.message });
    }
  },

  async updateCourseAreaMaster(req, res) {
    try {
      const { id } = req.params;
      const { area, course_code, transcript_course_name, level, active, course_id, credits_for_area } = req.body;

      const courseAreaMaster = await CourseAreaMaster.findByPk(id);
      if (!courseAreaMaster) {
        return res.status(404).json({ message: 'Course area master not found' });
      }

      const updateData = {};
      if (area !== undefined) updateData.area = area;
      if (course_code !== undefined) updateData.course_code = course_code;
      if (transcript_course_name !== undefined) updateData.transcript_course_name = transcript_course_name;
      if (level !== undefined) updateData.level = level;
      if (active !== undefined) updateData.active = active;
      if (course_id !== undefined) updateData.course_id = course_id;
      if (credits_for_area !== undefined) updateData.credits_for_area = credits_for_area;

      await courseAreaMaster.update(updateData);

      // Refresh cache after write
      cacheCourseAreaMaster();

      res.json({ message: 'Course area master updated successfully', courseAreaMaster });
    } catch (error) {
      console.error('Error updating course area master:', error);
      res.status(500).json({ message: 'Error updating course area master', error: error.message });
    }
  },

  async deleteCourseAreaMaster(req, res) {
    try {
      const { id } = req.params;
      const courseAreaMaster = await CourseAreaMaster.findByPk(id);
      if (!courseAreaMaster) {
        return res.status(404).json({ message: 'Course area master not found' });
      }
      await courseAreaMaster.destroy();

      // Refresh cache after write
      cacheCourseAreaMaster();

      res.json({ message: 'Course area master deleted successfully' });
    } catch (error) {
      console.error('Error deleting course area master:', error);
      res.status(500).json({ message: 'Error deleting course area master', error: error.message });
    }
  },

  async importFromSheet(req, res) {
    try {
      const response = await importCourseAreaMasterData();
      if (response.success) {
        cacheCourseAreaMaster();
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

module.exports = courseAreaMasterController;