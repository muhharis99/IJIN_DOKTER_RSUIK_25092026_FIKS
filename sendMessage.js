'use strict';
const cloudApi = require('./whatsappCloudApi');
let policyStore = null;
let sendInProgress = false;

function setPolicyStore(store) { policyStore = store || null; }
function normalizeNumber(number) {
  const digits = String(number || '').replace(/[^0-9]/g, '');
  if (!digits) return null;
  if (digits.startsWith('0')) return '62' + digits.slice(1);
  if (digits.startsWith('8')) return '62' + digits;
  if (digits.startsWith('62')) return digits;
  return null;
}
function maskNumber(number) {
  const value = normalizeNumber(number) || String(number || '').replace(/[^0-9]/g, '');
  return value.length > 4 ? '****' + value.slice(-4) : '****';
}
function getConnectionStatus() {
  const ready = String(process.env.WA_TRANSPORT || 'cloud_api').toLowerCase() === 'cloud_api' && cloudApi.isConfigured();
  return {
    phase: ready ? 'ready' : 'configuration_required',
    label: ready ? 'WhatsApp Business Cloud API telah dikonfigurasi.' : 'Cloud API belum lengkap. Pengiriman masih dikunci.',
    state: ready ? 'META_CLOUD_API_READY' : 'META_CLOUD_API_CONFIGURATION_REQUIRED',
    ready, authenticated: ready, qrAvailable: false,
    account: { number: null, name: null, platform: 'Meta WhatsApp Business Platform' },
    transport: 'Meta WhatsApp Business Platform Cloud API',
    connectedAt: null, lastQrAt: null, lastDisconnectReason: null, lastError: null,
    loadingPercent: null, loadingMessage: '', updatedAt: new Date().toISOString(), sendInProgress
  };
}
function getQrDataUrl() { return null; }
function qrNotSupported(name) {
  const error = new Error(name + ' tidak tersedia pada WhatsApp Business Cloud API. Kelola nomor melalui Meta Business Manager.');
  error.code = 'QR_NOT_SUPPORTED';
  return error;
}
async function sendMessage(numbers, message, eventKey = null) {
  if (String(process.env.WA_TRANSPORT || 'cloud_api').toLowerCase() !== 'cloud_api') {
    const error = new Error('Transport WhatsApp Web tidak resmi dinonaktifkan. Gunakan WhatsApp Business Platform Cloud API.');
    error.code = 'UNOFFICIAL_TRANSPORT_DISABLED';
    throw error;
  }
  if (sendInProgress) {
    const error = new Error('Pengiriman lain masih berlangsung.');
    error.code = 'SEND_IN_PROGRESS';
    throw error;
  }
  if (!cloudApi.isConfigured()) {
    const error = new Error('Cloud API belum dikonfigurasi dengan kredensial Meta, webhook, dan template yang disetujui.');
    error.code = 'CLOUD_API_NOT_CONFIGURED';
    throw error;
  }
  if (!policyStore) throw new Error('Policy guard belum terinisialisasi.');
  if (!numbers || !message) throw new Error('Nomor dan pesan wajib diisi.');

  sendInProgress = true;
  try {
    const recipients = [...new Set(String(numbers).split(',').map(value => value.trim()).filter(Boolean))];
    const results = [];
    for (const original of recipients) {
      const number = normalizeNumber(original);
      if (!number) {
        results.push({ number: original, status: 2, reason: 'invalid_number' });
        continue;
      }
      try {
        const guard = await policyStore.canSend(number, message, eventKey);
        if (!guard.allowed) {
          results.push({ number, status: guard.status, reason: guard.reason });
          continue;
        }
        const accepted = await cloudApi.sendTemplateMessage(number, message);
        try { await policyStore.recordOutbound(number, message, 1, null, eventKey); }
        catch (error) { console.error('Meta menerima pesan, tetapi audit log gagal:', error.message); }
        results.push({ number, status: 1, reason: 'accepted_by_meta', provider: accepted.provider, message_id: accepted.messageId });
      } catch (error) {
        console.error('Cloud API gagal untuk', maskNumber(number), error.code || 'CLOUD_API_ERROR');
        try { await policyStore.recordOutbound(number, message, 2, error.code || 'cloud_api_error', eventKey); } catch (_) {}
        results.push({ number, status: 2, reason: error.code || 'cloud_api_error' });
      }
    }
    return results;
  } finally { sendInProgress = false; }
}
async function restartConnection() { throw qrNotSupported('Restart QR'); }
async function requestNewQr() { throw qrNotSupported('QR pairing'); }
async function logoutAndSwitchAccount() { throw qrNotSupported('Ganti nomor QR'); }
module.exports = {
  sendMessage, setPolicyStore, getConnectionStatus, getQrDataUrl,
  requestNewQr, restartConnection, logoutAndSwitchAccount,
  normalizeNumber, maskNumber, get client() { return null; }
};
