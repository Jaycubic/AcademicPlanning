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
      // Build conditions
      let conditions = [];
      // Global search across text columns (excluding JSONB for simplicity; can be extended)
      if (search) {
        const searchConditions = [
          { coach_name: { [Op.iLike]: `%${search}%` } },
          { sports_course: { [Op.iLike]: `%${search}%` } },
          { stu_num: { [Op.iLike]: `%${search}%` } },
          { student_name: { [Op.iLike]: `%${search}%` } },
          { time_slot: { [Op.iLike]: `%${search}%` } },
          // For term (numeric), approximate search
          sequelize.where(sequelize.fn('CAST', col('term'), 'text'), { [Op.iLike]: `%${search}%` }),
        ];
        conditions.push({ [Op.or]: searchConditions });
      }
      // Column filters (exact matches)
      const columns = ['coach_name', 'sports_course', 'day', 'date', 'term', 'time_slot'];
      for (const column of columns) {
        if (req.query[column]) {
          const vals = req.query[column].split(',').map(v => v.trim());
          const nonEmpty = vals.filter(v => v !== '');
          const hasBlank = vals.some(v => v.trim() === '');
          let colWhere;
          if (column === 'day') {
            // JSONB: any key in array
            if (nonEmpty.length > 0) {
              const escapedDays = nonEmpty.map(d => `'${d.replace(/'/g, "''")}'`);
              const condition = `schedule ?| array[${escapedDays.join(',')}]`;
              colWhere = sequelize.where(literal(condition), true);
            }
            if (hasBlank) {
              const blankCond = { schedule: { [Op.is]: null } };
              if (colWhere) {
                colWhere = { [Op.or]: [colWhere, blankCond] };
              } else {
                colWhere = blankCond;
              }
            }
          } else if (column === 'date') {
            // JSONB: any value contains the date
            if (nonEmpty.length > 0) {
              const dateConditions = nonEmpty.map(date =>
                `EXISTS (SELECT 1 FROM jsonb_each(schedule) e WHERE e.value @> '[\"${date.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}\"]')`
              );
              colWhere = sequelize.where(literal(`(${dateConditions.join(' OR ')})`), true);
            }
            if (hasBlank) {
              const blankCond = { schedule: { [Op.is]: null } };
              if (colWhere) {
                colWhere = { [Op.or]: [colWhere, blankCond] };
              } else {
                colWhere = blankCond;
              }
            }
          } else if (column === 'term') {
            // Numeric: exact or in
            const numericNonEmpty = nonEmpty.filter(v => !isNaN(parseFloat(v)));
            let innerWhere;
            if (numericNonEmpty.length > 0) {
              innerWhere = { [Op.in]: numericNonEmpty.map(v => parseFloat(v)) };
            }
            if (hasBlank) {
              const nullCond = { [Op.is]: null };
              if (innerWhere) {
                innerWhere = { [Op.or]: [innerWhere, nullCond] };
              } else {
                innerWhere = nullCond;
              }
            }
            if (innerWhere) {
              colWhere = { term: innerWhere };
            }
          } else {
            // Standard string columns
            let innerWhere;
            if (nonEmpty.length > 0) {
              innerWhere = { [Op.in]: nonEmpty };
            }
            if (hasBlank) {
              const nullCond = { [Op.is]: null };
              if (innerWhere) {
                innerWhere = { [Op.or]: [innerWhere, nullCond] };
              } else {
                innerWhere = nullCond;
              }
            }
            if (innerWhere) {
              colWhere = { [column]: innerWhere };
            }
          }
          if (colWhere) {
            conditions.push(colWhere);
          }
        }
      }
      const where = conditions.length > 0 ? { [Op.and]: conditions } : {};
      // Order
      const order = [[sortField, sortDir]];
      if (Object.keys(where).length > 0 || search) {
        // If filters or search present, query DB directly (JSONB filters may not cache well)
        const { count, rows } = await SportsStudentUniqueSchedule.findAndCountAll({
          where,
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
      } else if (column === 'term') {
        // Handle numeric term with cast for search
        let whereObj;
        if (search) {
          whereObj = sequelize.where(sequelize.fn('CAST', col('term'), 'text'), { [Op.iLike]: `%${search}%` });
        } else {
          whereObj = { term: { [Op.not]: null } };
        }
        const values = await SportsStudentUniqueSchedule.findAll({
          attributes: [[fn('DISTINCT', col(column)), column]],
          where: whereObj,
          order: [[column, 'ASC']],
          raw: true,
        });
        const unique = values.map(v => v[column]).filter(val => val !== '' && val != null);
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