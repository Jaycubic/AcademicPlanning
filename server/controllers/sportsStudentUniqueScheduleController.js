// server/controllers/sportsStudentUniqueScheduleController.js
const { Op, fn, col } = require('sequelize');
const SportsStudentUniqueSchedule = require('../models/SportsStudentUniqueSchedule');
const SportsRegisteredStudents = require('../models/SportsRegisteredStudents');
const redis = require('redis');
require('dotenv').config();

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

const sportsStudentUniqueScheduleController = {
  async getAll(req, res) {
    try {
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 50;
      const offset = (page - 1) * limit;
      const search = req.query.search || '';
      const sportsCourseFilter = req.query.sports_course || '';
      const sortField = req.query.sortField || 'stu_num';
      const sortDir = req.query.sortDir || 'ASC';

      const hasSearchOrFilter = search || sportsCourseFilter;
      const fullKey = 'sportsStudentUnique:full';
      const totalKey = 'totalSportsStudentUniqueCount';
      const pageKey = `sportsStudentUnique:page:${page}`;
      const totalPagesKey = 'totalPagesSportsStudentUnique';

      let data = [];
      let total = 0;

      if (!hasSearchOrFilter) {
        // No search/filter: Use cached paginated data
        const cachedTotal = await redisClient.get(totalKey);
        const cachedPageData = await redisClient.get(pageKey);
        const cachedTotalPages = await redisClient.get(totalPagesKey);

        if (cachedTotal && cachedPageData && cachedTotalPages) {
          total = JSON.parse(cachedTotal).total;
          data = JSON.parse(cachedPageData);
          const totalPages = parseInt(cachedTotalPages);
          return res.json({
            data,
            total,
            page,
            pages: totalPages,
          });
        } else {
          // Cache miss: Trigger cache refresh in background and fallback to full process
          const { cacheSportsStudentUniqueSchedules } = require('../service/cacheSportsStudentUniqueSchedule');
          cacheSportsStudentUniqueSchedules().catch(console.error);
        }
      }

      // Fallback or with search/filter: Get full processed data and filter/paginate in memory
      let fullData = await redisClient.get(fullKey);
      if (!fullData) {
        const { cacheSportsStudentUniqueSchedules } = require('../service/cacheSportsStudentUniqueSchedule');
        await cacheSportsStudentUniqueSchedules();
        fullData = await redisClient.get(fullKey);
      }

      data = JSON.parse(fullData || '[]');

      // Apply sports_course filter
      if (sportsCourseFilter) {
        const lowerFilter = sportsCourseFilter.toLowerCase();
        data = data.filter(item => 
          item.sports_course && item.sports_course.toLowerCase().includes(lowerFilter)
        );
      }

      // Apply global search on stu_num and student_name
      if (search) {
        const lowerSearch = search.toLowerCase();
        data = data.filter(item => 
          item.stu_num.toLowerCase().includes(lowerSearch) ||
          (item.student_name && item.student_name.toLowerCase().includes(lowerSearch))
        );
      }

      // Sort
      data.sort((a, b) => {
        const valA = a[sortField] || '';
        const valB = b[sortField] || '';
        if (sortDir === 'DESC') {
          return valB.localeCompare(valA);
        }
        return valA.localeCompare(valB);
      });

      total = data.length;
      const paginatedData = data.slice(offset, offset + limit);
      const pages = Math.ceil(total / limit);

      res.json({
        data: paginatedData,
        total,
        page,
        pages,
      });
    } catch (error) {
      console.error('Error fetching sports student unique schedules:', error);
      res.status(500).json({ message: 'Error fetching sports student unique schedules', error: error.message });
    }
  },

  async getUniqueSportsCourses(req, res) {
    try {
      const search = req.query.search || '';

      const where = {};
      if (search) {
        where.sports_course = { [Op.iLike]: `%${search}%` };
      }

      const values = await SportsStudentUniqueSchedule.findAll({
        attributes: [[fn('DISTINCT', col('sports_course')), 'sports_course']],
        where,
        order: [[fn('DISTINCT', col('sports_course')), 'ASC']],
        raw: true,
      });

      const unique = values
        .map(v => v.sports_course)
        .filter(val => val && val !== '' && val !== null)
        .sort();

      res.json(unique);
    } catch (error) {
      console.error('Error fetching unique sports courses:', error);
      res.status(500).json({ message: 'Error fetching unique sports courses', error: error.message });
    }
  },
};

module.exports = sportsStudentUniqueScheduleController;