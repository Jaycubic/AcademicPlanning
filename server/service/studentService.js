// server/service/studentService.js
const StudentData = require("../models/StudentData");
const redisClient = require('../utils/redisClient');
const logger = require('../utils/logger');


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


    const formattedStudents = students.map(student => {
      // Helper to format Date objects as YYYY-MM-DD string safely (local components)
      const toIsoDate = (d) => {
        if (!d || isNaN(new Date(d).getTime())) return d;
        const dateObj = (d instanceof Date) ? d : new Date(d);
        const y = dateObj.getFullYear();
        const m = String(dateObj.getMonth() + 1).padStart(2, '0');
        const day = String(dateObj.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
      };

      return {
        ...student,
        Batch: student.Batch ? student.Batch.slice(0, 2) : 'NA',
        DOB: toIsoDate(student.DOB),
        Validity: toIsoDate(student.Validity),
      };
    });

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
