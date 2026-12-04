'use strict';

var crypto = require('crypto');
var adminAccess = require('./adminAccess');
var gateway = require('./sendMessage');

var sessions = new Map();
var sessionTtl = 8 * 60 * 60 * 1000;
var adminEnabled = process.env.GATEWAY_ADMIN_ENABLED !== 'false';
var adminAccounts = adminAccess.createAccounts(process.env);
var adminToken = process.env.GATEWAY_ADMIN_TOKEN || '';
var edpAdminUser = process.env.GATEWAY_ADMIN_EDP_USER || 'EDP';

function safeEqual(leftValue, rightValue) {
  var left = Buffer.from(String(leftValue || ''));
  var right = Buffer.from(String(rightValue || ''));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function readBearerToken(req) {
  return String(req.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
}

function identityFor(req) {
  var token = readBearerToken(req);
  if (!token) return null;

  if (adminToken && safeEqual(token, adminToken)) {
    return {
      username: edpAdminUser,
      role: 'EDP',
      permissions: adminAccess.permissionsFor('EDP'),
      token: true
    };
  }

  var session = sessions.get(token);
  if (!session || typeof session !== 'object') return null;
  if (session.expiresAt < Date.now()) {
    sessions.delete(token);
    return null;
  }

  session.expiresAt = Date.now() + sessionTtl;
  sessions.set(token, session);

  return {
    username: session.username,
    role: session.role,
    permissions: adminAccess.permissionsFor(session.role)
  };
}

function requireAdmin(req, res, next) {
  if (!adminEnabled) {
    return res.status(404).json({ success: false, message: 'Dashboard admin dinonaktifkan.' });
  }

  /*
   * Izin Dokter dashboard is intentionally configured for direct access:
   * no username, password, cookie or bearer token is required.
   * The application runs with full dashboard permissions for this deployment.
   */
  req.admin = {
    username: 'Akses Langsung',
    role: 'EDP',
    permissions: adminAccess.permissionsFor('EDP'),
    directAccess: true
  };

  return next();
}

function requirePermission(permission) {
  return function (req, res, next) {
    return requireAdmin(req, res, function () {
      if (!adminAccess.canAccess(req.admin.role, permission)) {
        return res.status(403).json({
          success: false,
          code: 'FORBIDDEN',
          message: 'Fitur ini hanya dapat diakses oleh administrator EDP.'
        });
      }
      return next();
    });
  };
}

function noCache(res) {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.set('Pragma', 'no-cache');
}

module.exports = function registerAdminApi(app, options) {
  var settings = options || {};
  var db = settings.db || null;

  if (app.locals && app.locals.ijinDoctorAdminApiMounted) return;
  if (app.locals) app.locals.ijinDoctorAdminApiMounted = true;

  app.post('/admin/login', function (req, res) {
    if (!adminEnabled) {
      return res.status(404).json({ success: false, message: 'Dashboard admin dinonaktifkan.' });
    }

    if (!adminAccounts.length && !adminToken) {
      return res.status(503).json({
        success: false,
        code: 'ADMIN_NOT_CONFIGURED',
        message: 'Akun dashboard belum dikonfigurasi. Atur GATEWAY_ADMIN_LAB_PASSWORD dan GATEWAY_ADMIN_EDP_PASSWORD pada file .env.'
      });
    }

    var username = String(req.body && req.body.username || '').trim();
    var password = String(req.body && req.body.password || '');
    var identity = adminAccess.authenticate(username, password, adminAccounts, adminToken, edpAdminUser);
    if (!identity) {
      return res.status(401).json({ success: false, message: 'Username atau password salah.' });
    }

    var token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, {
      username: identity.username,
      role: identity.role,
      expiresAt: Date.now() + sessionTtl
    });

    noCache(res);
    return res.json({
      success: true,
      message: 'Login berhasil.',
      token: token,
      expiresIn: sessionTtl,
      admin: {
        username: identity.username,
        role: identity.role,
        permissions: adminAccess.permissionsFor(identity.role)
      }
    });
  });

  app.post('/admin/logout', requireAdmin, function (req, res) {
    var token = readBearerToken(req);
    if (token) sessions.delete(token);
    noCache(res);
    return res.json({ success: true, message: 'Logout berhasil.' });
  });

  app.get('/admin/api/session', requireAdmin, function (req, res) {
    noCache(res);
    return res.json({
      success: true,
      admin: {
        username: req.admin.username,
        role: req.admin.role,
        permissions: req.admin.permissions
      }
    });
  });

  app.get('/admin/api/status', requireAdmin, function (req, res) {
    noCache(res);
    return res.json({ success: true, ...gateway.getConnectionStatus() });
  });

  app.get('/admin/api/health', requireAdmin, function (req, res) {
    if (!db || typeof db.query !== 'function') {
      return res.status(503).json({ success: false, database: 'unknown', message: 'Pool database tidak tersedia.' });
    }

    db.query('SELECT 1 AS ok', function (error, rows) {
      if (error) {
        return res.status(503).json({
          success: false,
          database: 'down',
          message: 'Koneksi database gagal.'
        });
      }

      noCache(res);
      return res.json({
        success: true,
        database: rows && rows[0] && Number(rows[0].ok) === 1 ? 'up' : 'unknown',
        whatsapp: gateway.getConnectionStatus().ready ? 'ready' : 'not_ready'
      });
    });
  });

  app.get('/admin/api/qr', requireAdmin, function (req, res) {
    var qr = gateway.getQrDataUrl();
    if (!qr) {
      return res.status(404).json({
        success: false,
        code: 'QR_NOT_READY',
        message: 'QR belum tersedia. Gunakan Buat QR Baru atau tunggu proses pairing.'
      });
    }

    noCache(res);
    return res.json({ success: true, qr: qr, lastQrAt: gateway.getConnectionStatus().lastQrAt });
  });

  app.post('/admin/api/qr', requireAdmin, async function (req, res) {
    try {
      await gateway.requestNewQr();
      noCache(res);
      return res.json({ success: true, message: 'Permintaan QR baru diterima.' });
    } catch (error) {
      var statusCode = error.code === 'SEND_IN_PROGRESS' ? 409 : 400;
      return res.status(statusCode).json({
        success: false,
        code: error.code || 'QR_REQUEST_FAILED',
        message: error.message || 'Tidak dapat membuat QR baru.'
      });
    }
  });

  app.post('/admin/api/restart', requireAdmin, async function (req, res) {
    try {
      await gateway.restartConnection();
      noCache(res);
      return res.json({
        success: true,
        message: 'Koneksi WhatsApp sedang diinisialisasi ulang. Sesi tersimpan tetap dipertahankan.'
      });
    } catch (error) {
      var statusCode = error.code === 'SEND_IN_PROGRESS' || error.code === 'LIFECYCLE_IN_PROGRESS' ? 409 : 500;
      return res.status(statusCode).json({
        success: false,
        code: error.code || 'RESTART_FAILED',
        message: error.message || 'Restart koneksi gagal.'
      });
    }
  });

  app.post('/admin/api/logout-account', requireAdmin, async function (req, res) {
    if (String(req.body && req.body.confirm || '') !== 'LOGOUT') {
      return res.status(400).json({
        success: false,
        message: 'Konfirmasi logout tidak valid.'
      });
    }

    try {
      await gateway.logoutAndSwitchAccount();
      noCache(res);
      return res.json({
        success: true,
        message: 'Sesi WhatsApp lama dihapus. Scan QR baru menggunakan nomor pengganti.'
      });
    } catch (error) {
      var statusCode = error.code === 'SEND_IN_PROGRESS' || error.code === 'LIFECYCLE_IN_PROGRESS' ? 409 : 500;
      return res.status(statusCode).json({
        success: false,
        code: error.code || 'LOGOUT_FAILED',
        message: error.message || 'Logout dan pergantian nomor gagal.'
      });
    }
  });

  app.post('/admin/api/test-send', requirePermission('testSend'), async function (req, res) {
    var number = String(req.body && req.body.number || '').trim();
    var message = String(req.body && req.body.message || '').trim();

    if (!number || !message) {
      return res.status(400).json({
        success: false,
        message: 'Nomor tujuan dan pesan uji coba wajib diisi.'
      });
    }

    try {
      var result = await gateway.sendMessage(number, message, 'ADMIN-TEST');
      var resultRows = Array.isArray(result) ? result : [];
      var sentCount = resultRows.filter(function (row) { return Number(row.status) === 1; }).length;
      var allSent = resultRows.length > 0 && sentCount === resultRows.length;
      noCache(res);
      return res.status(allSent ? 200 : 207).json({
        success: allSent,
        message: allSent ? 'Uji coba berhasil dikirim.' : 'Pengiriman uji coba selesai, tetapi ada pesan gagal atau ditahan.',
        data: resultRows
      });
    } catch (error) {
      var statusCode = error.code === 'SEND_IN_PROGRESS' ? 409 : 400;
      return res.status(statusCode).json({
        success: false,
        message: error.message || 'Uji coba pengiriman gagal.'
      });
    }
  });
};
