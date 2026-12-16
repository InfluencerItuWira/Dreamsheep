<div align="center">

<img src="apps/production-pwa/public/assets/dreamsheep-logo-with-text.png" alt="DREAMSHEEP Logo" width="280" />

### Sistem Pemantauan Mikroklimat & Otomasi Kandang Domba Berbasis IoT

*Termoregulasi Kipas Berbasis THI + Bioremediasi Emisi Amonia (NH3) dengan Fail-Safe Edge Automation*

[![Live PWA](https://img.shields.io/badge/PWA_Live-dreamsheep.web.id-23436B?style=flat-square&logo=vercel)](https://dreamsheep.web.id)
[![MQTT TLS](https://img.shields.io/badge/MQTT_TLS-8883_TLSv1.3-16A34A?style=flat-square&logo=eclipse-mosquitto)](services/bridge-worker)
[![Supabase](https://img.shields.io/badge/Backend-Supabase_PostgreSQL_%2B_RLS-3ECF8E?style=flat-square&logo=supabase)](supabase/migrations)
[![Firebase RTDB](https://img.shields.io/badge/Bridge-Firebase_RTDB_-DD2C00?style=flat-square&logo=firebase)](services/bridge-worker/src/firebase-bridge.mjs)
[![Firmware](https://img.shields.io/badge/Firmware-ESP32_Arduino_IDE-00979D?style=flat-square&logo=arduino)](firmware)
[![Alerts](https://img.shields.io/badge/WhatsApp-WAHA_NOWEB-25D366?style=flat-square&logo=whatsapp)](services/bridge-worker/src/alerts.mjs)

</div>

---

## Ringkasan & Tujuan Proyek

**DREAMSHEEP** adalah sistem *cyber-physical* berbasis Internet of Things (IoT) yang dikembangkan bersama mitra **Domba Kiloan Kandangku** untuk membantu peternak memantau mikroklimat kandang domba secara *real-time* dan mengendalikan lingkungan kandang secara otomatis.

### Tujuan Utama
1. **Menekan Risiko Stres Panas (*Heat Stress*):** Memantau suhu ($^\circ\text{C}$) dan kelembapan relatif ($\text{RH}\%$) dari dua titik sensor (**Node 1** & **Node 2**) untuk menghitung **Temperature-Humidity Index (THI)** dan mengaktifkan kipas termoregulatif secara otomatis.
2. **Menekan Emisi Amonia ($\text{NH}_3$):** Memantau indikator gas $\text{NH}_3$ (DFRobot Fermion MEMS `SEN0567`) dan mengaktifkan penyemprotan larutan bioaktivator bersama kipas sirkulasi secara otomatis lengkap dengan durasi semprot dan masa *cooldown*.
3. **Otomasi Lokal Tahan Gangguan Internet (*Edge-First Fail-Safe*):** Seluruh keputusan keselamatan dan kendali relay berjalan langsung di **ESP32 Main** menggunakan konfigurasi tersimpan di NVS — kandang tetap aman beroperasi meski internet, cloud, atau server mati.
4. **Pemantauan & Peringatan Dini Terintegrasi:** Menyajikan data *real-time*, histori hingga 500 catatan (grafik, tabel termasuk status Kipas & Pompa, ekspor CSV, *pagination*), audit log, manajemen OTA, serta notifikasi **in-app** dan **WhatsApp** berbasis peran (*alert kandang → Peternak*, *alert sistem → Admin*).

> **Batasan Sistem:** DREAMSHEEP bukan alat diagnosis klinis pneumonia, pengobatan ternak, atau pengklaim penurunan mortalitas secara medis. Pembacaan `SEN0567` ditampilkan sebagai **indikator $\text{NH}_3$**, dan status relay merepresentasikan `logical_output_state`.

---

## Arsitektur Sistem Produksi

```mermaid
flowchart LR
  N1["ESP32 Node 1<br/>GY-SHT31 (I2C)"] -->|ESP-NOW + CRC16| M["ESP32 Main<br/>THI + Otomasi Relay<br/>Sensor NH3 (GPIO 34)"]
  N2["ESP32 Node 2<br/>GY-SHT31 (I2C)"] -->|ESP-NOW + CRC16| M
  M <-->|"MQTT/TLS 8883<br/>(mqtt.dreamsheep.web.id)"| MQ["Mosquitto Broker<br/>(Oracle VM + Let's Encrypt DNS-01)"]
  MQ <--> BW["Bridge Worker<br/>(Node.js + Durable Spool)"]
  F_ESP["ESP32 Lapangan<br/>(Firmware Firebase, Opsional)"] -->|"HTTPS RTDB"| FB["Firebase RTDB<br/>/Master · /Nodes · /History"]
  FB -->|"/Master & /Nodes (poll 30s)"| BW
  BW -->|"Publish MQTT (firebase-rtdb)"| MQ
  FB -->|"/History (poll 60s, tanpa alert WAHA)"| BW
  BW <-->|"Telemetry, History (firebase-history),<br/>Commands, Alerts"| SB["Supabase<br/>Auth · PostgreSQL · RLS<br/>Realtime · Storage"]
  BW -->|"Alert Kandang → Peternak<br/>Alert Sistem → Admin"| WA["WAHA NOWEB<br/>(Localhost API)"]
  SB <--> PWA["Production PWA<br/>React 19 + Vite + Tailwind<br/>(dreamsheep.web.id)"]
```

### Pembagian Lapisan
| Lapisan | Lokasi | Tanggung Jawab Inti |
|---|---|---|
| **Edge Sensor Nodes** | [`firmware/dreamsheep_node_1`](firmware/dreamsheep_node_1), [`firmware/dreamsheep_node_2`](firmware/dreamsheep_node_2) | Akuisisi GY-SHT31 (`GPIO 18/19`), validasi rentang & `NaN`, *sequence* monotonik, CRC-16, kirim via ESP-NOW. |
| **Edge Master** | [`firmware/dreamsheep_master`](firmware/dreamsheep_master) | Agregasi 2 Node (`30s` stale timeout), hitung THI, kontrol otomatis kipas (`GPIO 27`) & pompa (`GPIO 26`), NVS fallback, MQTT TLS `8883`, OTA dual-partition SHA-256 + rollback. |
| **Broker & Worker** | [`services/bridge-worker`](services/bridge-worker) | Validasi envelope MQTT, deduplikasi `message_id`, *durable spool* anti-outage, sinkronisasi `commands`/`alerts`/`notifications`, pengiriman WAHA NOWEB dengan retry `1/5/15` menit, serta adapter opsional **Firebase RTDB → MQTT** (`/Master` & `/Nodes` tiap `30s`, anon auth + auto-refresh token) dan **Firebase `/History` → Supabase** (tiap `60s`, bounded backfill/inkremental, idempoten, tanpa alert WAHA). |
| **Database & Storage** | [`supabase/migrations`](supabase/migrations) | Supabase Auth, PostgreSQL dengan Row-Level Security (RLS), Realtime telemetry, bucket privat `firmware-bins` (OTA), serta bucket `avatars` (`256×256` WebP `<= 100 KB`). |
| **Web & Mobile PWA** | [`apps/production-pwa`](apps/production-pwa) | Dashboard *real-time* (status kandang 4 tingkat LWSI), mode offline snapshot, grafik tren 24 jam & tabel riwayat (termasuk status Kipas & Pompa, *10 baris/halaman* + CSV), profil & custom avatar, notifikasi, dan panel Admin (*User & WA*, *Audit*; *Threshold* & *OTA* disembunyikan sementara pada jalur Firebase). |

---

## Aturan Otomasi & Keselamatan

### 1. Perhitungan & Klasifikasi THI
Rumus utama yang digunakan pada lapisan bridge, spesifikasi, dan status kandang (selaras `hitungTHI` firmware lapangan):

```text
THI = 0.8 × T + (RH / 100) × (T − 14.4) + 46.4
```

*(Varian NRC 1971 `Tf - (0.55 - 0.0055 × RH) × (Tf - 58)` pada firmware master menghasilkan nilai skala Fahrenheit yang setara).*

Status agregasi kandang menggunakan **4 tingkat** (mengambil tingkat terburuk antara THI dan indikator $\text{NH}_3$, selaras firmware lapangan + LWSI):

| Klasifikasi | Rentang THI | Rentang $\text{NH}_3$ | Indikasi |
|---|---|---|---|
| **Normal** | $\text{THI} < 78$ | $\le 20\text{ ppm}$ | Kondisi kandang nyaman (`THI_MATI = 78`) |
| **Waspada** | $78 \le \text{THI} < 80$ | $20 < \text{NH}_3 \le 40\text{ ppm}$ | Zona histeresis / peningkatan beban panas |
| **Bahaya** | $80 \le \text{THI} < 84$ | $> 40\text{ ppm}$ | Stres panas / amonia tinggi (`THI_BATAS = 80`, memicu alert) |
| **Darurat** | $\text{THI} \ge 84$ | — | LWSI *Emergency* — risiko *heatstroke* kritis |

### 2. Kontrol Aktuator Otomatis (Tanpa Override Manual)
- **Kipas Sirkulasi (`GPIO 27`, Active-LOW, Mode `AUTO`):** Aktif saat `THI >= thi_fan_on` (hysteresis mati saat `THI <= thi_fan_off`) **atau** saat `NH3 >= ammonia_pump_on` / pompa sedang menyemprot.
- **Pompa Bioaktivator (`GPIO 26`, Active-LOW):** Aktif menyemprot saat `NH3 >= ammonia_pump_on` dan masa *cooldown* telah selesai, sekaligus menyalakan kipas secara bersamaan (*co-activation* tanpa menahan pompa saat THI rendah).
- **Sensor Fault Safe-State:** Jika kedua Node stale (>30 detik) atau tidak valid (`FAULT`), kipas otomatis masuk ke *safe state* **`ON`** dan pompa **`OFF`**.

### 3. Routing Alert WhatsApp Berbasis Peran
| Kategori Alert | Jenis Pemicu | Penerima WhatsApp (Opt-in) | Notifikasi In-App |
|---|---|---|---|
| **Alert Kandang (`barn`)** | `THI_CRITICAL`, `TEMP_HIGH`, `HUMIDITY_HIGH`, `AMMONIA_HIGH` + pesan *Recovery* | Peternak anggota farm terkait | Seluruh user berhak |
| **Alert Sistem (`system`)** | `COMMAND_FAILED`, `SENSOR_FAULT`, `RELAY_FAULT` + pesan *Recovery* | Admin sistem | Seluruh user berhak |

---

## Struktur Direktori

```text
Dreamsheep/
├── README.md
├── package.json                       # Contract test runner
├── apps/
│   └── production-pwa/                # Aplikasi React 19 + Vite PWA (Vercel)
├── services/
│   └── bridge-worker/                 # MQTT TLS -> Supabase + WAHA Alert Worker
├── firmware/                          # Firmware ESP32 (siap buka di Arduino IDE)
│   ├── dreamsheep_master/             # Sketch ESP32 Main + core logic + NVS + OTA
│   ├── dreamsheep_node_1/             # Sketch ESP32 Node 1 (SHT31)
│   ├── dreamsheep_node_2/             # Sketch ESP32 Node 2 (SHT31)
│   └── tests/                         # Unit test C++17 native (10 test suites)
├── supabase/
│   └── migrations/                    # Skema PostgreSQL, RLS, Storage, dan RPC
├── tests/
│   ├── contract/                      # Validasi kontrak skema produksi
│   └── smoke/                         # Smoke test integrasi Supabase
└── docs/
    ├── README.md                      # Indeks dokumentasi sistem
    ├── SRS.md                         # Software Requirements Specification
    └── SDD.md                         # Software Design Description
```

---

## Quick Start

### 1. Production PWA (`apps/production-pwa`)
```bash
cp apps/production-pwa/.env.example apps/production-pwa/.env.local
# Isi VITE_SUPABASE_URL dan VITE_SUPABASE_PUBLISHABLE_KEY
npm --prefix apps/production-pwa install
npm --prefix apps/production-pwa run dev
```

### 2. Bridge Worker (`services/bridge-worker`)
```bash
cp services/bridge-worker/.env.example services/bridge-worker/.env
# Isi kredensial MQTT TLS, Supabase service role, dan WAHA
npm --prefix services/bridge-worker install
npm --prefix services/bridge-worker test
node services/bridge-worker/src/index.mjs
```

### 3. Firmware ESP32 (Arduino IDE)
Ikuti panduan lengkap Board Manager, Partition Scheme (`Minimal SPIFFS`), Library Manager, dan Serial Provisioning NVS di [`firmware/README.md`](firmware/README.md).

---

## Pengujian & Quality Gates

Seluruh pemeriksaan berikut harus lulus sebelum mengirim PR ke `master`:

```bash
# 1. Validasi kontrak skema Supabase produksi
npm run test:contract

# 2. Unit test Bridge Worker (ingestion, spool, alert routing, WAHA retry)
npm --prefix services/bridge-worker test

# 3. Build Production PWA + Service Worker
npm --prefix apps/production-pwa run build

# 4. Unit test C++17 logika inti firmware ESP32 (wajib -Wall -Wextra -Werror)
g++ -std=c++17 -Wall -Wextra -Werror \
  -Ifirmware/dreamsheep_master \
  firmware/tests/test_dreamsheep_core.cpp -o /tmp/test_dreamsheep_core && /tmp/test_dreamsheep_core
```

---

## Indeks Dokumentasi

| Dokumen | Deskripsi |
|---|---|
| [`docs/SRS.md`](docs/SRS.md) | Spesifikasi kebutuhan sistem IoT & aplikasi produksi |
| [`docs/SDD.md`](docs/SDD.md) | Rancangan arsitektur, kontrak MQTT, state machine, dan database |
| [`services/bridge-worker/README.md`](services/bridge-worker/README.md) | Konfigurasi Bridge Worker, MQTT lokal, dan Firebase RTDB Bridge |
| [`firmware/README.md`](firmware/README.md) | Panduan Arduino IDE, pin map, Serial NVS provisioning, dan OTA rollback |
| [`docs/README.md`](docs/README.md) | Indeks dokumentasi spesifikasi sistem |

---

## Tim Pengembang

**Tim DREAMSHEEP** — Program Studi **Teknologi Rekayasa Komputer**, Sekolah Vokasi **Institut Pertanian Bogor (IPB University)** (2026)  
Mitra Lapangan: **Domba Kiloan Kandangku**
