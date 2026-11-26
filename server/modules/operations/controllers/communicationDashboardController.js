// server/controllers/communicationDashboardController.js
//
// Architecture:
//   ┌──────────┐   HTTP   ┌──────────────────┐   HTTP/internal   ┌──────────────────┐
//   │  Browser │ ──────►  │  Node.js (Express)│ ────────────────► │  Rust :8085      │
//   └──────────┘          └──────────────────┘                    └──────────────────┘
//
//  Node.js handles:  getSnapshots, getTableData, exportCommGrid (needs Sequelize + live DB queries)
//  Rust handles:     sendEmail, history, messageTypes, emailConfig CRUD
//
const { Op } = require('sequelize');
const ExcelJS = require('exceljs');
const AuditSnapshot = require('../../../models/AuditSnapshot');
const { buildGeneralReportRows } = require('../../../utils/generalReportBuilder');
const rustProxy = require('../../../service/rustCommProxy');
const StudentData = require('../../../models/StudentData'); // MySQL — live email fallback for old snapshots

// ─── Helper: forward Rust errors to the Express response ─────────────────────
function forwardRustError(err, res) {
  const status = err.status || 502;
  const message = err.message || 'Rust microservice error';
  console.error('[CommDashboard → Rust] Error:', message);
  return res.status(status).json({ message, rustError: err.rustError || null });
}

// ─── Controller ──────────────────────────────────────────────────────────────
const communicationDashboardController = {

  // ── Snapshots (Node.js — needs Sequelize) ──────────────────────────────────
  async getSnapshots(req, res) {
    try {
      const snapshots = await AuditSnapshot.findAll({ order: [['created_at', 'DESC']] });
      res.json(snapshots);
    } catch (err) {
      res.status(500).json({ message: 'Error fetching snapshots', error: err.message });
    }
  },

  // ── Table data (Node.js — runs generalReportBuilder per snapshot) ──────────
  async getTableData(req, res) {
    try {
      const { snapshotIds } = req.query;
      if (!snapshotIds) return res.status(400).json({ message: 'snapshotIds is required' });

      const ids = snapshotIds.split(',').map(id => id.trim()).filter(Boolean);
      if (ids.length === 0) return res.status(400).json({ message: 'At least one snapshotId is required' });

      const snapshots = await AuditSnapshot.findAll({ where: { id: { [Op.in]: ids } } });
      if (snapshots.length === 0) return res.status(404).json({ message: 'No matching snapshots found' });

      // Build rows for each snapshot in parallel
      const allRowsNested = await Promise.all(
        snapshots.map(async (snap) => {
          const rows = await buildGeneralReportRows(snap.batch, snap.academic_year, snap.period);
          return rows.map(r => ({ ...r, _snapshot_id: snap.id, _snapshot_name: snap.name }));
        })
      );
      const allRows = allRowsNested.flat();

      // Fetch communication history summaries from Rust (proxy per-student is too many calls;
      // instead call Rust bulk-style via individual history — only for a sensible set)
      // For large datasets we attach history via a direct DB query here.
      // Direct DB query for all students at once (no N+1 to Rust)
      const StudentCommunicationLog = require('../../../models/StudentCommunicationLog');
      const PermanentAuditData = require('../../../models/PermanentAuditData');
      
      const studentIds = [...new Set(allRows.map(r => String(r.student_id)))];

      let logsMap = {};
      try {
        // Direct DB query for all students at once (no N+1 to Rust)
        const logs = await StudentCommunicationLog.findAll({
          where: { student_id: { [Op.in]: studentIds } },
          order: [['sent_at', 'DESC']],
          raw: true,
        });
        logs.forEach(log => {
          const sid = String(log.student_id);
          if (!logsMap[sid]) logsMap[sid] = [];
          logsMap[sid].push(log);
        });
      } catch {
        // Non-fatal — dashboard still shows without history
      }

      // Fetch saved emails from PermanentAuditData for these snapshots
      const savedAuditRecords = await PermanentAuditData.findAll({
        where: { snapshot_id: { [Op.in]: ids } },
        attributes: ['snapshot_id', 'student_id', 'student_email', 'father_email', 'mother_email'],
        raw: true
      });
      // Key: "<snapshot_id>_<student_id>" — both sides normalised to string
      const emailMap = {};
      savedAuditRecords.forEach(record => {
        const key = `${record.snapshot_id}_${String(record.student_id).trim()}`;
        emailMap[key] = record;
      });

      // ── Live fallback: for students whose email is missing from permanent_audit_data
      //    (snapshots saved before the email-persistence bug was fixed), query
      //    StudentData (MySQL) directly using the numeric student IDs.
      const studentIdsMissingEmail = [...new Set(
        allRows
          .filter(r => !emailMap[`${r._snapshot_id}_${String(r.student_id).trim()}`]?.student_email)
          .map(r => parseInt(r.student_id, 10))
          .filter(n => !isNaN(n))
      )];

      // liveEmailMap keyed by student_id string
      const liveEmailMap = {};
      if (studentIdsMissingEmail.length > 0) {
        try {
          const liveStudents = await StudentData.findAll({
            where: { StudentCvueNo: { [Op.in]: studentIdsMissingEmail } },
            attributes: ['StudentCvueNo', 'EmailID', 'FatherEmailID', 'MotherEmailID'],
            // raw: false intentionally — raw:true returns DB col names with spaces
          });
          liveStudents.forEach(sd => {
            if (sd.StudentCvueNo) {
              liveEmailMap[String(sd.StudentCvueNo)] = {
                student_email: sd.EmailID     || null,
                father_email:  sd.FatherEmailID || null,
                mother_email:  sd.MotherEmailID || null,
              };
            }
          });
        } catch (liveErr) {
          console.warn('[CommDashboard] Live StudentData email fallback failed (non-fatal):', liveErr.message);
        }
      }

      const rowsWithHistory = allRows.map(row => {
        const sid = String(row.student_id).trim();
        const studentLogs = logsMap[sid] || [];
        const summary = {};
        studentLogs.forEach(log => {
          if (!summary[log.message_type_code]) {
            summary[log.message_type_code] = { count: 0, label: log.message_type_label, dates: [] };
          }
          summary[log.message_type_code].count += 1;
          if (log.sent_at) summary[log.message_type_code].dates.push(log.sent_at);
        });

        // Primary source: permanent_audit_data (snapshot-specific)
        const emailInfo = emailMap[`${row._snapshot_id}_${sid}`] || {};
        // Fallback: live StudentData query (covers old/unpatched snapshots)
        const liveInfo  = liveEmailMap[sid] || {};

        return { 
          ...row, 
          student_email: emailInfo.student_email || liveInfo.student_email || null,
          father_email:  emailInfo.father_email  || liveInfo.father_email  || null,
          mother_email:  emailInfo.mother_email  || liveInfo.mother_email  || null,
          comm_history: summary, 
          comm_total: studentLogs.length 
        };
      });

      res.json({
        rows: rowsWithHistory,
        snapshots: snapshots.map(s => ({
          id: s.id, name: s.name, batch: s.batch, academic_year: s.academic_year, period: s.period,
        })),
        total: rowsWithHistory.length,
      });
    } catch (err) {
      console.error('[CommDashboard] getTableData error:', err);
      res.status(500).json({ message: 'Error building table data', error: err.message });
    }
  },

  // ── Below: all delegated to Rust via rustCommProxy ─────────────────────────
  // getMessageTypes and getEmailConfigs have a Sequelize fallback so templates
  // and email configs load even when the Rust microservice is offline.

  async getStudentHistory(req, res) {
    try {
      const data = await rustProxy.getStudentHistory(req.params.studentId);
      res.json(data);
    } catch (err) { forwardRustError(err, res); }
  },

  // ── Message types: Rust first, Sequelize fallback ─────────────────────────
  async getMessageTypes(req, res) {
    // 1. Try Rust (cached in Redis, fastest path)
    try {
      const data = await rustProxy.getMessageTypes();
      return res.json(data);
    } catch (rustErr) {
      console.warn('[CommDashboard] Rust getMessageTypes failed — falling back to Sequelize:', rustErr.message);
    }

    // 2. Fallback: direct DB via Sequelize
    try {
      const CommunicationMessageType = require('../../../models/CommunicationMessageType');
      let types = await CommunicationMessageType.findAll({
        where: { is_active: true },
        order: [['sort_order', 'ASC']],
        raw: true,
      });

      // 3. If table is empty, seed defaults so the UI always has templates
      if (types.length === 0) {
        console.log('[CommDashboard] No message types in DB — seeding defaults');
        const defaults = [
          {
            id: require('crypto').randomUUID(),
            code: 'AW', label: 'Academic Warning', sort_order: 1, is_active: true,
            default_subject: 'Academic Warning Notice — {{student_name}} (Batch {{batch}})',
            default_body: [
              'Dear {{student_name}},',
              '',
              'We are writing to formally inform you that you have been issued an Academic Warning based on the results of your latest academic audit for Batch {{batch}}.',
              '',
              'The following shortfall(s) have been identified:',
              '',
              '{{shortfall_details}}',
              '',
              'An Academic Warning is a serious indicator that your academic progress requires immediate attention. We urge you to:',
              '  • Meet with your academic advisor at the earliest opportunity.',
              '  • Review your course completion requirements carefully.',
              '  • Create a concrete remediation plan to address the identified shortfalls.',
              '',
              'Please be aware that continued academic shortfalls may result in further academic actions, including Academic Probation.',
              '',
              'This notice has been issued by: {{sender_name}}',
              '',
              'Regards,',
              'Office of Academic Planning',
            ].join('\n'),
          },
          {
            id: require('crypto').randomUUID(),
            code: 'AP', label: 'Academic Probation', sort_order: 2, is_active: true,
            default_subject: 'Academic Probation Notice — {{student_name}} (Batch {{batch}})',
            default_body: [
              'Dear {{student_name}},',
              '',
              'This letter formally notifies you that you have been placed on Academic Probation, effective immediately, based on the academic audit conducted for Batch {{batch}}.',
              '',
              'The following critical shortfall(s) were identified:',
              '',
              '{{shortfall_details}}',
              '',
              'Academic Probation is a formal academic status indicating that your standing within the institution is at risk. The following conditions now apply:',
              '  • You must attend a mandatory meeting with your Dean or Head of Department within 5 working days.',
              '  • A written remediation plan must be submitted within 7 working days.',
              '  • Failure to comply or show measurable improvement may result in further disciplinary action, including suspension.',
              '',
              'This notice has been issued by: {{sender_name}}',
              '',
              'Regards,',
              'Office of Academic Planning',
            ].join('\n'),
          },
          {
            id: require('crypto').randomUUID(),
            code: 'LOA', label: 'Leave of Absence', sort_order: 3, is_active: true,
            default_subject: 'Leave of Absence Communication — {{student_name}} (Batch {{batch}})',
            default_body: [
              'Dear {{student_name}},',
              '',
              'We are writing regarding your Leave of Absence status and its potential impact on your academic progression for Batch {{batch}}.',
              '',
              '{{shortfall_details}}',
              '',
              'Please note that a Leave of Absence may affect your ability to complete certain academic requirements within the standard timeline. We strongly encourage you to:',
              '  • Review your academic plan with your advisor before or upon your return.',
              '  • Confirm reinstatement requirements with the Registrar\'s Office.',
              '  • Ensure all outstanding shortfalls are addressed upon your return.',
              '',
              'This communication has been issued by: {{sender_name}}',
              '',
              'Regards,',
              'Office of Academic Planning',
            ].join('\n'),
          },
        ];

        // Upsert into DB
        try {
          for (const mt of defaults) {
            await CommunicationMessageType.upsert({
              ...mt,
              created_at: new Date(), updated_at: new Date(),
            });
          }
          types = defaults;
        } catch (seedErr) {
          console.warn('[CommDashboard] Seeding failed (non-fatal):', seedErr.message);
          types = defaults; // Return in-memory even if DB upsert fails
        }
      }

      return res.json(types);
    } catch (dbErr) {
      console.error('[CommDashboard] Sequelize fallback for getMessageTypes also failed:', dbErr.message);
      return res.status(503).json({ message: 'Message types unavailable — both Rust and DB failed', error: dbErr.message });
    }
  },

  // ── Email configs: Rust first, Sequelize fallback ─────────────────────────
  async getEmailConfigs(req, res) {
    // 1. Try Rust
    try {
      const data = await rustProxy.getEmailConfigs();
      return res.json(data);
    } catch (rustErr) {
      console.warn('[CommDashboard] Rust getEmailConfigs failed — falling back to Sequelize:', rustErr.message);
    }

    // 2. Fallback: direct DB
    try {
      const EmailConfiguration = require('../../../models/EmailConfiguration');
      const configs = await EmailConfiguration.findAll({
        where: { is_active: true },
        order: [['created_at', 'ASC']],
        attributes: { exclude: ['email_pass'] }, // Never expose password
        raw: true,
      });
      return res.json(configs);
    } catch (dbErr) {
      console.error('[CommDashboard] Sequelize fallback for getEmailConfigs also failed:', dbErr.message);
      return res.status(503).json({ message: 'Email configs unavailable', error: dbErr.message });
    }
  },

  async createEmailConfig(req, res) {
    try {
      const data = await rustProxy.createEmailConfig(req.body);
      res.json(data);
    } catch (err) { forwardRustError(err, res); }
  },

  async updateEmailConfig(req, res) {
    try {
      const data = await rustProxy.updateEmailConfig(req.params.id, req.body);
      res.json(data);
    } catch (err) { forwardRustError(err, res); }
  },

  async setDefaultConfig(req, res) {
    try {
      const data = await rustProxy.setDefaultConfig(req.params.id);
      res.json(data);
    } catch (err) { forwardRustError(err, res); }
  },

  async deleteEmailConfig(req, res) {
    try {
      const data = await rustProxy.deleteEmailConfig(req.params.id);
      res.json(data);
    } catch (err) { forwardRustError(err, res); }
  },

  async testEmailConfig(req, res) {
    try {
      const data = await rustProxy.testEmailConfig(req.params.id);
      res.json(data);
    } catch (err) { forwardRustError(err, res); }
  },

  async sendEmail(req, res) {
    try {
      const data = await rustProxy.sendEmail(req.body);
      res.json(data);
    } catch (err) { forwardRustError(err, res); }
  },

  // ── Health: check if Rust is alive ─────────────────────────────────────────
  async rustHealth(req, res) {
    const health = await rustProxy.healthCheck();
    res.json({ node: 'ok', rust: health });
  },

  // ── Export full grid as XLSX ────────────────────────────────────────────────
  // Streams a styled workbook — all columns including UoK, Minor, Major credits.
  async exportCommGrid(req, res) {
    try {
      const { snapshotIds } = req.query;
      if (!snapshotIds) return res.status(400).json({ message: 'snapshotIds is required' });

      const ids = snapshotIds.split(',').map(id => id.trim()).filter(Boolean);
      const snapshots = await AuditSnapshot.findAll({ where: { id: { [Op.in]: ids } } });
      if (!snapshots.length) return res.status(404).json({ message: 'No matching snapshots' });

      const allRowsNested = await Promise.all(
        snapshots.map(async snap => {
          const rows = await buildGeneralReportRows(snap.batch, snap.academic_year, snap.period);
          return rows.map(r => ({ ...r, _snapshot_name: snap.name }));
        })
      );
      const allRows = allRowsNested.flat();

      // Attach comm totals
      const StudentCommunicationLog = require('../../../models/StudentCommunicationLog');
      const studentIds = [...new Set(allRows.map(r => String(r.student_id)))];
      let logsMap = {};
      try {
        const logs = await StudentCommunicationLog.findAll({
          where: { student_id: { [Op.in]: studentIds } },
          raw: true,
        });
        logs.forEach(log => {
          const sid = String(log.student_id);
          if (!logsMap[sid]) logsMap[sid] = 0;
          logsMap[sid]++;
        });
      } catch {}

      const rows = allRows.map(r => ({
        ...r,
        comm_total: logsMap[String(r.student_id)] || 0,
      }));

      // ── Build workbook ──────────────────────────────────────────────────────
      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'Academic Planning System';
      const sheet = workbook.addWorksheet('Comm Dashboard', {
        views: [{ state: 'frozen', ySplit: 1, xSplit: 3 }],
      });

      const COLUMNS = [
        { header: 'Snapshot',                    key: '_snapshot_name',        width: 22 },
        { header: 'Batch',                        key: 'batch',                 width: 10 },
        { header: 'Student ID',                   key: 'student_id',            width: 12 },
        { header: 'Student Name',                 key: 'student_name',          width: 28 },
        { header: 'CGPA',                         key: 'cgpa',                  width: 8  },
        { header: 'Total Earned Credits',         key: 'total_earned_credits',  width: 14 },
        { header: 'Foundation Core',              key: 'foundation_core',       width: 14 },
        { header: 'Experiential Learning',        key: 'experiential_learning', width: 18 },
        { header: 'UoK Fine & Performing Arts',   key: 'uok_fine',              width: 18 },
        { header: 'UoK Global Studies',           key: 'uok_global',            width: 16 },
        { header: 'UoK Humanities',               key: 'uok_human',             width: 14 },
        { header: 'UoK Physical & Natural Sci',   key: 'uok_phys',              width: 18 },
        { header: 'UoK Social Sciences',          key: 'uok_social',            width: 16 },
        { header: 'Sports',                       key: 'sports',                width: 8  },
        { header: 'Major',                        key: 'major',                 width: 28 },
        { header: 'Major Earned Credits',         key: 'major_earned_credits',  width: 16 },
        { header: 'Major Core Count',             key: 'major_core_count',      width: 14 },
        { header: 'Minor',                        key: 'minor',                 width: 28 },
        { header: 'Minor Earned Credits',         key: 'minor_earned_credits',  width: 16 },
        { header: 'Minor Core Count',             key: 'minor_core_count',      width: 14 },
        { header: 'Emails Sent',                  key: 'comm_total',            width: 10 },
        { header: 'Shortfall Details',            key: 'shortfall_comment',     width: 60 },
      ];

      sheet.columns = COLUMNS;

      // Style header row
      const headerRow = sheet.getRow(1);
      headerRow.eachCell(cell => {
        cell.fill   = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
        cell.font   = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10, name: 'Calibri' };
        cell.border = {
          bottom: { style: 'medium', color: { argb: 'FF2563EB' } },
          right:  { style: 'thin',   color: { argb: 'FF334155' } },
        };
        cell.alignment = { vertical: 'middle', wrapText: false };
      });
      headerRow.height = 28;
      sheet.autoFilter = { from: 'A1', to: `${String.fromCharCode(64 + COLUMNS.length)}1` };

      // Data rows
      rows.forEach((row, idx) => {
        const r = sheet.addRow(COLUMNS.map(c => row[c.key] ?? ''));
        r.height = 16;

        const cgpa = parseFloat(row.cgpa);
        const hasSF = !!(row.shortfall_comment);
        const bgColor = hasSF && !row.comm_total ? 'FFFEE2E2'
          : hasSF ? 'FFFFF7ED'
          : row.comm_total > 0 ? 'FFEFF6FF'
          : idx % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC';

        r.eachCell({ includeEmpty: true }, cell => {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgColor } };
          cell.font = { size: 9, name: 'Calibri' };
          cell.alignment = { vertical: 'middle', wrapText: cell.col === COLUMNS.length };
        });

        // CGPA color
        const cgpaCell = r.getCell(5); // Column E
        if (!isNaN(cgpa)) {
          cgpaCell.font = { bold: true, size: 9, name: 'Calibri',
            color: { argb: cgpa < 5 ? 'FFDC2626' : 'FF16A34A' } };
        }
      });

      const snapshotNames = snapshots.map(s => s.name).join(', ');
      const filename = `comm_dashboard_${Date.now()}.xlsx`;
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

      await workbook.xlsx.write(res);
      res.end();
    } catch (err) {
      console.error('[CommDashboard] exportCommGrid error:', err);
      res.status(500).json({ message: 'Export failed', error: err.message });
    }
  },
};

module.exports = communicationDashboardController;
