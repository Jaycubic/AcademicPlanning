// middleware/auth.js
const jwt = require('jsonwebtoken');
const redisClient = require('../utils/redisClient');
const CryptoJS = require('crypto-js');
const logger = require('../utils/logger');
// Redis client setup
// Device fingerprint hashing function
const getFingerprintHash = (deviceId, userAgent, salt) => {
  const raw = `${deviceId}|${userAgent}|${salt}`;
  return CryptoJS.SHA256(raw).toString();
};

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
        const expectedFingerprint = getFingerprintHash(deviceId, userAgent, decoded.userId.toString());
        if (expectedFingerprint !== decoded.fpHash) {
          logger.warn({ userId: decoded.userId }, 'auth: device fingerprint mismatch');
          return res.status(401).json({ message: 'Invalid device fingerprint' });
        }
      }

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