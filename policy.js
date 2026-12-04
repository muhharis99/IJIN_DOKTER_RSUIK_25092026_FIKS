'use strict';

const crypto = require('crypto');

const START_WORDS = new Set(['daftar', 'start', 'mulai', 'optin', 'opt-in']);
const ACCEPT_WORDS = new Set(['setuju', 'ya', 'saya setuju', 'setuju menerima']);
const OPT_OUT_WORDS = new Set(['stop', 'berhenti', 'unsubscribe', 'optout', 'opt-out', 'jangan kirim', 'jangan kirim lagi']);

function normalizeNumber(number) {
  const digits = String(number || '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('0')) return '62' + digits.slice(1);
  if (digits.startsWith('8')) return '62' + digits;
  if (digits.startsWith('62')) return digits;
  return digits;
}

function maskNumber(number) {
  const n = normalizeNumber(number) || String(number || '');
  return n.length > 4 ? '****' + n.slice(-4) : '****';
}

function cleanBody(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function query(pool, sql, params = []) {
  return new Promise((resolve, reject) => {
    pool.query(sql, params, (error, rows) => {
      if (error) return reject(error);
      resolve(rows);
    });
  });
}

async function hasColumn(pool, table, column) {
  const rows = await query(pool,
    `SELECT COUNT(*) AS total FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column]);
  return Number(rows[0]?.total || 0) > 0;
}

async function hasIndex(pool, table, index) {
  const rows = await query(pool,
    `SELECT COUNT(*) AS total FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [table, index]);
  return Number(rows[0]?.total || 0) > 0;
}

function createPolicyStore(pool) {
  const MAX_DAILY_PER_NUMBER = Math.max(1, Number(process.env.WA_MAX_DAILY_PER_NUMBER || 10));
  const MAX_BATCH_SIZE = Math.max(1, Number(process.env.WA_MAX_BATCH_SIZE || 500));
  const CONSENT_PENDING_HOURS = Math.max(1, Math.min(72, Number(process.env.WA_CONSENT_PENDING_HOURS || 24)));

  async function ensureSchema() {
    await query(pool, `
      CREATE TABLE IF NOT EXISTS wa_contact_consent (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        no_hp VARCHAR(32) NOT NULL,
        service_opt_in TINYINT(1) NOT NULL DEFAULT 0,
        service_opt_in_at DATETIME NULL,
        service_opt_in_source VARCHAR(120) NULL,
        service_opt_out_at DATETIME NULL,
        service_opt_in_pending_at DATETIME NULL,
        last_inbound_at DATETIME NULL,
        last_inbound_text TEXT NULL,
        last_outbound_at DATETIME NULL,
        PRIMARY KEY (id),
        UNIQUE KEY uq_wa_contact_consent_no_hp (no_hp),
        KEY idx_wa_contact_consent_optin (service_opt_in),
        KEY idx_wa_contact_consent_inbound (last_inbound_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await query(pool, `
      CREATE TABLE IF NOT EXISTS wa_send_log (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        no_hp VARCHAR(32) NOT NULL,
        message_hash CHAR(64) NOT NULL,
        event_key VARCHAR(128) NULL,
        status TINYINT NOT NULL,
        reason VARCHAR(160) NULL,
        provider_message_id VARCHAR(128) NULL,
        provider_status VARCHAR(32) NULL,
        record_ids LONGTEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_wa_send_log_phone_time (no_hp, created_at),
        KEY idx_wa_send_log_hash (no_hp, message_hash, created_at),
        KEY idx_wa_send_log_event (no_hp, event_key, created_at),
        KEY idx_wa_send_log_provider_id (provider_message_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await query(pool, `
      CREATE TABLE IF NOT EXISTS wa_webhook_events (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        message_id VARCHAR(128) NOT NULL,
        event_type VARCHAR(32) NOT NULL,
        received_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_wa_webhook_message_id (message_id),
        KEY idx_wa_webhook_received_at (received_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await query(pool, `
      CREATE TABLE IF NOT EXISTS wa_consent_audit (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        no_hp VARCHAR(32) NOT NULL,
        event_type VARCHAR(32) NOT NULL,
        source VARCHAR(120) NOT NULL,
        notice_version VARCHAR(64) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_wa_consent_audit_phone_time (no_hp, created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    const migrations = [
      ['wa_contact_consent', 'service_opt_in_pending_at', 'ALTER TABLE wa_contact_consent ADD COLUMN service_opt_in_pending_at DATETIME NULL AFTER service_opt_out_at'],
      ['wa_send_log', 'event_key', 'ALTER TABLE wa_send_log ADD COLUMN event_key VARCHAR(128) NULL AFTER message_hash'],
      ['wa_send_log', 'provider_message_id', 'ALTER TABLE wa_send_log ADD COLUMN provider_message_id VARCHAR(128) NULL'],
      ['wa_send_log', 'provider_status', 'ALTER TABLE wa_send_log ADD COLUMN provider_status VARCHAR(32) NULL'],
      ['wa_send_log', 'record_ids', 'ALTER TABLE wa_send_log ADD COLUMN record_ids LONGTEXT NULL']
    ];
    for (const [table, column, sql] of migrations) {
      if (!(await hasColumn(pool, table, column))) await query(pool, sql);
    }

    const indexMigrations = [
      ['wa_send_log', 'idx_wa_send_log_event', 'ALTER TABLE wa_send_log ADD KEY idx_wa_send_log_event (no_hp, event_key, created_at)'],
      ['wa_send_log', 'idx_wa_send_log_provider_id', 'ALTER TABLE wa_send_log ADD KEY idx_wa_send_log_provider_id (provider_message_id)']
    ];
    for (const [table, index, sql] of indexMigrations) {
      if (!(await hasIndex(pool, table, index))) await query(pool, sql);
    }
  }

  async function getConsent(number) {
    const noHp = normalizeNumber(number);
    if (!noHp) return null;
    const rows = await query(pool,
      'SELECT * FROM wa_contact_consent WHERE no_hp = ? LIMIT 1', [noHp]);
    return rows[0] || null;
  }

  async function auditConsent(number, eventType, source) {
    const noHp = normalizeNumber(number);
    if (!noHp) return;
    await query(pool,
      `INSERT INTO wa_consent_audit (no_hp, event_type, source, notice_version)
       VALUES (?, ?, ?, ?)`,
      [noHp, eventType, String(source || 'whatsapp_inbound').slice(0, 120),
       String(process.env.WA_OPTIN_NOTICE_VERSION || 'service-schedule-v1').slice(0, 64)]);
  }

  async function upsertInbound(number) {
    const noHp = normalizeNumber(number);
    if (!noHp) return;
    // Do not persist the message body; the sender's content may contain personal data.
    await query(pool, `
      INSERT INTO wa_contact_consent (no_hp, last_inbound_at, last_inbound_text)
      VALUES (?, NOW(), NULL)
      ON DUPLICATE KEY UPDATE last_inbound_at = NOW(), last_inbound_text = NULL
    `, [noHp]);
  }

  async function setOptInPending(number, source = 'whatsapp_keyword:DAFTAR') {
    const noHp = normalizeNumber(number);
    if (!noHp) return;
    await query(pool, `
      INSERT INTO wa_contact_consent
        (no_hp, service_opt_in, service_opt_in_pending_at, service_opt_in_source)
      VALUES (?, 0, NOW(), ?)
      ON DUPLICATE KEY UPDATE
        service_opt_in_pending_at = NOW(),
        service_opt_in_source = VALUES(service_opt_in_source)
    `, [noHp, source]);
    await auditConsent(noHp, 'PENDING', source);
  }

  async function setOptIn(number, source = 'whatsapp_double_opt_in') {
    const noHp = normalizeNumber(number);
    if (!noHp) return;
    await query(pool, `
      INSERT INTO wa_contact_consent
        (no_hp, service_opt_in, service_opt_in_at, service_opt_in_source,
         service_opt_out_at, service_opt_in_pending_at)
      VALUES (?, 1, NOW(), ?, NULL, NULL)
      ON DUPLICATE KEY UPDATE
        service_opt_in = 1,
        service_opt_in_at = NOW(),
        service_opt_in_source = VALUES(service_opt_in_source),
        service_opt_out_at = NULL,
        service_opt_in_pending_at = NULL
    `, [noHp, source]);
    await auditConsent(noHp, 'OPT_IN', source);
  }

  async function setOptOut(number, source = 'whatsapp_keyword:STOP') {
    const noHp = normalizeNumber(number);
    if (!noHp) return;
    await query(pool, `
      INSERT INTO wa_contact_consent
        (no_hp, service_opt_in, service_opt_out_at, service_opt_in_source,
         service_opt_in_pending_at)
      VALUES (?, 0, NOW(), ?, NULL)
      ON DUPLICATE KEY UPDATE
        service_opt_in = 0,
        service_opt_out_at = NOW(),
        service_opt_in_pending_at = NULL,
        service_opt_in_source = VALUES(service_opt_in_source)
    `, [noHp, source]);
    await auditConsent(noHp, 'OPT_OUT', source);
  }

  async function recordInbound(message, replyHandler) {
    if (!message || !message.from) return;
    const noHp = normalizeNumber(String(message.from).split('@')[0]);
    if (!noHp) return;

    const body = cleanBody(message.body || (message.text && message.text.body) || '');
    await upsertInbound(noHp);
    const reply = async (text) => {
      if (typeof replyHandler === 'function') return replyHandler(noHp, text);
    };
    const support = String(process.env.WA_SUPPORT_CONTACT_TEXT || '').trim();
    const privacyUrl = String(process.env.WA_PRIVACY_POLICY_URL || '').trim();
    const helpLine = support ? '\n\nBantuan petugas: ' + support : '';
    const privacyLine = privacyUrl ? '\nKebijakan privasi: ' + privacyUrl : '';

    if (OPT_OUT_WORDS.has(body)) {
      await setOptOut(noHp, 'whatsapp_inbound:STOP');
      try {
        await reply('Permintaan berhenti diterima. Notifikasi layanan perubahan jadwal praktik dokter dari RSU Islam Klaten telah dinonaktifkan. Anda tidak akan menerima notifikasi layanan berikutnya.' + helpLine);
      } catch (error) {
        console.warn('Gagal mengirim konfirmasi opt-out ke', maskNumber(noHp), error.message);
      }
      return;
    }

    if (START_WORDS.has(body)) {
      await setOptInPending(noHp, 'whatsapp_inbound:DAFTAR');
      try {
        await reply(
          'Konfirmasi persetujuan WhatsApp — RSU Islam Klaten.\n\n' +
          'Kami hanya akan mengirim notifikasi layanan mengenai perubahan jadwal praktik dokter melalui WhatsApp. Pesan ini bukan promosi dan tidak berisi diagnosis atau rekam medis.\n\n' +
          'Balas SETUJU untuk menyetujui kategori pesan tersebut. Balas STOP untuk membatalkan. Persetujuan dapat dicabut kapan saja.' +
          privacyLine + helpLine
        );
      } catch (error) {
        console.warn('Gagal mengirim konfirmasi persetujuan ke', maskNumber(noHp), error.message);
      }
      return;
    }

    if (ACCEPT_WORDS.has(body)) {
      const consent = await getConsent(noHp);
      const pendingAt = consent && consent.service_opt_in_pending_at
        ? new Date(consent.service_opt_in_pending_at).getTime()
        : 0;
      const pendingValid = pendingAt > 0
        && Date.now() - pendingAt <= CONSENT_PENDING_HOURS * 60 * 60 * 1000;
      if (!pendingValid) {
        try { await reply('Untuk memulai persetujuan notifikasi layanan RSU Islam Klaten, kirim DAFTAR terlebih dahulu.' + helpLine); }
        catch (error) { console.warn('Gagal merespons konfirmasi tanpa permintaan awal:', error.message); }
        return;
      }
      await setOptIn(noHp, 'whatsapp_double_opt_in:DAFTAR_SETUJU');
      try {
        await reply('Terima kasih. Persetujuan Anda untuk menerima notifikasi perubahan jadwal praktik dokter RSU Islam Klaten melalui WhatsApp telah aktif. Untuk berhenti kapan saja, balas STOP.' + helpLine);
      } catch (error) {
        console.warn('Gagal mengirim konfirmasi opt-in ke', maskNumber(noHp), error.message);
      }
    }
  }

  async function claimWebhookEvent(messageId, eventType = 'message') {
    const id = String(messageId || '').trim();
    if (!id) return false;
    const result = await query(pool,
      'INSERT IGNORE INTO wa_webhook_events (message_id, event_type) VALUES (?, ?)',
      [id.slice(0, 128), String(eventType || 'message').slice(0, 32)]);
    return Boolean(result && result.affectedRows === 1);
  }

  async function canSend(number, message, eventKey = null) {
    const noHp = normalizeNumber(number);
    if (!noHp) return { allowed: false, status: 3, reason: 'invalid_number' };

    const consent = await getConsent(noHp);
    if (consent && consent.service_opt_out_at) return { allowed: false, status: 4, reason: 'opted_out' };
    if (!consent || Number(consent.service_opt_in) !== 1) {
      return { allowed: false, status: 3, reason: 'explicit_opt_in_required' };
    }

    if (eventKey) {
      const existing = await query(pool,
        `SELECT status FROM wa_send_log WHERE no_hp = ? AND event_key = ? AND status IN (1, 6)
         ORDER BY id DESC LIMIT 1`,
        [noHp, String(eventKey).slice(0, 128)]);
      if (existing.length) return { allowed: false, status: 5, reason: 'duplicate_event' };
    }

    const dailyRows = await query(pool,
      `SELECT COUNT(*) AS total FROM wa_send_log
        WHERE no_hp = ? AND status IN (1, 6)
          AND created_at >= CURDATE()
          AND created_at < DATE_ADD(CURDATE(), INTERVAL 1 DAY)`,
      [noHp]);
    if (Number(dailyRows[0]?.total || 0) >= MAX_DAILY_PER_NUMBER) {
      return { allowed: false, status: 3, reason: 'daily_recipient_limit' };
    }
    return { allowed: true, status: 0, reason: null, eventKey: eventKey ? String(eventKey).slice(0, 128) : null };
  }

  async function recordOutbound(number, message, status, reason = null, eventKey = null, meta = {}) {
    const noHp = normalizeNumber(number);
    if (!noHp) return null;
    const hash = crypto.createHash('sha256').update(String(message || ''), 'utf8').digest('hex');
    const providerMessageId = meta && meta.providerMessageId ? String(meta.providerMessageId).slice(0, 128) : null;
    const recordIds = meta && Array.isArray(meta.recordIds)
      ? JSON.stringify(meta.recordIds.map(Number).filter(id => Number.isSafeInteger(id) && id > 0))
      : null;
    const providerStatus = Number(status) === 6 ? 'accepted' : (Number(status) === 1 ? 'sent' : 'failed');

    const result = await query(pool,
      `INSERT INTO wa_send_log
        (no_hp, message_hash, event_key, status, reason, provider_message_id, provider_status, record_ids)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [noHp, hash, eventKey ? String(eventKey).slice(0, 128) : null, Number(status),
       reason ? String(reason).slice(0, 160) : null, providerMessageId, providerStatus, recordIds]);

    if (Number(status) === 1 || Number(status) === 6) {
      await query(pool,
        `INSERT INTO wa_contact_consent (no_hp, last_outbound_at)
         VALUES (?, NOW())
         ON DUPLICATE KEY UPDATE last_outbound_at = NOW()`,
        [noHp]);
    }
    return result.insertId || null;
  }

  async function updateProviderStatus(messageId, providerStatus, errorText = null) {
    const id = String(messageId || '').trim();
    if (!id) return null;
    const rows = await query(pool,
      'SELECT no_hp, record_ids FROM wa_send_log WHERE provider_message_id = ? ORDER BY id DESC LIMIT 1',
      [id.slice(0, 128)]);
    if (!rows.length) return null;

    const normalizedStatus = String(providerStatus || '').toLowerCase().slice(0, 32);
    const failed = normalizedStatus === 'failed';
    const sent = ['sent', 'delivered', 'read'].includes(normalizedStatus);
    await query(pool,
      \`UPDATE wa_send_log
          SET provider_status = ?,
              status = CASE WHEN ? = 'failed' THEN 2
                            WHEN ? IN ('sent', 'delivered', 'read') THEN 1
                            ELSE status END,
              reason = CASE WHEN ? = 'failed' THEN ? ELSE reason END
        WHERE provider_message_id = ?\`,
      [normalizedStatus, normalizedStatus, normalizedStatus, normalizedStatus,
       errorText ? String(errorText).slice(0, 160) : 'meta_delivery_failed', id.slice(0, 128)]);

    let recordIds = [];
    try { recordIds = JSON.parse(rows[0].record_ids || '[]'); } catch (_) {}
    return { number: rows[0].no_hp, recordIds, status: failed ? 2 : (sent ? 1 : 6) };
  }

  async function releaseWebhookEvent(messageId) {
    const id = String(messageId || '').trim();
    if (!id) return;
    await query(pool, 'DELETE FROM wa_webhook_events WHERE message_id = ?', [id.slice(0, 128)]);
  }

  function validateBatchSize(numbers) {
    const list = Array.isArray(numbers)
      ? [...new Set(numbers.map(value => String(value || '').trim()).filter(Boolean))]
      : [...new Set(String(numbers || '').split(',').map(value => value.trim()).filter(Boolean))];
    return { list, allowed: list.length <= MAX_BATCH_SIZE };
  }

  return {
    ensureSchema,
    getConsent,
    setOptInPending,
    setOptIn,
    setOptOut,
    recordInbound,
    claimWebhookEvent,
    releaseWebhookEvent,
    canSend,
    recordOutbound,
    updateProviderStatus,
    validateBatchSize,
    maskNumber,
    normalizeNumber
  };
}

module.exports = { createPolicyStore, normalizeNumber };
