# SRS DREAMSHEEP — Spesifikasi Kebutuhan Sistem IoT & Aplikasi

- **Versi:** 1.4
- **Tanggal:** 11 Desember 2026
- **Status:** Rilis Produksi (Modified Waterfall Rev 4)
- **Bahasa:** Indonesia

## 1. Arsitektur Target Sistem

```text
Jalur Utama (MQTT/TLS):
ESP32 Node → ESP-NOW → ESP32 Master → MQTT/TLS → Mosquitto
→ Bridge Worker → Supabase → PWA Vercel

Jalur Kompatibilitas Lapangan (Firebase RTDB, Opsional):
- Realtime: ESP32 Lapangan → Firebase RTDB (/Master, /Nodes) → Bridge Worker → Mosquitto MQTT → Bridge Worker → Supabase + WAHA → PWA
- Historis: ESP32 Lapangan → Firebase RTDB (/History) → Bridge Worker History Sync → Supabase (firebase-history, tanpa alert WAHA) → PWA Riwayat & Grafik 24 Jam
```

Supabase menjadi *single source of truth* produksi untuk autentikasi, telemetri, status perangkat, konfigurasi ambang batas, audit log, dan penyimpanan objek.

## 2. Tujuan dan batasan

Sistem memantau suhu, kelembapan, THI, dan indikator NH₃; mengendalikan kipas dan pompa secara lokal; memberi akses monitoring; dan membantu pengelolaan lingkungan kandang.

Sistem tidak mendiagnosis pneumonia, mengobati ternak, atau membuktikan penurunan mortalitas. GPIO relay hanya menunjukkan `logical_output_state`; sistem tidak mengklaim mendeteksi kerusakan fisik relay, kabel, daya, kipas, atau pompa.

Semua mikrokontroler adalah ESP32: satu Master dan dua Node. Referensi ESP8266 pada dokumen lama adalah kesalahan dokumentasi.

## 3. Aktor dan akses

### Peternak

Dapat membuka Dashboard, Monitoring, Histori, Notifikasi, dan Profil; serta melihat status otomatis kipas dan pompa pada device yang ditugaskan.

Tidak dapat mengubah threshold, provisioning, OTA, user, assignment, audit, System Health, atau emergency-stop.

### Admin

Memiliki seluruh akses Peternak, ditambah provisioning device, threshold, device, firmware/OTA, user/assignment, WhatsApp, audit, System Health, dan reset emergency-stop.

Hak akses wajib ditegakkan di server melalui Row Level Security (RLS) Supabase. UI hanya menyembunyikan fitur sesuai peran pengguna.

## 4. Navigasi dan UI

Peternak memakai bottom nav:

```text
Dashboard | Monitoring | Histori | Notifikasi | Profil
```

Admin memakai bottom nav:

```text
Dashboard | Monitoring | Histori | Notifikasi | Pengaturan
```

Pengaturan Admin memiliki sub-tab `Threshold | Device | Firmware | User | WhatsApp | Audit | Sistem`. Profil Admin dibuka dari avatar/header.

UI memakai exception-first. Sistem mengerjakan retry, recovery, deduplikasi, expiry, sinkronisasi, dan rekonsiliasi rutin. Admin hanya menerima satu aksi utama ketika intervensi benar-benar diperlukan. State dipahami melalui ikon, warna, posisi, dan animasi; teks dibuat singkat.

Status kipas berasal dari telemetry ESP32 dan hanya ditampilkan sebagai status otomatis. PWA tidak menyediakan switch, tombol, atau command manual aktuator.

## 5. Sensor dan THI

Sensor NH₃: DFRobot Fermion MEMS `SEN0567`, rentang operasional `0–300 ppm` (konversi kalibrasi lapangan: `ADC_11db`, rata-rata 10 sampel, warmup 30 detik, kurva `Rs = 47*(3.3-V)/V`, `R0 = 216.8`, `ppm = (Rs/R0)^-3.56 - 1`). UI menyebut hasilnya **indikator NH₃**, bukan pengukuran ppm terkalibrasi.

Rumus seluruh lapisan (selaras firmware lapangan `hitungTHI`):

```text
THI = 0.8 × T + (RH / 100) × (T − 14.4) + 46.4
```

`T` dalam °C, `RH` dalam persen. Status agregasi kandang menggunakan **4 tingkat** (mengambil tingkat terburuk antara THI dan NH₃):

| Level Status | Rentang THI | Rentang NH₃ | Sumber / Acuan |
|---|---|---|---|
| `Normal` | `< 78` | `≤ 20 ppm` | Firmware (`THI_MATI = 78`, `AMAN`) |
| `Waspada` | `78 ≤ THI < 80` | `20 < NH₃ ≤ 40 ppm` | Zona histeresis firmware & `NH3_WASPADA = 20` |
| `Bahaya` | `80 ≤ THI < 84` | `> 40 ppm` | Firmware (`THI_BATAS = 80`, `NH3_BAHAYA = 40`) & LWSI *Danger* |
| `Darurat` | `≥ 84` | — | Literatur LWSI *Emergency* (LCI 1970; Thom 1959; Mader et al. 2006) |

Saat `Status_Amonia = PEMANASAN`, nilai NH₃ diabaikan dalam evaluasi status. Pencatatan riwayat historis ditarik dari `/Dream-Sheep/History` Firebase (interval 10 menit + event `TRIGGER_AMONIA_TINGGI`), terpisah dari telemetri realtime dashboard (30 detik). Halaman Riwayat Data menampilkan parameter lingkungan dan status aktuator (`Suhu`, `RH`, `THI`, `NH₃`, `Kipas`, dan `Pompa`) pada tabel (paginasi 10 baris/halaman) serta mendukung ekspor CSV.

Master menghitung THI per Node. Dua Node valid dirata-ratakan; satu Node valid menghasilkan status `PARTIAL`; tidak ada Node valid menghasilkan `FAULT` dan kipas safe state ON. Data Node valid harus lengkap, finite, sequence valid, dan berumur maksimal 30 detik.

## 6. Otomasi dan keselamatan

Prioritas:

```text
EMERGENCY_STOP → FAULT → AUTO (THI & NH₃) → state terakhir
```

Kipas beroperasi otomatis menggunakan logika histeresis lokal pada ESP32 Master: `THI ≥ thi_fan_on` mengaktifkan kipas (`ON`), `THI ≤ thi_fan_off` mematikan kipas (`OFF`), dan nilai di antara keduanya mempertahankan state terakhir. Selain itu, kipas juga langsung menyala bersamaan (*co-activation*) ketika `NH₃ ≥ ammonia_pump_on` atau selama pompa aktif menyemprot.

Pompa aktif secara otomatis apabila `NH₃ ≥ ammonia_pump_on` dan masa cooldown telah selesai, sekaligus ikut menyalakan kipas secara bersamaan (tanpa menahan pompa saat THI rendah). Spray berlangsung 15 detik dan cooldown 900 detik.

Emergency-stop menggunakan input digital fail-safe Master dengan debounce hardware/software 100 ms. Semua relay OFF. Boot saat emergency aktif tetap `EMERGENCY_STOP`. Reset manual hanya Admin setelah self-check; command lama tidak dijalankan.

## 7. Command dan konfigurasi

Command adalah record instruksi terstruktur, bukan CLI.

```text
PENDING → SENT → ACKNOWLEDGED → APPLIED
```

Status tambahan: `FAILED`, `EXPIRED`, `CANCELLED`, dan `UNKNOWN` sebagai status sementara.

TTL command 30 detik, ACK timeout 10 detik, retry maksimal dua kali, satu command aktif per device/aktuator. `command_id` UUID dipakai sama pada semua retry. Master menyimpan 128 ID terakhir. PWA hanya membuat `PENDING`; Worker mengubah lifecycle.

Threshold aktif pada Master adalah sumber kebenaran otomasi. Konfigurasi memakai `config_version` monotonik, validasi atomik pada PWA/Worker/firmware, penyimpanan NVS, ACK, dan konfirmasi telemetry. Fallback firmware digunakan sebelum provisioning:

```text
thi_fan_on=70
thi_fan_off=68
thi_alert_critical=80
temp_alert_high=30
humidity_alert_high=85
ammonia_pump_on=25
spray_duration=15s
pump_cooldown=900s
device_offline_timeout=120s
```

Device baru berstatus `PROVISIONING`, memakai fallback, dan kontrol PWA tersembunyi. Device menjadi `READY` setelah konfigurasi Admin, ACK, dan telemetry versi cocok. Provisioning retry otomatis tiga kali pada 10 detik, 30 detik, dan 2 menit.

## 8. Status device dan recovery

Connection status perangkat IoT: `CONNECTING`, `ONLINE` (umur telemetri ≤120 detik), `STALE` (>120–300 detik), `OFFLINE` (>300 detik atau belum ada data). Readiness status terpisah: `PROVISIONING`, `READY`, `UPDATING`. PWA memisahkan status koneksi internet browser pengguna (`navigator.onLine`, ditampilkan sebagai banner offline browser) dari badge status perangkat ESP32 di atas.

Jika server/deployment gagal, Master tetap memakai rule base valid terakhir, otomasi lokal tetap berjalan, dan telemetry dibuffer. PWA menampilkan snapshot terakhir berstatus stale/degraded. Perintah lama tidak dijalankan setelah reconnect.

Konflik state memakai telemetry device sebagai sumber kebenaran. Worker menyelaraskan database otomatis, menyembunyikan kontrol, dan membuka kontrol setelah telemetry valid berikutnya konsisten. Konflik konfigurasi direkonsiliasi otomatis; jika gagal, device tetap berjalan dan status `SYNC_NEEDED` ditampilkan sebagai satu aksi Admin.

## 9. Alert, audit, dan retensi

Alert wajib: THI kritis, suhu tinggi, kelembapan tinggi, NH₃ tinggi, sensor fault, logical relay fault, device offline, dan command gagal. Alert dikirim saat memasuki kondisi; recovery saat normal; cooldown 15 menit per device dan tipe alert. In-app untuk user aktif; WhatsApp untuk penerima opt-in, retry 1/5/15 menit.

Audit menyimpan actor, role, action, target, result, waktu UTC, device, dan metadata ringkas. Secret, token, dan password dilarang. Telemetry mentah disimpan 90 hari lalu diagregasi harian. Audit, command, dan notifikasi disimpan minimal satu tahun.

## 10. OTA production

OTA v1 hanya ESP32 Master. Admin memilih satu device `ONLINE`, `READY`, sehat, tanpa command aktif. File `.bin` di private Supabase Storage divalidasi metadata dan SHA-256. Worker membuat signed URL dan mengirim command MQTT. Master memakai dual partition dan rollback saat boot gagal. Device berstatus `UPDATING`; kontrol disembunyikan; firmware lama tetap menjalankan otomasi sampai reboot.

## 11. Kriteria penerimaan utama

- Otomasi lokal tetap berjalan saat internet/server mati.
- Dua Node valid menghasilkan THI rata-rata; data stale tidak dipakai otomasi.
- Saat NH₃ tinggi (`≥ ammonia_pump_on`), kipas dan pompa bekerja bersamaan (*co-activation*) sehingga pompa tidak pernah menyemprot tanpa kipas aktif.
- Command tidak dapat race atau dieksekusi dua kali.
- Device tidak menjadi `READY` sebelum konfigurasi terkonfirmasi.
- PWA tidak menampilkan data stale sebagai live.
- User tidak dapat melewati RLS, assignment, fault, atau emergency-stop.
- OTA hash gagal atau boot gagal tidak menghilangkan firmware valid sebelumnya.
- Retry dan recovery rutin tidak meminta tindakan Admin.

## 12. Riwayat Revisi (Modified Waterfall)

| Versi | Tanggal | Fase SDLC | Ringkasan Perubahan & Keterlacakan |
|---|---|---|---|
| `v1.0` | 2026-12-04 | Requirements & Baseline Lock | Baseline awal arsitektur produksi ESP32 → MQTT TLS → Bridge Worker → Supabase → PWA. |
| `v1.1` | 2026-12-07 | Verification & Feedback | Sinkronisasi kontrak `thresholds_config`, alert role-based WAHA, dan pengamanan RLS. |
| `v1.2` | 2026-12-10 | Field Integration & Maintenance | Penyesuaian hardware uji coba lapangan (relay active-LOW, I2C Node `GPIO 18/19`, kalibrasi `SEN0567` `Rs/R0` + warmup 30s, *co-activation* kipas+pompa tanpa interlock), pemisahan status internet browser vs ESP32 di PWA, dan kompatibilitas kompilasi ESP32 Core 4.0. |
| `v1.3` | 2026-12-10 | Field Compatibility & Status Alignment | Pembaruan rumus & klasifikasi 4 tingkat status kandang berbasis firmware lapangan + LWSI (`Normal`, `Waspada`, `Bahaya`, `Darurat`) serta pemisahan sumber data Riwayat/grafik 24 jam ke Firebase History (10 menit + event) dari realtime 30 detik. |
| `v1.4` | 2026-12-11 | Architecture & UI Documentation | Penambahan diagram arsitektur rute kompatibilitas Firebase RTDB (realtime & `/History`) serta dokumentasi kolom status `Pompa` pada tabel Riwayat Data PWA. |
