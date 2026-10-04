// server/service/planning/notifier.js
'use strict';

const nodemailer = require('nodemailer');
const sequelize = require('../../config/connection');
const { PlanCycle } = require('../../models/planning');
const Department = require('../../models/Department');
const School = require('../../models/School');
const Hod = require('../../models/Hod');
const { isActiveToken } = require('./activeFlag');
const { computeCompleteness } = require('./completeness');

// Nodemailer transporter setup (copied from taskController / authController)
const transporter = nodemailer.createTransport({
  host: 'smtp.gmail.com',
  port: 587,
  secure: false,
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

/**
 * Sends an email using Nodemailer.
 * Never throws — catches, logs, and returns false on failure.
 *
 * @param {object} params
 * @param {string|string[]} params.to
 * @param {string} params.subject
 * @param {string} params.html
 * @returns {Promise<boolean>}
 */
async function sendMail({ to, subject, html }) {
  if (!to || (Array.isArray(to) && to.length === 0)) {
    return false;
  }

  const recipients = Array.isArray(to) ? to.join(', ') : to;
  const fromEmail = process.env.EMAIL_USER || 'no-reply@flame.edu.in';

  try {
    await transporter.sendMail({
      from: `"Academic Planning System" <${fromEmail}>`,
      to: recipients,
      subject,
      html,
    });
    return true;
  } catch (err) {
    console.error('[Notifier] Failed to send email to', recipients, ':', err.message);
    return false;
  }
}

/**
 * Resolves active HOD emails for a department.
 * @param {number} departmentId
 * @returns {Promise<string[]>}
 */
async function getHodEmails(departmentId) {
  try {
    const hodRows = await Hod.findAll({
      where: {
        department_id: departmentId,
      },
      attributes: ['email', 'active'],
      raw: true,
    });
    return hodRows
      .filter(h => h.email && isActiveToken(h.active))
      .map(h => String(h.email).trim().toLowerCase());
  } catch (err) {
    console.error('[Notifier] Error retrieving HOD emails:', err.message);
    return [];
  }
}

/**
 * Resolves Dean emails for a school.
 * @param {number} schoolId
 * @returns {Promise<string[]>}
 */
async function getDeanEmails(schoolId) {
  try {
    const school = await School.findByPk(schoolId, {
      attributes: ['email_id'],
      raw: true,
    });
    if (!school || !school.email_id) return [];
    return String(school.email_id)
      .split(',')
      .map(e => e.trim().toLowerCase())
      .filter(e => e.length > 0);
  } catch (err) {
    console.error('[Notifier] Error retrieving Dean emails:', err.message);
    return [];
  }
}

/**
 * Checks and updates notification rate limiting in cycle.config.runs.notify[deptId].
 * Max one KICKOFF or REMINDER per department per 12 hours unless force is true.
 *
 * @param {PlanCycle} cycle
 * @param {number} deptId
 * @param {boolean} force
 * @returns {Promise<boolean>} true if allowed to send, false if rate limited
 */
async function checkAndUpdateRateLimit(cycle, deptId, force = false) {
  if (force) return true;

  const config = cycle.config || {};
  const runs = config.runs || {};
  const notifyRuns = runs.notify || {};

  const lastSent = notifyRuns[deptId];
  if (lastSent) {
    const diffMs = Date.now() - new Date(lastSent).getTime();
    if (diffMs < 12 * 60 * 60 * 1000) {
      return false; // Rate limited
    }
  }

  notifyRuns[deptId] = new Date().toISOString();
  runs.notify = notifyRuns;
  config.runs = runs;
  cycle.config = { ...config };
  await cycle.save();
  return true;
}

/**
 * Processes a background notification job.
 *
 * @param {object} data
 * @param {'KICKOFF'|'REMINDER'|'SUBMITTED'|'RETURNED'|'APPROVED'} data.kind
 * @param {number} data.cycleId
 * @param {number} [data.departmentId]
 * @param {number[]} [data.departmentIds]
 * @param {string} [data.note]
 * @param {string} [data.submittedByName]
 * @param {boolean} [data.force]
 * @returns {Promise<{ sent: number, skipped: number }>}
 */
async function processNotification(data) {
  const { kind, cycleId, departmentId, departmentIds, note, submittedByName, force } = data;
  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    console.error('[Notifier] Cycle not found for notification:', cycleId);
    return { sent: 0, skipped: 0 };
  }

  const targetDeptIds = [];
  if (departmentId) targetDeptIds.push(departmentId);
  if (Array.isArray(departmentIds)) {
    for (const id of departmentIds) {
      if (!targetDeptIds.includes(id)) targetDeptIds.push(id);
    }
  }

  const frontendUrl = process.env.FRONTEND_URL ? process.env.FRONTEND_URL.replace(/\/+$/, '') : '';
  let sent = 0;
  let skipped = 0;

  for (const dId of targetDeptIds) {
    const dept = await Department.findByPk(dId, {
      attributes: ['id', 'description', 'school_id'],
      raw: true,
    });
    if (!dept) {
      skipped++;
      continue;
    }

    const deptName = dept.description || `Department #${dId}`;
    const workspaceLink = frontendUrl ? `${frontendUrl}/planning/workspace?cycle=${cycle.id}` : '';
    const reviewLink = frontendUrl && dept.school_id
      ? `${frontendUrl}/planning/review?cycle=${cycle.id}&school=${dept.school_id}`
      : '';

    switch (kind) {
      case 'KICKOFF': {
        const allowed = await checkAndUpdateRateLimit(cycle, dId, force);
        if (!allowed) {
          skipped++;
          break;
        }

        const hodEmails = await getHodEmails(dId);
        if (hodEmails.length === 0) {
          skipped++;
          break;
        }

        const subject = `[Academic Planning] Planning Kickoff: ${cycle.academic_year} — ${deptName}`;
        const html = `
          <div style="font-family: sans-serif; line-height: 1.6; color: #1e293b;">
            <h2>Academic Planning Cycle Kickoff</h2>
            <p>The academic planning cycle <strong>${cycle.academic_year}</strong> has been initialized for <strong>${deptName}</strong>.</p>
            <p>Please review your course offerings and assign primary and secondary faculty members.</p>
            ${workspaceLink ? `<p><a href="${workspaceLink}" style="display: inline-block; padding: 10px 20px; background-color: #2563eb; color: #ffffff; text-decoration: none; border-radius: 6px; font-weight: bold;">Open Faculty Assignment Workspace</a></p>` : ''}
            <p style="color: #64748b; font-size: 13px;">This is an automated notification from the Academic Planning System.</p>
          </div>
        `;
        const ok = await sendMail({ to: hodEmails, subject, html });
        if (ok) sent++; else skipped++;
        break;
      }

      case 'REMINDER': {
        const allowed = await checkAndUpdateRateLimit(cycle, dId, force);
        if (!allowed) {
          skipped++;
          break;
        }

        const hodEmails = await getHodEmails(dId);
        if (hodEmails.length === 0) {
          skipped++;
          break;
        }

        const completeness = await computeCompleteness(cycle.id, dId);
        const subject = `[Academic Planning] Reminder: Faculty Assignments for ${deptName} (${completeness.pct}% Complete)`;
        const html = `
          <div style="font-family: sans-serif; line-height: 1.6; color: #1e293b;">
            <h2>Faculty Assignment Reminder</h2>
            <p>This is a reminder regarding faculty assignments for <strong>${deptName}</strong> in academic year <strong>${cycle.academic_year}</strong>.</p>
            <div style="background-color: #f1f5f9; padding: 15px; border-radius: 6px; margin: 15px 0;">
              <p style="margin: 0;"><strong>Progress:</strong> ${completeness.pct}% (${completeness.with_pf} of ${completeness.sections} sections assigned)</p>
              ${completeness.tbd_pf > 0 ? `<p style="margin: 5px 0 0 0; color: #d97706;">Pending TBD: ${completeness.tbd_pf}</p>` : ''}
              ${completeness.credit_mismatch > 0 ? `<p style="margin: 5px 0 0 0; color: #dc2626;">Credit mismatches: ${completeness.credit_mismatch}</p>` : ''}
            </div>
            ${workspaceLink ? `<p><a href="${workspaceLink}" style="display: inline-block; padding: 10px 20px; background-color: #2563eb; color: #ffffff; text-decoration: none; border-radius: 6px; font-weight: bold;">Continue Faculty Assignments</a></p>` : ''}
            <p style="color: #64748b; font-size: 13px;">This is an automated notification from the Academic Planning System.</p>
          </div>
        `;
        const ok = await sendMail({ to: hodEmails, subject, html });
        if (ok) sent++; else skipped++;
        break;
      }

      case 'SUBMITTED': {
        if (!dept.school_id) {
          skipped++;
          break;
        }
        const deanEmails = await getDeanEmails(dept.school_id);
        if (deanEmails.length === 0) {
          skipped++;
          break;
        }

        const completeness = await computeCompleteness(cycle.id, dId);
        const subject = `[Academic Planning] Department Plan Submitted for Review: ${deptName}`;
        const html = `
          <div style="font-family: sans-serif; line-height: 1.6; color: #1e293b;">
            <h2>Faculty Assignments Submitted for Dean Review</h2>
            <p>Faculty assignments for <strong>${deptName}</strong> (${cycle.academic_year}) have been submitted for your review by <strong>${submittedByName || 'HOD'}</strong>.</p>
            <p><strong>Total Sections:</strong> ${completeness.sections}</p>
            ${reviewLink ? `<p><a href="${reviewLink}" style="display: inline-block; padding: 10px 20px; background-color: #2563eb; color: #ffffff; text-decoration: none; border-radius: 6px; font-weight: bold;">Review Department Submission</a></p>` : ''}
            <p style="color: #64748b; font-size: 13px;">This is an automated notification from the Academic Planning System.</p>
          </div>
        `;
        const ok = await sendMail({ to: deanEmails, subject, html });
        if (ok) sent++; else skipped++;
        break;
      }

      case 'RETURNED': {
        const hodEmails = await getHodEmails(dId);
        if (hodEmails.length === 0) {
          skipped++;
          break;
        }

        const subject = `[Academic Planning] Submission Returned for Revision: ${deptName}`;
        const html = `
          <div style="font-family: sans-serif; line-height: 1.6; color: #1e293b;">
            <h2>Faculty Assignments Returned by Dean</h2>
            <p>Your faculty assignment plan for <strong>${deptName}</strong> (${cycle.academic_year}) has been returned by the Dean for revision.</p>
            <div style="background-color: #fef2f2; border-left: 4px solid #ef4444; padding: 12px 16px; margin: 15px 0;">
              <strong>Reviewer Note:</strong>
              <p style="margin: 5px 0 0 0; white-space: pre-wrap;">${note || 'Please review and adjust assignments.'}</p>
            </div>
            ${workspaceLink ? `<p><a href="${workspaceLink}" style="display: inline-block; padding: 10px 20px; background-color: #2563eb; color: #ffffff; text-decoration: none; border-radius: 6px; font-weight: bold;">Revise Assignments</a></p>` : ''}
            <p style="color: #64748b; font-size: 13px;">This is an automated notification from the Academic Planning System.</p>
          </div>
        `;
        const ok = await sendMail({ to: hodEmails, subject, html });
        if (ok) sent++; else skipped++;
        break;
      }

      case 'APPROVED': {
        const hodEmails = await getHodEmails(dId);
        if (hodEmails.length === 0) {
          skipped++;
          break;
        }

        const subject = `[Academic Planning] Submission Approved: ${deptName}`;
        const html = `
          <div style="font-family: sans-serif; line-height: 1.6; color: #1e293b;">
            <h2>Faculty Assignments Approved</h2>
            <p>The faculty assignment plan for <strong>${deptName}</strong> (${cycle.academic_year}) has been reviewed and approved by the Dean.</p>
            ${workspaceLink ? `<p><a href="${workspaceLink}" style="display: inline-block; padding: 10px 20px; background-color: #10b981; color: #ffffff; text-decoration: none; border-radius: 6px; font-weight: bold;">View Department Plan</a></p>` : ''}
            <p style="color: #64748b; font-size: 13px;">This is an automated notification from the Academic Planning System.</p>
          </div>
        `;
        const ok = await sendMail({ to: hodEmails, subject, html });
        if (ok) sent++; else skipped++;
        break;
      }

      default:
        console.warn(`[Notifier] Unknown notification kind: ${kind}`);
        skipped++;
        break;
    }
  }

  return { sent, skipped };
}

module.exports = {
  transporter,
  sendMail,
  processNotification,
};
