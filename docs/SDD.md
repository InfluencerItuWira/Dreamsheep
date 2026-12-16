# SDD DREAMSHEEP — Rancangan Arsitektur Sistem IoT & Aplikasi

> **Dokumen status:** Rancangan Produksi v1.5, 11 Desember 2026 (Modified Waterfall Rev 5).

## 1. Arsitektur Sistem

```text
Jalur Utama (MQTT/TLS):
ESP32 Node → ESP-NOW → ESP32 Master → MQTT/TLS → Mosquitto (Oracle VM)
→ Bridge Worker → Supabase → PWA (Vercel)

Jalur Kompatibilitas Lapangan (Firebase RTDB, Opsional):
- Realtime: ESP32 Lapangan → Firebase RTDB (/Master, /Nodes)
  → Bridge Worker (30s poll) → Mosquitto MQTT → Bridge Worker Ingest → Supabase + WAHA → PWA
- Historis: ESP32 Lapangan → Firebase RTDB (/History)
  → Bridge Worker History Sync (60s poll, tanpa alert WAHA) → Supabase (payload.source = firebase-history) → PWA Riwayat & Grafik 24 Jam
```

Supabase adalah *single source of truth* untuk aplikasi web dan pencatatan histori, sedangkan otomasi keselamatan kandang berjalan sepenuhnya secara lokal pada ESP32 Master.

## 2. Batas Tanggung Jawab

- **ESP32 Node:** baca SHT31 (`SDA=GPIO 18`, `SCL=GPIO 19`, auto-scan `0x44`/`0x45`), validasi dasar, sequence, kirim data ke Master melalui ESP-NOW (interval 3 detik, `WIFI_IF_STA`).
- **ESP32 Master:** agregasi Node, hitung THI, baca sensor amonia (`SEN0567`, `GPIO 34`, `ADC_11db`, 10x averaging, warmup 30 detik, kurva `Rs/R0`), otomasi kipas/pompa (*co-activation* NH₃, relay active-LOW `GPIO 27/26`), emergency-stop, fallback threshold, penyimpanan NVS/LittleFS, Wi-Fi non-blocking channel-lock, MQTT over TLS.
- **Mosquitto:** broker MQTT TLS, ACL per device, persistence, LWT, antrean pendek.
- **Bridge Worker:** validasi, deduplikasi, persistence Supabase, command lifecycle, ACK, offline detection, alert, WhatsApp retry via WAHA, OTA orchestration, audit, health endpoint, serta adapter opsional Firebase RTDB (`firebase-bridge.mjs`) untuk perangkat lapangan: `createFirebaseToMqttBridge` membaca `/Dream-Sheep/Master` & `/Dream-Sheep/Nodes` tiap `30` detik ke MQTT, dan `createFirebaseHistorySync` membaca `/Dream-Sheep/History` tiap `60` detik langsung ke Supabase `telemetry` (tanpa alert WAHA maupun mengubah `last_seen_at`).
- **Supabase:** Auth, PostgreSQL, RLS, Realtime, Storage (`firmware-bins` & `avatars`), telemetry, command, audit.
- **PWA:** visualisasi real-time, histori, notifikasi, profil, dan panel Admin; tidak terhubung langsung ke MQTT dan tidak menjalankan otomasi keselamatan.

Keselamatan dan otomasi tidak bergantung pada Worker, Supabase, Vercel, atau konektivitas internet.

## 3. Kontrak MQTT Produksi

Topic:

```text
dreamsheep/{device_id}/telemetry
dreamsheep/{device_id}/status
dreamsheep/{device_id}/actuator
dreamsheep/{device_id}/event
dreamsheep/{device_id}/cmd/fan
dreamsheep/{device_id}/cmd/config
dreamsheep/{device_id}/cmd/ota
dreamsheep/{device_id}/ack
```

Semua payload JSON memakai envelope:

```json
{
  "schema_version": 1,
  "message_id": "uuid",
  "device_id": "master-01",
  "timestamp": "2026-12-04T00:00:00Z",
  "type": "telemetry",
  "payload": {}
}
```

MQTT TLS port `8883`, kredensial unik, ACL per device, QoS 1. Command tidak *retained*; status/LWT boleh *retained*. LWT mengirim `OFFLINE`. Worker menetapkan koneksi `ONLINE` setelah status dan telemetry valid diterima; setelah 120 detik tanpa telemetry valid status menjadi `STALE`, lalu `OFFLINE` setelah 300 detik.

## 4. Alur Data & Pemulihan (*Recovery*)

Telemetry realtime: `Master → MQTT (30 detik) → Worker → validasi/deduplikasi → Supabase (source firebase-rtdb / MQTT) → Realtime → PWA Dashboard`.

History: `Firebase /Dream-Sheep/History (10 menit + event amonia) → bridge-worker history sync → Supabase telemetry (payload.source = firebase-history) → PWA Riwayat & grafik 24 jam`.

Command: `PWA → Supabase PENDING → Worker Realtime/recovery poll → MQTT → Master → ACK/status → Worker → Supabase → PWA`.

- Command TTL 30 detik, ACK timeout 10 detik, retry 2 kali, satu command aktif per device/aksi.
- `command_id` UUID tetap sama untuk retry; Master menyimpan ring buffer 128 ID pada NVS/LittleFS.
- Worker menyimpan command state durable di SQLite. Restart memulihkan `UNKNOWN` tanpa langsung resend; telemetry setelah `sent_at` dapat menyelesaikan `APPLIED`.
- Supabase outage: telemetry masuk SQLite durable spool maksimum 7 hari atau 100.000 record/device; replay bersifat idempoten. Identik → `SYNCED_DUPLICATE`; payload berbeda → `CONFLICT` dan dipertahankan.
- Mosquitto queue maksimum 15 menit atau 1.000 pesan/device. Master LittleFS menampung 2.880 telemetry (~24 jam pada interval 30 detik).

## 5. Konfigurasi & Rekonsiliasi

Master adalah sumber kebenaran otomasi lokal. Threshold aktif disimpan di NVS. Konfigurasi mempunyai `config_version` monotonik; validasi atomik dilakukan di PWA, Worker, dan firmware. Device memakai fallback hingga konfigurasi Admin di-ACK dan telemetry versi cocok.

Rekonsiliasi otomatis:

- Device lebih baru → Supabase mengikuti device;
- Supabase lebih baru → Worker mengirim konfigurasi valid ke device;
- Versi sama isi berbeda → device menjadi sumber kebenaran;
- Gagal retry → device tetap beroperasi, status `SYNC_NEEDED`, satu aksi Admin `Periksa sinkronisasi`.

## 6. State Machine Inti

```text
Device connection: CONNECTING → ONLINE → STALE → OFFLINE
Device readiness: PROVISIONING → READY → UPDATING
Command: PENDING → SENT → ACKNOWLEDGED → APPLIED
Command terminal: FAILED | EXPIRED | CANCELLED
Command recovery: UNKNOWN → APPLIED | FAILED | EXPIRED
```

Prioritas aktuator:

```text
EMERGENCY_STOP → FAULT → AUTO (THI & NH₃) → state terakhir
```

- Status kandang 4 tingkat (terburuk antara THI & NH₃, acuan firmware + LWSI): `Normal` (`THI < 78`, `NH₃ ≤ 20`), `Waspada` (`78 ≤ THI < 80` atau `20 < NH₃ ≤ 40`), `Bahaya` (`80 ≤ THI < 84` atau `NH₃ > 40`), `Darurat` (`THI ≥ 84`, LWSI *Emergency*).
- THI dihitung Master per Node; dua Node valid dirata-ratakan, satu valid `PARTIAL`, nol valid `FAULT` dengan kipas safe-state ON.
- Otomasi histeresis kipas: aktif (`ON`) saat `THI ≥ thi_fan_on`, mati (`OFF`) saat `THI ≤ thi_fan_off`, mempertahankan state di antara keduanya. Saat `NH₃ ≥ ammonia_pump_on`, pompa aktif (spray 15 detik, cooldown 900 detik) dan kipas menyala bersamaan (*co-activation*) tanpa menahan pompa pada THI rendah.
- Emergency input fail-safe debounce 100 ms; boot saat emergency aktif tetap `EMERGENCY_STOP`; reset oleh Admin setelah self-check.
- GPIO hanya merepresentasikan `logical_output_state`, bukan feedback fisik relay/aktuator.

## 7. UI & Model Operasional

- Bottom nav Peternak: `Dashboard | Monitoring | Histori | Notifikasi | Profil`.
- Bottom nav Admin: `Dashboard | Monitoring | Histori | Notifikasi | Pengaturan`.
- Pengaturan Admin: `Threshold | Device | Firmware | User | WhatsApp | Audit | Sistem`.

Prinsip *exception-first*: sistem menjalankan retry, deduplikasi, recovery, expiry, dan rekonsiliasi rutin otomatis. Admin hanya menangani provisioning, threshold, user/assignment, pemicuan OTA, reset emergency, pemeriksaan fisik, dan pengecualian yang gagal otomatis.

## 8. OTA Firmware Update

Admin memilih satu Master `ONLINE`, `READY`, sehat, tanpa command aktif. File `.bin` di private Supabase Storage (`firmware-bins`) divalidasi metadata dan SHA-256; Worker membuat signed URL dan mengirim command MQTT. Master memakai dual partition, verifikasi hash menggunakan implementasi `Sha256` C++17 murni (kompatibel ESP32 Arduino Core 2.x/3.x/4.x), rollback saat boot gagal, serta mempertahankan threshold valid terakhir. Status `UPDATING` menyembunyikan aksi admin yang bertabrakan sementara firmware lama tetap menjalankan otomasi hingga reboot.

## 9. Keamanan & Retensi Data

Supabase RLS membatasi akses berdasarkan role (`admin`/`farmer`) dan assignment device; service role hanya digunakan oleh Bridge Worker. MQTT TLS/ACL dan kredensial unik per device wajib diterapkan. Audit append-only menyimpan actor/action/target/result/time/device tanpa kredensial/secret. Telemetry raw disimpan 90 hari dengan agregat harian jangka panjang; audit, command, dan notifikasi disimpan minimal 1 tahun.

## 10. Kriteria Penerimaan Desain

- Otomasi lokal tetap berjalan saat internet, Worker, Supabase, atau deployment PWA gagal.
- Saat NH₃ tinggi (`≥ ammonia_pump_on`), kipas dan pompa bekerja bersamaan (*co-activation*) sehingga pompa tidak pernah aktif tanpa kipas.
- Duplicate `message_id` dan `command_id` tidak menghasilkan eksekusi atau penyimpanan ganda.
- Device tidak berstatus `READY` sebelum ACK konfigurasi dan telemetry `config_version` cocok.
- Retry, replay, expiry, dan rekonsiliasi berjalan tanpa intervensi Admin rutin.
- PWA tidak menerima akses MQTT langsung dan tidak dapat melewati RLS, assignment, fault, atau emergency-stop.
- OTA gagal hash atau gagal boot selalu mempertahankan firmware kerja sebelumnya.

## 11. Riwayat Revisi (Modified Waterfall)

| Versi | Tanggal | Fase SDLC | Ringkasan Perubahan & Keterlacakan |
|---|---|---|---|
| `v1.0` | 2026-12-04 | System & Software Design | Rancangan awal arsitektur MQTT TLS, Bridge Worker spool, skema Supabase, dan state machine. |
| `v1.1` | 2026-12-07 | Implementation & Hardening | Penambahan orkestrasi command lifecycle, alert cooldown/recovery, dan dual-OTA rollback. |
| `v1.2` | 2026-12-10 | Field Alignment & Maintenance | Penyelarasan wiring & kalibrasi hardware lapangan, penghapusan pump interlock (diganti *co-activation*), pemisahan badge status ESP32 vs offline browser di PWA, dan verifikasi SHA-256 C++17 murni untuk ESP32 Core 4.0. |
| `v1.3` | 2026-12-10 | Field Compatibility Integration | Penambahan adapter opsional Firebase RTDB → MQTT di `bridge-worker` (`firebase-bridge.mjs`), normalisasi boolean `pump_state` ke Supabase, serta ekstraksi data per-node (`Node 1` & `Node 2`) di PWA tanpa menyentuh perangkat ESP32 di lapangan. |
| `v1.4` | 2026-12-10 | History Sync & Status Refinement | Pemisahan sinkronisasi Firebase `/History` (`createFirebaseHistorySync` + `createSupabaseHistoryWriter`, tanpa melewati alert MQTT) untuk Riwayat & grafik 24 jam, interval realtime 30 detik, serta status kandang 4 tingkat selaras firmware + LWSI. |
| `v1.5` | 2026-12-11 | Architecture & Documentation Alignment | Penyelarasan dokumentasi arsitektur dua rute Firebase RTDB (realtime `/Master`+`/Nodes` via MQTT dan `/History` langsung ke Supabase) serta penambahan kolom status `Pompa` pada tabel Riwayat Data PWA. |
