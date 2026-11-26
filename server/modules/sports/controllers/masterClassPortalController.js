// server/controllers/masterClassPortalController.js
//
// Public-facing controller for the Sports MasterClass Registration Portal.
// These endpoints do NOT require admin authentication.
//
// Architecture:
//   ┌──────────┐  HTTP   ┌──────────────────┐  HTTP/internal   ┌─────────────────────────┐
//   │  Student │ ──────► │  Node.js (Express)│ ────────────────► │  Rust :8087             │
//   └──────────┘          └──────────────────┘                    └─────────────────────────┘

const rustProxy = require('../../../service/rustMasterClassProxy');
const FormData = require('form-data');

function forwardRustError(err, res) {
  const status = err.status || 502;
  const message = err.message || 'MasterClass service error';
  const code = err.code || err.rustError?.code || null;
  console.error('[MasterClassPortal → Rust] Error:', message);
  return res.status(status).json({
    message,
    code,
    ...(err.rustError && typeof err.rustError === 'object' ? err.rustError : {}),
  });
}

const masterClassPortalController = {
  /**
   * POST /api/masterclass-portal/upload-screenshot
   * Form-data: { screenshot: file }
   * Public — synchronous image quality gate check.
   */
  async uploadScreenshot(req, res) {
    try {
      if (!req.file) {
        return res.status(400).json({
          quality_passed: false,
          reasons: ['No screenshot file provided in upload'],
        });
      }

      const clientIp = req.ip || req.connection?.remoteAddress || 'unknown';
      const formData = new FormData();
      formData.append('screenshot', req.file.buffer, {
        filename: req.file.originalname,
        contentType: req.file.mimetype,
      });

      const data = await rustProxy.uploadScreenshot(formData, clientIp);
      res.status(200).json(data);
    } catch (err) {
      forwardRustError(err, res);
    }
  },

  /**
   * GET /api/masterclass-portal/status
   * Public — returns whether registration window is open, fees, and dates.
   */
  async getStatus(req, res) {
    try {
      const data = await rustProxy.getStatus();
      res.json(data);
    } catch (err) {
      forwardRustError(err, res);
    }
  },

  /**
   * POST /api/masterclass-portal/lookup
   * Body: { stu_num: string }
   * Public — returns student details, eligible sports courses, and active events.
   */
  async lookup(req, res) {
    try {
      const stuNum = req.body.stu_num || req.body.stuNum;
      if (!stuNum) {
        return res.status(400).json({ message: 'Student ID (stu_num) is required' });
      }
      const clientIp = req.ip || req.connection?.remoteAddress || 'unknown';
      const data = await rustProxy.lookupStudent(stuNum, clientIp);
      res.json(data);
    } catch (err) {
      forwardRustError(err, res);
    }
  },

  /**
   * GET /api/masterclass-portal/active-qr
   * Public — returns a randomly chosen active QR code from the pool of up to 3.
   */
  async getActiveQr(req, res) {
    try {
      const data = await rustProxy.getActiveQr();
      res.json(data);
    } catch (err) {
      forwardRustError(err, res);
    }
  },

  /**
   * POST /api/masterclass-portal/register
   * Body: { stu_num, event_uid, boosted_sport_course, screenshot_ref, qr_code_id }
   * Phase 3: screenshot_ref replaces transaction_id — OCR worker extracts UTR async.
   * Public — called once per selected event.
   */
  async register(req, res) {
    try {
      const { stu_num, stuNum, event_uid, eventUid, boosted_sport_course, boostedSportCourse, screenshot_ref, screenshotRef, qr_code_id, qrCodeId } = req.body;
      const normalizedPayload = {
        stu_num: (stu_num || stuNum || '').trim(),
        event_uid: (event_uid || eventUid || '').trim(),
        boosted_sport_course: (boosted_sport_course || boostedSportCourse || '').trim(),
        screenshot_ref: (screenshot_ref || screenshotRef || '').trim(),
        qr_code_id: Number(qr_code_id || qrCodeId),
      };

      if (!normalizedPayload.stu_num) {
        return res.status(400).json({ message: 'Student ID (stu_num) is required' });
      }
      if (!normalizedPayload.event_uid) {
        return res.status(400).json({ message: 'Event UID (event_uid) is required' });
      }
      if (!normalizedPayload.boosted_sport_course) {
        return res.status(400).json({ message: 'Boosted sport course is required' });
      }
      if (!normalizedPayload.screenshot_ref) {
        return res.status(400).json({ message: 'Payment screenshot is required. Please upload your UPI screenshot first.' });
      }

      const clientIp = req.ip || req.connection?.remoteAddress || 'unknown';
      const data = await rustProxy.registerStudent(normalizedPayload, clientIp);
      res.status(201).json(data);
    } catch (err) {
      forwardRustError(err, res);
    }
  },

  /** GET /api/masterclass-portal/health */
  async health(req, res) {
    const health = await rustProxy.healthCheck();
    res.json({ node: 'ok', rust: health });
  },
};

module.exports = masterClassPortalController;
