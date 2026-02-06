// server/service/repairService.js
const { Op } = require('sequelize');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const Annexure = require('../models/Annexure');
const sequelize = require('../config/connection');
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const { Queue } = require('bullmq');
const logger = require('../utils/logger');


const REPORT_DIR = path.join(__dirname, '../temp/reports');
const CACHE_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours

const repairService = {
  /**
   * Scans for rows in DegreeProgressAudit that are 'Specialization Courses' 
   * but missing the 'discipline_req_shortname', and repairs them using Annexure data.
   */
  async repairSpecializationMapping() {
    logger.info('[RepairService] Starting specialization mapping repair...');

    
    try {
      // 1. Find all rows missing the shortname in Specialization group
      const brokenRows = await DegreeProgressAudit.findAll({
        where: {
          pe_group_name: { [Op.iLike]: '%Specialization Courses%' },
          [Op.or]: [
            { discipline_req_shortname: null },
            { discipline_req_shortname: '' }
          ]
        },
        attributes: ['id', 'student_id', 'class_year', 'course_code', 'major', 'minor'],
        raw: true
      });
 
      logger.info({ count: brokenRows.length }, '[RepairService] Found rows missing discipline_req_shortname');


      if (brokenRows.length === 0) return { repairedCount: 0 };

      let repairedCount = 0;

      // 2. Process each row with intelligence
      for (const row of brokenRows) {
        const { id, student_id, class_year, course_code, major, minor } = row;
        
        // Find matching entries in Annexure
        const annexureEntries = await Annexure.findAll({
          where: {
            batch: class_year,
            course_code: course_code
          },
          attributes: ['short_name'],
          raw: true
        });

        if (annexureEntries.length === 0) continue;

        // Collect unique non-empty shortnames from Annexure
        const availableShortNames = [...new Set(annexureEntries.map(e => e.short_name).filter(s => s && s.trim() !== ''))];

        if (availableShortNames.length === 0) continue;

        let selectedValue = null;
        const normalizedMinor = (minor || '').trim().toLowerCase();
        const hasMinor = normalizedMinor !== '' && normalizedMinor !== 'undeclared minor';

        // Intelligence Logic
        if (availableShortNames.length === 1) {
          selectedValue = availableShortNames[0];
        } else {
          // Multiple options found in Annexure
          const hasMajorCore = availableShortNames.includes('MjCo');
          const hasMajorElective = availableShortNames.includes('MjEl');
          const hasMinorCore = availableShortNames.includes('MnCo');
          const hasMinorElective = availableShortNames.includes('MnEl');

          if (!hasMinor) {
            // Student has no minor, prioritize Major tags
            if (hasMajorCore) selectedValue = 'MjCo';
            else if (hasMajorElective) selectedValue = 'MjEl';
            else selectedValue = availableShortNames[0]; // Fallback to first if no Major tags found
          } else {
            // Student HAS a minor. This is more complex. 
            // Usually, these courses are either Mj or Mn.
            // If the course is tagged as both, we might need more data.
            // However, the user requirement implies picking the appropriate one.
            // For now, if both exist, prioritize MjCo then MnCo.
            if (hasMajorCore) selectedValue = 'MjCo';
            else if (hasMinorCore) selectedValue = 'MnCo';
            else if (hasMajorElective) selectedValue = 'MjEl';
            else if (hasMinorElective) selectedValue = 'MnEl';
            else selectedValue = availableShortNames[0];
          }
        }

        if (selectedValue) {
          await DegreeProgressAudit.update(
            { discipline_req_shortname: selectedValue },
            { where: { id: id } }
          );
          repairedCount++;
        }
      }

      console.log(`[RepairService] Repair finished. Updated ${repairedCount} rows.`);
      return { repairedCount };
      
    } catch (error) {
      console.error('[RepairService] Error during repair:', error);
      throw error;
    }
  },

  /**
   * Generates a list of all broken rows for reporting.
   */
  async getBrokenSpecializationRows() {
    return await DegreeProgressAudit.findAll({
      where: {
        pe_group_name: { [Op.iLike]: '%Specialization Courses%' },
        [Op.or]: [
          { discipline_req_shortname: null },
          { discipline_req_shortname: '' }
        ]
      },
      attributes: ['student_id', 'student_name', 'class_year', 'course_code', 'course_title', 'major', 'minor'],
      order: [['student_id', 'ASC']],
      raw: true
    });
  },

  /**
   * Generates the Excel report and saves it to the temp directory with a timestamp.
   */
  async generateAndSaveReport() {
    logger.info('[RepairService] Generating background repair report...');

    
    // Ensure directory exists
    if (!fs.existsSync(REPORT_DIR)) {
      fs.mkdirSync(REPORT_DIR, { recursive: true });
    }

    // Cleanup old reports first
    await this.cleanupOldReports();

    const rows = await this.getBrokenSpecializationRows();
    
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Broken Specialization Mappings');

    worksheet.columns = [
      { header: 'Student ID', key: 'student_id', width: 15 },
      { header: 'Student Name', key: 'student_name', width: 25 },
      { header: 'Batch', key: 'class_year', width: 15 },
      { header: 'Major', key: 'major', width: 25 },
      { header: 'Minor', key: 'minor', width: 25 },
      { header: 'Course Code', key: 'course_code', width: 15 },
      { header: 'Course Title', key: 'course_title', width: 35 }
    ];

    worksheet.addRows(rows);
    worksheet.getRow(1).font = { bold: true };

    const timestamp = Date.now();
    const fileName = `specialization_repair_report_${timestamp}.xlsx`;
    const filePath = path.join(REPORT_DIR, fileName);

    await workbook.xlsx.writeFile(filePath);
    logger.info({ filePath }, '[RepairService] Background report saved');
    
    return { fileName, filePath, timestamp };
  },


  /**
   * Finds the latest generated report that is less than 24 hours old.
   */
  async getLatestValidReport() {
    if (!fs.existsSync(REPORT_DIR)) return null;

    const files = fs.readdirSync(REPORT_DIR)
      .filter(f => f.startsWith('specialization_repair_report_') && f.endsWith('.xlsx'))
      .map(f => {
        const stats = fs.statSync(path.join(REPORT_DIR, f));
        return { name: f, path: path.join(REPORT_DIR, f), birthtime: stats.birthtimeMs };
      })
      .filter(f => (Date.now() - f.birthtime) < CACHE_DURATION_MS)
      .sort((a, b) => b.birthtime - a.birthtime);

    return files.length > 0 ? files[0] : null;
  },

  /**
   * Deletes report files older than 24 hours.
   */
  async cleanupOldReports() {
    if (!fs.existsSync(REPORT_DIR)) return;

    const files = fs.readdirSync(REPORT_DIR)
      .filter(f => f.startsWith('specialization_repair_report_') && f.endsWith('.xlsx'));

    for (const file of files) {
      const filePath = path.join(REPORT_DIR, file);
      const stats = fs.statSync(filePath);
      if ((Date.now() - stats.birthtimeMs) > CACHE_DURATION_MS) {
        fs.unlinkSync(filePath);
        logger.info({ file }, '[RepairService] Cleaned up old report');
      }
    }
  }
};


module.exports = repairService;
