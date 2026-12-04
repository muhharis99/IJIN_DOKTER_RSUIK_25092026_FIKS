'use strict';
function getConfig() {
  return {
    version: String(process.env.WA_CLOUD_API_VERSION || 'v27.0').trim(),
    phoneNumberId: String(process.env.WA_CLOUD_PHONE_NUMBER_ID || '').trim(),
    accessToken: String(process.env.WA_CLOUD_ACCESS_TOKEN || '').trim(),
    templateName: String(process.env.WA_CLOUD_TEMPLATE_NAME || '').trim(),
    templateLanguage: String(process.env.WA_CLOUD_TEMPLATE_LANGUAGE || 'id').trim(),
    appSecret: String(process.env.WA_META_APP_SECRET || '').trim(),
    webhookVerifyToken: String(process.env.WA_WEBHOOK_VERIFY_TOKEN || '').trim(),
    privacyPolicyUrl: String(process.env.WA_PRIVACY_POLICY_URL || '').trim(),
    supportContactText: String(process.env.WA_SUPPORT_CONTACT_TEXT || '').trim()
  };
}
function validGraphVersion(value) {
  const parts = String(value || '').split('.');
  return parts.length === 2 && parts[0][0] === 'v'
    && /^[0-9]+$/.test(parts[0].slice(1)) && /^[0-9]+$/.test(parts[1]);
}
function isConfigured() {
  const c = getConfig();
  const validSupport = /(?:\+?[0-9][0-9 ()-]{7,}|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|https:\/\/\S+)/i.test(c.supportContactText)
    && !/CHANGE_TO|kanal resmi rumah sakit/i.test(c.supportContactText);
  const validPrivacyUrl = /^https:\/\/.+/i.test(c.privacyPolicyUrl)
    && !/CHANGE_TO|example\.com/i.test(c.privacyPolicyUrl);
  return validGraphVersion(c.version)
    && Boolean(c.phoneNumberId && c.accessToken && c.templateName && c.templateLanguage
      && c.appSecret && c.webhookVerifyToken && validPrivacyUrl && validSupport);
}

async function graphRequest(payload) {
  const c = getConfig();
  if (!c.phoneNumberId || !c.accessToken) {
    const error = new Error('Kredensial WhatsApp Cloud API belum lengkap.');
    error.code = 'CLOUD_API_NOT_CONFIGURED';
    throw error;
  }
  if (typeof fetch !== 'function' || typeof AbortSignal === 'undefined' || typeof AbortSignal.timeout !== 'function') {
    const error = new Error('Runtime Node.js membutuhkan fetch dan AbortSignal.timeout (Node.js 18.17+).');
    error.code = 'FETCH_UNAVAILABLE';
    throw error;
  }
  let response;
  try {
    response = await fetch('https://graph.facebook.com/' + c.version + '/' + encodeURIComponent(c.phoneNumberId) + '/messages', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + c.accessToken, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20000)
    });
  } catch (cause) {
    const error = new Error('Koneksi ke Meta Graph API gagal. Periksa jaringan gateway.');
    error.code = 'META_NETWORK_ERROR';
    error.cause = cause;
    throw error;
  }
  let body = {};
  try { body = await response.json(); } catch (_) {}
  if (!response.ok) {
    const error = new Error(body?.error?.message || 'Meta Graph API menolak permintaan pengiriman.');
    error.code = body?.error?.code ? String(body.error.code) : 'META_CLOUD_API_ERROR';
    error.httpStatus = response.status;
    throw error;
  }
  return body;
}
async function sendTemplateMessage(number, message) {
  const c = getConfig();
  if (!isConfigured()) {
    const error = new Error('Cloud API belum siap. Lengkapi kredensial Meta dan template pesan yang sudah disetujui.');
    error.code = 'CLOUD_API_NOT_CONFIGURED';
    throw error;
  }
  const text = String(message || '').trim();
  if (!text || text.length > 1024) {
    const error = new Error('Parameter isi template harus 1–1024 karakter.');
    error.code = 'INVALID_TEMPLATE_PARAMETER';
    throw error;
  }
  const recipient = String(number || '').replace(/[^0-9]/g, '');
  if (!recipient) {
    const error = new Error('Nomor tujuan tidak valid.');
    error.code = 'INVALID_NUMBER';
    throw error;
  }
  const result = await graphRequest({
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: recipient,
    type: 'template',
    template: { name: c.templateName, language: { code: c.templateLanguage }, components: [{ type: 'body', parameters: [{ type: 'text', text }] }] }
  });
  return { provider: 'meta_cloud_api', messageId: result?.messages?.[0]?.id || null };
}
async function sendTextMessage(number, message) {
  const text = String(message || '').trim();
  if (!text || text.length > 4096) throw new Error('Balasan otomatis tidak valid.');
  const recipient = String(number || '').replace(/[^0-9]/g, '');
  if (!recipient) throw new Error('Nomor tujuan tidak valid.');
  const result = await graphRequest({
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: recipient,
    type: 'text',
    text: { preview_url: false, body: text }
  });
  return { provider: 'meta_cloud_api', messageId: result?.messages?.[0]?.id || null };
}
module.exports = { isConfigured, sendTemplateMessage, sendTextMessage, getConfig, validGraphVersion };
