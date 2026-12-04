# Dashboard WhatsApp Gateway Izin Dokter

Dashboard mengikuti struktur visual LAB Gateway dengan tetap mempertahankan modul notifikasi perubahan praktik dokter dan halaman kontrol pasien.

## Modul

- **Data Gateway**: status WhatsApp, nomor/nama akun, platform, port dan health check.
- **Pengaturan Pairing WhatsApp**: QR pairing, permintaan QR, restart koneksi, serta logout/ganti nomor.
- **Diagnostik Gateway**: status/error terakhir dan jejak event koneksi.
- **Integrasi Dokter**: modul asli pengiriman notifikasi praktik dokter, endpoint `POST /send`, dan tautan modul kontrol pasien.
- **Riwayat Pengiriman**: modul asli DataTables, filter dan sumber data `ajax_riwayat.php`.

Port Node.js tetap **3000**. Endpoint `POST /send` tetap menggunakan parameter `numbers`, `message`, dan `event_key` yang sudah dipakai aplikasi.

## Konfigurasi privat di server

1. Setelah menarik branch `main`, jalankan sekali:

   ```bash
   node migrate-db-env.js
   ```

   Script mengambil password database dari versi `server.js` sebelumnya di Git, lalu menyimpannya ke file lokal `.env` dengan permission `600`. Password tidak ditampilkan ke terminal dan tidak disimpan ke repository.

2. Tambahkan akun dashboard ke `.env`:

   ```ini
   GATEWAY_ADMIN_ENABLED=true
   GATEWAY_ADMIN_LAB_USER=LAB
   GATEWAY_ADMIN_LAB_PASSWORD=GANTI_DENGAN_PASSWORD_LAB
   GATEWAY_ADMIN_EDP_USER=EDP
   GATEWAY_ADMIN_EDP_PASSWORD=GANTI_DENGAN_PASSWORD_EDP
   ```

3. Restart service Node.js yang saat ini menjalankan `server.js`. Nama service dan konfigurasi systemd tetap mengikuti instalasi server Anda.

## Hak akses

- **LAB**: Data Gateway, Pairing WhatsApp, dan Riwayat Pengiriman.
- **EDP**: seluruh fitur, termasuk Diagnostik dan Integrasi Dokter.

Dashboard memakai token sesi sementara yang disimpan dalam memori proses Node.js. Login ulang diperlukan setelah service Node.js direstart.

## Catatan

- Jangan commit `.env`, folder `.wwebjs_auth`, atau file QR.
- Logout & Ganti Nomor menghapus sesi LocalAuth yang aktif sehingga QR baru harus dipindai.
- Restart WhatsApp mempertahankan sesi LocalAuth yang tersimpan.
- Modul PHP, query SQL, filter, tabel database, dan halaman `index_kontrol.php` tetap dipertahankan.
