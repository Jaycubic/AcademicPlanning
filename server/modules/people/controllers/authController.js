// controllers/authController.js
const { User, Role, RoleSetting } = require('../../../models');
const redisClient = require('../../../utils/redisClient');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const { google } = require('googleapis');
const { createSecureTransport, createBackupSender, deliver, describeMailError } = require('../../../service/mail/secureMailer');
const { createOtpPolicy, sendThenSave, RESEND_COOLDOWN_SECONDS } = require('../../../service/auth/otpPolicy');
const { createAuthenticatorFallback, checkTotp } = require('../../../service/auth/authenticatorFallback');
const speakeasy = require('speakeasy');
const crypto = require('crypto');
const CryptoJS = require('crypto-js');
require('dotenv').config();

// Redis client setup
// Google OAuth2 setup
const oAuth2Client = new google.auth.OAuth2(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
  process.env.GOOGLE_REDIRECT_URI
);

const POAMS_GMAIL_ACCOUNT = 'poams@flame.edu.in';
const BASIC_GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
  'openid',
];

function getGoogleScopes(roleName, email, isVerificationFallback = false) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (roleName === 'user' && normalizedEmail === POAMS_GMAIL_ACCOUNT) {
    return [...BASIC_GOOGLE_SCOPES, 'https://www.googleapis.com/auth/gmail.readonly'];
  }

  if (normalizedEmail === 'recruitments@flame.edu.in') {
    if (isVerificationFallback) {
      return [
        'https://www.googleapis.com/auth/userinfo.email',
        'https://www.googleapis.com/auth/userinfo.profile',
        'https://www.googleapis.com/auth/gmail.readonly',
        'https://www.googleapis.com/auth/spreadsheets',
        'https://www.googleapis.com/auth/calendar',
        'https://www.googleapis.com/auth/drive.readonly',
        'https://www.googleapis.com/auth/forms.responses.readonly',
      ];
    }
    return [
      'https://www.googleapis.com/auth/userinfo.email',
      'https://www.googleapis.com/auth/userinfo.profile',
      'https://mail.google.com/',
      'https://www.googleapis.com/auth/gmail.modify',
      'https://www.googleapis.com/auth/gmail.compose',
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/spreadsheets',
      'https://www.googleapis.com/auth/calendar',
      'https://www.googleapis.com/auth/drive',
      'https://www.googleapis.com/auth/forms.responses.readonly',
    ];
  }

  return BASIC_GOOGLE_SCOPES;
}

// Nodemailer transporter setup
const transporter = createSecureTransport();
const backupSender = createBackupSender();

const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

// Generate alphanumeric verification code
const generateVerificationCode = (length = 6) => {
  let result = '';
  const bytes = crypto.randomBytes(length);
  for (let i = 0; i < length; i++) {
    result += characters[bytes[i] % characters.length];
  }
  return result;
};

// Reply used when no code went out although no send was attempted (account not eligible for a code).
const CODE_NOT_SENT = { message: 'Failed to send verification email' };

// Send verification email
const sendVerificationEmail = async (email, code) => {
  try {
    await deliver({
      from: `"FLAME AMS" <${process.env.EMAIL_USER}>`,
      to: email,
      subject: 'Your Verification Code',
      html: `
        <h2>FLAME AMS Verification Code</h2>
        <p>Your verification code is: <strong>${code}</strong></p>
        <p>This code will expire in 10 minutes.</p>
        <p>If you did not request this, please ignore this email.</p>
      `,
    }, { primary: transporter, ...backupSender });
    return { ok: true };
  } catch (error) {
    console.error('❌ Email sending error:', error);
    // Plain-language reason for the user; the technical detail stays in the log above.
    return { ok: false, problem: describeMailError(error) };
  }
};

// Generate 2FA secret
const generate2FASecret = () => {
  return speakeasy.generateSecret({ length: 20 });
};

// Fetch 2FA setting from RoleSetting based on role_id
const get2FASettingForRole = async (roleId) => {
  const setting = await RoleSetting.findOne({
    where: {
      role_id: roleId,
      setting_key: '2fa_enabled'
    }
  });
  return setting ? setting.setting_value === 'true' : false;
};

// Verify 2FA code
const verify2FACode = (secret, code) => {
  return speakeasy.totp.verify({
    secret: secret.base32,
    encoding: 'base32',
    token: code,
    window: 1,
  });
};

// Token issuance, device fingerprint (v2) and single-session tracking live in ../security/*

const MAX_LOGIN_ATTEMPTS = 5;
const LOGIN_LOCK_TIME = 7200; // 2 hours in seconds
const MAX_VERIFY_ATTEMPTS = 5;
const VERIFY_LOCK_TIME = 7200; // 2 hours
const MAX_2FA_ATTEMPTS = 5;
const _2FA_LOCK_TIME = 7200; // 2 hours

const { defaultIssuer: tokenIssuer } = require('../../../security/tokenIssuer');
const { defaultRegistry } = require('../../../security/sessionRegistry');

const otpPolicy = createOtpPolicy(redisClient);
const adminFallback = createAuthenticatorFallback({
  redis: redisClient,
  findUser: (id) => User.findByPk(id),
  findRoleName: async (user) => (await Role.findByPk(user.role_id))?.name || null,
});

const hasLiveCode = (user) => Boolean(user.verification_token && user.token_expires && new Date() < user.token_expires);
const waitMessage = (seconds) => `Please wait ${seconds} seconds before asking for another code.`;

// Email a fresh code, at most once per cooldown. The stored code changes only if the email actually left.
async function issueEmailCode(user, to) {
  const slot = await otpPolicy.reserve(user.id);
  if (!slot.ok) return { ok: false, cooling: true, retryAfter: slot.retryAfter };
  const code = generateVerificationCode();
  const hashedCode = await bcrypt.hash(code, 10);
  const mail = await sendThenSave({
    send: () => sendVerificationEmail(to, code),
    save: () => user.update({ verification_token: hashedCode, token_expires: new Date(Date.now() + 10 * 60 * 1000), updated_at: new Date() }),
  });
  if (!mail.ok) await otpPolicy.release(user.id);
  return mail;
}

const authController = {
  async register(req, res) {
    try {
      const { username, email, password } = req.body;
      if (!username || !email || !password) {
        return res.status(400).json({ message: 'All fields are required' });
      }
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email)) {
        return res.status(400).json({ message: 'Invalid email format' });
      }
      const existingUser = await User.findOne({ where: { email } });
      if (existingUser) {
        return res.status(400).json({ message: 'User already exists' });
      }
      const defaultRole = await Role.findOne({ where: { name: 'user' } });
      if (!defaultRole) {
        return res.status(500).json({ message: 'Default role not found' });
      }
      const hashedPassword = await bcrypt.hash(password, 10);
      const user = await User.create({
        username,
        email,
        password: hashedPassword,
        role_id: defaultRole.id,
        created_at: new Date(),
        updated_at: new Date()
      });
      res.status(201).json({ message: 'User registered successfully' });
    } catch (error) {
      console.error('Register error:', error);
      res.status(500).json({ message: 'Error registering user', error: error.message });
    }
  },

  async login(req, res) {
    try {
      const { email, password } = req.body;
      console.log('Login attempt for email:', email);
      if (!email) {
        console.log('Email is required');
        return res.status(400).json({ message: 'Email is required' });
      }
      const lockKey = `lock:login:${email.toLowerCase()}`;
      const isLocked = await redisClient.exists(lockKey);
      if (isLocked) {
        console.log('Account locked for email:', email);
        return res.status(403).json({ message: 'Account locked due to multiple failed attempts.' });
      }
      console.log('Searching for user with email:', email);
      const user = await User.findOne({
        where: { email }
      });
      console.log('User found:', !!user);
      if (user) {
        console.log('User role_id:', user.role_id);
      }
      const attemptKey = `attempt:login:${email.toLowerCase()}`;
      if (!user || user.is_active === false) {
        console.log('No active user for email:', email);
        // Mitigate timing attacks
        await bcrypt.compare('dummy', '$2b$10$dummyhash');
        let attempts = await redisClient.incr(attemptKey);
        if (attempts === 1) {
          await redisClient.expire(attemptKey, 3600);
        }
        if (attempts >= MAX_LOGIN_ATTEMPTS) {
          await redisClient.set(lockKey, 'locked', { EX: LOGIN_LOCK_TIME });
          await redisClient.del(attemptKey);
          console.log('Locked account after max attempts for email:', email);
        }
        return res.status(401).json({ message: 'Invalid credentials' });
      }
      const role = await Role.findByPk(user.role_id);
      console.log('Loaded Role:', role ? role.name : 'null');
      if (!role) {
        console.log('Role not found for id:', user.role_id);
        let attempts = await redisClient.incr(attemptKey);
        if (attempts === 1) {
          await redisClient.expire(attemptKey, 3600);
        }
        if (attempts >= MAX_LOGIN_ATTEMPTS) {
          await redisClient.set(lockKey, 'locked', { EX: LOGIN_LOCK_TIME });
          await redisClient.del(attemptKey);
          console.log('Locked account after max attempts for email:', email);
        }
        return res.status(401).json({ message: 'Invalid credentials' });
      }
      console.log('User role:', role.name);
      if (role.name !== 'admin' && role.name !== 'SportsVisitingFaculty' && role.name !== 'SportsFaculty' && role.name !== 'SportsSuperAdmin' && role.name !== 'Visiting Faculty') {
        console.log('Google sign-in required for role:', role.name);
        const deviceId = req.body.deviceId || 'unknown';
        const isSportsSecretary = role.name === 'SportsSecretary';
        const gmailScopeRequired =
          role.name === 'user' &&
          String(user.email || '').trim().toLowerCase() === POAMS_GMAIL_ACCOUNT;
        const scopes = getGoogleScopes(role.name, user.email);
        const authUrl = oAuth2Client.generateAuthUrl({
          access_type: 'offline',
          prompt: 'consent',
          include_granted_scopes: true,
          login_hint: user.email,
          scope: scopes,
          state: JSON.stringify({
            googleSignIn: true,
            deviceId,
            isSportsSecretary,
            gmailScopeRequired,
          })
        });
        return res.json({ message: 'redirect', url: authUrl });
      }
      if (role.name === 'admin' || role.name === 'SportsVisitingFaculty' || role.name === 'SportsFaculty' || role.name === 'SportsSuperAdmin' || role.name === 'Visiting Faculty') {
        if (!password) {
          console.log('Password required for role:', role.name);
          return res.status(400).json({ message: 'Password required.' });
        }
        if (!user.password) {
          console.log('User has no password set:', user.id);
          return res.status(400).json({ message: 'Password not set. Contact administrator.' });
        }
        const isValidPassword = await bcrypt.compare(password, user.password);
        console.log('Hashed password comparison result:', isValidPassword);
        if (!isValidPassword) {
          console.log('Invalid password for user:', user.id);
          let attempts = await redisClient.incr(attemptKey);
          if (attempts === 1) {
            await redisClient.expire(attemptKey, 3600);
          }
          if (attempts >= MAX_LOGIN_ATTEMPTS) {
            await redisClient.set(lockKey, 'locked', { EX: LOGIN_LOCK_TIME });
            await redisClient.del(attemptKey);
            console.log('Locked account after max attempts for email:', email);
          }
          return res.status(401).json({ message: 'Invalid credentials' });
        }
        // Reset attempts on success
        await redisClient.del(attemptKey);
        console.log('Successful password validation for user:', user.id);
        // Password accepted: an admin with an authenticator app may use it if the emailed code cannot be used.
        const fallback = await adminFallback.offer(user, role.name);
        const mail = await issueEmailCode(user, email);
        if (mail.cooling && !hasLiveCode(user)) {
          return res.status(429).json({ message: waitMessage(mail.retryAfter), retryAfter: mail.retryAfter, userId: user.id, ...fallback });
        }
        if (!mail.ok && !mail.cooling) {
          console.log('Failed to send verification email for user:', user.id);
          return res.status(500).json({ ...mail.problem, userId: user.id, ...fallback });
        }
        return res.json({
          message: 'verify',
          email,
          userId: user.id,
          resendAfter: mail.cooling ? mail.retryAfter : RESEND_COOLDOWN_SECONDS,
          ...fallback,
        });
      } else {
        console.log('Unsupported role for login method:', role.name);
        return res.status(403).json({ message: 'Invalid login method.' });
      }
    } catch (error) {
      console.error('Login error:', error.stack || error);
      res.status(500).json({ message: 'Error logging in', error: error.message });
    }
  },

  async verifyCode(req, res) {
    const { userId, code } = req.body;
    if (!userId || !code) {
      return res.status(400).json({ message: 'User ID and code are required' });
    }
    try {
      const lockKey = `lock:verify:${userId}`;
      const isLocked = await redisClient.exists(lockKey);
      if (isLocked) {
        return res.status(403).json({ message: 'Too many failed attempts. Please try again in 2 hours.' });
      }
      const user = await User.findByPk(userId);
      if (!user) {
        return res.status(404).json({ message: 'User not found' });
      }
      if (user.is_active === false) {
        return res.status(403).json({ message: 'This account is not active. Please contact the Program Office.' });
      }
      const role = await Role.findByPk(user.role_id);
      if (!role) {
        return res.status(404).json({ message: 'Role not found' });
      }
      const attemptKey = `attempt:verify:${userId}`;
      if (!user.verification_token || !(await bcrypt.compare(code, user.verification_token))) {
        let attempts = await redisClient.incr(attemptKey);
        if (attempts === 1) {
          await redisClient.expire(attemptKey, 3600);
        }
        if (attempts >= MAX_VERIFY_ATTEMPTS) {
          await redisClient.set(lockKey, 'locked', { EX: VERIFY_LOCK_TIME });
          await redisClient.del(attemptKey);
        }
        return res.status(401).json({ message: 'Invalid verification code' });
      }
      if (!user.token_expires || new Date() > user.token_expires) {
        return res.status(401).json({ message: 'Verification code has expired' });
      }
      // Reset attempts on success
      await redisClient.del(attemptKey);
      await otpPolicy.release(user.id);
      await user.update({
        verification_token: null,
        token_expires: null,
        updated_at: new Date()
      });
      if (role.name === 'admin' || role.name === 'SportsVisitingFaculty' || role.name === 'SportsFaculty' || role.name === 'SportsSuperAdmin' || role.name === 'Visiting Faculty') {
        const is2FAEnabled = await get2FASettingForRole(user.role_id);
        if (is2FAEnabled) {
          if (!user.two_fa_setup) {
            const secret = generate2FASecret();
            await user.update({ two_fa_secret: secret.base32, updated_at: new Date() });
            await otpPolicy.openStep('2fa', user.id);
            return res.json({ message: '2fa_setup', userId: user.id, secret: secret.base32 });
          }
          await otpPolicy.openStep('2fa', user.id);
          return res.json({ message: '2fa_required', userId: user.id });
        }
        if (!process.env.JWT_SECRET) {
          console.error('JWT_SECRET is not set');
          return res.status(500).json({ message: 'Server configuration error: JWT_SECRET is missing' });
        }
        const { encryptedToken, exp, refreshToken } = await tokenIssuer().issueLoginSession(user, role.name, req);
        res.cookie('refreshToken', refreshToken, {
          httpOnly: true,
          secure: true,
          sameSite: 'strict',
          maxAge: 604800000 // 7 days in ms
        });
        res.cookie('accessToken', encryptedToken, {
          httpOnly: true,
          secure: true,
          sameSite: 'strict',
          maxAge: (exp * 1000 - Date.now())
        });
        return res.json({
          message: 'success',
          expiresAt: exp,
          user: {
            id: user.id,
            username: user.username,
            email: user.email,
            role: role.name,
          },
        });
      } else {
        return res.status(403).json({ message: 'Invalid login method.' });
      }
    } catch (error) {
      console.error('Verify code error:', error);
      res.status(500).json({ message: 'Error verifying code', error: error.message });
    }
  },

  async resendVerificationCode(req, res) {
    const { userId } = req.body;
    if (!userId) {
      return res.status(400).json({ message: 'User ID is required' });
    }
    try {
      const user = await User.findByPk(userId);
      if (!user) {
        return res.status(404).json({ message: 'User not found' });
      }
      if (user.is_active === false) {
        return res.status(403).json({ message: 'This account is not active. Please contact the Program Office.' });
      }
      const mail = await issueEmailCode(user, user.email);
      if (mail.cooling) {
        return res.status(429).json({ message: waitMessage(mail.retryAfter), retryAfter: mail.retryAfter });
      }
      if (!mail.ok) {
        return res.status(500).json(mail.problem);
      }
      return res.json({ message: 'Verification code resent successfully', resendAfter: RESEND_COOLDOWN_SECONDS });
    } catch (error) {
      console.error('Resend verification code error:', error);
      res.status(500).json({ message: 'Error resending verification code', error: error.message });
    }
  },

  async verify2FA(req, res) {
    const { userId, code } = req.body;
    try {
      const lockKey = `lock:2fa:${userId}`;
      const isLocked = await redisClient.exists(lockKey);
      if (isLocked) {
        return res.status(403).json({ message: 'Too many failed attempts. Please try again in 2 hours.' });
      }
      if (!(await otpPolicy.stepIsOpen('2fa', userId))) {
        return res.status(401).json({ message: 'This sign-in attempt has expired. Please enter your password and email code again.' });
      }
      const user = await User.findByPk(userId);
      if (!user) {
        return res.status(404).json({ message: 'User not found' });
      }
      const role = await Role.findByPk(user.role_id);
      if (!role) {
        return res.status(404).json({ message: 'Role not found' });
      }
      const attemptKey = `attempt:2fa:${userId}`;
      const verified = verify2FACode({ base32: user.two_fa_secret }, code);
      if (!verified) {
        let attempts = await redisClient.incr(attemptKey);
        if (attempts === 1) {
          await redisClient.expire(attemptKey, 3600);
        }
        if (attempts >= MAX_2FA_ATTEMPTS) {
          await redisClient.set(lockKey, 'locked', { EX: _2FA_LOCK_TIME });
          await redisClient.del(attemptKey);
        }
        return res.status(401).json({ message: 'Invalid 2FA code' });
      }
      // Reset attempts on success
      await redisClient.del(attemptKey);
      await otpPolicy.closeStep('2fa', userId);
      if (!user.two_fa_setup) {
        await user.update({ two_fa_setup: true, updated_at: new Date() });
      }
      if (!process.env.JWT_SECRET) {
        console.error('JWT_SECRET is not set');
        return res.status(500).json({ message: 'Server configuration error: JWT_SECRET is missing' });
      }
      const { encryptedToken, exp, refreshToken } = await tokenIssuer().issueLoginSession(user, role.name, req);
      res.cookie('refreshToken', refreshToken, {
        httpOnly: true,
        secure: true,
        sameSite: 'strict',
        maxAge: 604800000 // 7 days in ms
      });
      res.cookie('accessToken', encryptedToken, {
        httpOnly: true,
        secure: true,
        sameSite: 'strict',
        maxAge: (exp * 1000 - Date.now())
      });
      return res.json({
        message: 'success',
        expiresAt: exp,
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          role: role.name,
        },
      });
    } catch (error) {
      console.error('Verify 2FA error:', error);
      res.status(500).json({ message: 'Error verifying 2FA', error: error.message });
    }
  },

  async verifyAuthenticatorFallback(req, res) {
    try {
      const { ticket, code } = req.body;
      if (!ticket || !code) {
        return res.status(400).json({ message: 'Authenticator code is required' });
      }
      const result = await adminFallback.verify(ticket, String(code));
      if (!result.ok) {
        return res.status(result.status).json({ message: result.message });
      }
      const { user, roleName } = result;
      await otpPolicy.release(user.id);
      await user.update({ verification_token: null, token_expires: null, updated_at: new Date() });
      console.log('Admin signed in with the authenticator fallback:', user.id);
      const { encryptedToken, exp, refreshToken } = await tokenIssuer().issueLoginSession(user, roleName, req);
      res.cookie('refreshToken', refreshToken, { httpOnly: true, secure: true, sameSite: 'strict', maxAge: 604800000 });
      res.cookie('accessToken', encryptedToken, { httpOnly: true, secure: true, sameSite: 'strict', maxAge: (exp * 1000 - Date.now()) });
      return res.json({ message: 'success', expiresAt: exp, user: { id: user.id, username: user.username, email: user.email, role: roleName } });
    } catch (error) {
      console.error('Authenticator fallback error:', error);
      res.status(500).json({ message: 'Error verifying authenticator code' });
    }
  },

  async authenticatorStatus(req, res) {
    try {
      const user = await User.findByPk(req.user.userId);
      return res.json({ configured: Boolean(user?.two_fa_setup) });
    } catch (error) {
      res.status(500).json({ message: 'Could not read authenticator status' });
    }
  },

  // The password is asked again so that an unattended session cannot attach someone else's phone.
  async authenticatorSetup(req, res) {
    try {
      const user = await User.findByPk(req.user.userId);
      const { password } = req.body;
      if (!user || !user.password || !password || !(await bcrypt.compare(password, user.password))) {
        return res.status(401).json({ message: 'Password is incorrect' });
      }
      const secret = generate2FASecret().base32;
      await redisClient.set(`otp:enrol:${user.id}`, secret, { EX: 600 });
      const otpauthUrl = `otpauth://totp/FLAME%20STS:${encodeURIComponent(user.email)}?secret=${secret}&issuer=FLAME%20STS`;
      return res.json({ secret, otpauthUrl });
    } catch (error) {
      console.error('Authenticator setup error:', error);
      res.status(500).json({ message: 'Could not start authenticator setup' });
    }
  },

  async authenticatorConfirm(req, res) {
    try {
      const key = `otp:enrol:${req.user.userId}`;
      const secret = await redisClient.get(key);
      if (!secret) {
        return res.status(400).json({ message: 'Setup expired. Please start again.' });
      }
      if (!checkTotp(secret, req.body.code)) {
        return res.status(400).json({ message: 'That code does not match. Check the app and try again.' });
      }
      const user = await User.findByPk(req.user.userId);
      await user.update({ two_fa_secret: secret, two_fa_setup: true, updated_at: new Date() });
      await redisClient.del(key);
      return res.json({ message: 'Authenticator app is set up', configured: true });
    } catch (error) {
      console.error('Authenticator confirm error:', error);
      res.status(500).json({ message: 'Could not confirm the authenticator' });
    }
  },

  async refresh(req, res) {
    const refreshToken = req.cookies.refreshToken;
    if (!refreshToken) {
      return res.status(400).json({ message: 'Refresh token is required' });
    }
    try {
      const check = await tokenIssuer().validateRefresh(refreshToken, req);
      if (!check.ok) {
        return res.status(check.status).json({ message: check.message, code: check.code });
      }
      const parsed = check.stored;
      const userId = parsed.userId;
      const user = await User.findByPk(userId);
      if (!user) {
        return res.status(404).json({ message: 'User not found' });
      }
      const role = await Role.findByPk(user.role_id);
      if (!role) {
        return res.status(404).json({ message: 'Role not found' });
      }
      if (role.name !== 'admin' && role.name !== 'SportsVisitingFaculty' && role.name !== 'SportsFaculty' && role.name !== 'SportsSuperAdmin' && role.name !== 'Visiting Faculty') {
        if (!user.access_token || new Date() > user.expiry_date) {
          if (!user.refresh_token) {
            return res.status(401).json({ message: 'No Google authorization. Please log in again.' });
          }
          oAuth2Client.setCredentials({ refresh_token: user.refresh_token });
          try {
            const refreshRes = await oAuth2Client.refreshAccessToken();
            const creds = refreshRes?.credentials || refreshRes?.tokens || refreshRes;
            if (creds && creds.access_token) {
              await user.update({
                access_token: creds.access_token,
                refresh_token: creds.refresh_token || user.refresh_token,
                expiry_date: creds.expiry_date ? new Date(creds.expiry_date) : null,
                updated_at: new Date()
              });
            }
          } catch (refreshError) {
            console.error('Failed to refresh Google token:', refreshError);
            if (role.name !== 'SportsSecretary') {
              return res.status(401).json({ message: 'Google authorization expired. Please log in again.' });
            }
          }
        }
      }
      const { encryptedToken, exp, refreshToken: newRefreshToken } = await tokenIssuer().rotateSession(user, role.name, req, parsed, refreshToken);
      res.cookie('refreshToken', newRefreshToken, {
        httpOnly: true,
        secure: true,
        sameSite: 'strict',
        maxAge: 604800000 // 7 days in ms
      });
      res.cookie('accessToken', encryptedToken, {
        httpOnly: true,
        secure: true,
        sameSite: 'strict',
        maxAge: (exp * 1000 - Date.now())
      });
      return res.json({
        message: 'success',
        expiresAt: exp,
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          role: role.name,
        },
      });
    } catch (error) {
      console.error('Refresh error:', error);
      res.status(500).json({ message: 'Error refreshing token', error: error.message });
    }
  },

  async googleSignIn(req, res) {
    const deviceId = req.query.deviceId || 'unknown';
    const email = req.query.email || null;
    let isSportsSecretary = req.query.role === 'SportsSecretary';
    let requestedRoleName = null;

    // ── Silent auth: if email provided, try using stored refresh token ──
    if (email) {
      try {
        const user = await User.findOne({ where: { email } });
        if (user && user.is_active !== false) {
          const role = await Role.findByPk(user.role_id);
          requestedRoleName = role?.name || null;
          if (role && role.name === 'SportsSecretary') {
            isSportsSecretary = true;
          }
          if (user.refresh_token && role && role.name !== 'admin' && role.name !== 'SportsVisitingFaculty' && role.name !== 'SportsFaculty' && role.name !== 'SportsSuperAdmin' && role.name !== 'Visiting Faculty') {
            // Try to refresh the Google access token silently
            const silentClient = new google.auth.OAuth2(
              process.env.GOOGLE_CLIENT_ID,
              process.env.GOOGLE_CLIENT_SECRET,
              process.env.GOOGLE_REDIRECT_URI
            );
            silentClient.setCredentials({ refresh_token: user.refresh_token });
            try {
              const { credentials } = await silentClient.refreshAccessToken();
              const needsGmailReadonly =
                role.name === 'user' &&
                String(user.email || '').trim().toLowerCase() === POAMS_GMAIL_ACCOUNT;
              const grantedScopes = needsGmailReadonly && credentials.access_token
                ? await silentClient.getTokenInfo(credentials.access_token)
                : null;
              const hasGmailReadonly = !needsGmailReadonly ||
                grantedScopes?.scopes?.includes('https://www.googleapis.com/auth/gmail.readonly');

              if (hasGmailReadonly) {
                await user.update({
                  access_token: credentials.access_token,
                  refresh_token: credentials.refresh_token || user.refresh_token,
                  expiry_date: credentials.expiry_date ? new Date(credentials.expiry_date) : null,
                  updated_at: new Date()
                });
                const { encryptedToken, exp, refreshToken } = await tokenIssuer().issueLoginSession(user, role.name, req, deviceId);
                res.cookie('refreshToken', refreshToken, {
                  httpOnly: true,
                  secure: true,
                  sameSite: 'strict',
                  maxAge: 604800000
                });
                res.cookie('accessToken', encryptedToken, {
                  httpOnly: true,
                  secure: true,
                  sameSite: 'strict',
                  maxAge: (exp * 1000 - Date.now())
                });
                console.log('Silent Google auth succeeded for:', email);
                return res.json({
                  message: 'success',
                  token: encryptedToken,
                  expiresAt: exp,
                  user: {
                    id: user.id,
                    username: user.username,
                    email: user.email,
                    role: role.name,
                  },
                });
              }
              console.log('Requesting Google consent to add Gmail readonly for:', email);
            } catch (refreshErr) {
              console.log('Silent auth refresh failed for', email, '- falling through to OAuth redirect:', refreshErr.message);
              // Fall through to standard OAuth flow
            }
          }
        }
      } catch (lookupErr) {
        console.error('Silent auth lookup error:', lookupErr.message);
        // Fall through to standard OAuth flow
      }
    }

    // ── Standard OAuth flow: redirect to Google consent ──
    const isRecruitmentRequest =
      req.query.role === 'recruitment' || req.query.scope === 'recruitment';
    const scopes = isRecruitmentRequest
      ? getGoogleScopes(null, 'recruitments@flame.edu.in')
      : getGoogleScopes(requestedRoleName, email);

    const authUrlOptions = {
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: true,
      scope: scopes,
      state: JSON.stringify({
        googleSignIn: true,
        deviceId,
        isSportsSecretary,
        gmailScopeRequired:
          requestedRoleName === 'user' &&
          String(email || '').trim().toLowerCase() === POAMS_GMAIL_ACCOUNT,
      })
    };

    if (email) {
      authUrlOptions.login_hint = email;
    }

    const authUrl = oAuth2Client.generateAuthUrl(authUrlOptions);
    res.json({ url: authUrl });
  },
  async googleCallback(req, res) {
    const { code, state } = req.query;
    if (!code) {
      return res.status(400).json({ message: 'Missing code in callback' });
    }
    try {
      const stateObj = JSON.parse(state);
      const deviceId = stateObj.deviceId || 'unknown';
      const { tokens } = await oAuth2Client.getToken(code);
      oAuth2Client.setCredentials(tokens);
      const oauth2 = google.oauth2({ version: 'v2', auth: oAuth2Client });
      const userInfo = await oauth2.userinfo.get();
      const googleEmail = userInfo.data.email;
      const user = await User.findOne({ where: { email: googleEmail } });
      if (!user || user.is_active === false) {
        const errorMessage = 'Email not found. Please contact administrators for registration';
        return res.redirect(`${process.env.FRONTEND_URL}/login?error=${encodeURIComponent(errorMessage)}`);
      }
      const role = await Role.findByPk(user.role_id);
      if (!role) {
        const errorMessage = 'Role not found for user';
        return res.redirect(`${process.env.FRONTEND_URL}/login?error=${encodeURIComponent(errorMessage)}`);
      }
      if (role.name === 'admin' || role.name === 'SportsVisitingFaculty' || role.name === 'SportsFaculty' || role.name === 'SportsSuperAdmin' || role.name === 'Visiting Faculty') {
        const errorMessage = 'Cannot use Google Sign-In.';
        return res.redirect(`${process.env.FRONTEND_URL}/login?error=${encodeURIComponent(errorMessage)}`);
      }
      const needsGmailReadonly =
        role.name === 'user' &&
        String(user.email || '').trim().toLowerCase() === POAMS_GMAIL_ACCOUNT;
      if (needsGmailReadonly) {
        const grantedScopeValues = String(tokens.scope || '').split(/\s+/).filter(Boolean);
        if (!grantedScopeValues.includes('https://www.googleapis.com/auth/gmail.readonly')) {
          const tokenInfo = await oAuth2Client.getTokenInfo(tokens.access_token);
          grantedScopeValues.push(...(tokenInfo.scopes || []));
        }
        const grantedScopes = new Set(grantedScopeValues);
        if (!grantedScopes.has('https://www.googleapis.com/auth/gmail.readonly')) {
          if (stateObj.gmailScopeRequired) {
            const errorMessage = 'Gmail readonly access was not granted to poams@flame.edu.in.';
            return res.redirect(`${process.env.FRONTEND_URL}/login?error=${encodeURIComponent(errorMessage)}`);
          }
          const authUrl = oAuth2Client.generateAuthUrl({
            access_type: 'offline',
            prompt: 'consent',
            include_granted_scopes: true,
            login_hint: POAMS_GMAIL_ACCOUNT,
            scope: getGoogleScopes(role.name, user.email),
            state: JSON.stringify({
              googleSignIn: true,
              deviceId,
              isSportsSecretary: false,
              gmailScopeRequired: true,
            }),
          });
          return res.redirect(authUrl);
        }
        if (stateObj.gmailScopeRequired && !tokens.refresh_token) {
          const errorMessage =
            'Google did not issue a new POAMS refresh token. Revoke this application’s access in the POAMS Google Account, then sign in again and grant Gmail readonly access.';
          return res.redirect(`${process.env.FRONTEND_URL}/login?error=${encodeURIComponent(errorMessage)}`);
        }
      }
      await user.update({
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token || user.refresh_token,
        expiry_date: tokens.expiry_date ? new Date(tokens.expiry_date) : null,
        updated_at: new Date()
      });
      if (!process.env.JWT_SECRET) {
        console.error('JWT_SECRET is not set');
        return res.status(500).json({ message: 'Server configuration error: JWT_SECRET is missing' });
      }
      const { encryptedToken, exp, refreshToken } = await tokenIssuer().issueLoginSession(user, role.name, req, deviceId);
      res.cookie('refreshToken', refreshToken, {
        httpOnly: true,
        secure: true,
        sameSite: 'strict',
        maxAge: 604800000 // 7 days in ms
      });
      res.cookie('accessToken', encryptedToken, {
        httpOnly: true,
        secure: true,
        sameSite: 'strict',
        maxAge: (exp * 1000 - Date.now())
      });
      const frontendUrl = process.env.FRONTEND_URL || 'https://flameprogramoffice.in:3030';
      const userData = encodeURIComponent(JSON.stringify({
        id: user.id,
        username: user.username,
        email: user.email,
        role: role.name,
      }));
      return res.redirect(
        302,
        `${frontendUrl}/login?expiresAt=${exp}&user=${userData}&token=${encodeURIComponent(encryptedToken)}`
      );
    } catch (error) {
      console.error('Google callback error:', error);
      res.status(500).json({ message: 'Error in Google callback', error: error.message });
    }
  },

  // GET /api/auth/session - the caller's own active session and recent sign-in events (no raw device ids).
  async getSession(req, res) {
    try {
      const reg = defaultRegistry();
      const [current, events] = await Promise.all([reg.current(req.user.userId), reg.recentEvents(req.user.userId, 20)]);
      return res.json({ thisSessionId: req.user.sid || null, current, events, singleSession: reg.enforced(req.user.role) });
    } catch (error) {
      return res.status(500).json({ message: 'Could not load session information' });
    }
  },

  async logout(req, res) {
    const encryptedToken = req.cookies.accessToken;
    const refreshToken = req.cookies.refreshToken;
    try {
      if (encryptedToken) {
        const bytes = CryptoJS.AES.decrypt(encryptedToken, process.env.TOKEN_ENCRYPTION_KEY);
        const token = bytes.toString(CryptoJS.enc.Utf8);
        if (token) {
          const decoded = jwt.decode(token);
          if (decoded && decoded.exp) {
            const currentTime = Math.floor(Date.now() / 1000);
            const ttl = decoded.exp - currentTime;
            if (ttl > 0) {
              await redisClient.set(token, 'revoked', { EX: ttl });
            }
          }
        }
      }
      if (refreshToken) {
        await redisClient.del(`refresh:${refreshToken}`);
      }
      if (req.user && req.user.sid) {
        await defaultRegistry().endSession(req.user.userId, req.user.sid);
      }
      res.clearCookie('accessToken');
      res.clearCookie('refreshToken');
      res.json({ message: 'Logged out successfully' });
    } catch (error) {
      console.error('Logout error:', error);
      res.status(500).json({ message: 'Error logging out', error: error.message });
    }
  },

  async getProfile(req, res) {
    try {
      const user = await User.findByPk(req.user.userId, {
        attributes: { exclude: ['password', 'access_token', 'refresh_token', 'two_fa_secret', 'verification_token'] }
      });
      const role = await Role.findByPk(user.role_id);
      const json = user.toJSON();
      const mappedUser = {
        ...json,
        UserID: json.user_id,
        Department: json.department,
        isActive: json.is_active,
        roleId: json.role_id,
        role: role ? role.name : null
      };
      delete mappedUser.user_id;
      delete mappedUser.department;
      delete mappedUser.is_active;
      delete mappedUser.role_id;
      delete mappedUser.token_expires;
      res.json(mappedUser);
    } catch (error) {
      console.error('Get profile error:', error);
      res.status(500).json({ message: 'Error fetching profile', error: error.message });
    }
  },

  async forgotPassword(req, res) {
    try {
      const { email } = req.body;
      if (!email) {
        return res.status(400).json({ message: 'Email is required' });
      }
      const lockKey = `lock:forgot:${email.toLowerCase()}`;
      const isLocked = await redisClient.exists(lockKey);
      if (isLocked) {
        return res.status(403).json({ message: 'Too many requests. Please try again later.' });
      }
      const user = await User.findOne({ where: { email } });
      let mailResult = null;
      if (user && user.is_active !== false && user.password) {
        mailResult = await issueEmailCode(user, email);
        if (mailResult.cooling) mailResult = { ok: true }; // a code went out moments ago
      }
      if (user && !mailResult?.ok) {
        return res.status(500).json(mailResult?.problem || CODE_NOT_SENT);
      }
      // Always return the same message
      return res.json({ message: 'If the email exists, a verification code has been sent', userId: user ? user.id : null });
    } catch (error) {
      console.error('Forgot password error:', error);
      res.status(500).json({ message: 'Error processing forgot password request', error: error.message });
    }
  },

  async verifyResetCode(req, res) {
    try {
      const { email, code } = req.body;
      if (!email || !code) {
        return res.status(400).json({ message: 'Email and code are required' });
      }
      const user = await User.findOne({ where: { email } });
      const attemptKey = `attempt:reset:${email.toLowerCase()}`;
      const lockKey = `lock:reset:${email.toLowerCase()}`;
      const isLocked = await redisClient.exists(lockKey);
      if (isLocked) {
        return res.status(403).json({ message: 'Too many failed attempts. Please try again in 2 hours.' });
      }
      if (!user) {
        let attempts = await redisClient.incr(attemptKey);
        if (attempts === 1) {
          await redisClient.expire(attemptKey, 3600);
        }
        if (attempts >= MAX_VERIFY_ATTEMPTS) {
          await redisClient.set(lockKey, 'locked', { EX: VERIFY_LOCK_TIME });
          await redisClient.del(attemptKey);
        }
        return res.status(401).json({ message: 'Invalid verification code' });
      }
      if (!user.verification_token || !(await bcrypt.compare(code, user.verification_token))) {
        let attempts = await redisClient.incr(attemptKey);
        if (attempts === 1) {
          await redisClient.expire(attemptKey, 3600);
        }
        if (attempts >= MAX_VERIFY_ATTEMPTS) {
          await redisClient.set(lockKey, 'locked', { EX: VERIFY_LOCK_TIME });
          await redisClient.del(attemptKey);
        }
        return res.status(401).json({ message: 'Invalid verification code' });
      }
      if (!user.token_expires || new Date() > user.token_expires) {
        return res.status(401).json({ message: 'Verification code has expired' });
      }
      await redisClient.del(attemptKey);
      await user.update({
        verification_token: null,
        token_expires: null,
        updated_at: new Date()
      });
      if (user.two_fa_setup) {
        await otpPolicy.openStep('reset2fa', user.id);
        return res.json({ message: '2fa_required', userId: user.id });
      } else {
        const resetToken = crypto.randomBytes(32).toString('hex');
        const tokenExpires = new Date(Date.now() + 10 * 60 * 1000);
        await user.update({
          verification_token: resetToken,
          token_expires: tokenExpires,
          updated_at: new Date()
        });
        return res.json({ message: 'proceed_to_reset', resetToken });
      }
    } catch (error) {
      console.error('Verify reset code error:', error);
      res.status(500).json({ message: 'Error verifying code', error: error.message });
    }
  },

  async verifyReset2FA(req, res) {
    try {
      const { userId, code } = req.body;
      if (!userId || !code) {
        return res.status(400).json({ message: 'User ID and 2FA code are required' });
      }
      const lockKey = `lock:reset2fa:${userId}`;
      const isLocked = await redisClient.exists(lockKey);
      if (isLocked) {
        return res.status(403).json({ message: 'Too many failed attempts. Please try again in 2 hours.' });
      }
      if (!(await otpPolicy.stepIsOpen('reset2fa', userId))) {
        return res.status(401).json({ message: 'This reset attempt has expired. Please request a new reset code.' });
      }
      const user = await User.findByPk(userId);
      if (!user) {
        return res.status(404).json({ message: 'User not found' });
      }
      const attemptKey = `attempt:reset2fa:${userId}`;
      const verified = verify2FACode({ base32: user.two_fa_secret }, code);
      if (!verified) {
        let attempts = await redisClient.incr(attemptKey);
        if (attempts === 1) {
          await redisClient.expire(attemptKey, 3600);
        }
        if (attempts >= MAX_2FA_ATTEMPTS) {
          await redisClient.set(lockKey, 'locked', { EX: _2FA_LOCK_TIME });
          await redisClient.del(attemptKey);
        }
        return res.status(401).json({ message: 'Invalid 2FA code' });
      }
      await otpPolicy.closeStep('reset2fa', userId);
      await redisClient.del(attemptKey);
      const resetToken = crypto.randomBytes(32).toString('hex');
      const tokenExpires = new Date(Date.now() + 10 * 60 * 1000);
      await user.update({
        verification_token: resetToken,
        token_expires: tokenExpires,
        updated_at: new Date()
      });
      return res.json({ message: 'proceed_to_reset', resetToken });
    } catch (error) {
      console.error('Verify reset 2FA error:', error);
      res.status(500).json({ message: 'Error verifying 2FA', error: error.message });
    }
  },

  async resetPassword(req, res) {
    try {
      const { resetToken, newPassword } = req.body;
      if (!resetToken || !newPassword) {
        return res.status(400).json({ message: 'Reset token and new password are required' });
      }
      const user = await User.findOne({
        where: {
          verification_token: resetToken,
          token_expires: { [require('sequelize').Op.gt]: new Date() },
        },
      });
      if (!user) {
        return res.status(401).json({ message: 'Invalid or expired reset token' });
      }
      if (newPassword.length < 8) {
        return res.status(400).json({ message: 'Password must be at least 8 characters long' });
      }
      const passwordRegex = /^(?=.*[a-zA-Z])(?=.*\d)(?=.*[!@#$%^&*])/;
      if (!passwordRegex.test(newPassword)) {
        return res.status(400).json({ message: 'Password must include letters, numbers, and symbols' });
      }
      const hashedPassword = await bcrypt.hash(newPassword, 10);
      await user.update({
        password: hashedPassword,
        verification_token: null,
        token_expires: null,
        updated_at: new Date()
      });
      return res.json({ message: 'Password reset successfully' });
    } catch (error) {
      console.error('Reset password error:', error);
      res.status(500).json({ message: 'Error resetting password', error: error.message });
    }
  },

  async initiateGoogleSignIn(req, res) {
    try {
      const { email } = req.body;
      if (!email) {
        return res.status(400).json({ message: 'Email is required' });
      }
      const user = await User.findOne({ where: { email } });
      let mailResult = null;
      if (user && user.is_active !== false) {
        const role = await Role.findByPk(user.role_id);
        if (role && role.name !== 'admin' && role.name !== 'SportsVisitingFaculty' && role.name !== 'SportsFaculty' && role.name !== 'SportsSuperAdmin' && role.name !== 'Visiting Faculty') {
          mailResult = await issueEmailCode(user, email);
          if (mailResult.cooling) mailResult = { ok: true }; // a code went out moments ago
        }
      }
      if (user && !mailResult?.ok) {
        return res.status(500).json(mailResult?.problem || CODE_NOT_SENT);
      }
      // Always return the same message to prevent enumeration
      return res.json({ message: 'If the email is registered for Google Sign-In, a verification code has been sent', userId: user ? user.id : null });
    } catch (error) {
      console.error('Initiate Google Sign-In error:', error);
      res.status(500).json({ message: 'Error initiating Google Sign-In', error: error.message });
    }
  },

  async verifyGoogleSignInCode(req, res) {
    try {
      const { userId, code, deviceId } = req.body;
      if (!userId || !code || !deviceId) {
        return res.status(400).json({ message: 'User ID, code, and device ID are required' });
      }
      const user = await User.findByPk(userId);
      if (!user) {
        return res.status(404).json({ message: 'User not found' });
      }
      if (!user.verification_token || !(await bcrypt.compare(code, user.verification_token))) {
        return res.status(401).json({ message: 'Invalid verification code' });
      }
      if (!user.token_expires || new Date() > user.token_expires) {
        return res.status(401).json({ message: 'Verification code has expired' });
      }
      await user.update({
        verification_token: null,
        token_expires: null,
        updated_at: new Date()
      });
      const role = await Role.findByPk(user.role_id);
      if (!role) {
        return res.status(404).json({ message: 'Role not found' });
      }
      if (role.name === 'admin' || role.name === 'SportsVisitingFaculty' || role.name === 'SportsFaculty' || role.name === 'SportsSuperAdmin' || role.name === 'Visiting Faculty') {
        return res.status(403).json({ message: 'Cannot use Google Sign-In.' });
      }
      let needsRedirect = false;
      if (!user.access_token || new Date() > user.expiry_date) {
        if (user.refresh_token) {
          oAuth2Client.setCredentials({ refresh_token: user.refresh_token });
          try {
            const refreshRes = await oAuth2Client.refreshAccessToken();
            const creds = refreshRes?.credentials || refreshRes?.tokens || refreshRes;
            if (creds && creds.access_token) {
              await user.update({
                access_token: creds.access_token,
                refresh_token: creds.refresh_token || user.refresh_token,
                expiry_date: creds.expiry_date ? new Date(creds.expiry_date) : null,
                updated_at: new Date()
              });
            }
          } catch (err) {
            console.error('Refresh failed:', err);
            needsRedirect = true;
          }
        } else {
          needsRedirect = true;
        }
      }
      if (needsRedirect) {
        const isSportsSecretary = role && role.name === 'SportsSecretary';
        const scopes = getGoogleScopes(role.name, user.email, true);
        const authUrl = oAuth2Client.generateAuthUrl({
          access_type: 'offline',
          prompt: 'consent',
          login_hint: user.email,
          scope: scopes,
          state: JSON.stringify({
            googleSignIn: true,
            deviceId,
            isSportsSecretary,
            gmailScopeRequired:
              role.name === 'user' &&
              String(user.email || '').trim().toLowerCase() === POAMS_GMAIL_ACCOUNT,
          })
        });
        return res.json({ message: 'redirect', url: authUrl });
      }
      if (!process.env.JWT_SECRET) {
        console.error('JWT_SECRET is not set');
        return res.status(500).json({ message: 'Server configuration error: JWT_SECRET is missing' });
      }
      const { encryptedToken, exp, refreshToken } = await tokenIssuer().issueLoginSession(user, role.name, req, deviceId);
      res.cookie('refreshToken', refreshToken, {
        httpOnly: true,
        secure: true,
        sameSite: 'strict',
        maxAge: 604800000 // 7 days in ms
      });
      res.cookie('accessToken', encryptedToken, {
        httpOnly: true,
        secure: true,
        sameSite: 'strict',
        maxAge: (exp * 1000 - Date.now())
      });
      return res.json({
        message: 'success',
        expiresAt: exp,
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          role: role.name,
        },
      });
    } catch (error) {
      console.error('Verify Google Sign-In code error:', error);
      res.status(500).json({ message: 'Error verifying code', error: error.message });
    }
  }
};

module.exports = authController;