// server/controllers/sportsStudentScheduleAndDateController.js
const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const SportsStudentScheduleAndDate = require('../models/SportsStudentScheduleAndDate');
const redis = require('redis');
const cacheSportsStudentScheduleAndDate = require('../service/cacheSportsStudentScheduleAndDate'); // Import to trigger refresh on writes
require('dotenv').config();

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

const sportsStudentScheduleAndDateController = {
  async getAllSportsStudentScheduleAndDate(req, res) {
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
          { coach_name: { [Op.iLike]: `%${search}%` } },
          { sports_course: { [Op.iLike]: `%${search}%` } },
          { stu_num: { [Op.iLike]: `%${search}%` } },
          { student_name: { [Op.iLike]: `%${search}%` } },
          { day: { [Op.iLike]: `%${search}%` } },
          { date: { [Op.iLike]: `%${search}%` } },
          { time_slot: { [Op.iLike]: `%${search}%` } },
        ];
      }

      // Column filters (exact matches)
      const columns = ['coach_name', 'sports_course', 'day', 'date', 'term', 'time_slot'];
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
        const { count, rows } = await SportsStudentScheduleAndDate.findAndCountAll({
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
        const cachedTotal = await redisClient.get('totalSportsStudentScheduleAndDateCount');
        const cachedPageData = await redisClient.get(`sportsStudentScheduleAndDate:page:${page}`);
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
          const { count, rows } = await SportsStudentScheduleAndDate.findAndCountAll({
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
          cacheSportsStudentScheduleAndDate();
        }
      }
    } catch (error) {
      console.error('Error fetching sports student schedule and date:', error);
      res.status(500).json({ message: 'Error fetching sports student schedule and date', error: error.message });
    }
  },

  async getUnique(req, res) {
    try {
      const { column } = req.query;
      const search = req.query.search || '';
      const allowedColumns = ['coach_name', 'sports_course', 'day', 'date', 'term', 'time_slot'];
      if (!allowedColumns.includes(column)) {
        return res.status(400).json({ message: 'Invalid column' });
      }

      const where = { [column]: { [Op.not]: null } };
      if (search) {
        where[column][Op.iLike] = `%${search}%`;
      }

      const values = await SportsStudentScheduleAndDate.findAll({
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
};

module.exports = sportsStudentScheduleAndDateController;