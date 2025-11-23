// server/controllers/sportsStudentScheduleAndDateController.js
const { Op, fn, col, literal } = require('sequelize');
const sequelize = require('../config/connection');
const SportsStudentUniqueSchedule = require('../models/SportsStudentUniqueSchedule');
const redis = require('redis');
const cacheSportsStudentUniqueSchedule = require('../service/cacheSportsStudentUniqueSchedule'); // Import to trigger refresh on writes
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
      const sortField = req.query.sortField || 'stu_num';
      const sortDir = req.query.sortDir || 'ASC';

      // Build filters
      const filters = {};

      // Global search across text columns (excluding JSONB for simplicity; can be extended)
      if (search) {
        filters[Op.or] = [
          { coach_name: { [Op.iLike]: `%${search}%` } },
          { sports_course: { [Op.iLike]: `%${search}%` } },
          { stu_num: { [Op.iLike]: `%${search}%` } },
          { student_name: { [Op.iLike]: `%${search}%` } },
          { time_slot: { [Op.iLike]: `%${search}%` } },
          // For term (numeric), approximate search
          sequelize.where(sequelize.fn('CAST', col('term'), 'text'), { [Op.iLike]: `%${search}%` }),
        ];
      }

      // Column filters (exact matches)
      const columns = ['coach_name', 'sports_course', 'day', 'date', 'term', 'time_slot'];
      for (const column of columns) {
        if (req.query[column]) {
          const vals = req.query[column].split(',').map(v => v.trim());
          const nonEmpty = vals.filter(v => v !== '');
          const hasBlank = vals.some(v => v.trim() === '');
          let colFilter = [];

          if (column === 'day') {
            // JSONB: check if schedule contains any of the days as keys
            if (nonEmpty.length > 0) {
              const dayConditions = nonEmpty.map(day => literal(`schedule ? '${sequelize.escape(day).slice(1, -1)}'`));
              colFilter.push({ [Op.or]: dayConditions });
            }
            if (hasBlank) {
              colFilter.push({ schedule: { [Op.is]: null } });
            }
          } else if (column === 'date') {
            // JSONB: check if any date is in any day array
            if (nonEmpty.length > 0) {
              const dateConditions = nonEmpty.map(date => literal(`EXISTS (SELECT 1 FROM jsonb_each(schedule) e WHERE e.value @> '[\"${sequelize.escape(date).slice(1, -1)}\"]')`));
              colFilter.push({ [Op.or]: dateConditions });
            }
            if (hasBlank) {
              colFilter.push({ schedule: { [Op.is]: null } });
            }
          } else if (column === 'term') {
            // Numeric: exact or in
            if (nonEmpty.length > 0) {
              const numericVals = nonEmpty.map(v => parseFloat(v)).filter(n => !isNaN(n));
              if (numericVals.length > 0) {
                colFilter.push({ term: { [Op.in]: numericVals } });
              }
            }
            if (hasBlank) {
              colFilter.push({ term: { [Op.is]: null } });
            }
          } else {
            // Standard string columns
            if (nonEmpty.length > 0) {
              colFilter.push({ [column]: { [Op.in]: nonEmpty } });
            }
            if (hasBlank) {
              colFilter.push({ [column]: { [Op.is]: null } });
            }
          }

          if (colFilter.length > 0) {
            filters[column] = { [Op.or]: colFilter };
          }
        }
      }

      // Order
      const order = [[sortField, sortDir]];

      if (Object.keys(filters).length > 0 || search) {
        // If filters or search present, query DB directly (JSONB filters may not cache well)
        const { count, rows } = await SportsStudentUniqueSchedule.findAndCountAll({
          where: filters,
          limit,
          offset,
          order,
          raw: true,
        });
        res.json({
          data: rows,
          total: count,
          page,
          pages: Math.ceil(count / limit),
        });
      } else {
        // No filters: Try Redis first
        const cachedTotal = await redisClient.get('totalSportsStudentUniqueScheduleCount');
        const cachedPageData = await redisClient.get(`sportsStudentUniqueSchedule:page:${page}`);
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
          const { count, rows } = await SportsStudentUniqueSchedule.findAndCountAll({
            limit,
            offset,
            order,
            raw: true,
          });
          res.json({
            data: rows,
            total: count,
            page,
            pages: Math.ceil(count / limit),
          });
          // Trigger cache refresh in background
          cacheSportsStudentUniqueSchedule();
        }
      }
    } catch (error) {
      console.error('Error fetching sports student unique schedule:', error);
      res.status(500).json({ message: 'Error fetching sports student unique schedule', error: error.message });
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

      if (column === 'day') {
        // Raw query for JSONB keys
        const [results] = await sequelize.query(`
          SELECT DISTINCT jsonb_object_keys(schedule)::text AS ${column}
          FROM app.sportsstudent_unique_schedule
          WHERE schedule IS NOT NULL
          ${search ? `AND jsonb_object_keys(schedule) ILIKE '%${search}%'` : ''}
          ORDER BY ${column} ASC
        `);
        const unique = results.map(r => r[column]).filter(val => val !== '');
        res.json(unique);
      } else if (column === 'date') {
        // Distinct dates: unnest all arrays from schedule
        const [results] = await sequelize.query(`
          SELECT DISTINCT jsonb_array_elements_text(e.value)::text AS ${column}
          FROM app.sportsstudent_unique_schedule,
          jsonb_each(schedule) e
          WHERE schedule IS NOT NULL
          ${search ? `AND jsonb_array_elements_text(e.value) ILIKE '%${search}%'` : ''}
          ORDER BY ${column} ASC
        `);
        const unique = results.map(r => r[column]).filter(val => val !== '');
        res.json(unique);
      } else {
        // Standard columns
        const where = { [column]: { [Op.not]: null } };
        if (search) {
          where[column][Op.iLike] = `%${search}%`;
        }
        const values = await SportsStudentUniqueSchedule.findAll({
          attributes: [[fn('DISTINCT', col(column)), column]],
          where,
          order: [[column, 'ASC']],
          raw: true,
        });

        const unique = values.map(v => v[column]).filter(val => val !== '');
        res.json(unique);
      }
    } catch (error) {
      console.error('Error fetching unique values:', error);
      res.status(500).json({ message: 'Error fetching unique values', error: error.message });
    }
  },
};

module.exports = sportsStudentScheduleAndDateController;