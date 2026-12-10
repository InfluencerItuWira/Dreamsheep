# DreamSheep ESP32 Firmware (Arduino IDE)

Firmware produksi untuk sistem pemantauan dan otomasi lokal kandang **DreamSheep**:
- **`dreamsheep_master/` (ESP32 Main):** penerima ESP-NOW dari Node 1 & Node 2, pembacaan sensor NH₃, otomasi lokal kipas & pompa (hysteresis THI, *co-activation* kipas+pompa saat NH₃ tinggi, dan cooldown pompa; **tanpa kontrol manual kipas**), penyimpanan threshold NVS, koneksi MQTT TLS `8883`, dan OTA dual-partition dengan verifikasi SHA-256 + rollback otomatis.
- **`dreamsheep_node_1/` & `dreamsheep_node_2/` (ESP32 Sensor Nodes):** pembacaan sensor GY-SHT31 via I2C dan pengiriman paket tervalidasi CRC-16 via ESP-NOW ke Master.
- **`tests/`:** unit test C++17 native untuk memverifikasi seluruh logika inti sebelum flash ke board.

> **Keamanan:** Tidak ada credential Wi-Fi, username/password MQTT, atau token yang di-hardcode di repository. Seluruh secret disimpan ke NVS ESP32 melalui Serial Monitor (`115200` baud).

---

## 1. Struktur Direktori Firmware

```text
firmware/
├── README.md
├── dreamsheep_master/
│   ├── dreamsheep_master.ino
│   ├── ca_cert.h
│   ├── config.h
│   ├── dreamsheep_core.h
│   ├── dreamsheep_protocol.h
│   └── provisioning.h
├── dreamsheep_node_1/
│   ├── dreamsheep_node_1.ino
│   └── dreamsheep_protocol.h
├── dreamsheep_node_2/
│   ├── dreamsheep_node_2.ino
│   └── dreamsheep_protocol.h
└── tests/
    └── test_dreamsheep_core.cpp
```

---

## 2. Cara Kompilasi & Upload di Arduino IDE

### Persiapan Sekali Saja
1. Pasang **Board Manager**: buka *Tools → Board → Boards Manager*, cari **`esp32`** (*by Espressif Systems*), lalu install (kompatibel untuk Core v2.x maupun v3.x).
2. Pasang **Library Manager** (*Sketch → Include Library → Manage Libraries*):
   - **`PubSubClient`** *(by Nick O'Leary)* — untuk Main
   - **`ArduinoJson`** *(by Benoit Blanchon, v7.x)* — untuk Main
   - **`Adafruit SHT31 Library`** *(by Adafruit, beserta dependensi `Adafruit BusIO`)* — untuk Node 1 & Node 2

### A. Flash ESP32 Main
1. Buka `firmware/dreamsheep_master/dreamsheep_master.ino` di Arduino IDE.
2. Atur **Tools**:
   - **Board:** `ESP32 Dev Module`
   - **Partition Scheme:** **`Minimal SPIFFS (1.9MB APP with OTA/190KB SPIFFS)`** *(wajib untuk dual-partition OTA)*
   - **Port:** port USB ESP32 Main
3. Klik **Verify** lalu **Upload**.

### B. Flash ESP32 Node 1 & Node 2
1. Buka `firmware/dreamsheep_node_1/dreamsheep_node_1.ino`, pilih Board `ESP32 Dev Module`, lalu **Upload** ke Node 1.
2. Buka `firmware/dreamsheep_node_2/dreamsheep_node_2.ino`, pilih Board `ESP32 Dev Module`, lalu **Upload** ke Node 2.

---

## 3. Pin Map

### ESP32 Main
| Komponen | GPIO | Keterangan |
|---|---|---|
| Relay Kipas (`fan`) | `GPIO 27` | Output kontrol kipas otomatis berbasis THI & NH₃ tinggi (**active-LOW**: `ON=LOW`, `OFF=HIGH`) |
| Relay Pompa (`pump`) | `GPIO 26` | Output pompa bioaktivator (**active-LOW**: aktif saat NH₃ tinggi & cooldown selesai, sekaligus menyalakan kipas) |
| Sensor NH₃ (`SEN0567`) | `GPIO 34` | Input analog ADC1 12-bit (`ADC_11db`), rata-rata 10 sampel, warmup 30 detik, kurva `Rs/R0` (`0–300` ppm indikatif) |

### ESP32 Node 1 & Node 2
| Komponen | GPIO | Keterangan |
|---|---|---|
| GY-SHT31 `SDA` | `GPIO 18` | I2C Data (`0x44` / `0x45`, auto-scan & auto-reinit) |
| GY-SHT31 `SCL` | `GPIO 19` | I2C Clock (`100 kHz`) |

---

## 4. Provisioning NVS via Serial Monitor (`115200` baud, Line Ending: `Newline`)

> **Alternatif compile-time lokal:** lihat template lokal (di-ignore git) di `firmware/PROVISIONING_CREDENTIALS.local.md` untuk mengisi fallback `kDefault*` di `provisioning.h` sementara tanpa men-commit credential.

### ESP-NOW & Stabilitas Channel Wi-Fi
- Master mengelola koneksi Wi-Fi secara non-blocking (`kWifiRetryMs = 30s`, `kWifiAttemptMs = 8s`) dengan `WiFi.setAutoReconnect(false)` dan mengunci radio kembali ke `kEspNowChannel` (`1`) saat Wi-Fi terputus agar paket ESP-NOW dari Node tetap diterima.
- Node mengunci channel ESP-NOW secara eksplisit (`WIFI_IF_STA`) dan mengirim data setiap `3` detik.

### Pada ESP32 Main
Kirim satu per satu (perintah `STATUS` tidak pernah mencetak nilai password):
```text
SET device_id=master-01
SET wifi_ssid=<NAMA_WIFI>
SET wifi_pass=<PASSWORD_WIFI>
SET mqtt_user=<MQTT_USERNAME>
SET mqtt_pass=<MQTT_PASSWORD>
STATUS
```

### Pada ESP32 Node 1 & Node 2
Catat MAC address Wi-Fi STA ESP32 Main, lalu kirim ke masing-masing Node:
```text
SET master_mac=AA:BB:CC:DD:EE:FF
SET channel=1
STATUS
```

---

## 5. Kontrak MQTT & OTA Rollback

- **Broker:** `mqtt.dreamsheep.web.id:8883` (TLSv1.3, root CA publik `ISRG Root X1` pada `ca_cert.h`).
- **Uplink:**
  - `dreamsheep/{device_id}/telemetry`
  - `dreamsheep/{device_id}/status` (LWT `OFFLINE` / retained `ONLINE`)
  - `dreamsheep/{device_id}/ack` (ACK `CONFIG` / `OTA`)
- **Downlink aktif:**
  - `dreamsheep/{device_id}/cmd/config`
  - `dreamsheep/{device_id}/cmd/ota`
  - *(Topik `cmd/fan` tidak disubscribe dan ditolak oleh `CommandRouter`.)*
- **Prosedur OTA & Rollback:**
  1. Master menggunakan partisi dual-OTA (`Minimal SPIFFS`).
  2. Saat menerima `cmd/ota` (`release_id`, `version`, `signed_url` HTTPS, `sha256` 64-hex), Master mengunduh via TLS ke partisi OTA pasif sambil menghitung SHA-256 secara streaming.
  3. Jika ukuran/SHA-256 gagal, partisi aktif tidak berubah dan Master mengirim ACK `FAILED`.
  4. Jika hash cocok, Master mengirim ACK `APPLIED` lalu reboot ke partisi baru.
  5. Saat boot baru berhasil mencapai `setup()`, `esp_ota_mark_app_valid_cancel_rollback()` menandai firmware valid. Jika boot baru crash/watchdog reset sebelum konfirmasi tersebut, bootloader ESP32 otomatis melakukan **rollback ke partisi firmware sebelumnya** tanpa menghilangkan threshold NVS.

---

## 6. Pengujian Unit C++17 Lokal (Native)

```bash
g++ -std=c++17 -Wall -Wextra -Werror \
  -Ifirmware/dreamsheep_master \
  firmware/tests/test_dreamsheep_core.cpp -o /tmp/test_dreamsheep_core && /tmp/test_dreamsheep_core
```
