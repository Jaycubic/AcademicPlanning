// server/routes/planningPipelineRoutes.js
'use strict';

const express = require('express');
const router = express.Router();
const os = require('os');
const path = require('path');
const multer = require('multer');

const { validateToken, requireAdmin } = require('../../../middleware/auth');
const pipelineController = require('../controllers/planning/pipelineController');

// Multer storage for Excel workbook upload (max 10MB, .xlsx only)
const upload = multer({
  dest: os.tmpdir(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext !== '.xlsx') {
      return cb(new Error('Only .xlsx files are allowed'));
    }
    cb(null, true);
  },
});

// ============================================================================
// PHASE 2 ROUTES (Demand, Copy-Forward, XLSX Import, Jobs)
// ============================================================================

router.post(
  '/cycles/:id/demand/preflight',
  validateToken,
  requireAdmin,
  pipelineController.preflight
);

// RETIRED in Phase 1: Replaced by POST /api/planning/cycles/:id/generate
router.post(
  ['/cycles/:id/demand/run', '/cycles/:id/demand', '/cycles/:id/copy-forward/run'],
  validateToken,
  requireAdmin,
  (req, res) => {
    return res.status(410).json({
      error: {
        code: 'ROUTE_RETIRED',
        message: 'Individual stage generation endpoints have been retired. Use POST /api/planning/cycles/:id/generate.',
      },
    });
  }
);

router.post(
  '/import/xlsx',
  validateToken,
  requireAdmin,
  upload.single('file'),
  pipelineController.enqueueXlsxImport
);

router.get(
  '/jobs/:jobId',
  validateToken,
  pipelineController.getJob
);

// ===== P3 ROUTES BELOW (Member A, Phase 3) =====

// RETIRED in Phase 1: Replaced by POST /api/planning/cycles/:id/generate
router.post(
  '/cycles/:id/sections/generate',
  validateToken,
  requireAdmin,
  (req, res) => {
    return res.status(410).json({
      error: {
        code: 'ROUTE_RETIRED',
        message: 'Section generation via queue has been retired. Use POST /api/planning/cycles/:id/generate.',
      },
    });
  }
);

router.post(
  '/cycles/:id/sections/preview',
  validateToken,
  requireAdmin,
  pipelineController.previewSections
);

router.post(
  '/cycles/:id/validate',
  validateToken,
  requireAdmin,
  pipelineController.validateCycle
);

router.get(
  '/engine/health',
  validateToken,
  requireAdmin,
  pipelineController.getEngineHealth
);

module.exports = router;
