'use strict';

const cloudApi = require('./whatsappCloudApi');

let policyStore = null;
let sendInProgress = false;

function normalizeNumber(number) {
  const digits = String(number || '').replace(/\\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('0')) return '62' + digits.slice(1);
  if (digits.startsWith('8')) return '62' + digits;
  if (digits.startsWith('62')) return digits;
  return digits;
}

function setPolicyStore(store) {
  policyStore = store || null;
}

function getConnectionStatus() {
  const ready = cloudApi.isConfigured();
  return {
    phase: ready ? 'ready' : 'configuration_required',
    label: ready
      ? 'Meta WhatsApp Business Cloud API telah dikonfigurasi.'
      : 'Kredensial Meta, template resmi, dan kontak dukungan belum lengkap.',
    state: ready ? 'META_CLOUD_API' : 'CONFIGURATION_REQUIRED',
    ready,
    authenticated: ready,
    qrAvailable: false,
    transport: 'Meta WhatsApp Business Platform Cloud API',
    connectedAt: null,
    lastQrAt: null,
    lastDisconnectReason: null,
    lastError: null,
    account: {
      number: process.env.WA_CLOUD_DISPLAY_NUMBER || null,
      name: 'RSU Islam Klaten',
      platform: 'Meta WhatsApp Business Platform Cloud API'
    },
    sendInProgress
  };
}

function unsupportedQrAction() {
  const error = new Error('WhatsApp Business Cloud API tidak menggunakan QR pairing. Kelola nomor melalui Meta Business Manager.');
  error.code = 'QR_NOT_SUPPORTED';
  throw error;
}

async function sendMessage(recipients, eventKey = null) {
  if (!cloudApi.isConfigured()) {
    const error = new Error('Pengiriman dinonaktifkan sampai Meta Cloud API, template yang disetujui, kebijakan privasi, dan kontak bantuan dikonfigurasi.');
    error.code = 'CLOUD_API_NOT_CONFIGURED';
    throw error;
  }
  if (!policyStore) throw new Error('Policy guard belum terinisialisasi.');
  if (sendInProgress) {
    const error = new Error('Pengiriman lain masih berlangsung.');
    error.code = 'SEND_IN_PROGRESS';
    throw error;
  }
  if (!Array.isArray(recipients) || recipients.length === 0) {
    const error = new Error('Tidak ada daftar penerima yang valid.');
    error.code = 'EMPTY_RECIPIENTS';
    throw error;
  }

  sendInProgress = true;
  try {
    const results = [];
    for (const recipient of recipients) {
      const number = normalizeNumber(recipient && recipient.number);
      const message = String(recipient && recipient.message || '').trim();
      const recordIds = Array.isArray(recipient && recipient.recordIds)
        ? recipient.recordIds.map(Number).filter(id => Number.isSafeInteger(id) && id > 0)
        : [];
      if (!number || !message || !recordIds.length) {
        results.push({ number: number || '', status: 2, reason: 'invalid_recipient_payload', recordIds });
        continue;
      }

      const guard = await policyStore.canSend(number, message, eventKey);
      if (!guard.allowed) {
        results.push({ number, status: guard.status, reason: guard.reason, recordIds });
        continue;
      }

      try {
        const response = await cloudApi.sendTemplateMessage(number, message);
        try {
          await policyStore.recordOutbound(number, message, 1, null, eventKey, {
            providerMessageId: response.messageId,
            recordIds
          });
        } catch (logError) {
          console.error('Cloud API menerima pesan, tetapi audit log gagal disimpan:', logError.message);
        }
        results.push({
          number,
          status: 1,
          reason: 'accepted_by_meta',
          provider: response.provider,
          messageId: response.messageId,
          recordIds
        });
      } catch (error) {
        try {
          await policyStore.recordOutbound(number, message, 2, error.code || 'meta_cloud_api_error', eventKey, { recordIds });
        } catch (logError) {
          console.error('Gagal mencatat kegagalan pengiriman:', logError.message);
        }
        results.push({ number, status: 2, reason: error.code || 'meta_cloud_api_error', recordIds });
      }
    }
    return results;
  } finally {
    sendInProgress = false;
  }
}

function getQrDataUrl() {
  return null;
}
async function requestNewQr() { return unsupportedQrAction(); }
async function restartConnection() { return unsupportedQrAction(); }
async function logoutAndSwitchAccount() { return unsupportedQrAction(); }

module.exports = {
  sendMessage,
  setPolicyStore,
  getConnectionStatus,
  getQrDataUrl,
  requestNewQr,
  restartConnection,
  logoutAndSwitchAccount,
  normalizeNumber
};
