'use strict';
// Access-token decryption, memoised. CryptoJS passphrase AES (EVP_BytesToKey + AES in pure JS) was the
// single most expensive step of every authenticated request. Decryption is a pure function of
// (key, ciphertext), so it is computed once per token and kept in a small bounded TTL cache.
// Revocation, JWT signature/expiry, fingerprint and session checks still run on every request.
const CryptoJS = require('crypto-js');

function inlineDecrypt(encrypted, key) {
  let token = encrypted;
  try {
    const d = CryptoJS.AES.decrypt(encrypted, key).toString(CryptoJS.enc.Utf8);
    if (d) token = d;
  } catch (_) { /* not AES-encrypted: treat as raw token */ }
  return token;
}

function createTokenCipher({ max = 5000, ttlMs = 15 * 60 * 1000, now = Date.now, decrypt = inlineDecrypt } = {}) {
  const cache = new Map(); // insertion order = age; re-set on hit for LRU behaviour

  function decryptAccessToken(encrypted, key) {
    if (!encrypted) return decrypt(encrypted, key);
    const k = `${key}\u0000${encrypted}`;
    const hit = cache.get(k);
    const t = now();
    if (hit && hit.exp > t) {
      cache.delete(k); cache.set(k, hit);
      return hit.value;
    }
    const value = decrypt(encrypted, key);
    cache.delete(k);
    cache.set(k, { value, exp: t + ttlMs });
    while (cache.size > max) cache.delete(cache.keys().next().value);
    return value;
  }

  return { decryptAccessToken, size: () => cache.size, clear: () => cache.clear() };
}

const shared = createTokenCipher();
module.exports = { createTokenCipher, decryptAccessToken: shared.decryptAccessToken };
