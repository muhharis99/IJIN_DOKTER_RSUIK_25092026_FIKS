'use strict';

function sudahKeluar(childProcess) {
  if (!childProcess) return true;

  return (
    (childProcess.exitCode !== null && childProcess.exitCode !== undefined) ||
    (childProcess.signalCode !== null && childProcess.signalCode !== undefined)
  );
}

function tungguProsesKeluar(childProcess, timeoutMs) {
  if (!childProcess || sudahKeluar(childProcess)) {
    return Promise.resolve(true);
  }

  return new Promise(function (resolve) {
    var timer = null;
    var selesai = false;

    function finish(value) {
      if (selesai) return;
      selesai = true;

      if (timer) clearTimeout(timer);
      childProcess.removeListener('exit', onExit);
      childProcess.removeListener('close', onClose);
      childProcess.removeListener('error', onError);

      resolve(Boolean(value || sudahKeluar(childProcess)));
    }

    function onExit() { finish(true); }
    function onClose() { finish(true); }
    function onError() { finish(sudahKeluar(childProcess)); }

    childProcess.once('exit', onExit);
    childProcess.once('close', onClose);
    childProcess.once('error', onError);

    timer = setTimeout(function () {
      finish(false);
    }, timeoutMs || 4000);
  });
}

function tungguPromiseTerbatas(promise, timeoutMs) {
  return new Promise(function (resolve) {
    var timer = setTimeout(function () {
      resolve({ timedOut: true, value: null });
    }, timeoutMs || 8000);

    Promise.resolve(promise).then(function (value) {
      clearTimeout(timer);
      resolve({ timedOut: false, value: value });
    }).catch(function (error) {
      clearTimeout(timer);
      resolve({ timedOut: false, error: error });
    });
  });
}

function kirimSinyalBrowser(childProcess, signal) {
  if (!childProcess || typeof childProcess.kill !== 'function' || sudahKeluar(childProcess)) {
    return false;
  }

  try {
    return childProcess.kill(signal);
  } catch (_) {
    return false;
  }
}

async function destroyClientSafely(targetClient, options) {
  if (!targetClient || typeof targetClient.destroy !== 'function') {
    return { method: 'no-client' };
  }

  var settings = options || {};
  var label = settings.label || 'WhatsApp client';
  var destroyTimeoutMs = settings.destroyTimeoutMs || 8000;
  var terminateTimeoutMs = settings.terminateTimeoutMs || 4000;
  var killTimeoutMs = settings.killTimeoutMs || 4000;
  var browser = targetClient.pupBrowser || null;
  var browserProcess = null;

  try {
    if (browser && typeof browser.process === 'function') {
      browserProcess = browser.process();
    }
  } catch (_) {
    browserProcess = null;
  }

  var destroyPromise = Promise.resolve()
    .then(function () {
      return targetClient.destroy();
    })
    .then(function () {
      return { success: true };
    })
    .catch(function (error) {
      return { success: false, error: error };
    });

  var destroyResult = await tungguPromiseTerbatas(destroyPromise, destroyTimeoutMs);

  if (!destroyResult.timedOut && destroyResult.value && destroyResult.value.success) {
    return { method: 'graceful', browserPid: browserProcess && browserProcess.pid };
  }

  var browserConnected = false;

  try {
    browserConnected = Boolean(browser && typeof browser.isConnected === 'function' && browser.isConnected());
  } catch (_) {
    browserConnected = true;
  }

  if (!browserProcess) {
    if (!browserConnected) {
      return { method: 'browser-already-closed' };
    }

    var noHandleError = new Error(
      label + ' gagal ditutup dan PID Chromium tidak tersedia. Client baru tidak dibuat untuk mencegah Chromium ganda.'
    );
    noHandleError.code = 'BROWSER_CLOSE_UNCONFIRMED';
    throw noHandleError;
  }

  if (!sudahKeluar(browserProcess)) {
    console.warn(
      '⚠️ ' + label + ' belum menutup Chromium dalam ' +
      destroyTimeoutMs + ' ms. Mengirim SIGTERM ke proses browser.'
    );

    kirimSinyalBrowser(browserProcess, 'SIGTERM');

    var terminated = await tungguProsesKeluar(browserProcess, terminateTimeoutMs);

    if (!terminated) {
      console.warn('⚠️ Chromium belum keluar setelah SIGTERM. Mengirim SIGKILL.');
      kirimSinyalBrowser(browserProcess, 'SIGKILL');
      terminated = await tungguProsesKeluar(browserProcess, killTimeoutMs);
    }

    if (!terminated) {
      var killError = new Error(
        'Proses Chromium lama tidak berhenti setelah SIGTERM/SIGKILL. Gateway menolak membuat client baru.'
      );
      killError.code = 'BROWSER_PROCESS_STILL_RUNNING';
      throw killError;
    }
  }

  // Once the Chromium PID has exited, LocalAuth remains on disk and can be
  // reused by the next client. Give whatsapp-web.js a short chance to finish
  // its pending browser.close() continuation.
  await tungguPromiseTerbatas(destroyPromise, 1500);

  console.warn(
    '🧹 Chromium lama berhasil dihentikan paksa untuk ' + label +
    '. Sesi LocalAuth tetap dipertahankan.'
  );

  return {
    method: 'forced',
    browserPid: browserProcess.pid || null,
  };
}

module.exports = {
  destroyClientSafely,
};
