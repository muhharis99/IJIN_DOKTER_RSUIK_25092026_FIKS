const loadEnv = require('./loadEnv');
loadEnv();

const mysql = require('mysql');
const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');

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

app.use(cors({ origin: '*' }));

app.use(
  bodyParser.json({
    limit: '5mb'
  })
);

const db = mysql.createPool({
  host: process.env.WA_DB_HOST || '192.168.0.33',
  port: Number(process.env.WA_DB_PORT || 3306),
  user: process.env.WA_DB_USER || 'admin',
  password: process.env.WA_DB_PASSWORD || '',
  database: process.env.WA_DB_NAME || 'rsiklaten',
  connectionLimit: Number(process.env.WA_DB_POOL_SIZE || 10),
  waitForConnections: true,
  queueLimit: 0
});

const policy = createPolicyStore(db);
setPolicyStore(policy);

function splitNumbers(value) {
  return [...new Set(
    String(value || '')
      .split(',')
      .map(v => v.trim())
      .filter(Boolean)
  )];
}

function localNumber(number) {
  const n = String(number || '');
  return n.startsWith('62') ? '0' + n.slice(2) : n;
}

function updateStatus(number, status) {
  return new Promise((resolve, reject) => {
    db.query(
      `UPDATE batal_praktek_detil_wa
          SET status = ?
        WHERE no_hp = ?`,
      [status, localNumber(number)],
      (err, result) => {
        if (err) return reject(err);
        resolve(result);
      }
    );
  });
}

app.get('/status', (req, res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');

  return res.json({
    success: true,
    ...getConnectionStatus()
  });
});

app.get('/health', async (req, res) => {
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
        policyGuard: 'enabled'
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

app.post('/send', async (req, res) => {
  const numbers = String(req.body?.numbers || '').trim();
  const message = String(req.body?.message || '').trim();
  const eventKey = String(req.body?.event_key || '').trim().slice(0, 128);

  if (!numbers || !message) {
    return res.status(400).json({
      success: false,
      message: 'numbers dan message wajib diisi'
    });
  }

  const batchCheck = policy.validateBatchSize(numbers);

  if (!batchCheck.allowed) {
    return res.status(413).json({
      success: false,
      message: `Batch terlalu besar. Maksimal ${process.env.WA_MAX_BATCH_SIZE || 500} nomor per request.`
    });
  }

  const numberList = splitNumbers(numbers);

  if (!numberList.length) {
    return res.status(400).json({
      success: false,
      message: 'Tidak ada nomor penerima yang valid.'
    });
  }

  try {
    await policy.ensureSchema();

    console.log('\n========================================');
    console.log('📨 REQUEST /send');
    console.log('========================================');
    console.log('Recipients:', numberList.length);
    console.log('Message length:', message.length);
    console.log('Event key:', eventKey ? 'present' : 'legacy');
    console.log('Policy guard: ENABLED');
    console.log('========================================\n');

    const results = await sendMessage(
      numberList.join(','),
      message,
      eventKey || null
    );

    await Promise.all(
      results.map(r => updateStatus(r.number, r.status))
    );

    const summary = {
      total: results.length,
      sent: results.filter(r => r.status === 1).length,
      failed: results.filter(r => r.status === 2).length,
      blocked: results.filter(r => r.status === 3).length,
      optedOut: results.filter(r => r.status === 4).length,
      duplicate: results.filter(r => r.status === 5).length
    };

    return res.json({
      success: true,
      message: summary.sent > 0
        ? 'Proses selesai.'
        : 'Tidak ada pesan yang dikirim karena guardrail atau koneksi.',
      summary,
      data: results
    });
  } catch (err) {
    console.error('❌ /send error:', err.message);

    return res.status(500).json({
      success: false,
      message: err.message
    });
  }
});

// Admin dashboard APIs share this server on WA_GATEWAY_PORT (default 9002).
require('./adminApi')(app, { db: db });

// Start the HTTP API independently of database initialization.
// This keeps /status and QR pairing available even while MariaDB is being repaired.
if (!process.env.WA_DB_PASSWORD) {
  console.warn('⚠️ WA_DB_PASSWORD belum diatur. Jalankan "node migrate-db-env.js" atau isi .env.');
  console.warn('⚠️ API/QR tetap aktif, tetapi health, riwayat, dan pengiriman membutuhkan database.');
}

const httpServer = app.listen(port, '0.0.0.0', () => {
  console.log('='.repeat(60));
  console.log('🚀 WhatsApp Gateway Server');
  console.log(`📡 API aktif pada port ${port}`);
  console.log(`🗄️ Database: ${process.env.WA_DB_HOST || '192.168.0.33'}:${process.env.WA_DB_PORT || 3306}/${process.env.WA_DB_NAME || 'rsiklaten'}`);
  console.log('🔐 Password database: ' + (process.env.WA_DB_PASSWORD ? 'TERKONFIGURASI' : 'BELUM DIATUR'));
  console.log('🛡️ Policy guard: ENABLED');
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
