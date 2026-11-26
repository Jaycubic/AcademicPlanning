// server/controllers/FacultyProfileController.js
const fs = require('fs');
const path = require('path');
const { CONTROLLERS_DIR } = require('../runtime/paths'); // was __dirname (server/controllers)
const multer = require('multer');
const Faculty = require('../models/Faculty');
const School = require('../models/School');
const Department = require('../models/Department');
const Area = require('../models/Area');
const User = require('../models/User');
const { Op } = require('sequelize');

// ─── Upload folder paths ────────────────────────────────────────────────────
const BASE_UPLOAD_DIR   = path.join(CONTROLLERS_DIR, '..', 'uploads');
const ATTACHMENTS_DIR   = path.join(BASE_UPLOAD_DIR, 'VisitingFacultyAttachments');
const PHOTO_DIR         = path.join(BASE_UPLOAD_DIR, 'VisitingFacultyPhoto');
const CHEQUES_DIR       = path.join(BASE_UPLOAD_DIR, 'VisitingFacultyCheques');
const RCTC_DIR          = path.join(BASE_UPLOAD_DIR, 'VisitingFacultyRCTC');
const DRIVING_LIC_DIR   = path.join(BASE_UPLOAD_DIR, 'VisitingFacultyDrivingLicense');

// Ensure all upload directories exist on startup
[BASE_UPLOAD_DIR, ATTACHMENTS_DIR, PHOTO_DIR, CHEQUES_DIR, RCTC_DIR, DRIVING_LIC_DIR].forEach((dir) => {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
});

// ─── Helper: enrich one faculty row ─────────────────────────────────────────
// Batched lookups (service/faculty/facultyEnricher): one query per table for a whole page.
const { defaultFacultyEnricher } = require('../service/faculty/facultyEnricher');
async function enrichFacultyRow(row) {
  return defaultFacultyEnricher().enrichOne(row);
}

// ─── Multer factory ──────────────────────────────────────────────────────────
/**
 * @param {string} destDir  - absolute path to upload folder
 * @param {string} prefix   - field prefix for filename (e.g. 'pan_card')
 * @param {string[]} mimeWhitelist
 */
function makeUploader(destDir, prefix, mimeWhitelist) {
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, destDir),
    filename: (req, file, cb) => {
      // employee_id_<prefix>_<originalname>
      const empId  = req.params.employee_id || req.body.employee_id || 'unknown';
      const ext    = path.extname(file.originalname).toLowerCase();
      const base   = path.basename(file.originalname, ext)
        .replace(/\s+/g, '_')
        .replace(/[^a-zA-Z0-9_\-]/g, '');
      const fname  = `${empId}_${prefix}_${base}${ext}`;
      cb(null, fname);
    },
  });

  const fileFilter = (_req, file, cb) => {
    if (mimeWhitelist.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Invalid file type. Allowed: ${mimeWhitelist.join(', ')}`), false);
    }
  };

  return multer({ storage, fileFilter, limits: { fileSize: 10 * 1024 * 1024 } });
}

const DOC_MIME   = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png'];
const IMAGE_MIME = ['image/jpeg', 'image/jpg', 'image/png'];

// Pre-built multer instances
const panUploader        = makeUploader(ATTACHMENTS_DIR, 'pan_card',         DOC_MIME);
const aadharUploader     = makeUploader(ATTACHMENTS_DIR, 'aadhar_card',      DOC_MIME);
const photoUploader      = makeUploader(PHOTO_DIR,       'photo',            IMAGE_MIME);
const chequeUploader     = makeUploader(CHEQUES_DIR,     'cheque',           DOC_MIME);
const rctcUploader       = makeUploader(RCTC_DIR,        'rctc',             DOC_MIME);
const drivingLicUploader = makeUploader(DRIVING_LIC_DIR, 'driving_license',  DOC_MIME);

// Export multer middleware so routes can use them
const multerPan        = panUploader.single('pan_card_attachment');
const multerAadhar     = aadharUploader.single('aadhar_card_attachment');
const multerPhoto      = photoUploader.single('self_photo');
const multerCheque     = chequeUploader.single('cancel_cheque_copy');
const multerRctc       = rctcUploader.single('rctc_attachment');
const multerDrivingLic = drivingLicUploader.single('driving_license_attachment');

// ─── Controller ──────────────────────────────────────────────────────────────
const FacultyProfileController = {
  // Expose multer middleware for routes
  multerPan,
  multerAadhar,
  multerPhoto,
  multerCheque,
  multerRctc,
  multerDrivingLic,

  // ── Middleware: Identify Faculty for /my/ routes ──────────────────────────
  async identifyFaculty(req, res, next) {
    try {
      const user = await User.findByPk(req.user.userId);
      if (!user || !user.email) return res.status(404).json({ message: 'User or email not found' });
      const faculty = await Faculty.findOne({ where: { email: user.email } });
      if (!faculty) return res.status(404).json({ message: 'Faculty record not found' });
      req.faculty = faculty;
      req.params.employee_id = faculty.employee_id; // For multer's filename function
      next();
    } catch (err) {
      console.error('FacultyProfileController.identifyFaculty error:', err);
      res.status(500).json({ message: 'Server error during faculty identification' });
    }
  },

  // ── GET /api/faculty-profile/:employee_id ──────────────────────────────────
  async getProfile(req, res) {
    try {
      const { employee_id } = req.params;
      const faculty = await Faculty.findOne({ where: { employee_id } });
      if (!faculty) {
        return res.status(404).json({ message: 'Faculty not found' });
      }
      const enriched = await enrichFacultyRow(faculty);
      return res.json(enriched);
    } catch (err) {
      console.error('FacultyProfileController.getProfile error:', err);
      return res.status(500).json({ message: 'Server error', error: err.message });
    }
  },

  // ── GET /api/faculty-profile  (admin list) ─────────────────────────────────
  async getAllProfiles(req, res) {
    try {
      const page   = parseInt(req.query.page)  || 1;
      const limit  = parseInt(req.query.limit) || 50;
      const offset = (page - 1) * limit;
      const search = req.query.search || '';

      const where = {};
      if (search) {
        where[Op.or] = [
          { employee_id: { [Op.iLike]: `%${search}%` } },
          { name:        { [Op.iLike]: `%${search}%` } },
          { email:       { [Op.iLike]: `%${search}%` } },
        ];
      }
      // Always filter only visiting faculty ('V')
      where.regular_visiting = 'V';

      const { count, rows } = await Faculty.findAndCountAll({
        where,
        limit,
        offset,
        order: [['name', 'ASC']],
      });

      const enriched = await defaultFacultyEnricher().enrichMany(rows);
      return res.json({
        data:  enriched,
        total: count,
        page,
        pages: Math.ceil(count / limit),
      });
    } catch (err) {
      console.error('FacultyProfileController.getAllProfiles error:', err);
      return res.status(500).json({ message: 'Server error', error: err.message });
    }
  },

  // ── PUT /api/faculty-profile/:employee_id  (update text fields) ────────────
  async updateProfile(req, res) {
    try {
      const { employee_id } = req.params;
      const allowed = [
        'name', 'designation', 'school_id', 'department_id', 'area_id',
        'reporting_manager', 'email', 'mobile', 'regular_visiting',
        'pan_card_number', 'aadhar_card_number',
        'gst_number', 'company_name', 'address', 'workload',
        'driving_license_number', 'profile_draft_status',
        'account_holder_name', 'bank_name', 'account_type', 'account_number',
        'ifsc_code', 'branch_name_address', 'gst_applicable', 'name_as_per_gst', 'own_vehicle',
      ];

      const faculty = await Faculty.findOne({ where: { employee_id } });
      if (!faculty) {
        return res.status(404).json({ message: 'Faculty not found' });
      }

      const updateData = {};
      allowed.forEach((field) => {
        if (req.body[field] !== undefined) updateData[field] = req.body[field];
      });

      await faculty.update(updateData);
      const updated  = await Faculty.findOne({ where: { employee_id } });
      const enriched = await enrichFacultyRow(updated);
      return res.json({ message: 'Profile updated successfully', faculty: enriched });
    } catch (err) {
      console.error('FacultyProfileController.updateProfile error:', err);
      return res.status(500).json({ message: 'Server error', error: err.message });
    }
  },

  // ── POST /api/faculty-profile/:employee_id/pan  ────────────────────────────
  async uploadPanCard(req, res) {
    try {
      if (!req.file) {
        return res.status(400).json({ message: 'No file uploaded' });
      }
      const { employee_id } = req.params;
      const faculty = await Faculty.findOne({ where: { employee_id } });
      if (!faculty) {
        fs.unlink(req.file.path, () => {});
        return res.status(404).json({ message: 'Faculty not found' });
      }

      if (faculty.pan_card_attachment && faculty.pan_card_attachment !== req.file.filename) {
        const oldPath = path.join(ATTACHMENTS_DIR, faculty.pan_card_attachment);
        if (fs.existsSync(oldPath)) fs.unlink(oldPath, () => {});
      }

      await faculty.update({ pan_card_attachment: req.file.filename });
      if (req.body.pan_card_number) {
        await faculty.update({ pan_card_number: req.body.pan_card_number });
      }

      return res.json({
        message: 'PAN card uploaded successfully',
        filename: req.file.filename,
        pan_card_attachment: req.file.filename,
      });
    } catch (err) {
      console.error('FacultyProfileController.uploadPanCard error:', err);
      return res.status(500).json({ message: 'Server error', error: err.message });
    }
  },

  // ── POST /api/faculty-profile/:employee_id/aadhar ─────────────────────────
  async uploadAadharCard(req, res) {
    try {
      if (!req.file) {
        return res.status(400).json({ message: 'No file uploaded' });
      }
      const { employee_id } = req.params;
      const faculty = await Faculty.findOne({ where: { employee_id } });
      if (!faculty) {
        fs.unlink(req.file.path, () => {});
        return res.status(404).json({ message: 'Faculty not found' });
      }

      if (faculty.aadhar_card_attachment && faculty.aadhar_card_attachment !== req.file.filename) {
        const oldPath = path.join(ATTACHMENTS_DIR, faculty.aadhar_card_attachment);
        if (fs.existsSync(oldPath)) fs.unlink(oldPath, () => {});
      }

      await faculty.update({ aadhar_card_attachment: req.file.filename });
      if (req.body.aadhar_card_number) {
        await faculty.update({ aadhar_card_number: req.body.aadhar_card_number });
      }

      return res.json({
        message: 'Aadhar card uploaded successfully',
        filename: req.file.filename,
        aadhar_card_attachment: req.file.filename,
      });
    } catch (err) {
      console.error('FacultyProfileController.uploadAadharCard error:', err);
      return res.status(500).json({ message: 'Server error', error: err.message });
    }
  },

  // ── POST /api/faculty-profile/:employee_id/photo ───────────────────────────
  async uploadSelfPhoto(req, res) {
    try {
      if (!req.file) {
        return res.status(400).json({ message: 'No file uploaded' });
      }
      const { employee_id } = req.params;
      const faculty = await Faculty.findOne({ where: { employee_id } });
      if (!faculty) {
        fs.unlink(req.file.path, () => {});
        return res.status(404).json({ message: 'Faculty not found' });
      }

      if (faculty.self_photo && faculty.self_photo !== req.file.filename) {
        const oldPath = path.join(PHOTO_DIR, faculty.self_photo);
        if (fs.existsSync(oldPath)) fs.unlink(oldPath, () => {});
      }

      await faculty.update({ self_photo: req.file.filename });

      return res.json({
        message: 'Photo uploaded successfully',
        filename: req.file.filename,
        self_photo: req.file.filename,
      });
    } catch (err) {
      console.error('FacultyProfileController.uploadSelfPhoto error:', err);
      return res.status(500).json({ message: 'Server error', error: err.message });
    }
  },

  // ── POST /api/faculty-profile/:employee_id/cheque ─────────────────────────
  async uploadCancelCheque(req, res) {
    try {
      if (!req.file) {
        return res.status(400).json({ message: 'No file uploaded' });
      }
      const { employee_id } = req.params;
      const faculty = await Faculty.findOne({ where: { employee_id } });
      if (!faculty) {
        fs.unlink(req.file.path, () => {});
        return res.status(404).json({ message: 'Faculty not found' });
      }

      if (faculty.cancel_cheque_copy && faculty.cancel_cheque_copy !== req.file.filename) {
        const oldPath = path.join(CHEQUES_DIR, faculty.cancel_cheque_copy);
        if (fs.existsSync(oldPath)) fs.unlink(oldPath, () => {});
      }

      await faculty.update({ cancel_cheque_copy: req.file.filename });

      return res.json({
        message: 'Cancel cheque uploaded successfully',
        filename: req.file.filename,
        cancel_cheque_copy: req.file.filename,
      });
    } catch (err) {
      console.error('FacultyProfileController.uploadCancelCheque error:', err);
      return res.status(500).json({ message: 'Server error', error: err.message });
    }
  },

  // ── POST /api/faculty-profile/:employee_id/rctc ───────────────────────────
  async uploadRctc(req, res) {
    try {
      if (!req.file) {
        return res.status(400).json({ message: 'No file uploaded' });
      }
      const { employee_id } = req.params;
      const faculty = await Faculty.findOne({ where: { employee_id } });
      if (!faculty) {
        fs.unlink(req.file.path, () => {});
        return res.status(404).json({ message: 'Faculty not found' });
      }

      if (faculty.rctc_attachment && faculty.rctc_attachment !== req.file.filename) {
        const oldPath = path.join(RCTC_DIR, faculty.rctc_attachment);
        if (fs.existsSync(oldPath)) fs.unlink(oldPath, () => {});
      }

      await faculty.update({ rctc_attachment: req.file.filename });

      return res.json({
        message: 'RCTC uploaded successfully',
        filename: req.file.filename,
        rctc_attachment: req.file.filename,
      });
    } catch (err) {
      console.error('FacultyProfileController.uploadRctc error:', err);
      return res.status(500).json({ message: 'Server error', error: err.message });
    }
  },

  // ── POST /api/faculty-profile/:employee_id/driving-license ────────────────
  async uploadDrivingLicense(req, res) {
    try {
      if (!req.file) {
        return res.status(400).json({ message: 'No file uploaded' });
      }
      const { employee_id } = req.params;
      const faculty = await Faculty.findOne({ where: { employee_id } });
      if (!faculty) {
        fs.unlink(req.file.path, () => {});
        return res.status(404).json({ message: 'Faculty not found' });
      }

      if (faculty.driving_license_attachment && faculty.driving_license_attachment !== req.file.filename) {
        const oldPath = path.join(DRIVING_LIC_DIR, faculty.driving_license_attachment);
        if (fs.existsSync(oldPath)) fs.unlink(oldPath, () => {});
      }

      await faculty.update({ driving_license_attachment: req.file.filename });
      if (req.body.driving_license_number) {
        await faculty.update({ driving_license_number: req.body.driving_license_number });
      }

      return res.json({
        message: 'Driving license uploaded successfully',
        filename: req.file.filename,
        driving_license_attachment: req.file.filename,
      });
    } catch (err) {
      console.error('FacultyProfileController.uploadDrivingLicense error:', err);
      return res.status(500).json({ message: 'Server error', error: err.message });
    }
  },

  // ── GET /api/faculty-profile/:employee_id/attachment/:type ────────────────
  // Serve a file (pan / aadhar / cheque / photo / rctc / driving-license) for download / preview
  async serveAttachment(req, res) {
    try {
      const { employee_id, type } = req.params;
      const faculty = await Faculty.findOne({ where: { employee_id } });
      if (!faculty) return res.status(404).json({ message: 'Faculty not found' });

      let dir, filename;
      switch (type) {
        case 'pan':
          dir      = ATTACHMENTS_DIR;
          filename = faculty.pan_card_attachment;
          break;
        case 'aadhar':
          dir      = ATTACHMENTS_DIR;
          filename = faculty.aadhar_card_attachment;
          break;
        case 'photo':
          dir      = PHOTO_DIR;
          filename = faculty.self_photo;
          break;
        case 'cheque':
          dir      = CHEQUES_DIR;
          filename = faculty.cancel_cheque_copy;
          break;
        case 'rctc':
          dir      = RCTC_DIR;
          filename = faculty.rctc_attachment;
          break;
        case 'driving-license':
          dir      = DRIVING_LIC_DIR;
          filename = faculty.driving_license_attachment;
          break;
        default:
          return res.status(400).json({ message: 'Unknown attachment type' });
      }

      if (!filename) {
        return res.status(404).json({ message: 'No file on record for this type' });
      }

      const filePath = path.join(dir, filename);
      if (!fs.existsSync(filePath)) {
        return res.status(404).json({ message: 'File not found on disk' });
      }

      return res.sendFile(filePath);
    } catch (err) {
      console.error('FacultyProfileController.serveAttachment error:', err);
      return res.status(500).json({ message: 'Server error', error: err.message });
    }
  },

  // ── GET /api/faculty-profile/my/profile ────────────────────────────────────
  async getOwnProfile(req, res) {
    try {
      const { userId } = req.user;
      const user = await User.findByPk(userId);
      if (!user) return res.status(404).json({ message: 'User not found' });
      if (!user.email) return res.status(400).json({ message: 'User has no email record' });

      const faculty = await Faculty.findOne({ where: { email: user.email } });
      if (!faculty) {
        return res.status(404).json({ message: 'Faculty record not found for your email' });
      }

      const enriched = await enrichFacultyRow(faculty);
      return res.json(enriched);
    } catch (err) {
      console.error('FacultyProfileController.getOwnProfile error:', err);
      return res.status(500).json({ message: 'Server error', error: err.message });
    }
  },

  // ── PUT /api/faculty-profile/my/profile ────────────────────────────────────
  async updateOwnProfile(req, res) {
    try {
      const { userId } = req.user;
      const user = await User.findByPk(userId);
      if (!user || !user.email) return res.status(404).json({ message: 'User or email not found' });

      const faculty = await Faculty.findOne({ where: { email: user.email } });
      if (!faculty) return res.status(404).json({ message: 'Faculty record not found' });

      const allowed = [
        'name', 'designation', 'mobile',
        'pan_card_number', 'aadhar_card_number',
        'gst_number', 'company_name', 'address', 'workload',
        'driving_license_number', 'profile_draft_status',
        'account_holder_name', 'bank_name', 'account_type', 'account_number',
        'ifsc_code', 'branch_name_address', 'gst_applicable', 'name_as_per_gst', 'own_vehicle',
      ];

      const updateData = {};
      allowed.forEach((field) => {
        if (req.body[field] !== undefined) updateData[field] = req.body[field];
      });

      await faculty.update(updateData);
      const enriched = await enrichFacultyRow(faculty);
      return res.json({ message: 'Profile updated successfully', faculty: enriched });
    } catch (err) {
      console.error('FacultyProfileController.updateOwnProfile error:', err);
      return res.status(500).json({ message: 'Server error', error: err.message });
    }
  },

  // ── POST /api/faculty-profile/my/upload/:type  ─────────────────────────────
  async uploadOwnAttachment(req, res) {
    try {
      const { type } = req.params;
      const { userId } = req.user;
      const user = await User.findByPk(userId);
      if (!user || !user.email) {
        if (req.file) fs.unlink(req.file.path, () => {});
        return res.status(404).json({ message: 'User or email not found' });
      }

      const faculty = await Faculty.findOne({ where: { email: user.email } });
      if (!faculty) {
        if (req.file) fs.unlink(req.file.path, () => {});
        return res.status(404).json({ message: 'Faculty record not found' });
      }

      if (!req.file) return res.status(400).json({ message: 'No file uploaded' });

      let fieldName, dir, oldFile;
      let extraUpdate = {};

      switch (type) {
        case 'pan':
          fieldName = 'pan_card_attachment';
          dir = ATTACHMENTS_DIR;
          oldFile = faculty.pan_card_attachment;
          if (req.body.pan_card_number) extraUpdate.pan_card_number = req.body.pan_card_number;
          break;
        case 'aadhar':
          fieldName = 'aadhar_card_attachment';
          dir = ATTACHMENTS_DIR;
          oldFile = faculty.aadhar_card_attachment;
          if (req.body.aadhar_card_number) extraUpdate.aadhar_card_number = req.body.aadhar_card_number;
          break;
        case 'photo':
          fieldName = 'self_photo';
          dir = PHOTO_DIR;
          oldFile = faculty.self_photo;
          break;
        case 'cheque':
          fieldName = 'cancel_cheque_copy';
          dir = CHEQUES_DIR;
          oldFile = faculty.cancel_cheque_copy;
          break;
        case 'rctc':
          fieldName = 'rctc_attachment';
          dir = RCTC_DIR;
          oldFile = faculty.rctc_attachment;
          break;
        case 'driving-license':
          fieldName = 'driving_license_attachment';
          dir = DRIVING_LIC_DIR;
          oldFile = faculty.driving_license_attachment;
          if (req.body.driving_license_number) extraUpdate.driving_license_number = req.body.driving_license_number;
          break;
        default:
          fs.unlink(req.file.path, () => {});
          return res.status(400).json({ message: 'Invalid attachment type' });
      }

      if (oldFile && oldFile !== req.file.filename) {
        const oldPath = path.join(dir, oldFile);
        if (fs.existsSync(oldPath)) fs.unlink(oldPath, () => {});
      }

      await faculty.update({ [fieldName]: req.file.filename, ...extraUpdate });

      return res.json({
        message: `${type.toUpperCase()} uploaded successfully`,
        filename: req.file.filename,
        [fieldName]: req.file.filename,
      });
    } catch (err) {
      console.error('FacultyProfileController.uploadOwnAttachment error:', err);
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(500).json({ message: 'Server error', error: err.message });
    }
  },

  // ── GET /api/faculty-profile/my/attachment/:type ───────────────────────────
  async serveOwnAttachment(req, res) {
    try {
      const { type } = req.params;
      const { userId } = req.user;
      const user = await User.findByPk(userId);
      if (!user || !user.email) return res.status(404).json({ message: 'User or email not found' });

      const faculty = await Faculty.findOne({ where: { email: user.email } });
      if (!faculty) return res.status(404).json({ message: 'Faculty record not found' });

      req.params.employee_id = faculty.employee_id;
      return FacultyProfileController.serveAttachment(req, res);
    } catch (err) {
      console.error('FacultyProfileController.serveOwnAttachment error:', err);
      return res.status(500).json({ message: 'Server error', error: err.message });
    }
  },
};

module.exports = FacultyProfileController;
