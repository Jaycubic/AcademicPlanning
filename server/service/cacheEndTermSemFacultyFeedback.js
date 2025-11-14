const { fn, col } = require('sequelize');
const EndTermSemFacultyFeedback = require('../models/EndTermSemFacultyFeedback');
const redis = require('redis');
require('dotenv').config();

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

async function cacheEndTermSemFacultyFeedback() {
  try {
    console.log('Caching end term sem faculty feedback data...');

    // Pagination settings
    const PAGE_SIZE = 100;

    // Total Count
    const totalCount = await EndTermSemFacultyFeedback.count();
    await redisClient.setEx('totalEndTermSemFacultyFeedbackCount', 600, JSON.stringify({ total: totalCount }));
    console.log('Cached totalEndTermSemFacultyFeedbackCount:', { total: totalCount });

    // Example aggregate: Term Counts
    const termCounts = await EndTermSemFacultyFeedback.findAll({
      attributes: ['term', [fn('COUNT', col('term')), 'count']],
      group: ['term'],
      order: [['term', 'ASC']],
      raw: true,
    });
    const formattedTermCounts = termCounts.map(item => ({
      term: item.term,
      count: parseInt(item.count),
    }));
    await redisClient.setEx('termCounts', 600, JSON.stringify(formattedTermCounts));
    console.log('Cached termCounts:', { count: formattedTermCounts.length });

    // Paginated Caching for All Records
    const totalPages = Math.ceil(totalCount / PAGE_SIZE);
    for (let page = 1; page <= totalPages; page++) {
      const offset = (page - 1) * PAGE_SIZE;
      const records = await EndTermSemFacultyFeedback.findAll({
        limit: PAGE_SIZE,
        offset,
        order: [['id', 'ASC']],
        raw: true,
      });
      await redisClient.setEx(`endTermSemFacultyFeedback:page:${page}`, 600, JSON.stringify(records));
      console.log(`Cached end term sem faculty feedback page ${page}:`, { count: records.length });
    }

    await redisClient.setEx('totalPagesEndTermSemFacultyFeedback', 600, totalPages.toString());
    console.log('Cached totalPagesEndTermSemFacultyFeedback:', totalPages);

  } catch (error) {
    console.error('Error in cacheEndTermSemFacultyFeedback:', error);
  }
}

module.exports = cacheEndTermSemFacultyFeedback;