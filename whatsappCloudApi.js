'use strict';
function getConfig() {
  return {
    version: String(process.env.WA_CLOUD_API_VERSION || 'v27.0').trim(),
    phoneNumberId: String(process.env.WA_CLOUD_PHONE_NUMBER_ID || '').trim(),
    accessToken: String(process.env.WA_CLOUD_ACCESS_TOKEN || '').trim(),
    templateName: String(process.env.WA_CLOUD_TEMPLATE_NAME || '').trim(),
    templateLanguage: String(process.env.WA_CLOUD_TEMPLATE_LANGUAGE || 'id').trim(),
    appSecret: String(process.env.WA_META_APP_SECRET || '').trim(),
    webhookVerifyToken: String(process.env.WA_WEBHOOK_VERIFY_TOKEN || '').trim()
  };
}
function isConfigured() {
  const c = getConfig();
  return /^v\\d+\\.\\d+$/.test(c.version)
    && Boolean(c.phoneNumberId && c.accessToken && c.templateName && c.templateLanguage && c.appSecret && c.webhookVerifyToken);
}
async function graphRequest(payload) {
  const c = getConfig();
  if (!c.phoneNumberId || !c.accessToken) {
    const error = new Error('Kredensial WhatsApp Cloud API belum lengkap.');
    error.code = 'CLOUD_API_NOT_CONFIGURED';
    throw error;
  }
  if (typeof fetch !== 'function') {
    const error = new Error('Runtime Node.js membutuhkan fetch bawaan (Node.js 18 atau lebih baru).');
    error.code = 'FETCH_UNAVAILABLE';
    throw error;
  }
  const response = await fetch('https://graph.facebook.com/' + c.version + '/' + encodeURIComponent(c.phoneNumberId) + '/messages', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + c.accessToken, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000)
  });
  let body = {};
  try { body = await response.json(); } catch (_) {}
  if (!response.ok) {
    const message = body && body.error && body.error.message ? String(body.error.message) : 'Meta Graph API menolak permintaan pengiriman.';
    const error = new Error(message);
    error.code = body && body.error && body.error.code ? String(body.error.code) : 'META_CLOUD_API_ERROR';
    error.httpStatus = response.status;
    throw error;
  }
  return body;
}
async function sendTemplateMessage(number, message) {
  const c = getConfig();
  if (!isConfigured()) {
    const error = new Error('Cloud API belum siap. Lengkapi Phone Number ID, Access Token, template yang disetujui, dan webhook Meta.');
    error.code = 'CLOUD_API_NOT_CONFIGURED';
    throw error;
  }
  const text = String(message || '').trim();
  if (!text || text.length > 1024) {
    const error = new Error('Isi parameter template harus 1–1024 karakter.');
    error.code = 'INVALID_TEMPLATE_PARAMETER';
    throw error;
  }
  const result = await graphRequest({
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: String(number).replace(/\\D/g, ''),
    type: 'template',
    template: { name: c.templateName, language: { code: c.templateLanguage }, components: [{ type: 'body', parameters: [{ type: 'text', text }] }] }
  });
  return { provider: 'meta_cloud_api', messageId: result && result.messages && result.messages[0] ? result.messages[0].id || null : null };
}
async function sendTextMessage(number, message) {
  const text = String(message || '').trim();
  if (!text || text.length > 4096) throw new Error('Pesan balasan otomatis tidak valid.');
  const result = await graphRequest({
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: String(number).replace(/\\D/g, ''),
    type: 'text',
    text: { preview_url: false, body: text }
  });
  return { provider: 'meta_cloud_api', messageId: result && result.messages && result.messages[0] ? result.messages[0].id || null : null };
}
module.exports = { isConfigured, sendTemplateMessage, sendTextMessage, getConfig };
