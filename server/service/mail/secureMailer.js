// One place for outgoing-mail security and for telling users, in plain language, why a message did not go out.
const nodemailer = require('nodemailer');

// STARTTLS is mandatory: if the connection cannot be encrypted and verified, nothing is sent.
function smtpOptions(env = process.env) {
  return {
    host: 'smtp.gmail.com',
    port: 587,
    secure: false,
    requireTLS: true,
    tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
    connectionTimeout: 20000,
    auth: { user: env.EMAIL_USER, pass: env.EMAIL_PASS },
  };
}

function createSecureTransport(env = process.env) {
  return nodemailer.createTransport(smtpOptions(env));
}

const WORKING = 'The system is working, but';

const PROBLEMS = {
  MAIL_SECURE_CONNECTION: `${WORKING} a secure connection to the email service could not be set up, so your email was not sent. Please try again in a few minutes; if it keeps happening, contact the Program Office.`,
  MAIL_SENDER_REJECTED: `${WORKING} the email service refused our sending account, so your email was not sent. Please contact the Program Office or the system administrator.`,
  MAIL_ADDRESS_REJECTED: `${WORKING} the email service rejected this email address. Please check the address, or contact the Program Office.`,
  MAIL_BUSY: `${WORKING} the email service is busy right now, so your email was not sent. Please wait a few minutes and try again.`,
  MAIL_UNREACHABLE: `${WORKING} we could not reach the email service, so your email was not sent. Please try again in a few minutes.`,
  MAIL_FAILED: `${WORKING} your email could not be sent. Please try again in a few minutes; if it keeps happening, contact the Program Office.`,
};

function classify(err) {
  const code = String(err?.code || '');
  const status = Number(err?.responseCode || 0);
  const text = String(err?.message || '');
  if (code === 'ETLS' || /certificate|STARTTLS|\bTLS\b|\bSSL\b/i.test(text)) return 'MAIL_SECURE_CONNECTION';
  if (code === 'EAUTH' && status !== 454) return 'MAIL_SENDER_REJECTED';
  if ([421, 450, 451, 452, 454].includes(status) || /too many|rate limit|quota|limit exceeded/i.test(text)) return 'MAIL_BUSY';
  if (code === 'EENVELOPE' || [501, 550, 551, 553].includes(status)) return 'MAIL_ADDRESS_REJECTED';
  if (['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS', 'ECONNREFUSED', 'ENOTFOUND'].includes(code)) return 'MAIL_UNREACHABLE';
  return 'MAIL_FAILED';
}

/** Safe-to-show description of a send failure. Never includes the mail server's own text. */
function describeMailError(err) {
  const code = classify(err);
  return { code, message: PROBLEMS[code] };
}

const PASSING = ['MAIL_SECURE_CONNECTION', 'MAIL_BUSY', 'MAIL_UNREACHABLE'];
const USE_BACKUP = [...PASSING, 'MAIL_SENDER_REJECTED'];
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Optional second sending account (EMAIL_BACKUP_USER / EMAIL_BACKUP_PASS). */
function createBackupSender(env = process.env) {
  if (!env.EMAIL_BACKUP_USER || !env.EMAIL_BACKUP_PASS) return {};
  const backup = createSecureTransport({ EMAIL_USER: env.EMAIL_BACKUP_USER, EMAIL_PASS: env.EMAIL_BACKUP_PASS });
  return { backup, backupUser: env.EMAIL_BACKUP_USER };
}

/** Send with one retry for passing faults, then the backup account. Throws the last error if nothing worked. */
async function deliver(message, { primary, backup, backupUser, wait = pause }) {
  let failure;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await primary.sendMail(message);
    } catch (err) {
      failure = err;
      if (!PASSING.includes(classify(err))) break;
      if (attempt === 0) await wait(1500);
    }
  }
  if (!backup || !USE_BACKUP.includes(classify(failure))) throw failure;
  const from = message.from ? message.from.replace(/<[^>]*>/, `<${backupUser}>`) : backupUser;
  return backup.sendMail({ ...message, from });
}

module.exports = { smtpOptions, createSecureTransport, createBackupSender, deliver, describeMailError };
