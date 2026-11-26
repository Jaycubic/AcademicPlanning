/// server/controllers/sportsMasterClassRegistrationController.js
const { Op, fn, col, literal } = require('sequelize');
const SportsMasterClassRegistration = require('../models/SportsMasterClassRegistration');
const SportsMasterClassEvent = require('../models/SportsMasterClassEvent');
const SportsMasterClassAttendanceBoost = require('../models/SportsMasterClassAttendanceBoost');
const SportsMasterClassQrCode = require('../models/SportsMasterClassQrCode');
const SportsMasterClassPaymentProcessing = require('../models/SportsMasterClassPaymentProcessing');
const SportsMasterClassAttendanceOverride = require('../models/SportsMasterClassAttendanceOverride');
const { computeBoostForRegistration, generateMasterClassAttendanceBoost } = require('../service/generateMasterClassAttendanceBoost');
const { rebuildAttendanceForStudent } = require('../service/generateSportsAttendance');
const logger = require('../utils/logger');

function formatDateToDDMMYYYY(dateStr) {
  if (!dateStr) return null;
  const parts = String(dateStr).split('-');
  if (parts.length === 3) {
    if (parts[0].length === 4) {
      return `${parts[2]}-${parts[1]}-${parts[0]}`;
    }
    return dateStr;
  }
  return dateStr;
}

const sportsMasterClassRegistrationController = {
  /**
   * List/paginate registrations with filters.
   */
  async getAllRegistrations(req, res) {
    try {
      const {
        page = 1,
        limit = 50,
        event_uid,
        batch,
        sports_course,
        search = '',
        stu_num,
        needs_review,
      } = req.query;

      const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);
      const where = {};

      if (event_uid) {
        where.event_uid = event_uid;
      }

      if (batch) {
        where.batch = batch;
      }

      if (stu_num) {
        where.stu_num = stu_num.trim();
      }

      if (sports_course) {
        where.boosted_sport_course = sports_course;
      }

      if (search.trim()) {
        const query = `%${search.trim()}%`;
        where[Op.or] = [
          { stu_num: { [Op.iLike]: query } },
          { student_name: { [Op.iLike]: query } },
          { transaction_id: { [Op.iLike]: query } },
          { boosted_sport_course: { [Op.iLike]: query } },
          { event_uid: { [Op.iLike]: query } },
        ];
      }

      const isNeedsReview = needs_review === 'true' || needs_review === true;

      const { count, rows } = await SportsMasterClassRegistration.findAndCountAll({
        where,
        include: [
          {
            model: SportsMasterClassEvent,
            as: 'event',
            attributes: ['id', 'event_name', 'term', 'event_date', 'start_time', 'end_time', 'venue', 'status'],
          },
          {
            model: SportsMasterClassAttendanceBoost,
            as: 'boost',
            attributes: ['id', 'matched_punch_time', 'attended', 'boost_percentage', 'computed_at'],
          },
          {
            model: SportsMasterClassAttendanceOverride,
            as: 'manualOverride',
            attributes: [
              'id',
              'registration_id',
              'is_active',
              'override_reason',
              'remarks',
              'overridden_by_username',
              'reverted_by_username',
              'reverted_at',
              'created_at',
            ],
            required: false,
          },
          {
            model: SportsMasterClassQrCode,
            as: 'qrCode',
            attributes: ['id', 'label', 'account_holder_name', 'upi_vpa'],
          },
          {
            model: SportsMasterClassPaymentProcessing,
            as: 'paymentProcessing',
            attributes: [
              'id',
              'registration_id',
              'screenshot_path',
              'quality_passed',
              'ocr_status',
              'extracted_utr',
              'ocr_confidence',
              'ocr_matched_label',
              'ocr_attempts',
              'ocr_last_error',
              'drive_upload_status',
              'drive_attempts',
              'drive_last_error',
              'google_drive_file_id',
              'google_drive_file_url',
              'date_verification_status',
              'ocr_extracted_date',
              'date_difference_hours',
            ],
            required: isNeedsReview,
            ...(isNeedsReview
              ? {
                  where: {
                    [Op.or]: [
                      { ocr_status: { [Op.in]: ['FAILED', 'DUPLICATE_FLAGGED'] } },
                      { date_verification_status: { [Op.in]: ['STALE_DATE', 'FUTURE_DATE', 'UNDETECTED'] } },
                    ],
                  },
                }
              : {}),
          },
        ],
        distinct: true,
        order: [['submitted_at', 'DESC']],
        limit: parseInt(limit, 10),
        offset,
      });

      res.json({
        data: rows,
        total: count,
        page: parseInt(page, 10),
        pages: Math.ceil(count / parseInt(limit, 10)),
      });
    } catch (error) {
      logger.error({ err: error.message }, 'Error in getAllRegistrations');
      res.status(500).json({ message: 'Error fetching registrations', error: error.message });
    }
  },

  /**
   * Summary card metrics: per-event, per-batch counts and financial/boost totals.
   */
  async getRegistrationSummary(req, res) {
    try {
      // 1. Group by event_uid
      const perEventRows = await SportsMasterClassRegistration.findAll({
        attributes: [
          'event_uid',
          [fn('COUNT', col('id')), 'registration_count'],
          [fn('COUNT', literal("DISTINCT stu_num")), 'unique_students'],
          [fn('COALESCE', fn('SUM', col('fee_charged')), 0), 'total_fees'],
          [
            fn('COUNT', literal("CASE WHEN is_emergency_registration = true THEN 1 END")),
            'emergency_count',
          ],
        ],
        group: ['event_uid'],
        raw: true,
      });

      // Fetch event names for display
      const eventUids = perEventRows.map(r => r.event_uid);
      const events = await SportsMasterClassEvent.findAll({
        where: { event_uid: eventUids },
        attributes: ['event_uid', 'event_name', 'term', 'event_date', 'status'],
        raw: true,
      });
      const eventMap = events.reduce((acc, ev) => {
        acc[ev.event_uid] = ev;
        return acc;
      }, {});

      const perEvent = perEventRows.map(row => ({
        event_uid: row.event_uid,
        event_name: eventMap[row.event_uid]?.event_name || 'Unknown',
        term: eventMap[row.event_uid]?.term || null,
        event_date: eventMap[row.event_uid]?.event_date || null,
        status: eventMap[row.event_uid]?.status || 'UNKNOWN',
        registration_count: parseInt(row.registration_count, 10) || 0,
        unique_students: parseInt(row.unique_students, 10) || 0,
        emergency_count: parseInt(row.emergency_count, 10) || 0,
        total_fees: parseFloat(row.total_fees) || 0,
      }));

      // 2. Group by batch
      const perBatchRows = await SportsMasterClassRegistration.findAll({
        attributes: [
          [fn('COALESCE', col('batch'), 'Unassigned'), 'batch'],
          [fn('COUNT', col('id')), 'registration_count'],
        ],
        group: ['batch'],
        order: [[literal('registration_count'), 'DESC']],
        raw: true,
      });

      const perBatch = perBatchRows.map(row => ({
        batch: row.batch,
        registration_count: parseInt(row.registration_count, 10) || 0,
      }));

      // 3. Overall Totals
      const totalRegistrations = await SportsMasterClassRegistration.count();
      const totalUniqueStudentsRow = await SportsMasterClassRegistration.findOne({
        attributes: [[fn('COUNT', literal("DISTINCT stu_num")), 'unique_count']],
        raw: true,
      });
      const totalUniqueStudents = parseInt(totalUniqueStudentsRow?.unique_count, 10) || 0;

      const totalFeesRow = await SportsMasterClassRegistration.findOne({
        attributes: [[fn('COALESCE', fn('SUM', col('fee_charged')), 0), 'total_fees']],
        raw: true,
      });
      const totalFees = parseFloat(totalFeesRow?.total_fees) || 0;

      const totalEmergency = await SportsMasterClassRegistration.count({
        where: { is_emergency_registration: true },
      });

      const totalAttendedBoosts = await SportsMasterClassAttendanceBoost.count({
        where: { attended: true },
      });

      res.json({
        success: true,
        data: {
          perEvent,
          perBatch,
          totals: {
            total_registrations: totalRegistrations,
            total_unique_students: totalUniqueStudents,
            total_emergency_registrations: totalEmergency,
            total_fees_collected: totalFees,
            total_attended_boosts: totalAttendedBoosts,
          },
        },
      });
    } catch (error) {
      logger.error({ err: error.message }, 'Error in getRegistrationSummary');
      res.status(500).json({ message: 'Error fetching summary', error: error.message });
    }
  },

  /**
   * Create a registration (Used by admin / tests).
   * Catches unique constraint and format violations, converting them into friendly errors.
   */
  async createRegistration(req, res) {
    try {
      const {
        event_uid,
        stu_num,
        student_name,
        batch,
        sport_course_1,
        sport_course_2,
        sport_course_3,
        boosted_sport_course,
        pre_registration_attendance_pct,
        transaction_id,
        qr_code_id,
        qr_account_name,
        is_emergency_registration = false,
        fee_charged,
      } = req.body;

      if (!event_uid || !stu_num || !student_name || !boosted_sport_course || !transaction_id) {
        return res.status(400).json({
          message: 'Missing required fields: event_uid, stu_num, student_name, boosted_sport_course, transaction_id',
        });
      }

      const trimmedUtr = String(transaction_id).trim();
      if (!/^\d{12}$/.test(trimmedUtr)) {
        return res.status(400).json({
          message: 'UTR must be exactly 12 digits',
        });
      }

      // Check event exists
      const event = await SportsMasterClassEvent.findOne({ where: { event_uid } });
      if (!event) {
        return res.status(404).json({ message: 'Event not found' });
      }

      // Check duplicate UTR proactively or catch DB exception
      const existingUtr = await SportsMasterClassRegistration.findOne({
        where: { transaction_id: trimmedUtr },
      });
      if (existingUtr) {
        return res.status(409).json({
          message: 'This UTR has already been used for a registration. If you paid separately for each event, use the UTR from that specific payment.',
        });
      }

      // Check if student already registered for this event
      const existingReg = await SportsMasterClassRegistration.findOne({
        where: { stu_num: stu_num.trim(), event_uid },
      });
      if (existingReg) {
        return res.status(409).json({
          message: 'This student has already registered for this event.',
        });
      }

      // If qr_code_id provided, look up qr_account_name if not provided
      let accountName = qr_account_name;
      if (qr_code_id && !accountName) {
        const qr = await SportsMasterClassQrCode.findByPk(qr_code_id);
        if (qr) accountName = qr.account_holder_name;
      }

      const registration = await SportsMasterClassRegistration.create({
        event_uid,
        stu_num: stu_num.trim(),
        student_name: student_name.trim(),
        batch: batch ? batch.trim() : null,
        sport_course_1: sport_course_1 ? sport_course_1.trim() : null,
        sport_course_2: sport_course_2 ? sport_course_2.trim() : null,
        sport_course_3: sport_course_3 ? sport_course_3.trim() : null,
        boosted_sport_course: boosted_sport_course.trim(),
        pre_registration_attendance_pct: pre_registration_attendance_pct !== undefined ? parseFloat(pre_registration_attendance_pct) : null,
        transaction_id: trimmedUtr,
        qr_code_id: qr_code_id || null,
        qr_account_name: accountName || null,
        is_emergency_registration: Boolean(is_emergency_registration),
        fee_charged: fee_charged !== undefined ? parseFloat(fee_charged) : null,
        submitted_at: new Date(),
      });

      logger.info(
        { registrationId: registration.id, stuNum: registration.stu_num, eventUid: registration.event_uid },
        'MasterClass registration created'
      );

      res.status(201).json({
        success: true,
        data: registration,
      });
    } catch (error) {
      logger.error({ err: error.message, name: error.name }, 'Error in createRegistration');

      if (error.name === 'SequelizeUniqueConstraintError') {
        const fields = error.fields || {};
        if (fields.transaction_id || error.message.includes('transaction_id')) {
          return res.status(409).json({
            message: 'This UTR has already been used for a registration. If you paid separately for each event, use the UTR from that specific payment.',
          });
        }
        if (fields.stu_num || fields.event_uid || error.message.includes('uq_masterclass_reg_student_event')) {
          return res.status(409).json({
            message: 'This student has already registered for this event.',
          });
        }
      }

      if (error.name === 'SequelizeValidationError' || error.message.includes('chk_masterclass_reg_utr_format')) {
        return res.status(400).json({
          message: 'UTR must be exactly 12 digits',
        });
      }

      res.status(500).json({ message: 'Error creating registration', error: error.message });
    }
  },

  /**
   * Recalculate boost for a single registration.
   */
  async recalculateSingleBoost(req, res) {
    try {
      const { id } = req.params;

      const reg = await SportsMasterClassRegistration.findByPk(id, {
        include: [{ model: SportsMasterClassEvent, as: 'event' }],
      });

      if (!reg) {
        return res.status(404).json({ message: 'Registration not found' });
      }

      const boostRecord = await computeBoostForRegistration(reg);

      res.json({
        success: true,
        data: boostRecord,
      });
    } catch (error) {
      logger.error({ err: error.message }, 'Error in recalculateSingleBoost');
      res.status(500).json({ message: 'Error recalculating registration boost', error: error.message });
    }
  },

  /**
   * Recalculate all boosts across past events.
   */
  async recalculateAllBoosts(req, res) {
    try {
      await generateMasterClassAttendanceBoost();
      res.json({
        success: true,
        message: 'MasterClass attendance boost recalculation completed.',
      });
    } catch (error) {
      logger.error({ err: error.message }, 'Error in recalculateAllBoosts');
      res.status(500).json({ message: 'Error recalculating boosts', error: error.message });
    }
  },

  /**
   * Get full payment processing row for one registration.
   * GET /api/sports-masterclass-registrations/:id/processing
   */
  async getPaymentProcessing(req, res) {
    try {
      const { id } = req.params;
      const processing = await SportsMasterClassPaymentProcessing.findOne({
        where: { registration_id: id },
      });

      if (!processing) {
        return res.status(404).json({ message: 'Payment processing record not found for this registration' });
      }

      res.json(processing);
    } catch (error) {
      logger.error({ err: error.message }, 'Error in getPaymentProcessing');
      res.status(500).json({ message: 'Error fetching payment processing details', error: error.message });
    }
  },

  /**
   * Reset row's ocr_status='PENDING', ocr_attempts=0, ocr_last_error=NULL.
   * POST /api/sports-masterclass-registrations/:id/retry-ocr
   */
  async retryOcr(req, res) {
    try {
      const { id } = req.params;
      const processing = await SportsMasterClassPaymentProcessing.findOne({
        where: { registration_id: id },
      });

      if (!processing) {
        return res.status(404).json({ message: 'Payment processing record not found' });
      }

      await processing.update({
        ocr_status: 'PENDING',
        ocr_attempts: 0,
        ocr_last_error: null,
      });

      logger.info({ registrationId: id }, 'OCR retry scheduled');
      res.json({
        success: true,
        message: 'OCR retry scheduled successfully',
        data: processing,
      });
    } catch (error) {
      logger.error({ err: error.message }, 'Error in retryOcr');
      res.status(500).json({ message: 'Error scheduling OCR retry', error: error.message });
    }
  },

  /**
   * Reset row's drive_upload_status='PENDING', drive_attempts=0, drive_last_error=NULL.
   * POST /api/sports-masterclass-registrations/:id/retry-drive-upload
   */
  async retryDriveUpload(req, res) {
    try {
      const { id } = req.params;
      const processing = await SportsMasterClassPaymentProcessing.findOne({
        where: { registration_id: id },
      });

      if (!processing) {
        return res.status(404).json({ message: 'Payment processing record not found' });
      }

      await processing.update({
        drive_upload_status: 'PENDING',
        drive_attempts: 0,
        drive_last_error: null,
      });

      logger.info({ registrationId: id }, 'Drive upload retry scheduled');
      res.json({
        success: true,
        message: 'Drive upload retry scheduled successfully',
        data: processing,
      });
    } catch (error) {
      logger.error({ err: error.message }, 'Error in retryDriveUpload');
      res.status(500).json({ message: 'Error scheduling Drive upload retry', error: error.message });
    }
  },

  /**
   * Serve local screenshot file for admin inspection / preview.
   * GET /api/sports-masterclass-registrations/:id/screenshot
   */
  async getScreenshot(req, res) {
    try {
      const { id } = req.params;
      const fs = require('fs');
      const path = require('path');
const { CONTROLLERS_DIR } = require('../runtime/paths'); // was __dirname (server/controllers)

      const processing = await SportsMasterClassPaymentProcessing.findOne({
        where: { registration_id: id },
      });

      let rawPath = processing?.screenshot_path;
      if (!rawPath) {
        const reg = await SportsMasterClassRegistration.findByPk(id);
        rawPath = reg?.payment_screenshot_path;
      }

      const fileName = rawPath ? path.basename(rawPath) : `${id}.jpg`;
      const candidates = [
        rawPath ? (path.isAbsolute(rawPath) ? rawPath : null) : null,
        rawPath ? path.resolve(process.cwd(), rawPath) : null,
        rawPath ? path.resolve(process.cwd(), 'uploads/masterclass', rawPath) : null,
        rawPath ? path.resolve(CONTROLLERS_DIR, '../../rust-masterclass-service', rawPath) : null,
        rawPath ? path.resolve(CONTROLLERS_DIR, '../../rust-masterclass-service/uploads/masterclass', rawPath) : null,
        path.resolve(CONTROLLERS_DIR, '../../rust-masterclass-service/uploads/masterclass/permanent', fileName),
        path.resolve(CONTROLLERS_DIR, '../../rust-masterclass-service/uploads/masterclass/staging', fileName),
        path.resolve(CONTROLLERS_DIR, '../../rust-masterclass-service/permanent', fileName),
        path.resolve(CONTROLLERS_DIR, '..', rawPath || ''),
        path.resolve(CONTROLLERS_DIR, '../..', rawPath || ''),
        rawPath ? path.resolve('/opt/View/AcademicPlanning/rust-masterclass-service', rawPath) : null,
        rawPath ? path.resolve('/opt/View/AcademicPlanning/rust-masterclass-service/uploads/masterclass', rawPath) : null,
        path.resolve('/opt/View/AcademicPlanning/rust-masterclass-service/uploads/masterclass/permanent', fileName),
        path.resolve('/opt/View/AcademicPlanning/rust-masterclass-service/uploads/masterclass/staging', fileName),
        path.resolve('/opt/View/AcademicPlanning/rust-masterclass-service/permanent', fileName),
      ];

      // Also check various extensions for the registration ID
      const exts = ['.jpg', '.jpeg', '.png', '.webp'];
      for (const ext of exts) {
        candidates.push(
          path.resolve(CONTROLLERS_DIR, `../../rust-masterclass-service/uploads/masterclass/permanent/${id}${ext}`),
          path.resolve(CONTROLLERS_DIR, `../../rust-masterclass-service/permanent/${id}${ext}`),
          path.resolve(`/opt/View/AcademicPlanning/rust-masterclass-service/uploads/masterclass/permanent/${id}${ext}`),
          path.resolve(`/opt/View/AcademicPlanning/rust-masterclass-service/permanent/${id}${ext}`)
        );
      }

      const validPath = candidates.find(c => c && fs.existsSync(c));

      if (validPath) {
        return res.sendFile(path.resolve(validPath));
      }

      // If local file is not found but Drive uploaded URL exists, redirect to it
      if (processing?.google_drive_file_url) {
        return res.redirect(processing.google_drive_file_url);
      }

      res.status(404).json({ message: 'Screenshot file does not exist on disk', rawPath, attempted: candidates.filter(Boolean) });
    } catch (error) {
      logger.error({ err: error.message }, 'Error in getScreenshot');
      res.status(500).json({ message: 'Error retrieving screenshot', error: error.message });
    }
  },
  /**
   * Admin: replace the payment screenshot for a registration.
   * POST /api/sports-masterclass-registrations/:id/replace-screenshot
   * Payload: multipart/form-data, field name "screenshot".
   */
  async replaceScreenshot(req, res) {
    try {
      const { id } = req.params;
      const fs = require('fs');
      const path = require('path');
      const axios = require('axios');
      const file = req.file;

      if (!file) {
        return res.status(400).json({ message: 'No screenshot file provided' });
      }

      // 1. Fetch registration record
      const reg = await SportsMasterClassRegistration.findByPk(id);
      if (!reg) {
        return res.status(404).json({ message: 'Registration not found' });
      }

      // 2. Determine target permanent path on disk
      const ext = path.extname(file.originalname).toLowerCase() || '.jpg';
      const targetFileName = `${id}${ext}`;
      const permanentDir = path.resolve(
        process.env.SCREENSHOT_PERMANENT_DIR ||
          '/opt/View/AcademicPlanning/rust-masterclass-service/uploads/masterclass/permanent'
      );

      if (!fs.existsSync(permanentDir)) {
        fs.mkdirSync(permanentDir, { recursive: true });
      }

      const targetPath = path.join(permanentDir, targetFileName);

      // 3. Overwrite permanent image file
      fs.writeFileSync(targetPath, file.buffer);

      // 4. Update / create payment processing row
      const [processing] = await SportsMasterClassPaymentProcessing.findOrCreate({
        where: { registration_id: id },
        defaults: {
          registration_id: id,
          screenshot_path: `permanent/${targetFileName}`,
          screenshot_original_filename: file.originalname,
          file_size_bytes: file.size,
          ocr_status: 'PENDING',
          drive_upload_status: 'PENDING',
        },
      });

      await processing.update({
        screenshot_path: `permanent/${targetFileName}`,
        screenshot_original_filename: file.originalname,
        file_size_bytes: file.size,
        ocr_status: 'PENDING',
        ocr_extracted_utr: null,
        ocr_confidence: null,
        ocr_matched_label: null,
        ocr_raw_text: null,
        ocr_attempts: 0,
        ocr_last_error: null,
        drive_upload_status: 'PENDING',
        drive_attempts: 0,
        drive_last_error: null,
        updated_at: new Date(),
      });

      // 5. Update main registration record
      await reg.update({
        payment_screenshot_path: `permanent/${targetFileName}`,
        updated_at: new Date(),
      });

      // 6. Trigger immediate OCR re-processing (best-effort)
      try {
        const rustUrl = process.env.RUST_MASTERCLASS_URL || 'http://127.0.0.1:8087';
        const internalKey = process.env.RUST_MASTERCLASS_INTERNAL_KEY || process.env.RUST_INTERNAL_KEY || '';
        await axios.post(
          `${rustUrl}/api/masterclass/registrations/${id}/ocr-retry`,
          {},
          { timeout: 10000, headers: { 'x-internal-key': internalKey } }
        );
      } catch (err) {
        logger.warn({ err: err.message }, 'Failed to trigger immediate OCR on Rust after screenshot replacement; worker will pick it up.');
      }

      logger.info({ registrationId: id, targetFileName }, 'Admin replaced payment screenshot and reset OCR pipeline');

      return res.json({
        success: true,
        message: 'Screenshot replaced successfully. OCR re-queued.',
        screenshot_path: `permanent/${targetFileName}`,
      });
    } catch (error) {
      logger.error({ err: error.message }, 'Error in replaceScreenshot');
      res.status(500).json({ message: 'Error replacing screenshot', error: error.message });
    }
  },

  /**
   * Admin & SportsSecretary: Flag a registration record as Safe.
   * Marks ocr_status='COMPLETED', date_verification_status='VERIFIED',
   * clears OCR errors, and allows setting/confirming a manual UTR if provided.
   * POST /api/sports-masterclass-registrations/:id/flag-safe
   */
  async flagSafe(req, res) {
    try {
      const { id } = req.params;
      const { utr, notes } = req.body || {};
      const user = req.user || {};
      const username = user.username || user.employeeName || 'admin';

      const reg = await SportsMasterClassRegistration.findByPk(id);
      if (!reg) {
        return res.status(404).json({ message: 'Registration not found' });
      }

      // If a valid 12-digit UTR is provided manually, update registration record
      if (utr && /^[0-9]{12}$/.test(utr.trim())) {
        await reg.update({
          transaction_id: utr.trim(),
          updated_at: new Date(),
        });
      }

      let [processing] = await SportsMasterClassPaymentProcessing.findOrCreate({
        where: { registration_id: id },
        defaults: {
          registration_id: id,
          screenshot_path: reg.payment_screenshot_path || `permanent/${id}.jpg`,
          ocr_status: 'COMPLETED',
          ocr_confidence: 'HIGH',
          date_verification_status: 'VERIFIED',
          extracted_utr: utr ? utr.trim() : (reg.transaction_id || null),
        },
      });

      const updateData = {
        ocr_status: 'COMPLETED',
        ocr_last_error: null,
        date_verification_status: 'VERIFIED',
        updated_at: new Date(),
      };

      if (utr && /^[0-9]{12}$/.test(utr.trim())) {
        updateData.extracted_utr = utr.trim();
      } else if (!processing.extracted_utr && reg.transaction_id) {
        updateData.extracted_utr = reg.transaction_id;
      }

      if (!processing.ocr_confidence || processing.ocr_confidence === 'LOW') {
        updateData.ocr_confidence = 'HIGH';
      }

      await processing.update(updateData);

      logger.info(
        { registrationId: id, flaggedBy: username, role: user.role, notes },
        'Registration payment flagged as safe by admin/secretary'
      );

      return res.json({
        success: true,
        message: 'Registration flagged as safe successfully',
        data: processing,
      });
    } catch (error) {
      logger.error({ err: error.message }, 'Error in flagSafe');
      res.status(500).json({ message: 'Error flagging registration as safe', error: error.message });
    }
  },

  /**
   * Admin / SportsFaculty: Manually mark attendance boost (+10%) for a MasterClass event registration.
   * Only allowed for registrations that are currently "NOT ATTENDED".
   * POST /api/sports-masterclass-registrations/:id/manual-attendance
   * Body: { override_reason, remarks }
   */
  async markManualAttendance(req, res) {
    try {
      const { id } = req.params;
      const { override_reason, remarks } = req.body || {};
      const user = req.user || {};
      const username = user.username || user.employeeName || 'admin';
      const role = user.role || 'admin';

      const ALLOWED_ROLES = ['admin', 'SportsFaculty', 'SportsVisitingFaculty', 'SportsSuperAdmin'];
      if (!ALLOWED_ROLES.includes(role)) {
        return res.status(403).json({ message: 'You are not authorized to mark manual attendance' });
      }

      if (!override_reason) {
        return res.status(400).json({ message: 'Override reason is required' });
      }

      const reg = await SportsMasterClassRegistration.findByPk(id, {
        include: [
          { model: SportsMasterClassEvent, as: 'event' },
          { model: SportsMasterClassAttendanceBoost, as: 'boost' },
          { model: SportsMasterClassAttendanceOverride, as: 'manualOverride' },
        ],
      });

      if (!reg) {
        return res.status(404).json({ message: 'Registration not found' });
      }

      // Check if student already attended naturally via biometric punch
      if (reg.boost && reg.boost.attended && (!reg.manualOverride || !reg.manualOverride.is_active)) {
        return res.status(400).json({
          message: 'Student already has verified biometric attendance for this event. Manual override is only permitted for unattended records.',
        });
      }

      const event = reg.event;
      const boostPct = parseFloat(event?.boost_percentage) || 10.00;
      const eventDateDDMMYYYY = formatDateToDDMMYYYY(event?.event_date) || '01-01-2026';
      const eventName = event?.event_name || 'MasterClass Event';
      const term = event?.term || 1;
      const stuNum = (reg.stu_num || '').trim();

      // Upsert override record
      let override = await SportsMasterClassAttendanceOverride.findOne({
        where: { registration_id: reg.id },
      });

      if (override) {
        await override.update({
          is_active: true,
          override_reason,
          remarks: remarks ? remarks.trim() : null,
          boost_percentage: boostPct,
          original_attended: false,
          new_attended: true,
          overridden_by_user_id: user.id || 1,
          overridden_by_username: username,
          overridden_by_role: role,
          reverted_by_user_id: null,
          reverted_by_username: null,
          reverted_at: null,
          updated_at: new Date(),
        });
      } else {
        override = await SportsMasterClassAttendanceOverride.create({
          registration_id: reg.id,
          event_uid: reg.event_uid,
          stu_num: stuNum,
          student_name: reg.student_name,
          event_name: eventName,
          boosted_sport_course: reg.boosted_sport_course,
          term,
          boost_percentage: boostPct,
          original_attended: false,
          new_attended: true,
          is_active: true,
          override_reason,
          remarks: remarks ? remarks.trim() : null,
          overridden_by_user_id: user.id || 1,
          overridden_by_username: username,
          overridden_by_role: role,
        });
      }

      // Upsert boost ledger record with attended: true (matched_punch_time is null for manual overrides to fit VARCHAR(5))
      const [boost] = await SportsMasterClassAttendanceBoost.upsert({
        registration_id: reg.id,
        event_uid: reg.event_uid,
        stu_num: stuNum,
        student_name: reg.student_name,
        boosted_sport_course: reg.boosted_sport_course,
        term,
        event_date: eventDateDDMMYYYY,
        event_name: eventName,
        matched_punch_time: null,
        attended: true,
        boost_percentage: boostPct,
        computed_at: new Date(),
      }, { returning: true });

      // Immediately rebuild base sports attendance and grades for this student
      try {
        await rebuildAttendanceForStudent(stuNum);
        logger.info({ stuNum, regId: reg.id }, 'Student attendance rebuilt immediately after MasterClass manual attendance mark');
      } catch (rebErr) {
        logger.error({ stuNum, err: rebErr.message }, 'Failed to rebuild attendance for student after manual attendance mark');
      }

      return res.json({
        success: true,
        message: `Attendance marked successfully for ${reg.student_name} with +${boostPct}% boost`,
        data: {
          override,
          boost,
        },
      });
    } catch (error) {
      logger.error({ err: error.message }, 'Error in markManualAttendance');
      return res.status(500).json({ message: 'Error marking manual attendance', error: error.message });
    }
  },

  /**
   * Admin / SportsFaculty: Revert manual attendance override back to NOT ATTENDED.
   * POST /api/sports-masterclass-registrations/:id/revert-manual-attendance
   * Body: { remarks }
   */
  async revertManualAttendance(req, res) {
    try {
      const { id } = req.params;
      const { remarks } = req.body || {};
      const user = req.user || {};
      const username = user.username || user.employeeName || 'admin';
      const role = user.role || 'admin';

      const ALLOWED_ROLES = ['admin', 'SportsFaculty', 'SportsVisitingFaculty', 'SportsSuperAdmin'];
      if (!ALLOWED_ROLES.includes(role)) {
        return res.status(403).json({ message: 'You are not authorized to revert manual attendance' });
      }

      const reg = await SportsMasterClassRegistration.findByPk(id, {
        include: [
          { model: SportsMasterClassEvent, as: 'event' },
          { model: SportsMasterClassAttendanceBoost, as: 'boost' },
        ],
      });

      if (!reg) {
        return res.status(404).json({ message: 'Registration not found' });
      }

      const override = await SportsMasterClassAttendanceOverride.findOne({
        where: { registration_id: id },
        order: [['created_at', 'DESC']],
      });

      // Verify there is an active override or an attended boost to revert
      if ((!override || !override.is_active) && (!reg.boost || !reg.boost.attended)) {
        return res.status(400).json({ message: 'No active manual attendance boost found to revert for this registration' });
      }

      if (override) {
        await override.update({
          is_active: false,
          remarks: remarks ? `${override.remarks || ''} | Revert note: ${remarks.trim()}`.trim() : override.remarks,
          reverted_by_user_id: user.id || 1,
          reverted_by_username: username,
          reverted_at: new Date(),
          updated_at: new Date(),
        });
      }

      // Recompute natural boost from biometric punches
      let boost;
      try {
        boost = await computeBoostForRegistration(reg);
      } catch (boostErr) {
        logger.warn({ regId: reg.id, err: boostErr.message }, 'computeBoostForRegistration failed on revert, updating boost directly');
        await SportsMasterClassAttendanceBoost.update(
          { attended: false, matched_punch_time: null, computed_at: new Date() },
          { where: { registration_id: id } }
        );
        boost = await SportsMasterClassAttendanceBoost.findOne({ where: { registration_id: id } });
      }

      const stuNum = (reg.stu_num || '').trim();
      // Immediately rebuild base sports attendance and grades for this student
      try {
        await rebuildAttendanceForStudent(stuNum);
        logger.info({ stuNum, regId: reg.id }, 'Student attendance rebuilt immediately after MasterClass manual attendance revert');
      } catch (rebErr) {
        logger.error({ stuNum, err: rebErr.message }, 'Failed to rebuild attendance for student after manual attendance revert');
      }

      return res.json({
        success: true,
        message: `Manual attendance override reverted for ${reg.student_name}`,
        data: {
          override,
          boost,
        },
      });
    } catch (error) {
      logger.error({ err: error.message }, 'Error in revertManualAttendance');
      return res.status(500).json({ message: 'Error reverting manual attendance', error: error.message });
    }
  },

  /**
   * Audit log endpoint: get paginated list of MasterClass attendance overrides.
   * GET /api/sports-masterclass-registrations/attendance-overrides
   */
  async getMasterClassAttendanceOverrides(req, res) {
    try {
      const {
        page = 1,
        limit = 50,
        search = '',
        status = '',
      } = req.query;

      const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);
      const where = {};

      if (status === 'active') {
        where.is_active = true;
      } else if (status === 'reverted') {
        where.is_active = false;
      }

      if (search && search.trim()) {
        const query = `%${search.trim()}%`;
        where[Op.or] = [
          { stu_num: { [Op.iLike]: query } },
          { student_name: { [Op.iLike]: query } },
          { event_name: { [Op.iLike]: query } },
          { event_uid: { [Op.iLike]: query } },
          { boosted_sport_course: { [Op.iLike]: query } },
          { override_reason: { [Op.iLike]: query } },
          { remarks: { [Op.iLike]: query } },
          { overridden_by_username: { [Op.iLike]: query } },
          { reverted_by_username: { [Op.iLike]: query } },
        ];
      }

      const { count, rows } = await SportsMasterClassAttendanceOverride.findAndCountAll({
        where,
        order: [['created_at', 'DESC']],
        limit: parseInt(limit, 10),
        offset,
      });

      return res.json({
        data: rows,
        total: count,
        page: parseInt(page, 10),
        pages: Math.ceil(count / parseInt(limit, 10)) || 1,
      });
    } catch (error) {
      logger.error({ err: error.message }, 'Error in getMasterClassAttendanceOverrides');
      return res.status(500).json({ message: 'Error fetching MasterClass attendance overrides', error: error.message });
    }
  },
};

module.exports = sportsMasterClassRegistrationController;
