$(document).ready(function () {
    /* Layout-only shell: keep all form/table/modal IDs and handlers untouched. */
    (function initializeRsuikDashboardLayout() {
        var $body = $('body');
        var $oldShell = $('body > .app-shell').first();
        var $page = $oldShell.find('.page-wrapper').first();
        var $mainOld = $oldShell.find('.main-panel').first();
        if (!$page.length || !$mainOld.length) return;

        var $notices = $mainOld.find('.notice-stack').children('.info-banner').detach();
        var $sendCard = $mainOld.find('.card-modern').first().detach();
        var $filterPanel = $mainOld.find('.filter-panel').first().detach();
        var $tableWrapper = $mainOld.find('.table-wrapper').first().detach();
        var $oldModal = $oldShell.find('#qrModal').first();
        var $qrImage = $oldModal.find('#qrImage').detach();
        var $qrFallback = $oldModal.find('#qrFallback').detach();
        var $waPanel = $oldModal.find('#waConnectionPanel').detach();
        $oldShell.remove();

        var $shell = $('<div class="app-shell login-mode"></div>');
        var $login = $('<section id="loginArea" class="login-area"><div class="login-card"><div class="login-card-body"><h2 class="login-title">Login WhatsApp Gateway</h2><div class="login-divider"></div><form id="loginForm"><label class="login-field-label" for="username">USERNAME :</label><input class="form-control" id="username" name="username" autocomplete="username" required><label class="login-field-label password-label" for="password">PASSWORD :</label><input class="form-control" id="password" name="password" type="password" autocomplete="current-password" required><button type="submit" id="loginButton" class="btn-rme-login">Login</button><div id="loginError" class="login-error" role="alert"></div></form></div></div></section>');
        var $sidebar = $('<aside class="sidebar"><section class="sidebar-block"><div class="section-bar">UNIT / GATEWAY</div><div class="section-body"><label class="field-label">Gateway aktif:</label><div class="readonly-field mb-2"><i class="bi bi-hospital"></i> Notifikasi Praktik Dokter RSUIK</div><div class="side-row"><span>Alamat server</span><strong id="serverAddress">-</strong></div><div class="side-row"><span>Port gateway</span><strong>3000</strong></div><button type="button" id="refreshSide" class="btn-coral mt-2"><i class="bi bi-arrow-clockwise me-1"></i> Refresh</button></div></section><section class="sidebar-block"><div class="section-bar">LIST STATUS GATEWAY</div><div class="section-body p-0"><table class="status-table"><tbody><tr><td><span class="status-square ready"></span> READY — Siap mengirim</td></tr><tr><td><span class="status-square qr"></span> QR — Menunggu pairing</td></tr><tr><td><span class="status-square warn"></span> STARTING — Inisialisasi</td></tr><tr><td><span class="status-square bad"></span> ERROR / DISCONNECTED</td></tr></tbody></table><div class="px-2 py-1"><div class="side-row"><span>Status aktual</span><strong id="sideState">Memeriksa...</strong></div><div class="side-row"><span>Health check</span><strong id="sideHealth">-</strong></div></div></div></section><section class="sidebar-block"><div class="section-bar">AKUN WHATSAPP</div><div class="section-body"><div class="side-row"><span>Nomor</span><strong id="sideNumber">Belum terhubung</strong></div><div class="side-row"><span>Nama akun</span><strong id="sideName">-</strong></div><div class="side-row"><span>Platform</span><strong id="sidePlatform">-</strong></div></div></section></aside>');
        var $header = $('<header class="topbar"><h1 class="page-title" id="pageTitle">WhatsApp Gateway Izin Dokter</h1><div class="welcome" id="headerWelcome">Welcome: <strong id="welcomeUser">Administrator</strong><button type="button" id="adminLogout" class="btn-admin-logout">Logout</button></div></header>');

        var $tabs = $('<div class="tabs" id="gatewayTabs" role="tablist" aria-label="Menu gateway"><button type="button" class="tab-button active" data-panel="panelData" role="tab" aria-selected="true">Data Gateway</button><button type="button" class="tab-button" data-panel="panelPairing" role="tab" aria-selected="false">Pengaturan Pairing WhatsApp</button><button type="button" class="tab-button" data-panel="panelDiagnostic" data-permission="diagnostics" role="tab" aria-selected="false">Diagnostik Gateway</button><button type="button" class="tab-button" data-panel="panelIntegration" data-permission="integration" role="tab" aria-selected="false">Integrasi Dokter</button><button type="button" class="tab-button" data-panel="panelHistory" role="tab" aria-selected="false">Riwayat Pengiriman</button></div>');
        var $panelData = $('<section id="panelData" class="tab-panel active" role="tabpanel"><section class="panel-section"><div class="section-bar">DATA GATEWAY</div><div class="panel-content"><div class="data-fields"><div><div class="field-row"><label>Status WhatsApp:</label><div class="readonly-field accent"><span id="stateDot" class="status-square"></span><strong id="stateValue">STARTING</strong></div></div><div class="field-row"><label>Nomor Akun:</label><div class="readonly-field" id="accountNumber">-</div></div><div class="field-row"><label>Nama Akun:</label><div class="readonly-field" id="accountName">Belum terhubung</div></div><div class="field-row"><label>Port Gateway:</label><div class="readonly-field accent">3000</div></div></div><div><div class="field-row"><label>Health Check:</label><div class="readonly-field accent" id="healthValue">Memeriksa...</div></div><div class="field-row"><label>QR Pairing:</label><div class="readonly-field" id="qrStatus">Menunggu</div></div><div class="field-row"><label>Platform:</label><div class="readonly-field" id="platformValue">-</div></div><div class="field-row"><label>Terhubung sejak:</label><div class="readonly-field" id="connectedAt">-</div></div></div></div><div class="help-text text-end" id="stateHint">Memeriksa koneksi WhatsApp...</div></div></section></section>');

        var $qrFrame = $('<div class="qr-frame" id="qrFrame"></div>');
        var $qrPlaceholder = $('<div id="qrPlaceholder" class="qr-placeholder"><i class="bi bi-qr-code" style="display:block;font-size:42px;margin-bottom:8px;"></i>QR belum tersedia. Buat QR baru untuk memulai pairing.</div>');
        $qrImage.attr('alt', 'QR pairing WhatsApp').css({maxWidth:'235px',display:'none',margin:'0 auto'});
        $qrFallback.hide();
        if ($qrImage.length) $qrFrame.append($qrImage);
        if ($qrFallback.length) $qrFrame.append($qrFallback);
        $qrFrame.append($qrPlaceholder);
        if (!$waPanel.length) $waPanel = $('<div id="waConnectionPanel" class="wa-status-panel"></div>');

        var $qrInfo = $('<div class="qr-info"><div class="section-bar">STATUS PAIRING</div><div class="side-row"><span>Status QR</span><strong id="qrStatusText">Menunggu</strong></div><div class="side-row"><span>Nomor WhatsApp</span><strong id="qrAccountNumber">-</strong></div><p class="help-text mt-2">Buka WhatsApp → Perangkat tertaut → Tautkan perangkat, kemudian pindai QR di sebelah kiri.</p><button type="button" id="btnScanWA" class="btn-coral w-100 mt-2"><i class="bi bi-qr-code-scan me-1"></i> Scan / Refresh QR</button><button type="button" id="getQr" class="btn-outline-soft w-100 mt-2"><i class="bi bi-eye me-1"></i> Ambil QR</button><button type="button" id="newQr" class="btn-coral w-100 mt-2"><i class="bi bi-arrow-repeat me-1"></i> Buat QR Baru</button></div>');
        $qrInfo.append($waPanel);

        var $panelPairing = $('<section id="panelPairing" class="tab-panel" role="tabpanel"><section class="panel-section"><div class="section-bar">B. PENGATURAN PAIRING WHATSAPP</div><div class="panel-content"><div class="pairing-fields"><div class="field-row"><label>Status koneksi WhatsApp:</label><div class="readonly-field" id="pairingState">Menunggu...</div></div><div class="field-row"><label>Status QR pairing:</label><div class="readonly-field" id="pairingQrState">Belum tersedia</div></div><div class="field-row"><label>QR terakhir dibuat:</label><div class="readonly-field" id="lastQrShort">-</div></div><div class="field-row"><label>Nama akun tertaut:</label><div class="readonly-field" id="pairingAccount">Belum terhubung</div></div></div></div></section><section class="panel-section"><div class="section-bar">QR CODE WHATSAPP</div><div class="panel-content"><div class="qr-layout" id="qrLayout"></div><p class="help-text">Restart mempertahankan sesi tersimpan. Logout &amp; Ganti Nomor menghapus sesi lama sehingga QR baru perlu dipindai.</p></div></section><section class="panel-section"><div class="section-bar">TINDAKAN</div><div class="panel-content"><div class="action-row"><div class="action-cell"><div class="action-title">Restart Koneksi WhatsApp:</div><p class="help-text">Inisialisasi ulang client tanpa menghapus sesi tersimpan.</p><button type="button" id="restart" class="btn-green w-100"><i class="bi bi-arrow-clockwise me-1"></i> Restart WhatsApp</button></div><div class="action-cell"><div class="action-title">Logout &amp; Ganti Nomor:</div><p class="help-text">Hapus sesi saat ini, kemudian scan QR dengan nomor pengganti.</p><button type="button" id="switch" class="btn-red w-100"><i class="bi bi-box-arrow-right me-1"></i> Logout &amp; Ganti Nomor</button></div></div></div></section></section>');
        $panelPairing.find('#qrLayout').append($qrFrame).append($qrInfo);

        var $panelDiagnostic = $('<section id="panelDiagnostic" class="tab-panel" role="tabpanel"><section class="panel-section"><div class="section-bar">MASALAH / ERROR GATEWAY</div><div class="panel-content"><div class="error-field"><strong id="lastError">Tidak ada error.</strong></div><div class="help-text mt-2">Informasi berasal dari status runtime WhatsApp Gateway. Periksa log Node.js bila terjadi gangguan.</div></div></section><section class="panel-section"><div class="section-bar">DIAGNOSTIK KONEKSI</div><div class="panel-content"><div class="diagnostic-grid"><div class="field-row"><label>QR terakhir:</label><div class="readonly-field" id="lastQr">-</div></div><div class="field-row"><label>Terhubung sejak:</label><div class="readonly-field" id="diagnosticConnectedAt">-</div></div><div class="field-row"><label>Alasan terputus:</label><div class="readonly-field" id="disconnectReason">-</div></div><div class="field-row"><label>Health check:</label><div class="readonly-field" id="diagnosticHealth">-</div></div></div><button type="button" id="refreshDiagnostic" class="btn-coral mt-2"><i class="bi bi-arrow-clockwise me-1"></i> Refresh Diagnostik</button><div class="section-bar mt-3">RIWAYAT EVENT KONEKSI</div><ul id="diagnosticEvents" class="diagnostic-events"><li>Menunggu event dari gateway...</li></ul></div></section></section>');

        var $panelIntegration = $('<section id="panelIntegration" class="tab-panel" role="tabpanel"></section>');
        if ($notices.length) $panelIntegration.append($('<div class="notice-stack"></div>').append($notices));
        $panelIntegration.append($('<section class="panel-section"><div class="section-bar">INTEGRASI NOTIFIKASI PRAKTIK DOKTER</div><div class="panel-content"><div class="field-row mb-2"><label>Endpoint pengiriman:</label><div class="readonly-field" id="sendEndpoint">-</div></div><div class="field-row mb-2"><label>Metode:</label><div class="readonly-field">POST · application/json</div></div><div class="field-row mb-2"><label>Parameter:</label><div class="readonly-field">numbers, message, event_key</div></div><div class="integration-code" id="sendPayloadExample">{\\n  "numbers": "081234567890",\\n  "message": "Pengumuman perubahan jadwal praktik dokter",\\n  "event_key": "kunci-event"\\n}</div><div class="d-flex flex-wrap gap-2 mt-2"><a href="index_kontrol.php" class="btn-coral"><i class="bi bi-calendar-check me-1"></i> Modul Kontrol Pasien</a></div><div class="info-note mt-2">Form asli tetap memakai antrean PHP, kebijakan penerima, endpoint pengiriman dan database riwayat aplikasi.</div></div></section><section class="panel-section"><div class="section-bar">UJI COBA KIRIM WHATSAPP</div><div class="panel-content"><form id="testSendForm"><div class="field-row"><label for="testSendNumber">Nomor WhatsApp Tujuan:</label><input id="testSendNumber" class="form-control" type="text" placeholder="Contoh: 081234567890" required></div><div class="field-row"><label for="testSendMessage">Pesan Teks:</label><textarea id="testSendMessage" class="form-control" rows="3" placeholder="Tulis pesan uji coba..." required></textarea></div><div class="d-flex justify-content-end mt-2"><button type="submit" class="btn-coral"><i class="bi bi-send me-1"></i> Kirim Uji Coba</button></div></form><p class="help-text">Fitur ini hanya tersedia bagi administrator EDP.</p></div></section>'));
        if ($sendCard.length) $panelIntegration.append($sendCard);

        var $panelHistory = $('<section id="panelHistory" class="tab-panel" role="tabpanel"><section class="panel-section"><div class="section-bar">RIWAYAT PENGIRIMAN NOTIFIKASI PRAKTIK DOKTER</div><div class="panel-content"><div class="history-toolbar"><div><strong>Aktivitas Pengiriman Notifikasi</strong><p class="help-text mb-0">Sumber data dan filter menggunakan riwayat database asli IJIN DOKTER.</p></div><button type="button" id="refreshHistory" class="btn-coral"><i class="bi bi-arrow-clockwise me-1"></i> Refresh Riwayat</button></div></div></section></section>');
        if ($filterPanel.length) $panelHistory.find('.panel-content').append($filterPanel);
        if ($tableWrapper.length) $panelHistory.find('.panel-content').append($tableWrapper);

        var $tabs = $('<div class="tabs" id="gatewayTabs" role="tablist" aria-label="Menu gateway"><button type="button" class="tab-button active" data-panel="panelData" role="tab" aria-selected="true">Data Gateway</button><button type="button" class="tab-button" data-panel="panelPairing" role="tab" aria-selected="false">Pengaturan Pairing WhatsApp</button><button type="button" class="tab-button" data-panel="panelDiagnostic" data-permission="diagnostics" role="tab" aria-selected="false">Diagnostik Gateway</button><button type="button" class="tab-button" data-panel="panelIntegration" data-permission="integration" role="tab" aria-selected="false">Integrasi Dokter</button><button type="button" class="tab-button" data-panel="panelHistory" role="tab" aria-selected="false">Riwayat Pengiriman</button></div>');
        var $sidebar = $('<aside class="sidebar"></aside>').append(
            $('<section class="sidebar-block"><div class="section-bar">UNIT / GATEWAY</div><div class="section-body"><label class="field-label">Gateway aktif:</label><div class="readonly-field mb-2"><i class="bi bi-hospital"></i> Notifikasi Praktik Dokter RSUIK</div><div class="side-row"><span>Alamat server</span><strong id="serverAddress">-</strong></div><div class="side-row"><span>Port gateway</span><strong>3000</strong></div><button type="button" id="refreshSide" class="btn-coral mt-2"><i class="bi bi-arrow-clockwise me-1"></i> Refresh</button></div></section>'),
            $('<section class="sidebar-block"><div class="section-bar">LIST STATUS GATEWAY</div><div class="section-body p-0"><table class="status-table"><tbody><tr><td><span class="status-square ready"></span> READY — Siap mengirim</td></tr><tr><td><span class="status-square qr"></span> QR — Menunggu pairing</td></tr><tr><td><span class="status-square warn"></span> STARTING — Inisialisasi</td></tr><tr><td><span class="status-square bad"></span> ERROR / DISCONNECTED</td></tr></tbody></table><div class="px-2 py-1"><div class="side-row"><span>Status aktual</span><strong id="sideState">Memeriksa...</strong></div><div class="side-row"><span>Health check</span><strong id="sideHealth">-</strong></div></div></div></section>'),
            $('<section class="sidebar-block"><div class="section-bar">AKUN WHATSAPP</div><div class="section-body"><div class="side-row"><span>Nomor</span><strong id="sideNumber">Belum terhubung</strong></div><div class="side-row"><span>Nama akun</span><strong id="sideName">-</strong></div><div class="side-row"><span>Platform</span><strong id="sidePlatform">-</strong></div></div></section>')
        );
        var $main = $('<main class="main-panel"></main>').append($tabs, $panelData, $panelPairing, $panelDiagnostic, $panelIntegration, $panelHistory);
        var $workspace = $('<div class="workspace"></div>').append($sidebar, $main);
        var $header = $('<header class="topbar"><h1 class="page-title" id="pageTitle">WhatsApp Gateway Izin Dokter</h1><div class="welcome" id="headerWelcome">Welcome: <strong id="welcomeUser">Administrator</strong><button type="button" id="adminLogout" class="btn-admin-logout">Logout</button></div></header>');
        var $footer = $('<footer class="dashboard-footer"><span>Copyright © ' + new Date().getFullYear() + ' · Tim IT RSU Islam Klaten</span><span>WhatsApp Gateway Izin Dokter · Node.js · Port 3000</span></footer>');
        var $dashboard = $('<section id="dashboardArea" class="hidden"></section>').append($header, $('<div class="content-wrap"></div>').append($workspace), $footer);
        $shell.append($login, $dashboard);
        $body.prepend($shell);

        var host = window.location.hostname || '192.168.0.93';
        $('#serverAddress').text(host);
        $('#sendEndpoint').text(window.location.protocol + '//' + host + ':3000/send');
    })();

    var tableInitialized = false;
    var table;

    function initDataTable() {
        if (tableInitialized) return;
        tableInitialized = true;

        $('#TblBtlKirim tbody').empty();

        table = $('#TblBtlKirim').DataTable({
            responsive: false,
            scrollX: true,
            scrollCollapse: true,
            processing: true,
            serverSide: true,
            deferRender: true,
            language: {
                processing:   '<div class="dt-loading"><i class="bi bi-arrow-repeat spin"></i> Memuat data...</div>',
                search:       'Cari:',
                lengthMenu:   'Tampilkan _MENU_ data',
                info:         'Menampilkan _START_ sampai _END_ dari _TOTAL_ data',
                infoEmpty:    'Tidak ada data tersedia',
                infoFiltered: '(difilter dari _MAX_ total data)',
                zeroRecords:  '<div class="empty-state"><i class="bi bi-inbox"></i><p>Tidak ada data ditemukan.</p></div>',
                paginate: { first: 'Awal', last: 'Akhir', next: 'Berikutnya', previous: 'Sebelumnya' }
            },
            ajax: {
                url:  'ajax_riwayat.php',
                type: 'POST',
                data: function (d) {
                    d.no_reg      = $('#noReg').val();
                    d.no_telp     = $('#noTelp').val();
                    d.poli        = $('#poli').val();
                    d.nama_dokter = $('#namaDokter').val();
                    d.tgl_kirim   = $('#tglKirim').val();
                    d.status      = $('#statusKirim').val();
                },
                cache: false,
                error: function () {
                    Swal.fire({
                        icon: 'error',
                        title: 'Gagal Memuat Data',
                        text: 'Terjadi kesalahan saat mengambil data riwayat.',
                        confirmButtonColor: '#0d6e4f'
                    });
                }
            },
            columns: [
                { orderable: false, width: '90px'  },
                { orderable: false, width: '110px' },
                { orderable: false                 },
                { orderable: false                 },
                { orderable: false, width: '120px' },
                { orderable: false                 },
                { orderable: false, width: '130px' },
                { orderable: false, width: '100px' },
            ],
            pageLength: 10,
            lengthMenu: [10, 25, 50, 100],
            dom: '<"dt-top-bar"lf>rt<"dt-bottom-bar"ip>',

            stateSave: false,
            autoWidth: false,
        });

        bindFilterEvents();
    }

    if ('IntersectionObserver' in window) {
        var observer = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
                if (entry.isIntersecting) {
                    initDataTable();
                    observer.disconnect();
                }
            });
        }, { rootMargin: '200px' });

        var tableEl = document.getElementById('TblBtlKirim');
        if (tableEl) observer.observe(tableEl);
    } else {
        setTimeout(initDataTable, 300);
    }

    function bindFilterEvents() {
        var btnCariHtml  = $('#btnCari').html();
        var btnResetHtml = $('#btnReset').html();

        function setBtnLoading(btn, isLoading, originalHtml) {
            if (isLoading) {
                btn.prop('disabled', true)
                   .html('<span class="spinner-border spinner-border-sm mr-1" role="status"></span> Mencari...');
            } else {
                btn.prop('disabled', false).html(originalHtml);
            }
        }

        $('#btnCari').on('click', function () {
            if (!tableInitialized) { initDataTable(); return; }
            var btn = $(this);
            setBtnLoading(btn, true);
            table.ajax.reload(function () {
                setBtnLoading(btn, false, btnCariHtml);
            });
        });

        var debounceTimer;
        $('#noReg, #noTelp, #poli, #namaDokter, #tglKirim, #statusKirim').on('input change', function () {
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(function () {
                if (tableInitialized) table.ajax.reload(null, false);
            }, 400);
        });

        $('#noReg, #noTelp, #poli, #namaDokter, #tglKirim').on('keydown', function (e) {
            if (e.key === 'Enter') {
                clearTimeout(debounceTimer);
                $('#btnCari').trigger('click');
            }
        });

        $('#btnReset').on('click', function () {
            if (!tableInitialized) return;
            var btn = $(this);
            $('#namaDokter, #noReg, #noTelp, #poli, #tglKirim').val('');
            $('#statusKirim').val('');
            setBtnLoading(btn, true);
            table.ajax.reload(function () {
                setBtnLoading(btn, false, btnResetHtml);
            });
        });
    }

    $('#whatsappForm').on('submit', function (event) {
        event.preventDefault();

        var numbers = $('#numbers').val().trim();
        var message = $('#message').val().trim();
        var eventKey = $('#eventKey').val() || '';

        if (!numbers || !message) {
            Swal.fire({
                icon: 'warning',
                title: 'Data Tidak Lengkap',
                text: 'Nomor penerima dan pesan tidak boleh kosong.',
                confirmButtonColor: '#0d6e4f'
            });
            return;
        }

        var numberList   = numbers.split(',').map(function (n) { return n.trim(); }).filter(Boolean);
        var totalNumbers = numberList.length;
        var estimasiDetik = totalNumbers * 7;
        var estimasiLabel = estimasiDetik < 60
            ? estimasiDetik + ' detik'
            : Math.ceil(estimasiDetik / 60) + ' menit';

        Swal.fire({
            title: 'Konfirmasi Pengiriman',
            html:  '<p>Akan dikirim ke <strong>' + totalNumbers + ' nomor</strong>.</p>' +
                   '<p>Estimasi waktu: <strong>~' + estimasiLabel + '</strong></p>' +
                   '<small class="text-muted">Jangan tutup halaman selama proses berlangsung.</small>',
            icon: 'question',
            showCancelButton:  true,
            confirmButtonText: '<i class="bi bi-send-fill"></i> Ya, Kirim!',
            cancelButtonText:  'Batal',
            confirmButtonColor: '#0d6e4f',
            cancelButtonColor:  '#6c757d',
        }).then(function (result) {
            if (!result.isConfirmed) return;

            Swal.fire({
                title: 'Mengirim Pesan...',
                html:  '<div>Mengirim ke <b>' + totalNumbers + '</b> nomor.<br>' +
                       '<small class="text-muted">Mohon tunggu, jangan tutup halaman ini.</small></div>' +
                       '<div style="margin-top:1rem;background:#e5e7eb;border-radius:20px;height:8px;">' +
                       '<div id="swal-progress-bar" style="width:5%;height:8px;background:linear-gradient(90deg,#0d6e4f,#25d366);border-radius:20px;transition:width .4s;"></div>' +
                       '</div>',
                allowOutsideClick: false,
                allowEscapeKey:    false,
                showConfirmButton:  false,
                didOpen: function () { Swal.showLoading(); }
            });

            $.ajax({
                url:         'http://192.168.0.93:3000/send',
                type:        'POST',
                contentType: 'application/json',
                data:        JSON.stringify({
                    numbers: numbers,
                    message: message,
                    event_key: eventKey
                }),
                timeout:     600000,
                success: function (sendResult) {
                    Swal.close();
                    if (sendResult.success) {
                        var berhasil = sendResult.data
                            ? sendResult.data.filter(function (r) { return r.status === 1; }).length
                            : totalNumbers;
                        var gagal = sendResult.data
                            ? sendResult.data.filter(function (r) { return r.status === 2; }).length
                            : 0;
                        var ditahan = sendResult.data
                            ? sendResult.data.filter(function (r) { return r.status === 3; }).length
                            : 0;
                        var optout = sendResult.data
                            ? sendResult.data.filter(function (r) { return r.status === 4; }).length
                            : 0;
                        var duplikat = sendResult.data
                            ? sendResult.data.filter(function (r) { return r.status === 5; }).length
                            : 0;

                        Swal.fire({
                            icon:  gagal > 0 ? 'warning' : (berhasil > 0 ? 'success' : 'info'),
                            title: 'Proses Selesai',
                            html:  '<p>✅ Berhasil: <strong>' + berhasil + '</strong> nomor</p>' +
                                   (gagal > 0 ? '<p>❌ Gagal: <strong>' + gagal + '</strong> nomor</p>' : '') +
                                   (ditahan > 0 ? '<p>🛡️ Ditahan: <strong>' + ditahan + '</strong> nomor</p>' : '') +
                                   (optout > 0 ? '<p>🚫 Opt-out: <strong>' + optout + '</strong> nomor</p>' : '') +
                                   (duplikat > 0 ? '<p>↩️ Duplikat: <strong>' + duplikat + '</strong> nomor</p>' : '') +
                                   '<small class="text-muted">Nomor yang ditahan tidak dikirimi pesan.</small>',
                            allowOutsideClick: false,
                            allowEscapeKey:    false,
                            confirmButtonColor: '#0d6e4f',
                        }).then(function () { location.reload(); });

                    } else {
                        Swal.fire({
                            icon:  'error',
                            title: 'Pesan Gagal Dikirim',
                            text:  sendResult.message || 'Gagal mengirim pesan.',
                            confirmButtonColor: '#0d6e4f',
                        }).then(function () { location.reload(); });
                    }
                },
                error: function (xhr, status) {
                    Swal.close();
                    var msg = 'Terjadi kesalahan saat mengirim pesan.';
                    if (status === 'timeout') {
                        msg = 'Request timeout. Server mungkin masih memproses. Silakan refresh halaman.';
                    } else if (xhr.responseJSON && xhr.responseJSON.message) {
                        msg = xhr.responseJSON.message;
                    }
                    Swal.fire({
                        icon:  'error',
                        title: 'Terjadi Kesalahan',
                        text:  msg,
                        confirmButtonColor: '#0d6e4f',
                    }).then(function () { location.reload(); });
                }
            });
        });
    });

    $('#editMessage').on('click', function () {
        Swal.fire({
            title: 'Edit Pesan?',
            text:  'Anda akan mengubah isi pesan sebelum dikirim.',
            icon:  'question',
            showCancelButton:  true,
            confirmButtonText: '<i class="bi bi-pencil"></i> Ya, Edit',
            cancelButtonText:  'Batal',
            confirmButtonColor: '#0d6e4f'
        }).then(function (result) {
            if (result.isConfirmed) {
                var ta = document.getElementById('message');
                ta.readOnly = false;
                ta.focus();
                $('#editMessage').hide();
                $('#cancelEdit').show();
            }
        });
    });

    $('#cancelEdit').on('click', function () {
        document.getElementById('message').readOnly = true;
        $('#editMessage').show();
        $('#cancelEdit').hide();
    });

    var waStatusPollTimer = null;
    var waStatusRequestInFlight = false;
    var waStatusUrl = 'http://192.168.0.93:3000/status';

    function renderWhatsAppConnectionStatus(status) {
        var phase = String(status.phase || 'starting');
        var phaseUi = {
            starting:      { badge: 'MEMULAI', className: 'starting', icon: 'bi-hourglass-split text-muted' },
            connecting:    { badge: 'MENGHUBUNGKAN', className: 'loading', icon: 'bi-arrow-repeat text-primary' },
            qr_required:   { badge: 'MENUNGGU SCAN QR', className: 'warning', icon: 'bi-qr-code-scan text-warning' },
            loading:       { badge: 'MEMUAT', className: 'loading', icon: 'bi-arrow-repeat text-primary' },
            authenticated: { badge: 'AUTENTIKASI', className: 'syncing', icon: 'bi-shield-check text-warning' },
            syncing:       { badge: 'SINKRONISASI', className: 'syncing', icon: 'bi-arrow-repeat text-warning' },
            ready:         { badge: 'SIAP DIGUNAKAN', className: 'ready', icon: 'bi-check-circle-fill text-success' },
            disconnected:  { badge: 'TERPUTUS', className: 'disconnected', icon: 'bi-wifi-off text-danger' },
            error:         { badge: 'ERROR', className: 'error', icon: 'bi-exclamation-triangle-fill text-danger' }
        };
        var ui = phaseUi[phase] || phaseUi.starting;
        var badge = document.getElementById('waStatusBadge');
        var icon = document.getElementById('waStatusIcon');
        var message = document.getElementById('waStatusMessage');
        var meta = document.getElementById('waStatusMeta');
        var progressWrap = document.getElementById('waProgressWrap');
        var progressBar = document.getElementById('waProgressBar');
        var progressText = document.getElementById('waProgressText');
        var eventsList = document.getElementById('waConnectionEvents');
        var updated = document.getElementById('waStatusUpdated');

        if (!badge || !icon || !message || !meta || !eventsList) return;

        badge.textContent = ui.badge;
        badge.className = 'wa-status-badge ' + ui.className;
        icon.className = 'bi ' + ui.icon;
        message.textContent = status.label || 'Menunggu status koneksi WhatsApp...';

        var metaParts = [];
        if (status.state) metaParts.push('State: ' + status.state);
        if (status.webVersion) metaParts.push('WhatsApp Web: ' + status.webVersion);
        else if (phase !== 'ready') metaParts.push('Versi WhatsApp Web: menunggu READY');
        meta.textContent = metaParts.join(' · ') || 'Menunggu informasi koneksi dari gateway.';

        var hasProgress = phase !== 'ready' &&
            status.loadingPercent !== null &&
            status.loadingPercent !== undefined &&
            status.loadingPercent !== '' &&
            Number.isFinite(Number(status.loadingPercent));
        if (progressWrap) {
            progressWrap.style.display = hasProgress ? 'block' : 'none';
        }
        if (hasProgress && progressBar && progressText) {
            var percent = Math.max(0, Math.min(100, Number(status.loadingPercent)));
            progressBar.style.width = percent + '%';
            progressText.textContent = 'Progres pemuatan WhatsApp: ' + percent + '%' +
                (status.loadingMessage ? ' · ' + status.loadingMessage : '');
        }

        eventsList.textContent = '';
        var events = Array.isArray(status.events) ? status.events : [];
        if (!events.length) {
            events = [{ label: message.textContent, type: phase === 'ready' ? 'success' : 'info', at: status.updatedAt }];
        }
        var eventIcons = {
            success: 'bi-check-circle-fill text-success',
            warning: 'bi-exclamation-circle-fill text-warning',
            error: 'bi-x-circle-fill text-danger',
            info: 'bi-info-circle-fill text-primary'
        };

        events.forEach(function (event) {
            var li = document.createElement('li');
            var time = document.createElement('span');
            var eventIcon = document.createElement('i');
            var label = document.createElement('span');
            var date = event.at ? new Date(event.at) : null;

            time.className = 'wa-status-event-time';
            time.textContent = date && !Number.isNaN(date.getTime())
                ? date.toLocaleTimeString('id-ID', { hour12: false })
                : '--:--:--';
            eventIcon.className = 'wa-status-event-icon bi ' +
                (eventIcons[event.type] || eventIcons.info);
            label.textContent = event.label || 'Status diperbarui';
            li.appendChild(time);
            li.appendChild(eventIcon);
            li.appendChild(label);
            eventsList.appendChild(li);
        });

        if (updated) {
            var updateDate = status.updatedAt ? new Date(status.updatedAt) : null;
            updated.textContent = updateDate && !Number.isNaN(updateDate.getTime())
                ? 'Diperbarui ' + updateDate.toLocaleTimeString('id-ID', { hour12: false })
                : '';
        }
    }

    function loadWhatsAppConnectionStatus() {
        if (waStatusRequestInFlight) return;
        waStatusRequestInFlight = true;

        $.ajax({
            url: waStatusUrl,
            method: 'GET',
            dataType: 'json',
            cache: false,
            timeout: 5000
        }).done(function (status) {
            if (status && status.success) {
                renderWhatsAppConnectionStatus(status);
            } else {
                showWhatsAppStatusUnavailable();
            }
        }).fail(function () {
            showWhatsAppStatusUnavailable();
        }).always(function () {
            waStatusRequestInFlight = false;
        });
    }

    function showWhatsAppStatusUnavailable() {
        var badge = document.getElementById('waStatusBadge');
        var icon = document.getElementById('waStatusIcon');
        var message = document.getElementById('waStatusMessage');
        var meta = document.getElementById('waStatusMeta');
        if (badge) {
            badge.textContent = 'GATEWAY TIDAK TERJANGKAU';
            badge.className = 'wa-status-badge error';
        }
        if (icon) icon.className = 'bi bi-wifi-off text-danger';
        if (message) message.textContent = 'Status koneksi belum bisa dibaca dari server gateway.';
        if (meta) meta.textContent = 'Pastikan Node.js berjalan dan alamat gateway port 3000 dapat diakses.';
    }

    function startWhatsAppStatusPolling() {
        stopWhatsAppStatusPolling();
        loadWhatsAppConnectionStatus();
        waStatusPollTimer = window.setInterval(loadWhatsAppConnectionStatus, 2000);
    }

    function stopWhatsAppStatusPolling() {
        if (waStatusPollTimer) {
            window.clearInterval(waStatusPollTimer);
            waStatusPollTimer = null;
        }
    }

    document.getElementById('btnScanWA').addEventListener('click', function (e) {
        e.preventDefault();
        var qrUrl      = 'http://192.168.0.93:8049/service_wa_with_venom/qr_code.png';
        var qrImage    = document.getElementById('qrImage');
        var qrFallback = document.getElementById('qrFallback');

        qrImage.style.display    = 'block';
        qrFallback.style.display = 'none';
        qrImage.src = qrUrl + '?t=' + Date.now();

        qrImage.onerror = function () {
            qrImage.style.display    = 'none';
            qrFallback.style.display = 'block';
        };

        $('#qrModal').modal('show');
    });

    $('#qrModal').on('shown.bs.modal', function () {
        startWhatsAppStatusPolling();
    });

    $('#qrModal').on('hidden.bs.modal', function () {
        stopWhatsAppStatusPolling();
    });

    var btn = document.getElementById('backToTop');
    if (btn) {
        window.addEventListener('scroll', function () {
            btn.style.display = window.scrollY > 300 ? 'flex' : 'none';
        }, { passive: true });

        btn.addEventListener('click', function () {
            window.scrollTo({ top: 0, behavior: 'smooth' });
        });
        btn.addEventListener('mouseenter', function () {
            this.style.transform = 'translateY(-3px)';
            this.style.boxShadow = '0 6px 20px rgba(13,110,79,.55)';
        });
        btn.addEventListener('mouseleave', function () {
            this.style.transform = 'translateY(0)';
            this.style.boxShadow = '0 4px 14px rgba(13,110,79,.4)';
        });
    }

});