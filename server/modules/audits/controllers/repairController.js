// server/controllers/repairController.js
const ExcelJS = require('exceljs');
const repairService = require('../../../service/repairService');
const repairQueue = require('../../../queues/repairQueue');

const repairController = {
  /**
   * Serves the latest cached report or triggers a new one if none exists/is old.
   */
  async exportBrokenMappings(req, res) {
    try {
      const latestReport = await repairService.getLatestValidReport();
      
      if (!latestReport) {
        // Trigger report generation in background
        await repairQueue.add('generateRepairReport', {});
        return res.status(202).json({ 
          message: 'No recent report found. Report generation started in background. Please wait a moment.',
          status: 'processing'
        });
      }

      // Serve the latest valid report
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        'attachment; filename=' + latestReport.name
      );

      return res.sendFile(latestReport.path);
      
    } catch (error) {
      console.error('[RepairController] Error exporting report:', error);
      res.status(500).json({ message: 'Error accessing report', error: error.message });
    }
  },

  /**
   * Checks if a report is ready and returns its timestamp.
   */
  async getReportStatus(req, res) {
    try {
      const latestReport = await repairService.getLatestValidReport();
      
      // Check for active job in queue
      const activeJobs = await repairQueue.getJobs(['active', 'waiting', 'delayed']);
      const isGenerating = activeJobs.some(job => job.name === 'generateRepairReport');

      if (latestReport) {
        return res.json({
          status: 'ready',
          timestamp: latestReport.birthtime,
          fileName: latestReport.name,
          isGenerating
        });
      }

      return res.json({
        status: isGenerating ? 'processing' : 'not_found',
        isGenerating
      });
    } catch (error) {
      res.status(500).json({ message: 'Error checking status', error: error.message });
    }
  },

  /**
   * Explicitly triggers report generation.
   */
  async triggerReportGeneration(req, res) {
    try {
      const job = await repairQueue.add('generateRepairReport', {});
      res.json({ message: 'Report generation started', jobId: job.id });
    } catch (error) {
      res.status(500).json({ message: 'Error triggering report', error: error.message });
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
