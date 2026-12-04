'use strict';

var adminAccess = require('./adminAccess');
var gateway = require('./sendMessage');
var adminSecurity = require('./adminSecurity');

var adminEnabled = process.env.GATEWAY_ADMIN_ENABLED !== 'false';

function requireAdmin(req, res, next) {
  return adminSecurity.requireAdminAuth(req, res, next);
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

  app.get('/admin/api/session', requireAdmin, function (req, res) {
    noCache(res);
    return res.json({
      success: true,
      username: req.admin.username,
      role: req.admin.role,
      permissions: adminAccess.permissionsFor(req.admin.role)
    });
  });

  app.get('/admin/api/status', requireAdmin, function (req, res) {
    noCache(res);
    return res.json({ success: true, ...gateway.getConnectionStatus() });
  });

  app.get('/admin/api/health', requirePermission('diagnostics'), function (req, res) {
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
    noCache(res);
    return res.status(410).json({
      success: false,
      code: 'QR_NOT_SUPPORTED',
      message: 'WhatsApp Business Cloud API tidak menggunakan QR pairing.'
    });
  });

  app.post('/admin/api/qr', requireAdmin, function (req, res) {
    return res.status(410).json({
      success: false,
      code: 'QR_NOT_SUPPORTED',
      message: 'Daftarkan dan kelola nomor bisnis melalui Meta Business Manager.'
    });
  });

  app.post('/admin/api/restart', requireAdmin, function (req, res) {
    return res.status(410).json({
      success: false,
      code: 'CLOUD_API_MANAGED_BY_META',
      message: 'Koneksi Cloud API dikelola oleh Meta. Tidak ada client browser lokal untuk direstart.'
    });
  });

  app.post('/admin/api/logout-account', requireAdmin, function (req, res) {
    return res.status(410).json({
      success: false,
      code: 'CLOUD_API_MANAGED_BY_META',
      message: 'Pengelolaan nomor Cloud API dilakukan melalui Meta Business Manager.'
    });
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
      var result = await gateway.sendMessage([{
        number: number,
        message: message,
        recordIds: []
      }], 'ADMIN-TEST-' + Date.now());
      var resultRows = Array.isArray(result) ? result : [];
      var sentCount = resultRows.filter(function (row) { return Number(row.status) === 1 || Number(row.status) === 6; }).length;
      var allSent = resultRows.length > 0 && sentCount === resultRows.length;
      noCache(res);
      return res.status(allSent ? 200 : 207).json({
        success: allSent,
        message: allSent ? 'Uji coba berhasil dikirim.' : 'Pengiriman uji coba selesai, tetapi ada pesan gagal atau ditahan.',
        data: resultRows
      });
    } catch (error) {
      var statusCode = error.code === 'SEND_IN_PROGRESS' ? 409 : (error.code === 'CLOUD_API_NOT_CONFIGURED' ? 503 : 400);
      return res.status(statusCode).json({
        success: false,
        message: error.message || 'Uji coba pengiriman gagal.'
      });
    }
  });
};
