// server/controllers/photoPortalController.js
//
// Public-facing controller for the Photo Upload Portal.
// These endpoints do NOT require admin authentication — the Rust service
// handles its own portal JWT validation internally.
//
// Architecture:
//   ┌──────────┐  HTTP   ┌──────────────────┐  HTTP/internal   ┌──────────────────┐
//   │  Student  │ ──────► │  Node.js (Express)│ ────────────────► │  Rust :8086      │
//   └──────────┘          └──────────────────┘                    └──────────────────┘

const rustProxy = require('../../../service/rustPhotoProxy');
const FormData = require('form-data');

function forwardRustError(err, res) {
  const status = err.status || 502;
  const message = err.message || 'Photo service error';
  const code = err.code || err.rustError?.code || null;
  console.error('[PhotoPortal → Rust] Error:', message);
  return res.status(status).json({ message, code, rustError: err.rustError || null });
}

const photoPortalController = {
  /**
   * POST /api/photo-portal/validate
   * Body: { studentId: number }
   * Public — no admin auth required.
   */
  async validate(req, res) {
    try {
      const { studentId } = req.body;
      if (!studentId) {
        return res.status(400).json({ message: 'studentId is required' });
      }
      const clientIp = req.ip || req.connection?.remoteAddress || 'unknown';
      const data = await rustProxy.validateStudent(studentId, clientIp);
      res.json(data);
    } catch (err) {
      forwardRustError(err, res);
    }
  },

  /**
   * POST /api/photo-portal/upload
   * Multipart form: photo (file), dob (text), bloodGroup (text)
   * Authorization: Bearer <portal_token>
   * Public — portal JWT validated by Rust internally.
   */
  async upload(req, res) {
    try {
      const portalToken = (req.headers.authorization || '').replace('Bearer ', '');
      if (!portalToken) {
        return res.status(401).json({ message: 'Portal token is required' });
      }

      if (!req.file) {
        return res.status(400).json({ message: 'Photo file is required' });
      }

      const clientIp = req.ip || req.connection?.remoteAddress || 'unknown';

      // Build FormData to forward to Rust
      const formData = new FormData();
      formData.append('photo', req.file.buffer, {
        filename: req.file.originalname,
        contentType: req.file.mimetype,
      });

      if (req.body.dob) {
        formData.append('dob', req.body.dob);
      }
      if (req.body.bloodGroup) {
        formData.append('bloodGroup', req.body.bloodGroup);
      }

      const data = await rustProxy.uploadPhoto(formData, portalToken, clientIp);
      res.json(data);
    } catch (err) {
      forwardRustError(err, res);
    }
  },

  /**
   * POST /api/photo-portal/logout
   * Authorization: Bearer <portal_token>
   * Public — revokes token in Redis.
   */
  async logout(req, res) {
    try {
      const portalToken = (req.headers.authorization || '').replace('Bearer ', '');
      if (!portalToken) {
        return res.status(401).json({ message: 'Portal token is required' });
      }
      const clientIp = req.ip || req.connection?.remoteAddress || 'unknown';
      const data = await rustProxy.logoutStudent(portalToken, clientIp);
      res.json(data);
    } catch (err) {
      forwardRustError(err, res);
    }
  },

  /**
   * GET /api/photo-portal/photo
   * Authorization: Bearer <portal_token>
   * Public — securely retrieves student's existing photo from the backend filesystem.
   */
  async getExistingPhoto(req, res) {
    try {
      const portalToken = (req.headers.authorization || '').replace('Bearer ', '');
      if (!portalToken) {
        return res.status(401).json({ message: 'Portal token is required' });
      }
      const clientIp = req.ip || req.connection?.remoteAddress || 'unknown';
      const rustRes = await rustProxy.downloadPhoto(portalToken, clientIp);
      
      const contentType = rustRes.headers['content-type'] || 'image/jpeg';
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'private, max-age=600');
      res.send(Buffer.from(rustRes.data));
    } catch (err) {
      forwardRustError(err, res);
    }
  },

  /** GET /api/photo-portal/health */
  async health(req, res) {
    const health = await rustProxy.healthCheck();
    res.json({ node: 'ok', rust: health });
  },
};

module.exports = photoPortalController;
