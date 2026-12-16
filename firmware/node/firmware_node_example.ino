#include <esp_now.h>
#include <esp_wifi.h>
#include <WiFi.h>
#include <Wire.h>
#include <Adafruit_SHT31.h>

// ================= KONFIGURASI =================
#define SDA_PIN 18
#define SCL_PIN 19

// HARUS sama dengan ESP_CHANNEL di master (dan channel router)
#define ESP_CHANNEL 1

const uint8_t masterAddress[] = {0xF4, 0x2D, 0xC9, 0x6B, 0xA6, 0xFC};
const uint8_t alamatSHT31[]   = {0x44, 0x45};

const unsigned long SEND_INTERVAL = 3000;

// HARUS sama persis dengan struct di master
struct Pesan { float suhu; float rh; };

Adafruit_SHT31 sht31;
bool sht31OK = false;
uint8_t sht31Addr = 0;

volatile uint32_t paketOK = 0, paketGagal = 0;
uint32_t errSensor = 0;

// ================= SENSOR =================
bool initSHT31() {
  for (uint8_t addr : alamatSHT31) {
    if (sht31.begin(addr)) {
      sht31Addr = addr;
      Serial.printf("[SHT31] OK pada 0x%02X\n", addr);
      return true;
    }
  }
  Serial.println("[SHT31] Tidak ditemukan. Cek VCC 3.3V, GND, SDA=GPIO18, SCL=GPIO19.");
  return false;
}

// ================= CALLBACK KIRIM (core 3.x) =================
void onSent(const wifi_tx_info_t *info, esp_now_send_status_t status) {
  if (status == ESP_NOW_SEND_SUCCESS) {
    paketOK++;
    Serial.println("[ESP-NOW] Terkirim ke master");
  } else {
    paketGagal++;
    Serial.println("[ESP-NOW] GAGAL (cek channel & MAC master)");
  }
}

// ================= SETUP =================
void setup() {
  Serial.begin(115200);
  delay(500);

  // WiFi tidak dipakai untuk koneksi, tapi channel radio harus dikunci
  // ke channel yang sama dengan master.
  WiFi.mode(WIFI_STA);
  WiFi.disconnect();
  esp_wifi_set_promiscuous(true);
  esp_wifi_set_channel(ESP_CHANNEL, WIFI_SECOND_CHAN_NONE);
  esp_wifi_set_promiscuous(false);

  uint8_t ch;
  wifi_second_chan_t sc;
  esp_wifi_get_channel(&ch, &sc);
  Serial.printf("\n[NODE] MAC     : %s\n", WiFi.macAddress().c_str());
  Serial.printf("[NODE] Channel : %d (target %d)\n", ch, ESP_CHANNEL);

  Wire.begin(SDA_PIN, SCL_PIN);
  Wire.setClock(100000);
  sht31OK = initSHT31();

  if (esp_now_init() != ESP_OK) {
    Serial.println("[ESP-NOW] Gagal init, restart...");
    delay(1000);
    ESP.restart();
  }
  esp_now_register_send_cb(onSent);

  esp_now_peer_info_t peer = {};
  memcpy(peer.peer_addr, masterAddress, 6);
  peer.channel = ESP_CHANNEL;
  peer.ifidx = WIFI_IF_STA;
  peer.encrypt = false;

  if (esp_now_add_peer(&peer) != ESP_OK)
    Serial.println("[ESP-NOW] Gagal menambah peer master!");
  else
    Serial.println("[ESP-NOW] Peer master OK");
}

// ================= LOOP =================
void loop() {
  static unsigned long tKirim = 0;
  if (millis() - tKirim < SEND_INTERVAL) return;
  tKirim = millis();

  if (!sht31OK) {
    sht31OK = initSHT31();
    if (!sht31OK) {
      errSensor++;
      return;
    }
  }

  float suhu = sht31.readTemperature();
  float rh   = sht31.readHumidity();

  if (!isfinite(suhu) || !isfinite(rh)) {
    errSensor++;
    sht31OK = false;   // coba init ulang di siklus berikutnya
    Serial.println("[SHT31] Pembacaan tidak valid");
    return;
  }

  if (suhu < -20 || suhu > 80 || rh < 0 || rh > 100) {
    errSensor++;
    Serial.printf("[SHT31] Di luar rentang: %.2f C, %.2f %%\n", suhu, rh);
    return;
  }

  Pesan p = {suhu, rh};
  esp_err_t r = esp_now_send(masterAddress, (const uint8_t *)&p, sizeof(p));

  Serial.printf("[KIRIM] %.2f C | %.2f %% | %s | OK:%lu Gagal:%lu ErrSensor:%lu\n",
                suhu, rh,
                r == ESP_OK ? "antre" : esp_err_to_name(r),
                (unsigned long)paketOK, (unsigned long)paketGagal,
                (unsigned long)errSensor);
}