// middleware/socketAuth.js
// Socket.IO handshake authentication: same JWT as the REST API (cookie `accessToken`, or
// `handshake.auth.token`, or an Authorization header). Kill switch: SOCKET_AUTH=off.
'use strict';
const jwt = require('jsonwebtoken');
const CryptoJS = require('crypto-js');
const cookie = require('cookie');
const redisClient = require('../utils/redisClient');
const logger = require('../utils/logger');
const { defaultRegistry } = require('../security/sessionRegistry');

function extractRawToken(handshake) {
  if (handshake.auth && handshake.auth.token) return String(handshake.auth.token);
  const header = handshake.headers && handshake.headers.authorization;
  if (header && header.startsWith('Bearer ')) return header.slice(7);
  const cookies = cookie.parse((handshake.headers && handshake.headers.cookie) || '');
  return cookies.accessToken || null;
}

function decryptIfEncrypted(raw) {
  try {
    const dec = CryptoJS.AES.decrypt(raw, process.env.TOKEN_ENCRYPTION_KEY).toString(CryptoJS.enc.Utf8);
    return dec || raw;
  } catch (_) {
    return raw;
  }
}

// Returns the decoded JWT claims, or null when the handshake is not authenticated.
async function authenticateHandshake(handshake) {
  try {
    const raw = extractRawToken(handshake);
    if (!raw) return null;
    const token = decryptIfEncrypted(raw);
    if (await redisClient.exists(token)) return null;
    const claims = jwt.verify(token, process.env.JWT_SECRET);
    const s = await defaultRegistry().check(claims.userId, claims.sid, claims.role);
    return s.active ? claims : null;
  } catch (e) {
    logger.debug({ reason: e.message }, 'socket auth failed');
    return null;
  }
}

async function socketAuth(socket, next) {
  if (process.env.SOCKET_AUTH === 'off') return next();
  const user = await authenticateHandshake(socket.handshake);
  if (!user) return next(new Error('unauthorized'));
  socket.data.user = user;
  return next();
}

// For y-socket.io's `authenticate(handshake)` option (must return a truthy value to allow).
async function yjsAuthenticate(handshake) {
  if (process.env.SOCKET_AUTH === 'off') return true;
  return !!(await authenticateHandshake(handshake));
}

module.exports = { socketAuth, yjsAuthenticate, authenticateHandshake, extractRawToken };
