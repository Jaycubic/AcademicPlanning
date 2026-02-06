const StudentData = require("../models/StudentData");
const redis = require('redis');
const logger = require('../utils/logger');


const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => logger.error(err, 'Redis Client Error'));
redisClient.connect();


const getStudentsByIdsForPDF = async (studentCvueNos) => {
  try {
    logger.info({ studentCvueNos }, 'Fetching students for StudentCvueNo');

    const cachedKey = `studentsForPDF:cvue:${studentCvueNos.join(',')}`;
    const cachedData = await redisClient.get(cachedKey);
    if (cachedData) {
      logger.info('Serving students for StudentCvueNo from Redis cache');
      return JSON.parse(cachedData);
    }


    const students = await StudentData.findAll({
      attributes: ['StudentName', 'StudentCvueNo', 'Batch', 'DOB', 'Photo', 'BloodGroup', 'Validity'],
      where: { StudentCvueNo: studentCvueNos },
      raw: true,
    });
 
    logger.info({ count: students.length }, 'Database query returned students');


    const formattedStudents = students.map(student => ({
      ...student,
      Batch: student.Batch ? student.Batch.slice(0, 2) : 'NA',
    }));

    if (formattedStudents.length > 0) {
      await redisClient.setEx(cachedKey, 600, JSON.stringify(formattedStudents));
      logger.info({ cachedKey }, 'Cached students for key');
    } else {
      logger.info('No students found, skipping cache');
    }
 
    return formattedStudents;
  } catch (error) {
    logger.error(error, 'Error in getStudentsByIdsForPDF');
    throw error;
  }
};


module.exports = {
  getStudentsByIdsForPDF,
};
