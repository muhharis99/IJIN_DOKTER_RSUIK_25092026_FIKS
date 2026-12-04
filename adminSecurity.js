'use strict';
const crypto = require('crypto');
const failures = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 12;
const BLOCK_MS = 15 * 60 * 1000;

function safeEqual(a, b) {
  const left = Buffer.from(String(a || ''), 'utf8');
  const right = Buffer.from(String(b || ''), 'utf8');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}
function readBasic(header) {
  const value = String(header || '');
  if (value.slice(0, 6).toLowerCase() !== 'basic ') return null;
  let decoded;
  try { decoded = Buffer.from(value.slice(6).trim(), 'base64').toString('utf8'); } catch (_) { return null; }
  const split = decoded.indexOf(':');
  return split > 0 ? { username: decoded.slice(0, split), password: decoded.slice(split + 1) } : null;
}
function accounts() {
  const result = [];
  const labUser = String(process.env.GATEWAY_LAB_USERNAME || '');
  const labPass = String(process.env.GATEWAY_LAB_PASSWORD || '');
  if (labUser && labPass) result.push({ username: labUser, password: labPass, role: 'LAB' });
  const edpUser = String(process.env.GATEWAY_EDP_USERNAME || process.env.GATEWAY_ADMIN_USERNAME || '');
  const edpPass = String(process.env.GATEWAY_EDP_PASSWORD || process.env.GATEWAY_ADMIN_PASSWORD || '');
  if (edpUser && edpPass) result.push({ username: edpUser, password: edpPass, role: 'EDP' });
  return result;
}
function requireAdminAuth(req, res, next) {
  if (String(process.env.GATEWAY_ADMIN_ENABLED || 'true').toLowerCase() === 'false') {
    return res.status(404).json({ success: false, message: 'Dashboard admin dinonaktifkan.' });
  }
  const configured = accounts();
  if (!configured.length) return res.status(503).json({ success: false, code: 'ADMIN_AUTH_NOT_CONFIGURED', message: 'Akun LAB/EDP belum dikonfigurasi pada .env.' });

  const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
  const now = Date.now();
  const record = failures.get(ip);
  if (record && record.blockedUntil > now) {
    res.set('Retry-After', String(Math.ceil((record.blockedUntil - now) / 1000)));
    return res.status(429).json({ success: false, code: 'AUTH_RATE_LIMITED', message: 'Terlalu banyak percobaan autentikasi.' });
  }
  const forwarded = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const secure = Boolean(req.secure) || (process.env.TRUST_PROXY === 'true' && forwarded === 'https');
  const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip);
  if (!secure && process.env.GATEWAY_ALLOW_INSECURE_HTTP !== 'true' && !loopback) {
    return res.status(426).json({ success: false, code: 'HTTPS_REQUIRED', message: 'HTTPS wajib digunakan untuk mengakses gateway.' });
  }

  const credential = readBasic(req.headers.authorization);
  let matched = null;
  if (credential) {
    for (const account of configured) {
      if (safeEqual(credential.username, account.username) && safeEqual(credential.password, account.password)) {
        matched = account;
        break;
      }
    }
  }
  if (!matched) {
    const sameWindow = record && now - record.windowStart < WINDOW_MS;
    const count = sameWindow ? record.count + 1 : 1;
    failures.set(ip, { count, windowStart: sameWindow ? record.windowStart : now, blockedUntil: count >= MAX_FAILURES ? now + BLOCK_MS : 0 });
    res.set('WWW-Authenticate', 'Basic realm="RSUIK WhatsApp Gateway", charset="UTF-8"');
    if (count >= MAX_FAILURES) res.set('Retry-After', String(BLOCK_MS / 1000));
    return res.status(count >= MAX_FAILURES ? 429 : 401).json({ success: false, code: count >= MAX_FAILURES ? 'AUTH_RATE_LIMITED' : 'UNAUTHORIZED', message: 'Autentikasi diperlukan.' });
  }
  failures.delete(ip);
  req.admin = { username: matched.username, role: matched.role };
  return next();
}
module.exports = { requireAdminAuth, safeEqual };
