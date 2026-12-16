# DREAMSHEEP Production PWA

Frontend Progressive Web App (PWA) untuk pemantauan kandang domba berbasis React 19, Vite 8, Tailwind CSS v4, Recharts, dan `vite-plugin-pwa` yang terhubung ke Supabase Auth, PostgreSQL, Realtime, dan Storage.

## Fitur Utama

- **Dashboard Pemantauan Real-Time:** Status kandang 4 tingkat (`Normal`, `Waspada`, `Bahaya`, `Darurat`), pembacaan suhu & kelembapan per node (`Node 1` & `Node 2`), indikator NH₃, grafik tren 24 jam dari sinkronisasi riwayat, serta status aktuator kipas & pompa yang berjalan otomatis oleh ESP32 Master.
- **Histori & Notifikasi:** Tabel data historis dengan paginasi 10 baris per halaman (kolom `Waktu`, `Suhu`, `RH`, `THI`, `NH3`, `Kipas`, dan `Pompa`), ekspor CSV, serta riwayat notifikasi/peringatan kandang dan sistem.
- **Manajemen Profil & Avatar:** Mendukung pembaruan nama tampilan, unggah avatar foto terkompresi (sinkron lintas perangkat via Supabase Storage bucket `avatars`), serta normalisasi login menggunakan username atau email (`T309`).
- **Panel Admin & RBAC:** Pengaturan ambang batas THI & amonia (`thi_fan_on`, `thi_fan_off`, `ammonia_pump_on`, durasi semprot, cooldown pompa, dan cooldown alert), status kesehatan bridge/device, manajemen user & WhatsApp alert, audit log, dan manajemen rilis OTA khusus peran `admin`.
- **Dukungan Offline PWA:** Caching aset via Workbox serta snapshot pembacaan terakhir saat koneksi tidak stabil.

## Menjalankan Secara Lokal

1. Salin berkas template environment dan isi kredensial Supabase proyek Anda:

```bash
cp apps/production-pwa/.env.example apps/production-pwa/.env.local
```

2. Instal dependensi dan jalankan server pengembangan atau build produksi:

```bash
npm --prefix apps/production-pwa install
npm --prefix apps/production-pwa run dev
npm --prefix apps/production-pwa run build
```

> Aplikasi membutuhkan `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY` (atau `VITE_SUPABASE_ANON_KEY`) yang valid agar autentikasi, telemetri, dan sinkronisasi profil berjalan penuh.
