// Mail hardening: every Node transporter must refuse unencrypted delivery, and a rejected send must turn
// into a plain-language message that tells the user the system itself is working.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { smtpOptions, describeMailError } = require('../service/mail/secureMailer');

test('transport requires STARTTLS, TLS 1.2+ and keeps certificate checking on', () => {
  const o = smtpOptions({ EMAIL_USER: 'sender@example.test', EMAIL_PASS: 'x' });
  assert.strictEqual(o.host, 'smtp.gmail.com');
  assert.strictEqual(o.port, 587);
  assert.strictEqual(o.secure, false);
  assert.strictEqual(o.requireTLS, true);
  assert.strictEqual(o.tls.minVersion, 'TLSv1.2');
  assert.notStrictEqual(o.tls.rejectUnauthorized, false);
  assert.deepStrictEqual(o.auth, { user: 'sender@example.test', pass: 'x' });
  assert.ok(o.connectionTimeout > 0 && o.connectionTimeout <= 30000);
});

const cases = [
  ['certificate rejected', { code: 'ESOCKET', message: 'self-signed certificate in certificate chain' }, 'MAIL_SECURE_CONNECTION', /secure connection/i],
  ['STARTTLS unavailable', { code: 'ETLS', message: 'Error upgrading connection with STARTTLS' }, 'MAIL_SECURE_CONNECTION', /secure connection/i],
  ['sender login refused', { code: 'EAUTH', responseCode: 535, message: 'Invalid login: 535 5.7.8' }, 'MAIL_SENDER_REJECTED', /program office|administrator/i],
  ['recipient refused', { code: 'EENVELOPE', responseCode: 550, message: '550 5.1.1 no such user' }, 'MAIL_ADDRESS_REJECTED', /email address/i],
  ['daily limit', { code: 'EMESSAGE', responseCode: 454, message: '454 4.7.0 Too many login attempts' }, 'MAIL_BUSY', /busy/i],
  ['network timeout', { code: 'ETIMEDOUT', message: 'Connection timeout' }, 'MAIL_UNREACHABLE', /could not reach/i],
  ['unknown failure', { message: 'boom' }, 'MAIL_FAILED', /could not be sent/i],
];

for (const [name, err, code, pattern] of cases) {
  test(`friendly message: ${name}`, () => {
    const p = describeMailError(err);
    assert.strictEqual(p.code, code);
    assert.match(p.message, pattern);
    assert.match(p.message, /system is working/i);
    assert.ok(!p.message.includes(err.message), 'raw server text must not leak to the user');
  });
}

test('describeMailError copes with a missing error object', () => {
  assert.strictEqual(describeMailError(undefined).code, 'MAIL_FAILED');
});

// Source contract: nobody builds their own (weaker) transport, and the login flows reply with the friendly text.
const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const MAIL_USERS = [
  'modules/documents/controllers/pdfController.js',
  'modules/operations/controllers/taskController.js',
  'modules/people/controllers/authController.js',
  'service/planning/notifier.js',
  'scripts/legacy/AdminInfo.js',
];

test('every sender uses the shared secure transport', () => {
  for (const file of MAIL_USERS) {
    const src = read(file);
    assert.ok(!src.includes('nodemailer.createTransport'), `${file} builds its own transport`);
    assert.ok(src.includes('createSecureTransport()'), `${file} does not use createSecureTransport`);
  }
});

test('login and verification replies explain a mail failure in plain language', () => {
  const src = read('modules/people/controllers/authController.js');
  assert.ok(!src.includes("json({ message: 'Failed to send verification email'"), 'bare error reply still present');
  assert.strictEqual(src.split('...mail.problem').length - 1, 1); // login
  assert.strictEqual(src.split('json(mail.problem)').length - 1, 1); // resend
  assert.strictEqual(src.split('json(mailResult?.problem || CODE_NOT_SENT)').length - 1, 2);
});

test('the sports sync verifies the mail server certificate', () => {
  const src = read('sports_sync.py');
  assert.ok(src.includes('server.starttls(context=ssl.create_default_context())'));
  assert.ok(/^import ssl$/m.test(src.replace(/\r/g, '')));
});
