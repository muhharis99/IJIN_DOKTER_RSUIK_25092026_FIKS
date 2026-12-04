'use strict';
const crypto = require('crypto');

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''), 'utf8');
  const b = Buffer.from(String(right || ''), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function readBasicCredentials(header) {
  if (!header || !/^Basic\\s+/i.test(header)) return null;
  let decoded;
  try { decoded = Buffer.from(String(header).replace(/^Basic\\s+/i, ''), 'base64').toString('utf8'); }
  catch (_) { return null; }
  const separator = decoded.indexOf(':');
  if (separator < 1) return null;
  return { username: decoded.slice(0, separator), password: decoded.slice(separator + 1) };
}
function requireAdminAuth(req, res, next) {
  if (String(process.env.GATEWAY_ADMIN_ENABLED || 'true').toLowerCase() === 'false') {
    return res.status(404).json({ success: false, message: 'Dashboard admin dinonaktifkan.' });
  }
  const expectedUser = String(process.env.GATEWAY_ADMIN_USERNAME || '');
  const expectedPass = String(process.env.GATEWAY_ADMIN_PASSWORD || '');
  if (!expectedUser || !expectedPass) {
    return res.status(503).json({ success: false, code: 'ADMIN_AUTH_NOT_CONFIGURED', message: 'Kredensial admin belum dikonfigurasi pada .env.' });
  }
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const secure = Boolean(req.secure) || (process.env.TRUST_PROXY === 'true' && forwardedProto === 'https');
  const loopback = req.ip === '127.0.0.1' || req.ip === '::1' || req.ip === '::ffff:127.0.0.1';
  if (!secure && process.env.GATEWAY_ALLOW_INSECURE_HTTP !== 'true' && !loopback) {
    return res.status(426).json({ success: false, code: 'HTTPS_REQUIRED', message: 'HTTPS wajib digunakan untuk mengakses gateway.' });
  }
  const credentials = readBasicCredentials(req.headers.authorization);
  const valid = credentials && safeEqual(credentials.username, expectedUser) && safeEqual(credentials.password, expectedPass);
  if (!valid) {
    res.set('WWW-Authenticate', 'Basic realm="RSUIK WhatsApp Gateway", charset="UTF-8"');
    return res.status(401).json({ success: false, code: 'UNAUTHORIZED', message: 'Autentikasi diperlukan.' });
  }
  req.admin = { username: credentials.username, role: String(process.env.GATEWAY_ADMIN_ROLE || 'EDP').toUpperCase() };
  return next();
}
module.exports = { requireAdminAuth, safeEqual };
