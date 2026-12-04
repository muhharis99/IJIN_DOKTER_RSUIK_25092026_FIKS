const loadEnv = require('./loadEnv');
loadEnv();

const mysql = require('mysql');
const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const crypto = require('crypto');
const cloudApi = require('./whatsappCloudApi');
const { requireAdminAuth, safeEqual } = require('./adminSecurity');

const {
  sendMessage,
  setPolicyStore,
  getConnectionStatus
} = require('./sendMessage');

const {
  createPolicyStore
} = require('./policy');

const app = express();
const port = Number(process.env.WA_GATEWAY_PORT || 9002);

const allowedOrigins = String(process.env.GATEWAY_ALLOWED_ORIGINS || '')
  .split(/[;,]/).map(value => value.trim()).filter(Boolean);
app.set('trust proxy', process.env.TRUST_PROXY === 'true');
app.use(cors({
  origin: function (origin, callback) {
    if (!origin) return callback(null, false);
    return callback(null, allowedOrigins.includes(origin) ? origin : false);
  },
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Hub-Signature-256'],
  maxAge: 600
}));

app.use(
  bodyParser.json({
    limit: '5mb',
    verify: (req, res, buffer) => { req.rawBody = Buffer.from(buffer); }
  })
);

const db = mysql.createPool({
  host: process.env.WA_DB_HOST || '192.168.0.33',
  port: Number(process.env.WA_DB_PORT || 3306),
  user: process.env.WA_DB_USER || '',
  password: process.env.WA_DB_PASSWORD || '',
  database: process.env.WA_DB_NAME || 'rsiklaten',
  connectionLimit: Number(process.env.WA_DB_POOL_SIZE || 10),
  waitForConnections: true,
  queueLimit: 0
});

const policy = createPolicyStore(db);
setPolicyStore(policy);

function localNumber(number) {
  const n = String(number || '');
  return n.startsWith('62') ? '0' + n.slice(2) : n;
}

function updateStatusForRecipient(recordIds, number, status, allowUpdateExisting = false) {
  const ids = [...new Set((Array.isArray(recordIds) ? recordIds : [])
    .map(value => Number(value))
    .filter(value => Number.isSafeInteger(value) && value > 0))].slice(0, 5000);
  if (!ids.length) return Promise.resolve({ affectedRows: 0 });
  const placeholders = ids.map(() => '?').join(',');
  const statusCondition = allowUpdateExisting ? '' : " AND (status IS NULL OR status = '' OR status IN (2, 3))";
  const sql = `UPDATE batal_praktek_detil_wa
                  SET status = ?
                WHERE id IN (${placeholders})
                  AND no_hp = ?${statusCondition}`;
  return new Promise((resolve, reject) => {
    db.query(sql, [Number(status), ...ids, localNumber(number)], (err, result) => {
      if (err) return reject(err);
      resolve(result);
    });
  });
}

function getRecipientRows(recordIds) {
  const ids = [...new Set((Array.isArray(recordIds) ? recordIds : [])
    .map(value => Number(value))
    .filter(value => Number.isSafeInteger(value) && value > 0))].slice(0, 5000);
  if (!ids.length) return Promise.resolve([]);
  const placeholders = ids.map(() => '?').join(',');
  const sql = `SELECT id, no_hp, pesan
                  FROM batal_praktek_detil_wa
                 WHERE id IN (${placeholders})
                   AND no_hp IS NOT NULL
                   AND TRIM(no_hp) <> ''
                   AND (status IS NULL OR status = '' OR status IN (2, 3))
                 ORDER BY id ASC`;
  return new Promise((resolve, reject) => {
    db.query(sql, ids, (err, rows) => {
      if (err) return reject(err);
      resolve(rows || []);
    });
  });
}

function cleanScheduleDetail(value) {
  return String(value || '')
    .replace(/^Assalamu'alaikum\.?\s*/i, '')
    .replace(/^Assal[aâ]mu'alaikum(?: wr wb)?\s*/i, '')
    .replace(/^Kami beritahukan bahwa(?: praktek)?\s*/i, '')
    .replace(/^Kami sampaikan bahwa(?: praktek)?\s*/i, '')
    .replace(/Mohon ma'?af atas ketidaknyamanannya\.?\s*(?:Mks \(RSI KLATEN\))?/ig, '')
    .trim();
}

function buildRecipientMessages(rows, intro) {
  const grouped = new Map();
  for (const row of rows) {
    const number = require('./sendMessage').normalizeNumber(row.no_hp);
    const detail = cleanScheduleDetail(row.pesan);
    if (!number || !detail) continue;
    if (!grouped.has(number)) grouped.set(number, { number, recordIds: [], details: [] });
    const group = grouped.get(number);
    group.recordIds.push(Number(row.id));
    if (!group.details.includes(detail)) group.details.push(detail);
  }
  return Array.from(grouped.values()).map(group => ({
    number: group.number,
    recordIds: group.recordIds,
    message: [
      String(intro || '').trim(),
      'Rincian perubahan jadwal praktik:',
      group.details.map((detail, index) => (index + 1) + '. ' + detail).join('\n'),
      'Mohon maaf atas ketidaknyamanannya. Terima kasih.',
      "Wassalamu'alaikum wr wb",
      'RSU Islam Klaten — Ramah, Amanah, Profesional, Islami (RAPI)'
    ].filter(Boolean).join('\n\n')
  }));
}

app.get('/status', requireAdminAuth, (req, res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');

  return res.json({
    success: true,
    ...getConnectionStatus()
  });
});

app.get('/health', requireAdminAuth, async (req, res) => {
  try {
    await policy.ensureSchema();

    db.query('SELECT 1 AS ok', (err, rows) => {
      if (err) {
        return res.status(503).json({
          success: false,
          database: 'down',
          policyGuard: 'enabled',
          message: err.message
        });
      }

      return res.json({
        success: true,
        database: rows?.[0]?.ok === 1 ? 'up' : 'unknown',
        policyGuard: 'explicit_opt_in_required',
        whatsappTransport: cloudApi.isConfigured() ? 'meta_cloud_api_configured' : 'meta_cloud_api_not_configured'
      });
    });
  } catch (err) {
    return res.status(503).json({
      success: false,
      policyGuard: 'error',
      message: err.message
    });
  }
});

function verifyMetaWebhookSignature(req) {
  const appSecret = String(process.env.WA_META_APP_SECRET || '');
  const signature = String(req.headers['x-hub-signature-256'] || '');
  if (!appSecret || !signature.startsWith('sha256=') || !req.rawBody) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', appSecret).update(req.rawBody).digest('hex');
  return safeEqual(signature, expected);
}

app.get('/webhook/whatsapp', (req, res) => {
  const verifyToken = String(process.env.WA_WEBHOOK_VERIFY_TOKEN || '');
  const mode = String(req.query['hub.mode'] || '');
  const token = String(req.query['hub.verify_token'] || '');
  const challenge = String(req.query['hub.challenge'] || '');
  if (verifyToken && mode === 'subscribe' && safeEqual(token, verifyToken)) {
    return res.status(200).type('text/plain').send(challenge);
  }
  return res.sendStatus(403);
});

app.post('/webhook/whatsapp', async (req, res) => {
  if (!verifyMetaWebhookSignature(req)) return res.sendStatus(401);
  try {
    const entries = Array.isArray(req.body && req.body.entry) ? req.body.entry : [];
    for (const entry of entries) {
      const changes = Array.isArray(entry.changes) ? entry.changes : [];
      for (const change of changes) {
        const value = change.value || {};

        const messages = Array.isArray(value.messages) ? value.messages : [];
        for (const message of messages) {
          if (!message || !message.id || !message.from) continue;
          const first = await policy.claimWebhookEvent(message.id, 'message');
          if (!first) continue;

          let body = '';
          if (message.text && message.text.body) body = message.text.body;
          else if (message.button && message.button.text) body = message.button.text;
          else if (message.interactive && message.interactive.button_reply) body = message.interactive.button_reply.title || '';
          else if (message.interactive && message.interactive.list_reply) body = message.interactive.list_reply.title || '';
          if (!body) continue;

          try {
            await policy.recordInbound(
              { from: message.from, body: body },
              (number, replyText) => cloudApi.sendTextMessage(number, replyText)
            );
          } catch (error) {
            try { await policy.releaseWebhookEvent(message.id); } catch (_) {}
            throw error;
          }
        }

        const statuses = Array.isArray(value.statuses) ? value.statuses : [];
        for (const status of statuses) {
          if (!status || !status.id || !status.status) continue;
          const errorText = status.errors && status.errors[0]
            ? String(status.errors[0].title || status.errors[0].message || 'Meta delivery failed')
            : null;
          // Wait until the outbound log exists. If it is not ready yet, return 5xx
          // so Meta can retry delivery instead of losing the status update.
          const update = await policy.updateProviderStatus(status.id, status.status, errorText);
          if (!update) {
            const error = new Error('Outbound log belum tersedia untuk webhook status Meta.');
            error.code = 'WEBHOOK_OUTBOUND_LOG_NOT_FOUND';
            throw error;
          }

          if (update.status === 1 || update.status === 2) {
            await updateStatusForRecipient(update.recordIds, update.number, update.status, true);
          }

          // Claim only after both the outbound log and the application row are updated.
          // Reprocessing a repeated webhook is idempotent.
          const statusEventKey = crypto.createHash('sha256')
            .update(status.id + ':' + status.status + ':' + String(status.timestamp || ''))
            .digest('hex');
          await policy.claimWebhookEvent(statusEventKey, 'status');
        }
      }
    }
    return res.sendStatus(200);
  } catch (error) {
    console.error('Webhook Meta gagal diproses:', error.code || error.message);
    return res.sendStatus(500);
  }
});

app.post('/send', requireAdminAuth, async (req, res) => {
  const eventKey = String(req.body?.event_key || '').trim().slice(0, 128);
  const recordIds = Array.isArray(req.body?.record_ids) ? req.body.record_ids : [];
  const intro = String(req.body?.message || '').trim();
  const validRecordIds = [...new Set(recordIds.map(value => Number(value))
    .filter(value => Number.isSafeInteger(value) && value > 0))].slice(0, 5000);

  if (!validRecordIds.length || !intro) {
    return res.status(400).json({
      success: false,
      code: 'INVALID_BATCH',
      message: 'ID transaksi dan pengantar pesan wajib diisi.'
    });
  }
  if (intro.length > 500) {
    return res.status(413).json({
      success: false,
      code: 'INTRO_TOO_LONG',
      message: 'Pengantar pesan maksimal 500 karakter.'
    });
  }

  try {
    await policy.ensureSchema();
    const rows = await getRecipientRows(validRecordIds);
    if (!rows.length) {
      return res.status(409).json({
        success: false,
        code: 'NO_PENDING_RECORDS',
        message: 'Tidak ada baris pending yang sesuai. Data mungkin sudah diproses atau berubah.'
      });
    }

    const recipients = buildRecipientMessages(rows, intro);
    const batchCheck = policy.validateBatchSize(recipients.map(item => item.number));
    if (!batchCheck.allowed) {
      return res.status(413).json({
        success: false,
        message: `Batch terlalu besar. Maksimal ${process.env.WA_MAX_BATCH_SIZE || 500} nomor per request.`
      });
    }
    if (!recipients.length) {
      return res.status(400).json({
        success: false,
        code: 'NO_VALID_RECIPIENTS',
        message: 'Tidak ditemukan nomor dan rincian pesan yang valid.'
      });
    }

    console.log('Permintaan pengiriman layanan:', recipients.length, 'penerima; event key:', eventKey ? 'present' : 'missing');
    const results = await sendMessage(recipients, eventKey || null);

    await Promise.all(results.map(result =>
      updateStatusForRecipient(result.recordIds, result.number, result.status)
    ));

    const summary = {
      total: results.length,
      sent: results.filter(row => row.status === 1).length,
      accepted: results.filter(row => row.status === 6).length,
      failed: results.filter(row => row.status === 2).length,
      blocked: results.filter(row => row.status === 3).length,
      optedOut: results.filter(row => row.status === 4).length,
      duplicate: results.filter(row => row.status === 5).length
    };

    return res.json({
      success: true,
      message: (summary.sent + summary.accepted) > 0
        ? 'Permintaan diterima Meta. Status terkirim/failed diperbarui dari webhook.'
        : 'Tidak ada pesan yang dikirim. Periksa persetujuan penerima, detail data, dan konfigurasi Cloud API.',
      summary,
      data: results.map(({ number, status, reason, messageId }) => ({
        number,
        status,
        reason,
        message_id: messageId || null
      }))
    });
  } catch (error) {
    console.error('API /send gagal:', error.code || error.message);
    const unavailable = error.code === 'CLOUD_API_NOT_CONFIGURED'
      || error.code === 'UNOFFICIAL_TRANSPORT_DISABLED';
    return res.status(unavailable ? 503 : 500).json({
      success: false,
      code: error.code || 'SEND_FAILED',
      message: error.message || 'Proses pengiriman gagal.'
    });
  }
});

// Admin dashboard APIs share this server on WA_GATEWAY_PORT (default 9002).
require('./adminApi')(app, { db: db });

// Start the HTTP API independently of database initialization.
// This keeps /status and QR pairing available even while MariaDB is being repaired.
if (!process.env.WA_DB_PASSWORD) {
  console.warn('⚠️ WA_DB_PASSWORD belum diatur. Jalankan "node migrate-db-env.js" atau isi .env.');
  console.warn('⚠️ Status Cloud API tetap aktif, tetapi health, riwayat, dan pengiriman membutuhkan database.');
}

const httpServer = app.listen(port, '0.0.0.0', () => {
  console.log('='.repeat(60));
  console.log('🚀 WhatsApp Gateway Server');
  console.log(`📡 API aktif pada port ${port}`);
  console.log('🗄️ Database: ' + (process.env.WA_DB_HOST && process.env.WA_DB_USER && process.env.WA_DB_PASSWORD ? 'TERKONFIGURASI' : 'BELUM LENGKAP'));
  console.log('🔐 Password database: ' + (process.env.WA_DB_PASSWORD ? 'TERKONFIGURASI' : 'BELUM DIATUR'));
  console.log('🛡️ Policy guard: EXPLICIT OPT-IN REQUIRED');
  console.log('📨 Transport: Meta WhatsApp Cloud API only');
  console.log('='.repeat(60));
});

httpServer.on('error', (error) => {
  console.error('❌ HTTP Gateway gagal listen:', error.message);
  process.exitCode = 1;
});

// Prepare/upgrade policy tables in the background. A DB error must not stop
// the HTTP server because status and QR endpoints do not require MariaDB.
policy.ensureSchema()
  .then(() => {
    console.log('✅ Database dan tabel policy siap digunakan.');
  })
  .catch((error) => {
    console.error('⚠️ Database belum siap:', error.message);
    console.error('⚠️ Pastikan .env berisi WA_DB_PASSWORD yang benar, lalu restart Node.js.');
  });
