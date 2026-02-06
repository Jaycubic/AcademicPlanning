// server/controllers/repairController.js
const ExcelJS = require('exceljs');
const repairService = require('../service/repairService');
const repairQueue = require('../queues/repairQueue');

const repairController = {
  /**
   * Exports an Excel report of all rows missing specialization shortnames.
   */
  async exportBrokenMappings(req, res) {
    try {
      console.log('[RepairController] Generating broken mappings report...');
      const rows = await repairService.getBrokenSpecializationRows();
      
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

      // Formatting
      worksheet.getRow(1).font = { bold: true };
      
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        'attachment; filename=' + `broken_specialization_mappings_${Date.now()}.xlsx`
      );

      await workbook.xlsx.write(res);
      res.status(200).end();
      
    } catch (error) {
      console.error('[RepairController] Error exporting report:', error);
      res.status(500).json({ message: 'Error generating report', error: error.message });
    }
  },

  /**
   * Manually triggers a repair job in the background.
   */
  async triggerRepair(req, res) {
    try {
      const job = await repairQueue.add('repairSpecializationMapping', {});
      res.json({ 
        message: 'Repair job enqueued successfully', 
        jobId: job.id 
      });
    } catch (error) {
      console.error('[RepairController] Error triggering repair:', error);
      res.status(500).json({ message: 'Error triggering repair', error: error.message });
    }
  }
};

module.exports = repairController;
