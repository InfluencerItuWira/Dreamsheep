#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include <esp_mac.h>
#include <time.h>
#include <Firebase_ESP_Client.h>
#include <addons/TokenHelper.h>

// ================= KONFIGURASI =================
#define WIFI_SSID     ""
#define WIFI_PASSWORD ""
#define API_KEY       ""
#define DATABASE_URL  ""

#define PIN_NH3    34   // ADC1 -> aman dipakai bersamaan dengan WiFi
#define PIN_KIPAS  27
#define PIN_POMPA  26

// Tipe modul relay:
//   true  -> active-LOW  (relay menyala saat pin LOW; paling umum untuk modul relay biru 5V)
//   false -> active-HIGH (relay menyala saat pin HIGH)
#define RELAY_ACTIVE_LOW true

#if RELAY_ACTIVE_LOW
  #define RELAY_ON  LOW
  #define RELAY_OFF HIGH
#else
  #define RELAY_ON  HIGH
  #define RELAY_OFF LOW
#endif

// Set true untuk tes wiring: saat boot kipas lalu pompa menyala 2 detik bergantian
const bool TES_RELAY_SAAT_BOOT = false;

// Channel ESP-NOW saat WiFi putus (node mencari channel master sendiri saat WiFi tersambung)
#define ESP_CHANNEL 1

// --- Waktu (NTP) ---
const char* NTP_SERVER        = "pool.ntp.org";
const char* NTP_SERVER_2      = "time.google.com";   // cadangan
const long  GMT_OFFSET_SEC    = 25200;               // UTC+7 (WIB)
const int   DAYLIGHT_OFFSET   = 0;

// --- Interval ---
const unsigned long NODE_TIMEOUT      = 10000;  // node kirim tiap 3 detik; toleransi beberapa paket hilang
const unsigned long SENSOR_INTERVAL   = 1000;
const unsigned long FIREBASE_INTERVAL = 5000;   // node Realtime (/Dream-Sheep, ditimpa)
const unsigned long SERIAL_INTERVAL   = 3000;
const unsigned long WIFI_RETRY_MS     = 30000;  // jeda antar percobaan konek WiFi
const unsigned long WIFI_ATTEMPT_MS   = 8000;   // lama satu percobaan konek
const unsigned long NODE_GRACE_MS     = 30000;  // toleransi node belum kirim data setelah boot

// --- History ---
const unsigned long INTERVAL_HISTORY = 600000;  // heartbeat tiap 10 menit
const unsigned long RETRY_HISTORY    = 60000;   // jeda coba ulang jika upload history gagal

// --- Kipas (berdasarkan suhu/THI) ---
const bool  FAILSAFE_NODE_PUTUS = true;   // node putus -> kipas tetap menyala
const float THI_BATAS = 80.0;             // kipas ON jika THI >= nilai ini
const float THI_MATI  = 78.0;             // kipas boleh OFF jika THI < nilai ini (hysteresis)

// Kipas yang sudah ON minimal menyala selama ini (melindungi relay dan kipas)
const unsigned long MIN_ON_MS = 15000;

// --- Amonia ---
const float NH3_WASPADA = 20.0;                // ppm pemicu siklus aromaterapi
const float NH3_BAHAYA  = 40.0;
const unsigned long NH3_WARMUP_MS = 30000;     // data NH3 diabaikan selama pemanasan sensor

// --- Siklus aromaterapi (dari SKARP) ---
// STANDBY -> PRE_BLOW (kipas) -> MISTING (pompa) -> POST_BLOW (kipas) -> RECOVERY (jeda) -> STANDBY
const unsigned long DUR_PRE_BLOW  = 10000;     // kipas dulu sebelum semprot
const unsigned long DUR_MISTING   = 2000;      // pompa menyemprot
const unsigned long DUR_POST_BLOW = 10000;     // sirkulasi setelah semprot
const unsigned long DUR_RECOVERY  = 900000;    // jeda 15 menit

// true  -> kipas juga menyala terus selama amonia > NH3_WASPADA (termasuk saat RECOVERY)
// false -> kipas hanya menyala saat siklus, THI tinggi, atau fail-safe node (seperti SKARP)
const bool KIPAS_JUGA_SAAT_AMONIA_TINGGI = false;

// ================= DATA =================
struct Pesan { float suhu; float rh; };   // harus sama persis dengan struct di node

struct Node {
  const char* nama;
  uint8_t mac[6];
  Pesan data;
  float thi;
  uint32_t paket;
  uint32_t terakhir;
  bool pernah;
};

Node nodes[2] = {
  {"Node1", {0x1C, 0xC3, 0xAB, 0xFA, 0x2B, 0x38}},
  {"Node2", {0x68, 0x09, 0x47, 0x26, 0xDE, 0xC8}}
};

uint32_t paketAsing = 0;
uint8_t  macAsing[6];

int   nh3Raw = 0;
float nh3Volt = 0, nh3PPM = 0;
bool  kipasOn = false, pompaOn = false;
unsigned long tKipasUbah = 0;
volatile bool fbSiap = false;
volatile bool nh3Siap = false;

enum AromaState { STANDBY, PRE_BLOW, MISTING, POST_BLOW, RECOVERY };
volatile AromaState aromaState = STANDBY;
unsigned long aromaStateStart = 0;
volatile bool pemicuAmonia = false;   // di-set saat siklus dimulai, dikonsumsi task Firebase (History)

// Event pompa: dicatat setiap kali pompa mulai menyala (fase MISTING)
volatile bool     pemicuPompa  = false;   // di-set saat pompa mulai ON, dikonsumsi task Firebase (History)
volatile time_t   waktuPompaOn = 0;       // epoch saat pompa mulai ON (0 jika NTP belum sinkron)
volatile uint32_t totalPompaOn = 0;       // jumlah pompa menyala sejak boot

FirebaseData fbdo;
FirebaseAuth auth;
FirebaseConfig config;

// ================= UTIL =================
float hitungTHI(float t, float rh) {
  return 0.8 * t + (rh / 100.0) * (t - 14.4) + 46.4;
}

bool nodeOnline(const Node& n) {
  return n.pernah && (millis() - n.terakhir <= NODE_TIMEOUT);
}

const char* statusAmonia() {
  if (!nh3Siap)             return "PEMANASAN";
  if (nh3PPM > NH3_BAHAYA)  return "BAHAYA";
  if (nh3PPM > NH3_WASPADA) return "WASPADA";
  return "AMAN";
}

const char* namaSiklus() {
  switch (aromaState) {
    case PRE_BLOW:  return "PRE-BLOW";
    case MISTING:   return "MENYEMPROT";
    case POST_BLOW: return "POST-BLOW";
    case RECOVERY:  return "RECOVERY";
    default:        return "STANDBY";
  }
}

String macToString(const uint8_t* m) {
  char b[18];
  snprintf(b, sizeof(b), "%02X:%02X:%02X:%02X:%02X:%02X", m[0], m[1], m[2], m[3], m[4], m[5]);
  return String(b);
}

String macMaster() {
  uint8_t m[6];
  esp_read_mac(m, ESP_MAC_WIFI_STA);
  return macToString(m);
}

// Timestamp WIB; jika NTP belum sinkron kembalikan teks penanda
String waktuSekarang() {
  struct tm ti;
  if (!getLocalTime(&ti, 0)) return "Waktu Gagal Didapat";
  char buff[30];
  strftime(buff, sizeof(buff), "%Y-%m-%d %H:%M:%S", &ti);
  return String(buff);
}

// Ubah epoch menjadi teks WIB; "Waktu Gagal Didapat" jika jam belum sinkron
String formatWaktu(time_t t) {
  if (t < 1700000000) return "Waktu Gagal Didapat";
  struct tm ti;
  localtime_r(&t, &ti);
  char buff[30];
  strftime(buff, sizeof(buff), "%Y-%m-%d %H:%M:%S", &ti);
  return String(buff);
}

// ================= ESP-NOW =================
void onRecv(const esp_now_recv_info *info, const uint8_t *buf, int len) {
  if (len != sizeof(Pesan)) return;

  Pesan p;
  memcpy(&p, buf, sizeof(p));

  if (!isfinite(p.suhu) || !isfinite(p.rh) ||
      p.suhu < -20 || p.suhu > 80 || p.rh < 0 || p.rh > 100) return;

  for (auto &n : nodes) {
    if (memcmp(info->src_addr, n.mac, 6) == 0) {
      n.data = p;
      n.thi = hitungTHI(p.suhu, p.rh);
      n.terakhir = millis();
      n.pernah = true;
      n.paket++;
      return;
    }
  }

  paketAsing++;
  memcpy(macAsing, info->src_addr, 6);
}

// ================= SENSOR NH3 (rumus sama dengan proyek PKM/SKARP) =================
float ppmDariVoltase(float voltase) {
  if (voltase <= 0.01) voltase = 0.01;
  float Rs = 47.0 * (3.3 - voltase) / voltase;
  if (Rs <= 0) Rs = 0.01;
  float R0 = 216.8;
  float rasio = Rs / R0;
  if (rasio <= 0.01) rasio = 0.01;

  float ppm = pow(rasio, -3.56) - 1.0;
  if (isnan(ppm) || isinf(ppm) || ppm < 0) ppm = 0;
  return ppm;
}

// Rata-rata 10 sampel ADC untuk meredam noise
int bacaAmoniaRaw() {
  long total = 0;
  for (int i = 0; i < 10; i++) {
    total += analogRead(PIN_NH3);
    delay(2);
  }
  return (int)(total / 10);
}

void bacaAmonia() {
  nh3Raw  = bacaAmoniaRaw();
  nh3Volt = nh3Raw * (3.3 / 4095.0);

  if (millis() < NH3_WARMUP_MS) {   // masa pemanasan: data diabaikan
    nh3Siap = false;
    nh3PPM = 0;                     // 0 -> siklus tidak mungkin terpicu
    return;
  }

  nh3Siap = true;
  nh3PPM  = ppmDariVoltase(nh3Volt);
}

// ================= KONTROL AKTUATOR (TIDAK BERGANTUNG WIFI/FIREBASE) =================
// Menyalakan relay selalu langsung; mematikan baru boleh setelah menyala >= MIN_ON_MS.
// Dipakai hanya untuk kipas. Pompa diatur langsung oleh state machine (semprotan hanya 2 detik).
void terapkanRelay(int pin, bool mau, bool &state, unsigned long &tUbah) {
  unsigned long now = millis();
  if (mau && !state) {
    state = true;
    tUbah = now;
  } else if (!mau && state && now - tUbah >= MIN_ON_MS) {
    state = false;
    tUbah = now;
  }
  digitalWrite(pin, state ? RELAY_ON : RELAY_OFF);
}

void kontrolAktuator() {
  static bool panas = false;
  unsigned long now = millis();

  // ---- THI tertinggi dari node online + deteksi node bermasalah ----
  float thiMax = -1;
  bool nodeBermasalah = false;
  for (auto &n : nodes) {
    if (nodeOnline(n)) {
      if (n.thi > thiMax) thiMax = n.thi;
    } else if (FAILSAFE_NODE_PUTUS && (n.pernah || now > NODE_GRACE_MS)) {
      nodeBermasalah = true;   // data suhu tidak ada -> kipas tetap hidup demi keamanan
    }
  }

  // Hysteresis THI
  if (thiMax >= THI_BATAS)    panas = true;
  else if (thiMax < THI_MATI) panas = false;

  // ---- State machine aromaterapi ----
  switch (aromaState) {
    case STANDBY:
      if (nh3PPM > NH3_WASPADA) {
        aromaState = PRE_BLOW;
        aromaStateStart = now;
        pemicuAmonia = true;   // minta catat event ke History
      }
      break;

    case PRE_BLOW:
      if (now - aromaStateStart >= DUR_PRE_BLOW) {
        aromaState = MISTING;
        aromaStateStart = now;
        totalPompaOn++;               // pompa mulai menyala -> catat event
        waktuPompaOn = time(nullptr);
        pemicuPompa = true;
      }
      break;

    case MISTING:
      if (now - aromaStateStart >= DUR_MISTING) {
        aromaState = POST_BLOW;
        aromaStateStart = now;
      }
      break;

    case POST_BLOW:
      if (now - aromaStateStart >= DUR_POST_BLOW) {
        aromaState = RECOVERY;
        aromaStateStart = now;
        pemicuAmonia = false;   // event siklus yang belum terkirim dianggap kedaluwarsa
      }
      break;

    case RECOVERY:
      if (now - aromaStateStart >= DUR_RECOVERY) aromaState = STANDBY;
      break;
  }

  bool kipasPaksa = (aromaState == PRE_BLOW || aromaState == MISTING || aromaState == POST_BLOW);

  // Pompa langsung mengikuti fase MISTING (tidak lewat terapkanRelay agar tetap 2 detik)
  pompaOn = (aromaState == MISTING);
  digitalWrite(PIN_POMPA, pompaOn ? RELAY_ON : RELAY_OFF);

  bool kipasMau = kipasPaksa || panas || nodeBermasalah ||
                  (KIPAS_JUGA_SAAT_AMONIA_TINGGI && nh3PPM > NH3_WASPADA);
  terapkanRelay(PIN_KIPAS, kipasMau, kipasOn, tKipasUbah);
}

// ================= WIFI (non-blocking, dikelola manual) =================
// Saat WiFi putus, radio dikunci ke ESP_CHANNEL supaya ESP-NOW tetap menerima data node.
void kelolaWiFi() {
  static unsigned long tCoba = 0;
  static bool sedangCoba = false, pertama = true;
  unsigned long now = millis();

  if (WiFi.status() == WL_CONNECTED) {
    sedangCoba = false;
    return;
  }

  if (!sedangCoba) {
    if (pertama || now - tCoba >= WIFI_RETRY_MS) {
      pertama = false;
      sedangCoba = true;
      tCoba = now;
      WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    }
  } else if (now - tCoba >= WIFI_ATTEMPT_MS) {
    sedangCoba = false;
    tCoba = now;
    WiFi.disconnect(false);
    esp_wifi_set_channel(ESP_CHANNEL, WIFI_SECOND_CHAN_NONE);
    Serial.println("[WIFI] Gagal konek, aktuator & ESP-NOW tetap berjalan.");
  }
}

// ================= FIREBASE (berjalan di task terpisah) =================
bool setupFirebase() {
  config.api_key = API_KEY;
  config.database_url = DATABASE_URL;
  config.token_status_callback = tokenStatusCallback;
  config.timeout.socketConnection = 5000;
  config.timeout.sslHandshake = 5000;
  config.timeout.serverResponse = 5000;
  fbdo.setBSSLBufferSize(4096, 1024);

  if (!Firebase.signUp(&config, &auth, "", "")) {
    Serial.printf("[FIREBASE] Auth gagal: %s\n", config.signer.signupError.message.c_str());
    return false;
  }

  Firebase.begin(&config, &auth);
  Firebase.reconnectNetwork(false);   // WiFi dikelola oleh kelolaWiFi()
  Serial.println("[FIREBASE] Anonymous auth OK");
  return true;
}

// Node Realtime: satu node ditimpa tiap FIREBASE_INTERVAL (tidak menumpuk)
void kirimFirebase() {
  FirebaseJson j;

  for (auto &n : nodes) {
    String p = String("Nodes/") + n.nama + "/";
    if (n.pernah) {
      j.set(p + "Suhu", n.data.suhu);
      j.set(p + "Kelembapan", n.data.rh);
      j.set(p + "THI", n.thi);
    }
    j.set(p + "Status", nodeOnline(n) ? "ONLINE" : "TERPUTUS");
    j.set(p + "PaketDiterima", (int)n.paket);
  }

  if (nh3Siap) {
    j.set("Master/Amonia_Raw", nh3Raw);
    j.set("Master/Amonia_PPM", nh3PPM);
    j.set("Master/Voltase_NH3", nh3Volt);
  }
  j.set("Master/Status_Amonia", statusAmonia());
  j.set("Master/Status_Kipas", kipasOn ? "MENYALA" : "MATI");
  j.set("Master/Status_Pompa", pompaOn ? "MENYALA" : "MATI");
  j.set("Master/Status_Siklus", namaSiklus());
  j.set("Master/Pompa_Total_Nyala", (int)totalPompaOn);
  if (waktuPompaOn >= 1700000000)
    j.set("Master/Pompa_Terakhir_Nyala", formatWaktu(waktuPompaOn));
  j.set("Master/LastUpdate/.sv", "timestamp");   // epoch ms dari server (untuk hitungan di dashboard)

  // Waktu terbaca (WIB), hanya dikirim jika NTP sudah sinkron
  String waktu = waktuSekarang();
  if (waktu != "Waktu Gagal Didapat") {
    j.set("Master/LastUpdate_WIB", waktu);
  }

  if (!Firebase.RTDB.updateNode(&fbdo, "/Dream-Sheep", &j))
    Serial.printf("[FIREBASE] Gagal: %s\n", fbdo.errorReason().c_str());
}

// History: dicatat dengan push() sehingga setiap catatan punya key unik dan tidak saling menimpa
bool kirimHistory(const char* tipeLog) {
  if (!nh3Siap) return false;   // jangan catat data saat sensor masih pemanasan

  bool eventPompa = (strcmp(tipeLog, "POMPA_ON") == 0);

  FirebaseJson j;
  // Event pompa memakai waktu saat pompa benar-benar mulai menyala, bukan waktu upload
  j.set("timestamp", (eventPompa && waktuPompaOn >= 1700000000) ? formatWaktu(waktuPompaOn) : waktuSekarang());
  j.set("timestamp_server/.sv", "timestamp");   // cadangan jika NTP belum sinkron
  j.set("tipe_log", tipeLog);

  float thiMax = -1;
  for (auto &n : nodes) {
    String p = String("nodes/") + n.nama + "/";
    j.set(p + "status", nodeOnline(n) ? "ONLINE" : "TERPUTUS");
    if (n.pernah) {
      j.set(p + "suhu", n.data.suhu);
      j.set(p + "kelembapan", n.data.rh);
      j.set(p + "thi", n.thi);
    }
    if (nodeOnline(n) && n.thi > thiMax) thiMax = n.thi;
  }
  if (thiMax >= 0) j.set("thi_max", thiMax);

  j.set("amonia_raw", nh3Raw);
  j.set("amonia_ppm", nh3PPM);
  j.set("voltase_nh3", nh3Volt);
  j.set("status_amonia", statusAmonia());
  j.set("kipas", kipasOn ? "MENYALA" : "MATI");
  j.set("pompa", (eventPompa || pompaOn) ? "MENYALA" : "MATI");
  j.set("siklus", eventPompa ? "MENYEMPROT" : namaSiklus());
  j.set("pompa_total_nyala", (int)totalPompaOn);
  if (eventPompa) j.set("durasi_semprot_ms", (int)DUR_MISTING);

  if (Firebase.RTDB.pushJSON(&fbdo, "/Dream-Sheep/History", &j)) {
    Serial.printf("[FIREBASE] History tersimpan. Tipe: %s\n", tipeLog);
    return true;
  }
  Serial.printf("[FIREBASE] History gagal: %s\n", fbdo.errorReason().c_str());
  return false;
}

void taskFirebase(void *) {
  bool terinisialisasi = false, ntpMulai = false, historyPernah = false;
  unsigned long tInit = 0, tKirim = 0, tHistoryOK = 0, tHistoryCoba = 0;

  for (;;) {
    unsigned long now = millis();

    if (WiFi.status() != WL_CONNECTED) {
      fbSiap = false;
    } else {
      // NTP dimulai sekali saat WiFi pertama tersambung; SNTP berjalan sendiri sesudahnya
      if (!ntpMulai) {
        configTime(GMT_OFFSET_SEC, DAYLIGHT_OFFSET, NTP_SERVER, NTP_SERVER_2);
        ntpMulai = true;
      }

      if (!terinisialisasi && (tInit == 0 || now - tInit >= 30000)) {
        tInit = now;
        terinisialisasi = setupFirebase();
      }

      if (terinisialisasi) {
        fbSiap = Firebase.ready();

        if (fbSiap && now - tKirim >= FIREBASE_INTERVAL) {
          tKirim = now;
          kirimFirebase();
        }

        if (fbSiap && nh3Siap) {   // History hanya dicatat jika sensor NH3 sudah siap
          bool picu = false;
          const char* tipe = "";

          if (pemicuAmonia) {
            picu = true;
            tipe = "TRIGGER_AMONIA_TINGGI";
          } else if (pemicuPompa) {
            picu = true;
            tipe = "POMPA_ON";
          } else if (!historyPernah || now - tHistoryOK >= INTERVAL_HISTORY) {
            picu = true;
            tipe = (aromaState != STANDBY) ? "HEARTBEAT_SIKLUS_AKTIF" : "HEARTBEAT_AMAN";
          }

          bool bolehCoba = (tHistoryCoba == 0) || (now - tHistoryCoba >= RETRY_HISTORY);

          if (picu && bolehCoba) {
            tHistoryCoba = now;
            if (kirimHistory(tipe)) {
              historyPernah = true;
              tHistoryOK = now;
              tHistoryCoba = 0;
              if (strcmp(tipe, "TRIGGER_AMONIA_TINGGI") == 0) pemicuAmonia = false;
              else if (strcmp(tipe, "POMPA_ON") == 0) pemicuPompa = false;
            }
          }
        }
      }
    }

    vTaskDelay(pdMS_TO_TICKS(200));
  }
}

// ================= STATUS SERIAL =================
void cetakStatus() {
  bool wifiOk = WiFi.status() == WL_CONNECTED;

  Serial.println(F("\n=========== STATUS MASTER ==========="));
  Serial.printf("MAC Master : %s\n", macMaster().c_str());
  Serial.printf("WiFi       : %s | Channel %d\n", wifiOk ? "OK" : "OFFLINE (sistem tetap jalan)", WiFi.channel());
  Serial.printf("Firebase   : %s\n", fbSiap ? "READY" : "BELUM READY");
  Serial.printf("Waktu      : %s\n", waktuSekarang().c_str());

  for (auto &n : nodes) {
    Serial.printf("%s      : %s | paket %lu", n.nama,
                  nodeOnline(n) ? "ONLINE " : "TERPUTUS", (unsigned long)n.paket);
    if (n.pernah)
      Serial.printf(" | %.1fC %.1f%% THI %.1f", n.data.suhu, n.data.rh, n.thi);
    Serial.println();
  }

  if (nh3Siap)
    Serial.printf("NH3        : raw %d | %.3f V | %.2f ppm | %s\n",
                  nh3Raw, nh3Volt, nh3PPM, statusAmonia());
  else
    Serial.printf("NH3        : PEMANASAN, sisa %lu detik (raw %d)\n",
                  (NH3_WARMUP_MS > millis() ? (NH3_WARMUP_MS - millis()) / 1000 : 0), nh3Raw);

  Serial.printf("Aktuator   : kipas %s | pompa %s\n",
                kipasOn ? "ON" : "OFF", pompaOn ? "ON" : "OFF");
  Serial.printf("Siklus     : %s\n", namaSiklus());

  if (paketAsing)
    Serial.printf("Paket asing: %lu (terakhir dari %s)\n",
                  (unsigned long)paketAsing, macToString(macAsing).c_str());
}

// ================= SETUP =================
void setup() {
  Serial.begin(115200);
  delay(500);

  pinMode(PIN_KIPAS, OUTPUT);
  pinMode(PIN_POMPA, OUTPUT);
  digitalWrite(PIN_KIPAS, RELAY_OFF);
  digitalWrite(PIN_POMPA, RELAY_OFF);

  if (TES_RELAY_SAAT_BOOT) {
    Serial.println("[TES] Relay kipas ON 2 detik");
    digitalWrite(PIN_KIPAS, RELAY_ON);  delay(2000);
    digitalWrite(PIN_KIPAS, RELAY_OFF); delay(500);
    Serial.println("[TES] Relay pompa ON 2 detik");
    digitalWrite(PIN_POMPA, RELAY_ON);  delay(2000);
    digitalWrite(PIN_POMPA, RELAY_OFF);
  }

  analogSetPinAttenuation(PIN_NH3, ADC_11db);

  WiFi.mode(WIFI_STA);
  WiFi.persistent(false);
  WiFi.setAutoReconnect(false);   // dikelola manual di kelolaWiFi()
  esp_wifi_set_channel(ESP_CHANNEL, WIFI_SECOND_CHAN_NONE);
  Serial.printf("\n[MASTER] MAC: %s\n", macMaster().c_str());

  // ESP-NOW & aktuator langsung aktif, tanpa menunggu WiFi
  if (esp_now_init() == ESP_OK) {
    esp_now_register_recv_cb(onRecv);
    Serial.println("[ESP-NOW] OK");
  } else {
    Serial.println("[ESP-NOW] Gagal init");
  }

  // Firebase jalan di core 0, loop() (sensor + aktuator) di core 1
  xTaskCreatePinnedToCore(taskFirebase, "firebase", 16384, NULL, 1, NULL, 0);
}

// ================= LOOP =================
void loop() {
  static unsigned long tSensor = 0, tSerial = 0;
  unsigned long now = millis();

  kelolaWiFi();

  if (now - tSensor >= SENSOR_INTERVAL) {
    tSensor = now;
    bacaAmonia();
  }

  kontrolAktuator();   // tiap putaran loop agar durasi semprot 2 detik akurat

  if (now - tSerial >= SERIAL_INTERVAL) {
    tSerial = now;
    cetakStatus();
  }

  delay(10);
}
