# Dashboard WhatsApp Gateway Izin Dokter

Dashboard ini menggunakan tampilan navigasi lima tab seperti LAB Gateway, tetapi **tidak menggunakan halaman login atau akun LAB/EDP**. Ketika halaman dibuka, dashboard langsung tampil dan seluruh tab dapat diakses.

## Modul

- **Data Gateway**: status WhatsApp, nomor/nama akun, platform, port dan health check.
- **Pengaturan Pairing WhatsApp**: QR pairing, permintaan QR, restart koneksi, serta logout/ganti nomor.
- **Diagnostik Gateway**: status/error terakhir dan jejak event koneksi.
- **Integrasi Dokter**: modul asli pengiriman notifikasi praktik dokter, endpoint `POST /send`, serta tautan modul kontrol pasien.
- **Riwayat Pengiriman**: modul asli DataTables, filter dan sumber data `ajax_riwayat.php`.

Port Node.js tetap **3000**. Endpoint `POST /send` tetap menggunakan parameter `numbers`, `message`, dan `event_key`.

## Konfigurasi dan pembaruan

1. Pertahankan konfigurasi database privat di file `.env`. Contoh nama variabel tersedia di `.env.example`.
2. Pastikan `GATEWAY_ADMIN_ENABLED=true` atau variabel tersebut tidak diisi (default aktif).
3. Tarik perubahan branch `main`, lalu restart service Node.js yang menjalankan `server.js`. Nama service dan konfigurasi systemd tetap mengikuti instalasi server.

Tidak diperlukan `GATEWAY_ADMIN_LAB_PASSWORD`, `GATEWAY_ADMIN_EDP_PASSWORD`, bearer token, atau login ulang.

## Catatan keamanan penting

Dashboard dan API administratif pada port 3000 sekarang **tidak memakai autentikasi**. Semua perangkat yang dapat menjangkau port tersebut dapat melihat QR, meminta restart WhatsApp, melepas sesi/ganti nomor, membuka diagnostik, dan memakai fitur uji kirim.

Karena itu:
- Batasi akses port 3000 hanya untuk jaringan internal dan perangkat yang dipercaya melalui firewall/router.
- Jangan meneruskan port 3000 ke internet publik.
- Jangan membuka dashboard melalui Wi-Fi tamu atau jaringan yang tidak dipercaya.

## Operasional

- Jangan commit `.env`, folder `.wwebjs_auth`, atau file QR.
- **Logout & Ganti Nomor** menghapus sesi LocalAuth yang aktif sehingga QR baru harus dipindai.
- **Restart WhatsApp** mempertahankan sesi LocalAuth yang tersimpan.
- Modul PHP, query SQL, filter, tabel database, dan halaman `index_kontrol.php` tetap dipertahankan.
