// server/controllers/sportsMasterClassQrCodeController.js
const fs = require('fs');
const path = require('path');
const { CONTROLLERS_DIR } = require('../runtime/paths'); // was __dirname (server/controllers)
const SportsMasterClassQrCode = require('../models/SportsMasterClassQrCode');
const logger = require('../utils/logger');

const QR_UPLOAD_DIR = process.env.MASTERCLASS_QR_UPLOAD_DIR || path.join(CONTROLLERS_DIR, '../public/masterclass-qr');

// Ensure upload directory exists
try {
  if (!fs.existsSync(QR_UPLOAD_DIR)) {
    fs.mkdirSync(QR_UPLOAD_DIR, { recursive: true });
  }
} catch (e) {
  console.error('Failed to create QR upload directory:', e);
}

const sportsMasterClassQrCodeController = {
  /**
   * Serve QR image file directly (accessible publicly without auth for <img> tags)
   * GET /api/sports-masterclass-qr/image/:filename
   */
  getImage(req, res) {
    try {
      const filename = path.basename(req.params.filename || '');
      if (!filename || filename.includes('..')) {
        return res.status(400).json({ message: 'Invalid filename' });
      }
      const filePath = path.join(QR_UPLOAD_DIR, filename);
      if (!fs.existsSync(filePath)) {
        console.warn(`[QR Image] File not found at path: ${filePath}`);
        return res.status(404).json({ message: 'QR image file not found' });
      }
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.sendFile(filePath);
    } catch (err) {
      console.error('[QR Image] Error serving QR image:', err);
      return res.status(500).json({ message: 'Error serving QR image', error: err.message });
    }
  },

  /**
   * List all QR codes (max 3 exist in total).
   */
  async getAllQrCodes(req, res) {
    try {
      const qrCodes = await SportsMasterClassQrCode.findAll({
        order: [['created_at', 'ASC']],
      });

      const normalized = qrCodes.map(qr => {
        const plain = qr.get ? qr.get({ plain: true }) : qr;
        const filename = path.basename(plain.image_path || '');
        const image_path = filename ? `/api/sports-masterclass-qr/image/${filename}` : plain.image_path;
        return { ...plain, image_path };
      });

      res.json({
        success: true,
        data: normalized,
        total: normalized.length,
      });
    } catch (error) {
      logger.error({ err: error.message }, 'Error in getAllQrCodes');
      res.status(500).json({ message: 'Error fetching QR codes', error: error.message });
    }
  },

  /**
   * Upload and register a new QR code.
   * Enforces a hard cap of 3 QR codes in the API before DB trigger fires.
   */
  async uploadQrCode(req, res) {
    try {
      const { label, account_holder_name, upi_vpa } = req.body;
      const user = req.user || {};
      const uploaded_by_user_id = user.userId || user.id || 0;
      const uploaded_by_username = user.username || user.employeeName || 'admin';

      console.log('[QR Upload] Processing upload. Body:', { label, account_holder_name, upi_vpa }, 'File:', req.file ? req.file.originalname : 'none');

      // 1. Check max 3 cap BEFORE attempting insert (requirement §5.3)
      const currentCount = await SportsMasterClassQrCode.count();
      if (currentCount >= 3) {
        return res.status(400).json({
          message: 'Maximum of 3 MasterClass QR codes already exist. Delete one before adding another.',
        });
      }

      // 2. Validate required fields
      if (!label || !account_holder_name || !upi_vpa) {
        return res.status(400).json({
          message: 'Missing required fields: label, account_holder_name, upi_vpa',
        });
      }

      if (!req.file || !req.file.buffer) {
        console.error('[QR Upload] Missing QR image file buffer in request');
        return res.status(400).json({
          message: 'Missing QR image file',
        });
      }

      // 3. Ensure upload directory exists
      if (!fs.existsSync(QR_UPLOAD_DIR)) {
        console.log(`[QR Upload] Creating upload directory: ${QR_UPLOAD_DIR}`);
        fs.mkdirSync(QR_UPLOAD_DIR, { recursive: true });
      }

      // 4. Save image buffer to disk
      const ext = path.extname(req.file.originalname || '') || '.png';
      const safeName = `qr_${Date.now()}_${Math.random().toString(36).substring(2, 8)}${ext}`;
      const destPath = path.join(QR_UPLOAD_DIR, safeName);

      console.log(`[QR Upload] Writing file to: ${destPath}`);
      fs.writeFileSync(destPath, req.file.buffer);
      console.log(`[QR Upload] Successfully stored file (${req.file.buffer.length} bytes) at ${destPath}`);

      const publicPath = `/api/sports-masterclass-qr/image/${safeName}`;

      // 5. Create database record
      const qrCode = await SportsMasterClassQrCode.create({
        label: label.trim(),
        account_holder_name: account_holder_name.trim(),
        upi_vpa: upi_vpa.trim(),
        image_path: publicPath,
        is_active: true,
        uploaded_by_user_id,
        uploaded_by_username,
      });

      logger.info(
        { qrId: qrCode.id, account_holder_name: qrCode.account_holder_name, destPath },
        'MasterClass QR code uploaded and created'
      );

      res.status(201).json({
        success: true,
        data: qrCode,
      });
    } catch (error) {
      console.error('[QR Upload] Error in uploadQrCode:', error);
      logger.error({ err: error.message }, 'Error in uploadQrCode');

      if (error.message && error.message.includes('Maximum of 3 MasterClass QR codes')) {
        return res.status(400).json({
          message: 'Maximum of 3 MasterClass QR codes already exist. Delete one before adding another.',
        });
      }

      res.status(500).json({ message: 'Error uploading QR code', error: error.message });
    }
  },

  /**
   * Activate or deactivate a QR code.
   * Does NOT deactivate the others — up to 3 can be active simultaneously for random rotation.
   */
  async toggleActive(req, res) {
    try {
      const { id } = req.params;

      const qrCode = await SportsMasterClassQrCode.findByPk(id);
      if (!qrCode) {
        return res.status(404).json({ message: 'QR code not found' });
      }

      const newStatus = typeof req.body.is_active === 'boolean'
        ? req.body.is_active
        : !qrCode.is_active;

      await qrCode.update({ is_active: newStatus });

      logger.info(
        { qrId: qrCode.id, is_active: qrCode.is_active },
        'MasterClass QR code active status toggled'
      );

      res.json({
        success: true,
        data: qrCode,
      });
    } catch (error) {
      logger.error({ err: error.message }, 'Error in toggleActive');
      res.status(500).json({ message: 'Error updating QR code status', error: error.message });
    }
  },

  /**
   * Delete a QR code (frees a slot for a new one).
   */
  async deleteQrCode(req, res) {
    try {
      const { id } = req.params;

      const qrCode = await SportsMasterClassQrCode.findByPk(id);
      if (!qrCode) {
        return res.status(404).json({ message: 'QR code not found' });
      }

      // Remove file from disk if present
      if (qrCode.image_path) {
        try {
          const filePath = path.join(QR_UPLOAD_DIR, path.basename(qrCode.image_path));
          if (fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
          }
        } catch (unlinkErr) {
          logger.warn({ err: unlinkErr.message }, 'Could not delete physical QR image file');
        }
      }

      await qrCode.destroy();

      logger.info({ qrId: id }, 'MasterClass QR code deleted');

      res.json({
        success: true,
        message: 'QR code deleted successfully',
      });
    } catch (error) {
      logger.error({ err: error.message }, 'Error in deleteQrCode');
      res.status(500).json({ message: 'Error deleting QR code', error: error.message });
    }
  },
};

module.exports = sportsMasterClassQrCodeController;
