const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const QRCode = require('qrcode');
const fs = require('fs');
const path = require('path');
const { destroyClientSafely } = require('./clientLifecycle');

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
  return {
    ...connectionStatus,
    ready: Boolean(clientReady && connectionStatus.ready),
    qrAvailable: Boolean(qrDataUrl && !clientReady),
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
  if (sendInProgress) {
    const error = new Error('Pengiriman WhatsApp lain masih berlangsung.');
    error.code = 'SEND_IN_PROGRESS';
    throw error;
  }
  sendInProgress = true;
  try {

  if (!clientReady) {
    const connected = await ensureConnected();

    if (!connected) {
      throw new Error(
        'WhatsApp belum READY / CONNECTED. Silakan scan QR atau tunggu koneksi.'
      );
    }
  }

  if (!numbers || !message) {
    throw new Error('Nomor dan pesan wajib diisi.');
  }

  const list = String(numbers)
    .split(',')
    .map(n => n.trim())
    .filter(Boolean);

  const results = [];

  console.log(`📨 Total penerima: ${list.length}`);

  for (const originalNumber of list) {

    const intl = normalizeNumber(originalNumber);

    if (!intl) {
      console.error(`❌ Nomor tidak valid: ${maskNumber(originalNumber)}`);

      results.push({
        number: originalNumber,
        status: 2
      });

      continue;
    }

    const chatId = `${intl}@c.us`;

    console.log(`\n📤 Memproses nomor: ${maskNumber(intl)}`);

    try {
      if (!policyStore) {
        throw new Error('Policy guard belum terinisialisasi. Pengiriman dihentikan.');
      }

      const guard = await policyStore.canSend(intl, message, eventKey);

      if (!guard.allowed) {
        console.warn(`🛡️ DITAHAN ${maskNumber(intl)}: ${guard.reason}`);

        results.push({
          number: intl,
          status: guard.status,
          reason: guard.reason
        });

        continue;
      }

      const connected = await ensureConnected();

      if (!connected) {
        throw new Error(
          'WhatsApp terputus sebelum pengiriman.'
        );
      }

      let isRegistered = false;

      try {
        isRegistered = await client.isRegisteredUser(chatId);
      } catch (err) {
        console.warn(
          `⚠️ Gagal mengecek nomor ${intl}:`,
          err.message
        );

        // Kita tetap coba kirim.
        isRegistered = true;
      }

      if (!isRegistered) {
        console.warn(
          `⚠️ Nomor ${intl} tidak terdaftar di WhatsApp`
        );

        results.push({
          number: intl,
          status: 2
        });

        continue;
      }

      let sent = false;

      for (let attempt = 1; attempt <= 2; attempt++) {

        try {

          console.log(
            `📨 Attempt ${attempt}/2 -> ${maskNumber(intl)}`
          );

          // PENTING:
          // Jangan gunakan { sendSeen: false }
          await client.sendMessage(
            chatId,
            message
          );

          console.log(
            `✅ BERHASIL terkirim ke ${maskNumber(intl)}`
          );

          // Logging tidak boleh membuat pesan yang sudah terkirim
          // dicoba ulang atau dianggap gagal.
          try {
            await policyStore.recordOutbound(intl, message, 1, null, eventKey);
          } catch (logErr) {
            console.error('⚠️ Pesan sudah terkirim, tetapi log database gagal:', logErr.message);
          }

          results.push({
            number: intl,
            status: 1,
            reason: 'sent'
          });

          sent = true;

          break;

        } catch (err) {

          console.error(
            `❌ Gagal attempt ${attempt} ke ${maskNumber(intl)}:`,
            err.message
          );

          if (attempt === 1) {
            console.log(
              '⏳ Tunggu 5 detik sebelum retry...'
            );

            await delay(5000);

            const connectedAfterError =
              await ensureConnected();

            if (!connectedAfterError) {
              throw new Error(
                'WhatsApp terputus setelah gagal mengirim.'
              );
            }
          } else {
            throw err;
          }
        }
      }


      if (!sent) {
        throw new Error('Gagal mengirim pesan.');
      }

    } catch (err) {

      console.error(
        `❌ FINAL ERROR ${maskNumber(originalNumber)}:`,
        err.message
      );

      results.push({
        number: intl,
        status: 2,
        reason: 'send_failed'
      });

      if (policyStore) {
        try {
          await policyStore.recordOutbound(intl, message, 2, err.message, eventKey);
        } catch (logErr) {
          console.error('❌ Gagal mencatat kegagalan pengiriman:', logErr.message);
        }
      }
    }


    /*
     * Delay antar nomor.
     * 7 detik seperti sistem lama.
     */
    await delay(7000);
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
  return replaceWhatsAppClient({ logout: false });
}

async function requestNewQr() {
  if (clientReady && connectionStatus.ready) {
    throw new Error('WhatsApp sudah READY. Gunakan Logout & Ganti Nomor untuk memulai pairing nomor baru.');
  }
  return replaceWhatsAppClient({ logout: false });
}

async function logoutAndSwitchAccount() {
  return replaceWhatsAppClient({ logout: true });
}

function getQrDataUrl() {
  return qrDataUrl;
}

initializeClient();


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