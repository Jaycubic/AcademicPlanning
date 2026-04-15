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
const AuditSnapshot = require('../models/AuditSnapshot');
const { buildGeneralReportRows } = require('../utils/generalReportBuilder');
const rustProxy = require('../service/rustCommProxy');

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
      const StudentCommunicationLog = require('../models/StudentCommunicationLog');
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

      const rowsWithHistory = allRows.map(row => {
        const sid = String(row.student_id);
        const studentLogs = logsMap[sid] || [];
        const summary = {};
        studentLogs.forEach(log => {
          if (!summary[log.message_type_code]) {
            summary[log.message_type_code] = { count: 0, label: log.message_type_label, dates: [] };
          }
          summary[log.message_type_code].count += 1;
          if (log.sent_at) summary[log.message_type_code].dates.push(log.sent_at);
        });
        return { ...row, comm_history: summary, comm_total: studentLogs.length };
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

  async getStudentHistory(req, res) {
    try {
      const data = await rustProxy.getStudentHistory(req.params.studentId);
      res.json(data);
    } catch (err) { forwardRustError(err, res); }
  },

  async getMessageTypes(req, res) {
    try {
      const data = await rustProxy.getMessageTypes();
      res.json(data);
    } catch (err) { forwardRustError(err, res); }
  },

  async sendEmail(req, res) {
    try {
      const data = await rustProxy.sendEmail(req.body);
      res.json(data);
    } catch (err) { forwardRustError(err, res); }
  },

  async getEmailConfigs(req, res) {
    try {
      const data = await rustProxy.getEmailConfigs();
      res.json(data);
    } catch (err) { forwardRustError(err, res); }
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
      const StudentCommunicationLog = require('../models/StudentCommunicationLog');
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
