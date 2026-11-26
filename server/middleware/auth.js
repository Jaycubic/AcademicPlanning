// middleware/auth.js
const jwt = require('jsonwebtoken');
const redisClient = require('../utils/redisClient');
const CryptoJS = require('crypto-js');
const logger = require('../utils/logger');
const { matchesFingerprint } = require('../security/deviceFingerprint');
const { defaultRegistry } = require('../security/sessionRegistry');
// Redis client setup
const SESSION_MESSAGES = {
  SESSION_REPLACED: 'You were signed out because your account signed in on another device.',
  SESSION_ENDED: 'This session has ended. Please sign in again.',
  SESSION_IP_CHANGED: 'Your network location changed. Please sign in again.',
};
function rejectSession(res, code) {
  return res.status(401).json({ message: SESSION_MESSAGES[code] || 'Session is no longer valid', code });
}

const auth = {
  async validateToken(req, res, next) {
    const encryptedToken = req.headers.authorization?.split(' ')[1] || req.cookies?.accessToken || req.query?.token;
    if (!encryptedToken) {
      logger.debug('auth: no token provided');
      return res.status(401).json({ message: 'No token provided' });
    }
    try {
      let token = encryptedToken;
      try {
        const bytes = CryptoJS.AES.decrypt(encryptedToken, process.env.TOKEN_ENCRYPTION_KEY);
        const decrypted = bytes.toString(CryptoJS.enc.Utf8);
        if (decrypted) {
          token = decrypted;
        }
      } catch (e) {
        // If not AES-encrypted, treat as raw token
      }

      if (!token) {
        logger.debug('auth: invalid encrypted token');
        return res.status(401).json({ message: 'Invalid token' });
      }
      const exists = await redisClient.exists(token);
      if (exists) {
        logger.warn('auth: revoked token presented');
        return res.status(401).json({ message: 'Token has been revoked' });
      }
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      // Skip fingerprint verification for photo/screenshot previews
      const isPhotoPreview = req.path.endsWith('/screenshot') || req.path.includes('/photos/');
      if (!isPhotoPreview) {
        const deviceId = req.body?.deviceId || req.headers['x-device-id'] || 'unknown'; // Client should send deviceId if available
        const userAgent = req.headers['user-agent'] || '';
        if (!matchesFingerprint(decoded, { deviceId, userAgent, userId: decoded.userId })) {
          logger.warn({ userId: decoded.userId }, 'auth: device fingerprint mismatch');
          return res.status(401).json({ message: 'Invalid device fingerprint' });
        }
      }

      const session = await defaultRegistry().check(decoded.userId, decoded.sid, decoded.role, { ip: req.ip });
      if (!session.active) return rejectSession(res, session.code);

      req.user = decoded;
      next();
    } catch (error) {
      logger.debug({ reason: error.message }, 'auth: token verification failed');
      res.status(401).json({ message: 'Invalid token' });
    }
  },

  async validateTokenOnlyJwt(req, res, next) {
    const rawToken = req.headers.authorization?.split(' ')[1] || req.cookies?.accessToken || req.query?.token;
    if (!rawToken) {
      logger.debug('auth: no token provided (jwt-only)');
      return res.status(401).json({ message: 'No token provided' });
    }
    try {
      let token = rawToken;
      try {
        const bytes = CryptoJS.AES.decrypt(rawToken, process.env.TOKEN_ENCRYPTION_KEY);
        const decrypted = bytes.toString(CryptoJS.enc.Utf8);
        if (decrypted) {
          token = decrypted;
        }
      } catch (e) {
        // Raw JWT
      }

      if (!token) {
        return res.status(401).json({ message: 'Invalid token' });
      }

      const exists = await redisClient.exists(token);
      if (exists) {
        logger.warn('auth: revoked token presented');
        return res.status(401).json({ message: 'Token has been revoked' });
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const session = await defaultRegistry().check(decoded.userId, decoded.sid, decoded.role, { ip: req.ip });
      if (!session.active) return rejectSession(res, session.code);
      req.user = decoded;
      next();
    } catch (error) {
      logger.debug({ reason: error.message }, 'auth: jwt-only verification failed');
      res.status(401).json({ message: 'Invalid token' });
    }
  },

  requireAdmin(req, res, next) {
    if (req.user.role !== 'admin') {
      logger.warn({ userId: req.user.userId, role: req.user.role }, 'auth: admin required');
      return res.status(403).json({ message: 'Access denied. Admin privileges required.' });
    }
    next();
  },
};

module.exports = auth;