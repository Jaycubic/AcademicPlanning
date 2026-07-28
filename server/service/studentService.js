// server/service/studentService.js
// Service layer for student data queries used in PDF/ID card generation.
// NO REDIS CACHING — PDF generation is a batch operation that MUST always
// read fresh data from MySQL to avoid stale Photo/DOB/BloodGroup values.

const StudentData = require("../models/StudentData");
const logger = require('../utils/logger');


const getStudentsByIdsForPDF = async (studentCvueNos) => {
  try {
    logger.info({ studentCvueNos }, 'Fetching students for PDF (direct MySQL, no cache)');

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

    return formattedStudents;
  } catch (error) {
    logger.error(error, 'Error in getStudentsByIdsForPDF');
    throw error;
  }
};


module.exports = {
  getStudentsByIdsForPDF,
};
