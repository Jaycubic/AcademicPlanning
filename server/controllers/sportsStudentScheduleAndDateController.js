// server/controllers/sportsStudentScheduleAndDateController.js
const { Op, fn, col, literal, QueryTypes } = require('sequelize');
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
      // Build WHERE clause and params
      let whereClause = 'WHERE 1=1';
      let params = [];
      let hasFilters = false;
      // Global search
      if (search) {
        hasFilters = true;
        const s = `%${search}%`;
        params.push(s, s, s, s, s, s);
        whereClause += ` AND (coach_name ILIKE $1 OR sports_course ILIKE $2 OR stu_num ILIKE $3 OR student_name ILIKE $4 OR time_slot ILIKE $5 OR CAST(term AS text) ILIKE $6)`;
      }
      // Column filters
      const columns = ['coach_name', 'sports_course', 'day', 'date', 'term', 'time_slot'];
      for (const column of columns) {
        if (req.query[column] !== undefined) {
          hasFilters = true;
          const filterValue = req.query[column];
          const vals = (filterValue || '').split(',').map(v => v.trim());
          const nonEmpty = vals.filter(v => v !== '');
          const hasBlank = vals.some(v => v.trim() === '') || filterValue === '';
          let colCond = '';
          if (column === 'day') {
            // JSONB: any key in array
            if (nonEmpty.length > 0) {
              let dayPlaceholders = [];
              for (const d of nonEmpty) {
                params.push(d);
                dayPlaceholders.push(`$${params.length}`);
              }
              colCond += `schedule ?| ARRAY[${dayPlaceholders.join(',')}]::text[]`;
            }
            if (hasBlank) {
              if (colCond) colCond += ' OR ';
              colCond += 'schedule IS NULL';
            }
          } else if (column === 'date') {
            // JSONB: any value contains the date
            if (nonEmpty.length > 0) {
              let dateOrs = [];
              for (const date of nonEmpty) {
                const jsonArray = JSON.stringify([date]);
                params.push(jsonArray);
                dateOrs.push(`EXISTS (SELECT 1 FROM jsonb_each(schedule) e WHERE e.value @> $${params.length}::jsonb)`);
              }
              colCond += `(${dateOrs.join(' OR ')})`;
            }
            if (hasBlank) {
              if (colCond) colCond += ' OR ';
              colCond += 'schedule IS NULL';
            }
          } else if (column === 'term') {
            // Numeric: exact or in
            const numericNonEmpty = nonEmpty.filter(v => !isNaN(parseFloat(v))).map(v => parseFloat(v));
            if (numericNonEmpty.length > 0) {
              let termParams = [];
              for (const num of numericNonEmpty) {
                params.push(num);
                termParams.push(`$${params.length}`);
              }
              colCond += `term IN (${termParams.join(',')})`;
            }
            if (hasBlank) {
              if (colCond) colCond += ' OR ';
              colCond += 'term IS NULL';
            }
          } else {
            // Standard string columns - case insensitive exact match
            if (nonEmpty.length > 0) {
              let strEqs = [];
              for (const val of nonEmpty) {
                params.push(val.toLowerCase());
                strEqs.push(`lower("${column}") = $${params.length}`);
              }
              colCond += `(${strEqs.join(' OR ')})`;
            }
            if (hasBlank) {
              if (colCond) colCond += ' OR ';
              colCond += `"${column}" IS NULL`;
            }
          }
          if (colCond) {
            whereClause += ` AND (${colCond})`;
          }
        }
      }
      // Order
      const orderBy = `ORDER BY "${sortField}" ${sortDir.toUpperCase()}`;
      if (hasFilters || search) {
        // Use raw query for filters/search
        const countSql = `SELECT COUNT(*) as count FROM app.sportsstudent_unique_schedule ${whereClause}`;
        const [countResults] = await sequelize.query(countSql, { replacements: params, type: QueryTypes.SELECT });
        const total = parseInt(countResults[0].count);
        const dataParams = [...params, limit, offset];
        const dataSql = `SELECT * FROM app.sportsstudent_unique_schedule ${whereClause} ${orderBy} LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`;
        const [rows] = await sequelize.query(dataSql, { replacements: dataParams, type: QueryTypes.SELECT });
        res.json({
          data: rows,
          total,
          page,
          pages: Math.ceil(total / limit),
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
            order: [[sortField, sortDir]],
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
        let daySql = `
          SELECT DISTINCT jsonb_object_keys(schedule)::text AS ${column}
          FROM app.sportsstudent_unique_schedule
          WHERE schedule IS NOT NULL
        `;
        let dayParams = [];
        if (search) {
          daySql += ` AND jsonb_object_keys(schedule) ILIKE $1`;
          dayParams.push(`%${search}%`);
        }
        daySql += ` ORDER BY ${column} ASC`;
        const [results] = await sequelize.query(daySql, { replacements: dayParams, type: QueryTypes.SELECT });
        const unique = results.map(r => r[column]).filter(val => val !== '');
        res.json(unique);
      } else if (column === 'date') {
        // Distinct dates: unnest all arrays from schedule
        let dateSql = `
          SELECT DISTINCT jsonb_array_elements_text(e.value)::text AS ${column}
          FROM app.sportsstudent_unique_schedule,
          jsonb_each(schedule) e
          WHERE schedule IS NOT NULL
        `;
        let dateParams = [];
        if (search) {
          dateSql += ` AND jsonb_array_elements_text(e.value) ILIKE $1`;
          dateParams.push(`%${search}%`);
        }
        dateSql += ` ORDER BY ${column} ASC`;
        const [results] = await sequelize.query(dateSql, { replacements: dateParams, type: QueryTypes.SELECT });
        const unique = results.map(r => r[column]).filter(val => val !== '');
        res.json(unique);
      } else if (column === 'term') {
        let where;
        if (search) {
          where = sequelize.where(sequelize.fn('CAST', col('term'), 'text'), { [Op.iLike]: `%${search}%` });
        } else {
          where = { term: { [Op.not]: null } };
        }
        const values = await SportsStudentUniqueSchedule.findAll({
          attributes: [[fn('DISTINCT', col('term')), 'term']],
          where,
          order: [['term', 'ASC']],
          raw: true,
        });
        const unique = values.map(v => v.term).filter(val => val !== null);
        res.json(unique);
      } else {
        // Standard string columns
        const where = search ? { [column]: { [Op.iLike]: `%${search}%` } } : { [column]: { [Op.not]: null } };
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