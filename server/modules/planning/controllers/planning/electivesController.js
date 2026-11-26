// server/controllers/planning/electivesController.js
'use strict';

const electiveService = require('../../../../service/planning/electives/electiveService');
const electiveImportService = require('../../../../service/planning/electives/electiveImportService');
const { readElectiveSheet } = require('../../../../service/planning/electives/electiveSheetReader');
const { readElectiveXlsx } = require('../../../../service/planning/electives/electiveXlsxReader');
const multer = require('multer');

// Configure multer for file uploads (memory storage)
const upload = multer({ 
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 } // 10MB limit
}).single('file');

const electivesController = {
  /**
   * GET /api/planning/cycles/:id/electives/courses
   */
  async getCourses(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await electiveService.getCourses(cycleId, req.query);
      return res.json({ data: result });
    } catch (err) {
      console.error('[electivesController.getCourses]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * GET /api/planning/cycles/:id/electives/students/:studentId
   */
  async getStudentElectives(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const studentId = req.params.studentId;
      const result = await electiveService.getStudentElectives(cycleId, studentId);
      return res.json({ data: result });
    } catch (err) {
      console.error('[electivesController.getStudentElectives]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * POST /api/planning/cycles/:id/electives/force
   */
  async forceAllocate(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await electiveService.forceAllocate(cycleId, req.body, req.user);
      return res.json({ data: result });
    } catch (err) {
      console.error('[electivesController.forceAllocate]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * POST /api/planning/cycles/:id/electives/unforce
   */
  async unforce(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await electiveService.unforce(cycleId, req.body, req.user);
      return res.json({ data: result });
    } catch (err) {
      console.error('[electivesController.unforce]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * POST /api/planning/cycles/:id/electives/release
   */
  async release(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await electiveService.release(cycleId, req.body, req.user);
      return res.json({ data: result });
    } catch (err) {
      console.error('[electivesController.release]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * GET /api/planning/cycles/:id/electives/credit-shortfall
   */
  async getCreditShortfall(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await electiveService.getCreditShortfall(cycleId, req.query);
      return res.json({ data: result });
    } catch (err) {
      console.error('[electivesController.getCreditShortfall]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * GET /api/planning/cycles/:id/electives/needs-reselect
   */
  async getNeedsReselect(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await electiveService.getNeedsReselect(cycleId);
      return res.json({ data: result });
    } catch (err) {
      console.error('[electivesController.getNeedsReselect]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * POST /api/planning/cycles/:id/electives/low-enrolment/drop
   */
  async dropLowEnrolment(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await electiveService.dropLowEnrolment(cycleId, req.body, req.user);
      return res.json({ data: result });
    } catch (err) {
      console.error('[electivesController.dropLowEnrolment]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * POST /api/planning/cycles/:id/electives/import/sheet
   */
  async importFromSheet(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const rows = await readElectiveSheet();
      const result = await electiveImportService.stageImport(cycleId, rows, 'GOOGLE_SHEET', req.user);
      const validated = await electiveImportService.validateImport(result.importId);
      return res.json({ data: { ...result, ...validated } });
    } catch (err) {
      console.error('[electivesController.importFromSheet]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code, missingHeaders: err.missingHeaders });
    }
  },

  /**
   * POST /api/planning/cycles/:id/electives/import/upload
   */
  async importFromUpload(req, res) {
    upload(req, res, async (err) => {
      if (err) {
        console.error('[electivesController.importFromUpload] Upload error:', err);
        return res.status(500).json({ message: 'File upload failed', error: err.message });
      }

      if (!req.file) {
        return res.status(400).json({ message: 'No file uploaded' });
      }

      try {
        const cycleId = parseInt(req.params.id, 10);
        const rows = await readElectiveXlsx(req.file.buffer);
        const result = await electiveImportService.stageImport(cycleId, rows, 'XLSX', req.user);
        const validated = await electiveImportService.validateImport(result.importId);
        return res.json({ data: { ...result, ...validated } });
      } catch (err) {
        console.error('[electivesController.importFromUpload]', err);
        const status = err.status || 500;
        return res.status(status).json({ message: err.message, code: err.code, missingHeaders: err.missingHeaders });
      }
    });
  },

  /**
   * GET /api/planning/cycles/:id/electives/import/:importId
   */
  async getImport(req, res) {
    try {
      const importId = parseInt(req.params.importId, 10);
      const status = req.query.status;
      const result = await electiveImportService.getImport(importId, status);
      return res.json({ data: result });
    } catch (err) {
      console.error('[electivesController.getImport]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * GET /api/planning/cycles/:id/electives/import/:importId/preview
   */
  async previewImport(req, res) {
    try {
      const importId = parseInt(req.params.importId, 10);
      const result = await electiveImportService.previewImport(importId);
      return res.json({ data: result });
    } catch (err) {
      console.error('[electivesController.previewImport]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * POST /api/planning/cycles/:id/electives/import/:importId/commit
   */
  async commitImport(req, res) {
    try {
      const importId = parseInt(req.params.importId, 10);
      const result = await electiveImportService.commitImport(importId, req.user, req.body);
      return res.json({ data: result });
    } catch (err) {
      console.error('[electivesController.commitImport]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * POST /api/planning/cycles/:id/electives/import/:importId/discard
   */
  async discardImport(req, res) {
    try {
      const importId = parseInt(req.params.importId, 10);
      const result = await electiveImportService.discardImport(importId);
      return res.json({ data: result });
    } catch (err) {
      console.error('[electivesController.discardImport]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * GET /api/planning/cycles/:id/electives/selection-config
   */
  async getSelectionConfig(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await electiveService.getSelectionConfig(cycleId);
      return res.json({ data: result });
    } catch (err) {
      console.error('[electivesController.getSelectionConfig]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * GET /api/planning/cycles/:id/electives/selection-config/credit-scopes
   */
  async getCreditScopes(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await electiveService.getCreditScopes(cycleId, req.query);
      return res.json({ data: result });
    } catch (err) {
      console.error('[electivesController.getCreditScopes]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * PUT /api/planning/cycles/:id/electives/selection-config
   */
  async saveSelectionConfig(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await electiveService.saveSelectionConfig(cycleId, req.body, req.user);
      return res.json({ data: result });
    } catch (err) {
      console.error('[electivesController.saveSelectionConfig]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * GET /api/planning/cycles/:id/electives/selection-config/preview
   */
  async getSelectionPreview(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await electiveService.getSelectionPreview(cycleId);
      return res.json({ data: result });
    } catch (err) {
      console.error('[electivesController.getSelectionPreview]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * POST /api/planning/cycles/:id/electives/selection-config/publish
   */
  async publishSelectionWindow(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await electiveService.publishSelectionWindow(cycleId, req.user);
      return res.json({ data: result });
    } catch (err) {
      console.error('[electivesController.publishSelectionWindow]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * POST /api/planning/cycles/:id/electives/selection-config/pause
   */
  async pauseSelectionWindow(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await electiveService.pauseSelectionWindow(cycleId, req.user);
      return res.json({ data: result });
    } catch (err) {
      console.error('[electivesController.pauseSelectionWindow]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * POST /api/planning/cycles/:id/electives/selection-config/resume
   */
  async resumeSelectionWindow(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await electiveService.resumeSelectionWindow(cycleId, req.user);
      return res.json({ data: result });
    } catch (err) {
      console.error('[electivesController.resumeSelectionWindow]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * POST /api/planning/cycles/:id/electives/selection-config/close
   */
  async closeSelectionWindow(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await electiveService.closeSelectionWindow(cycleId, req.user);
      return res.json({ data: result });
    } catch (err) {
      console.error('[electivesController.closeSelectionWindow]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

};

module.exports = electivesController;
