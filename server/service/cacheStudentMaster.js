// server/services/cacheStudentMaster.js
const { fn, col } = require('sequelize');
const StudentMaster = require('../models/StudentMaster');
const redis = require('redis');
require('dotenv').config();
const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});
redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();
async function cacheStudentMaster() {
  try {
    console.log('Caching student master data...');
    // Pagination settings
    const PAGE_SIZE = 100;
    // Total Count
    const totalCount = await StudentMaster.count();
    await redisClient.setEx('totalStudentMasterCount', 600, JSON.stringify({ total: totalCount }));
    console.log('Cached totalStudentMasterCount:', { total: totalCount });
    // Example aggregate: Batch Counts
    const batchCounts = await StudentMaster.findAll({
      attributes: ['student_batch', [fn('COUNT', col('student_batch')), 'count']],
      group: ['student_batch'],
      order: [['student_batch', 'ASC']],
      raw: true,
    });
    const formattedBatchCounts = batchCounts.map(item => ({
      student_batch: item.student_batch,
      count: parseInt(item.count),
    }));
    await redisClient.setEx('batchCounts', 600, JSON.stringify(formattedBatchCounts));
    console.log('Cached batchCounts:', { count: formattedBatchCounts.length });
    // Paginated Caching for All Records
    const totalPages = Math.ceil(totalCount / PAGE_SIZE);
    for (let page = 1; page <= totalPages; page++) {
      const offset = (page - 1) * PAGE_SIZE;
      const records = await StudentMaster.findAll({
        limit: PAGE_SIZE,
        offset,
        order: [['id', 'ASC']],
        raw: true,
      });
      await redisClient.setEx(`studentMaster:page:${page}`, 600, JSON.stringify(records));
      console.log(`Cached student master page ${page}:`, { count: records.length });
    }
    await redisClient.setEx('totalPagesStudentMaster', 600, totalPages.toString());
    console.log('Cached totalPagesStudentMaster:', totalPages);
  } catch (error) {
    console.error('Error in cacheStudentMaster:', error);
  }
}
module.exports = cacheStudentMaster;