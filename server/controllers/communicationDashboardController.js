// server/controllers/communicationDashboardController.js
//
// Architecture:
//   ┌──────────┐   HTTP   ┌──────────────────┐   HTTP/internal   ┌──────────────────┐
//   │  Browser │ ──────►  │  Node.js (Express)│ ────────────────► │  Rust :8085      │
//   └──────────┘          └──────────────────┘                    └──────────────────┘
//
//  Node.js handles:  getSnapshots, getTableData (needs Sequelize + live DB queries)
//  Rust handles:     sendEmail, history, messageTypes, emailConfig CRUD
//
const { Op } = require('sequelize');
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
};

module.exports = communicationDashboardController;
