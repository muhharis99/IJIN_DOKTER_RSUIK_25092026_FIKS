const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const QRCode = require('qrcode');
const fs = require('fs');
const path = require('path');
const { destroyClientSafely } = require('./clientLifecycle');
const cloudApi = require('./whatsappCloudApi');

let clientReady = false;
let initializing = false;
let authTimeoutRecoveryInProgress = false;
let policyStore = null;
let client = null;
let qrDataUrl = null;
let sendInProgress = false;
let lifecycleOperationInProgress = false;

const connectionStatus = {
  phase: 'starting',
  label: 'Memulai koneksi WhatsApp...',
  state: 'UNKNOWN',
  qrAvailable: false,
  loadingPercent: null,
  loadingMessage: '',
  authenticated: false,
  ready: false,
  webVersion: null,
  connectedAt: null,
  lastQrAt: null,
  lastDisconnectReason: null,
  lastError: null,
  updatedAt: new Date().toISOString(),
  events: []
};

function updateCompletedConnectionEventTypes() {
  const loadingEvents = connectionStatus.events
    .map(event => {
      const match = String(event.label || '').match(/^WhatsApp loading:\s*(\d+(?:\.\d+)?)%/i);
      return match ? { event, percent: Number(match[1]) } : null;
    })
    .filter(Boolean);

  // Saat persentase bertambah, langkah loading yang lebih rendah sudah terlewati.
  const currentPercent = Number(connectionStatus.loadingPercent);
  if (Number.isFinite(currentPercent)) {
    loadingEvents.forEach(({ event, percent }) => {
      if (percent < currentPercent && event.type !== 'error') {
        event.type = 'success';
      }
    });
  }

  // Setelah autentikasi berhasil, langkah QR tidak lagi menjadi proses yang tertunda.
  if (connectionStatus.authenticated) {
    connectionStatus.events.forEach(event => {
      if (/^QR diterima; menunggu pemindaian\.$/.test(String(event.label || '')) && event.type !== 'error') {
        event.type = 'success';
      }
    });
  }

  // READY berarti seluruh langkah koneksi yang sementara (kuning/biru) telah selesai.
  // Peringatan nyata dan error (mis. gagal membaca versi atau status) tetap terlihat.
  if (connectionStatus.ready || connectionStatus.phase === 'ready') {
    const completedPatterns = [
      /^QR diterima; menunggu pemindaian\.$/,
      /^WhatsApp loading:/,
      /^WhatsApp authenticated; menunggu sinkronisasi sesi dan event READY\.\.\.$/,
      /^State berubah: CONNECTED$/
    ];

    connectionStatus.events.forEach(event => {
      const label = String(event.label || '');
      if (event.type !== 'error' && completedPatterns.some(pattern => pattern.test(label))) {
        event.type = 'success';
      }
    });
  }
}

function updateConnectionStatus(patch, eventLabel, type = 'info') {
  Object.assign(connectionStatus, patch, {
    updatedAt: new Date().toISOString()
  });

  if (eventLabel) {
    connectionStatus.events.push({
      label: eventLabel,
      type,
      at: new Date().toISOString()
    });
    connectionStatus.events = connectionStatus.events.slice(-12);
  }

  updateCompletedConnectionEventTypes();
}

function getConnectionStatus() {
  let account = { number: null, name: null, platform: null };
  try {
    const info = client && client.info ? client.info : null;
    account = {
      number: info && info.wid && info.wid.user ? String(info.wid.user) : null,
      name: info && info.pushname ? String(info.pushname) : null,
      platform: info && info.platform ? String(info.platform) : null
    };
  } catch (_) {}
  const cloudMode = String(process.env.WA_TRANSPORT || 'cloud_api').toLowerCase() === 'cloud_api';
  const cloudConfigured = cloudMode && cloudApi.isConfigured();
  return {
    ...connectionStatus,
    phase: cloudMode ? (cloudConfigured ? 'ready' : 'configuration_required') : 'error',
    label: cloudMode
      ? (cloudConfigured ? 'WhatsApp Business Cloud API telah dikonfigurasi.' : 'Cloud API belum dikonfigurasi. Pengiriman tetap dikunci.')
      : 'Transport WhatsApp Web tidak resmi dinonaktifkan.',
    state: cloudMode ? 'META_CLOUD_API' : 'UNOFFICIAL_TRANSPORT_DISABLED',
    ready: cloudConfigured,
    authenticated: cloudConfigured,
    qrAvailable: false,
    account,
    sendInProgress,
    events: connectionStatus.events.map(event => ({ ...event }))
  };
}

function setPolicyStore(store) {
  policyStore = store;
}

const AUTH_PATH = path.join(__dirname, '.wwebjs_auth');

function createClient() {
const newClient = new Client({
  // WhatsApp Web lambat memuat versi kadang melewati batas bawaan 30 detik.
  authTimeoutMs: 90000,
  authStrategy: new LocalAuth({
    dataPath: AUTH_PATH
  }),

  puppeteer: {
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu'
    ]
  }

});

newClient._registerFramenavigatedHandler = function () {
  if (this._framenavigatedRegistered) return;
  this._framenavigatedRegistered = true;

  const activeClient = this;
  this.pupPage.on('framenavigated', (frame) => {
    Promise.resolve().then(async () => {
      if (frame.parentFrame() !== null) return;

      const isLogout =
        frame.url().includes('post_logout=1') || activeClient.lastLoggedOut;

      if (isLogout) {
        activeClient.emit('disconnected', 'LOGOUT');
        await activeClient.authStrategy.logout();
        await activeClient.authStrategy.beforeBrowserInitialized();
        await activeClient.authStrategy.afterBrowserInitialized();
        activeClient.lastLoggedOut = false;
      }

      const storeAvailable = await activeClient.pupPage.evaluate(() => {
        return typeof window.WWebJS !== 'undefined';
      });

      if (!isLogout && storeAvailable) return;
      await activeClient.inject();
    }).catch((err) => {
      const errorMessage = typeof err === 'string'
        ? err
        : String(err && err.message ? err.message : err);
      if (/auth timeout/i.test(errorMessage)) {
        void recoverAfterAuthTimeout(errorMessage);
        return;
      }

      console.error('❌ Gagal memproses navigasi halaman WhatsApp:', errorMessage);
      updateConnectionStatus(
        clientReady ? {} : {
          phase: 'error',
          label: 'Terjadi kendala saat memulihkan halaman WhatsApp.'
        },
        'Gagal memproses navigasi halaman WhatsApp: ' + errorMessage,
        clientReady ? 'warning' : 'error'
      );
    });
  });
};

  return newClient;
}

function bindClientEvents(targetClient) {
targetClient.on('qr', async (qr) => {
  if (targetClient !== client) return;
  updateConnectionStatus({
    phase: 'qr_required',
    label: 'QR tersedia. Silakan pindai menggunakan WhatsApp di HP.',
    qrAvailable: true,
    authenticated: false,
    ready: false,
    loadingPercent: null,
    loadingMessage: ''
  }, 'QR diterima; menunggu pemindaian.', 'warning');

  console.log('\n========================================');
  console.log('📸 SCAN QR WHATSAPP');
  console.log('========================================\n');

  qrcode.generate(qr, { small: true });

  try {
    const qrPath = path.join(__dirname, 'qr_code.png');
    qrDataUrl = await QRCode.toDataURL(qr);

    await QRCode.toFile(qrPath, qr);
    console.log(`🖼️ QR disimpan: ${qrPath}`);
    updateConnectionStatus({
      qrAvailable: true,
      lastQrAt: new Date().toISOString()
    }, 'QR berhasil dibuat dan disimpan.', 'success');
  } catch (err) {
    console.error('❌ Gagal menyimpan QR:', err.message);
    updateConnectionStatus({
      phase: 'error',
      label: 'QR gagal disimpan. Periksa akses file qr_code.png.',
      qrAvailable: false,
      lastError: err.message
    }, 'Gagal menyimpan QR: ' + err.message, 'error');
  }
});

targetClient.on('authenticated', () => {
  if (targetClient !== client) return;
  updateConnectionStatus({
    phase: 'authenticated',
    label: 'Autentikasi berhasil; menunggu sinkronisasi sesi...',
    authenticated: true,
    ready: false
  }, 'WhatsApp authenticated; menunggu sinkronisasi sesi dan event READY...', 'info');

  console.log('🔐 WhatsApp authenticated; menunggu sinkronisasi sesi dan event READY...');
});

targetClient.on('loading_screen', (percent, message) => {
  if (targetClient !== client) return;
  const progress = Number(percent);
  updateConnectionStatus({
    phase: connectionStatus.authenticated ? 'syncing' : 'loading',
    label: connectionStatus.authenticated
      ? 'Autentikasi berhasil; sinkronisasi WhatsApp sedang berlangsung...'
      : 'WhatsApp sedang dimuat' + (Number.isFinite(progress) ? ': ' + progress + '%' : '...'),
    loadingPercent: Number.isFinite(progress) ? progress : null,
    loadingMessage: String(message || '')
  }, 'WhatsApp loading: ' + (Number.isFinite(progress) ? progress + '%' : 'proses berjalan') + (message ? ' - ' + message : ''), 'info');

  console.log(`⏳ WhatsApp loading: ${percent}%${message ? ' - ' + message : ''}`);
});

targetClient.on('ready', async () => {
  if (targetClient !== client) return;
  clientReady = true;
  initializing = false;
  qrDataUrl = null;
  updateConnectionStatus({
    phase: 'ready',
    label: 'WhatsApp siap digunakan untuk mengirim pesan.',
    authenticated: true,
    ready: true,
    state: 'CONNECTED',
    qrAvailable: false,
    connectedAt: new Date().toISOString(),
    lastDisconnectReason: null,
    lastError: null,
    loadingPercent: 100
  }, 'WHATSAPP READY', 'success');

  console.log('\n========================================');
  console.log('🟢 WHATSAPP READY');
  console.log('========================================');

  try {
    const version = await targetClient.getWWebVersion();
    updateConnectionStatus({
      webVersion: String(version || '')
    }, 'WhatsApp Web Version: ' + String(version || 'tidak diketahui'), 'success');
    console.log('🌐 WhatsApp Web Version:', version);
  } catch (err) {
    console.warn('⚠️ Tidak dapat membaca WA Web version:', err.message);
    updateConnectionStatus({}, 'Versi WhatsApp Web tidak dapat dibaca: ' + err.message, 'warning');
  }

  try {
    const state = await targetClient.getState();
    updateConnectionStatus({
      state: String(state || 'UNKNOWN')
    }, 'State: ' + String(state || 'UNKNOWN'), state === 'CONNECTED' ? 'success' : 'warning');
    console.log('🔍 State:', state);
  } catch (err) {
    console.warn('⚠️ Tidak dapat membaca state:', err.message);
    updateConnectionStatus({}, 'Status koneksi tidak dapat dibaca: ' + err.message, 'warning');
  }

  console.log('========================================\n');
});

targetClient.on('auth_failure', (msg) => {
  if (targetClient !== client) return;
  console.error('❌ WhatsApp auth failure:', msg);
  clientReady = false;
  initializing = false;
  updateConnectionStatus({
    phase: 'error',
    label: 'Autentikasi WhatsApp gagal. Periksa terminal dan coba sambungkan kembali.',
    authenticated: false,
    ready: false,
    lastError: String(msg || 'Autentikasi gagal.')
  }, 'WhatsApp auth failure: ' + String(msg || 'alasan tidak diketahui'), 'error');
});

targetClient.on('disconnected', async (reason) => {
  if (targetClient !== client) return;
  console.warn('🔴 WhatsApp disconnected:', reason);

  clientReady = false;
  initializing = false;
  updateConnectionStatus({
    phase: 'disconnected',
    label: 'WhatsApp terputus. Silakan tunggu koneksi pulih atau pindai QR jika diminta.',
    authenticated: false,
    ready: false,
    state: 'DISCONNECTED',
    qrAvailable: false,
    lastDisconnectReason: String(reason || 'Alasan tidak diketahui.')
  }, 'WhatsApp disconnected: ' + String(reason || 'alasan tidak diketahui'), 'error');
});

targetClient.on('change_state', (state) => {
  if (targetClient !== client) return;
  console.log('🔄 WhatsApp state berubah:', state);
  const disconnected = ['DISCONNECTED', 'UNPAIRED', 'UNPAIRED_IDLE'].includes(state);

  updateConnectionStatus({
    state: String(state || 'UNKNOWN'),
    ...(disconnected ? {
      phase: state === 'DISCONNECTED' ? 'disconnected' : 'qr_required',
      label: state === 'DISCONNECTED'
        ? 'WhatsApp terputus.'
        : 'WhatsApp belum tertaut. Pindai QR untuk menghubungkan perangkat.',
      ready: false,
      authenticated: false,
      qrAvailable: state !== 'DISCONNECTED'
    } : state === 'CONNECTED' && !connectionStatus.ready ? {
      phase: 'syncing',
      label: 'WhatsApp tersambung; menunggu proses sinkronisasi sampai READY...',
      ready: false
    } : {})
  }, 'State berubah: ' + String(state || 'UNKNOWN'), disconnected ? 'warning' : 'info');

  if (disconnected) {
    clientReady = false;
  } else if (state === 'CONNECTED' && connectionStatus.ready) {
    clientReady = true;
  }
});

targetClient.on('message', async (message) => {
  if (targetClient !== client) return;
  if (!policyStore) return;
  try {
    await policyStore.recordInbound(message, targetClient);
  } catch (err) {
    console.error('❌ Gagal memproses pesan masuk untuk policy guard:', err.message);
  }
});

targetClient.on('error', (err) => {
  if (targetClient !== client) return;
  console.error('❌ WhatsApp client error:', err.message);
  if (!connectionStatus.ready) {
    updateConnectionStatus({
      phase: 'error',
      label: 'Terjadi kendala saat menghubungkan WhatsApp. Detail tersedia di terminal.',
      lastError: String(err?.message || err)
    }, 'WhatsApp client error: ' + String(err?.message || err), 'error');
  } else {
    updateConnectionStatus({}, 'WhatsApp client error: ' + String(err?.message || err), 'warning');
  }
});

}

client = createClient();
bindClientEvents(client);

const delay = (ms) => {
  return new Promise(resolve => setTimeout(resolve, ms));
};

function normalizeNumber(number) {
  const n = String(number || '').replace(/\D/g, '');

  if (!n) return null;
  if (n.startsWith('0')) return '62' + n.slice(1);
  if (n.startsWith('8')) return '62' + n;
  if (n.startsWith('62')) return n;
  return n;
}

function maskNumber(number) {
  return policyStore?.maskNumber
    ? policyStore.maskNumber(number)
    : ('****' + String(number || '').slice(-4));
}

async function ensureConnected() {
  try {
    const state = await client.getState();

    console.log('🔍 Current state:', state);

    if (state === 'CONNECTED') {
      clientReady = true;
      return true;
    }

    clientReady = false;

    console.warn('⚠️ WhatsApp belum CONNECTED:', state);

    return false;

  } catch (err) {
    clientReady = false;

    console.error(
      '❌ Gagal mengecek state WhatsApp:',
      err.message
    );

    return false;
  }
}

async function sendMessage(numbers, message, eventKey = null) {
  if (String(process.env.WA_TRANSPORT || 'cloud_api').toLowerCase() !== 'cloud_api') {
    const error = new Error('Pengiriman melalui sesi WhatsApp Web/klien tidak resmi dinonaktifkan. Gunakan WhatsApp Business Platform Cloud API.');
    error.code = 'UNOFFICIAL_TRANSPORT_DISABLED';
    throw error;
  }
  if (sendInProgress) {
    const error = new Error('Pengiriman WhatsApp lain masih berlangsung.');
    error.code = 'SEND_IN_PROGRESS';
    throw error;
  }
  if (!cloudApi.isConfigured()) {
    const error = new Error('WhatsApp Cloud API belum dikonfigurasi dengan kredensial Meta, webhook, dan template Utility yang sudah disetujui.');
    error.code = 'CLOUD_API_NOT_CONFIGURED';
    throw error;
  }
  if (!policyStore) throw new Error('Policy guard belum terinisialisasi. Pengiriman dihentikan.');
  if (!numbers || !message) throw new Error('Nomor dan pesan wajib diisi.');

  sendInProgress = true;
  try {
    const list = [...new Set(String(numbers).split(',').map(n => n.trim()).filter(Boolean))];
    const results = [];
    for (const originalNumber of list) {
      const intl = normalizeNumber(originalNumber);
      if (!intl) {
        results.push({ number: originalNumber, status: 2, reason: 'invalid_number' });
        continue;
      }
      try {
        const guard = await policyStore.canSend(intl, message, eventKey);
        if (!guard.allowed) {
          results.push({ number: intl, status: guard.status, reason: guard.reason });
          continue;
        }
        const sent = await cloudApi.sendTemplateMessage(intl, message);
        try { await policyStore.recordOutbound(intl, message, 1, null, eventKey); }
        catch (logError) { console.error('Pesan terkirim tetapi log audit gagal disimpan:', logError.message); }
        results.push({ number: intl, status: 1, reason: 'sent', provider: sent.provider, message_id: sent.messageId });
      } catch (error) {
        console.error('Pengiriman gagal ke', maskNumber(intl), error.code || 'META_CLOUD_API_ERROR');
        try { await policyStore.recordOutbound(intl, message, 2, error.code || 'cloud_api_error', eventKey); } catch (_) {}
        results.push({ number: intl, status: 2, reason: error.code || 'cloud_api_error' });
      }
    }
    return results;
  } finally {
    sendInProgress = false;
  }
}

async function initializeClient() {

  if (initializing) {
    return;
  }

  initializing = true;

  try {

    console.log('\n========================================');
    console.log('🚀 Initializing WhatsApp client...');
    console.log('========================================\n');

    await client.initialize();

  } catch (err) {

    const initializeErrorMessage = String(err && err.message ? err.message : err);
    console.error(
      '❌ Gagal initialize WhatsApp:',
      initializeErrorMessage
    );
    updateConnectionStatus({
      phase: 'error',
      label: 'Gagal memulai koneksi WhatsApp. Gateway akan mencoba memulihkan sesi jika terjadi auth timeout.'
    }, 'Gagal initialize WhatsApp: ' + initializeErrorMessage, 'error');

    initializing = false;
    if (/auth timeout/i.test(initializeErrorMessage)) {
      void recoverAfterAuthTimeout(initializeErrorMessage);
    }
  }
}

async function replaceWhatsAppClient(options) {
  const settings = options || {};
  if (sendInProgress) {
    const error = new Error('Pengiriman sedang berlangsung. Tunggu sampai seluruh nomor selesai diproses.');
    error.code = 'SEND_IN_PROGRESS';
    throw error;
  }
  if (lifecycleOperationInProgress) {
    const error = new Error('Operasi koneksi WhatsApp lain sedang berlangsung.');
    error.code = 'LIFECYCLE_IN_PROGRESS';
    throw error;
  }

  lifecycleOperationInProgress = true;
  const oldClient = client;
  client = null;
  clientReady = false;
  initializing = false;
  authTimeoutRecoveryInProgress = false;
  qrDataUrl = null;

  updateConnectionStatus({
    phase: settings.logout ? 'logging_out' : 'starting',
    label: settings.logout
      ? 'Menghapus sesi WhatsApp lama dan menyiapkan pairing nomor baru...'
      : 'Gateway sedang menginisialisasi ulang koneksi WhatsApp...',
    ready: false,
    authenticated: false,
    qrAvailable: false,
    state: settings.logout ? 'LOGGING_OUT' : 'STARTING'
  }, settings.logout ? 'Permintaan logout akun diterima.' : 'Permintaan restart koneksi diterima.', 'warning');

  try {
    if (oldClient) {
      if (settings.logout) {
        try {
          await oldClient.logout();
        } catch (logoutError) {
          console.warn('⚠️ Logout WhatsApp:', logoutError.message);
        }
      }

      await destroyClientSafely(oldClient, {
        label: settings.logout ? 'logout and switch number' : 'restart WhatsApp connection',
        destroyTimeoutMs: 8000,
        terminateTimeoutMs: 4000,
        killTimeoutMs: 4000
      });
    }

    if (settings.logout && fs.existsSync(AUTH_PATH)) {
      fs.rmSync(AUTH_PATH, { recursive: true, force: true });
    }

    await delay(1200);

    const nextClient = createClient();
    client = nextClient;
    bindClientEvents(nextClient);
    await initializeClient();

    return true;
  } catch (error) {
    clientReady = false;
    initializing = false;
    updateConnectionStatus({
      phase: 'error',
      label: settings.logout
        ? 'Gagal menyiapkan sesi WhatsApp baru.'
        : 'Gagal menginisialisasi ulang WhatsApp.',
      ready: false,
      authenticated: false,
      qrAvailable: false,
      lastError: error.message || String(error)
    }, 'Operasi koneksi gagal: ' + String(error.message || error), 'error');
    throw error;
  } finally {
    lifecycleOperationInProgress = false;
  }
}

async function restartConnection() {
  const error = new Error('Restart QR tidak tersedia pada WhatsApp Business Cloud API. Kelola koneksi melalui Meta Business Manager.');
  error.code = 'QR_NOT_SUPPORTED';
  throw error;
}

async function requestNewQr() {
  const error = new Error('WhatsApp Business Cloud API tidak menggunakan QR pairing.');
  error.code = 'QR_NOT_SUPPORTED';
  throw error;
}

async function logoutAndSwitchAccount() {
  const error = new Error('Pergantian perangkat Cloud API dikelola melalui Meta Business Manager, bukan QR pairing lokal.');
  error.code = 'QR_NOT_SUPPORTED';
  throw error;
}

function getQrDataUrl() {
  return qrDataUrl;
}

const cloudApiReady = String(process.env.WA_TRANSPORT || 'cloud_api').toLowerCase() === 'cloud_api' && cloudApi.isConfigured();
updateConnectionStatus({
  phase: cloudApiReady ? 'ready' : 'configuration_required',
  label: cloudApiReady
    ? 'WhatsApp Business Cloud API terkonfigurasi.'
    : 'Cloud API belum dikonfigurasi. Pengiriman otomatis dikunci sampai seluruh kredensial dan template resmi tersedia.',
  authenticated: cloudApiReady,
  ready: cloudApiReady,
  state: 'META_CLOUD_API',
  qrAvailable: false,
  loadingPercent: null,
  loadingMessage: ''
}, cloudApiReady ? 'Mode resmi Meta Cloud API aktif.' : 'Menunggu konfigurasi Meta Cloud API dan template yang disetujui.', cloudApiReady ? 'success' : 'warning');



module.exports = {
  sendMessage,
  get client() { return client; },
  setPolicyStore,
  getConnectionStatus,
  getQrDataUrl,
  requestNewQr,
  restartConnection,
  logoutAndSwitchAccount
};