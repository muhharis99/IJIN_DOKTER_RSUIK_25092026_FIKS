# Dashboard WhatsApp Gateway Izin Dokter

Dashboard ini menggunakan tampilan navigasi enam menu seperti LAB Gateway, tetapi **tidak menggunakan halaman login atau akun LAB/EDP**. Ketika halaman dibuka, dashboard langsung tampil dan seluruh tab dapat diakses.

## Modul

- **Data Gateway**: status WhatsApp, nomor/nama akun, platform, port dan health check.
- **Pengaturan Pairing WhatsApp**: QR pairing, permintaan QR, restart koneksi, serta logout/ganti nomor.
- **Diagnostik Gateway**: status/error terakhir dan jejak event koneksi.
- **Integrasi Dokter**: dokumentasi endpoint `POST /send`, format payload, uji coba API, serta tautan modul kontrol pasien.
- **Kirim Notifikasi**: menu tersendiri untuk form asli Kirim Notifikasi ke Pasien, termasuk nomor penerima, isi pesan, Edit Pesan, pemeriksaan persetujuan, dan Kirim Sekarang.
- **Riwayat Pengiriman**: modul asli DataTables, filter dan sumber data `ajax_riwayat.php`.

Port Node.js tetap **9002**. Endpoint `POST /send` tetap menggunakan parameter `numbers`, `message`, dan `event_key`.

## Konfigurasi dan pembaruan

1. Tarik perubahan branch `main`.
2. Jalankan satu kali `node migrate-db-env.js` untuk memindahkan konfigurasi password DB lama ke `.env` lokal. Jika sudah memiliki password baru, isi `WA_DB_PASSWORD` secara manual di `.env` dan script tidak akan menimpanya.
3. Pastikan `WA_DB_HOST`, `WA_DB_PORT`, `WA_DB_USER`, `WA_DB_PASSWORD`, dan `WA_DB_NAME` sesuai konfigurasi MariaDB.
4. Jalankan `node server.js`. API port **9002** tetap aktif untuk status dan QR meskipun MariaDB sedang down; riwayat, health check, dan pengiriman baru normal setelah DB tersambung.
5. Browser otomatis memakai hostname yang sama dengan halaman PHP. Contoh: `http://localhost/...` akan memanggil API `http://localhost:9002`.

Tidak diperlukan akun LAB/EDP, bearer token, atau login dashboard.

## Catatan keamanan penting

Dashboard dan API administratif pada port 9002 sekarang **tidak memakai autentikasi**. Semua perangkat yang dapat menjangkau port tersebut dapat melihat QR, meminta restart WhatsApp, melepas sesi/ganti nomor, membuka diagnostik, dan memakai fitur uji kirim.

Karena itu:
- Batasi akses port 9002 hanya untuk jaringan internal dan perangkat yang dipercaya melalui firewall/router.
- Jangan meneruskan port 9002 ke internet publik.
- Jangan membuka dashboard melalui Wi-Fi tamu atau jaringan yang tidak dipercaya.

## Operasional

- Jangan commit `.env`, folder `.wwebjs_auth`, atau file QR.
- **Logout & Ganti Nomor** menghapus sesi LocalAuth yang aktif sehingga QR baru harus dipindai.
- **Restart WhatsApp** mempertahankan sesi LocalAuth yang tersimpan.
- Form Kirim Notifikasi dipindahkan utuh ke tab tersendiri tanpa mengganti ID field atau handler pengiriman. Modul PHP, query SQL, filter, tabel database, dan halaman `index_kontrol.php` tetap dipertahankan.


## Diagnosis cepat

- `GET http://localhost:9002/status` harus mengembalikan JSON status WhatsApp.
- `GET http://localhost:9002/admin/api/health` memeriksa koneksi MariaDB.
- QR pairing di dashboard diambil dari `GET /admin/api/qr` pada port 9002; tidak lagi bergantung pada service QR lama port 8049.
- Bila terminal menyebut `using password: NO`, jalankan `node migrate-db-env.js` atau isi `WA_DB_PASSWORD` pada `.env`, lalu restart server.
