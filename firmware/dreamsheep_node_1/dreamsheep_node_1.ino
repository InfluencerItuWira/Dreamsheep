/*
 * DreamSheep ESP32 Node 1 Firmware (Arduino IDE)
 *
 * Pengaturan Arduino IDE:
 * - Board: ESP32 Dev Module (package: esp32 by Espressif Systems)
 * - Library (Library Manager): Adafruit SHT31 Library (by Adafruit)
 * - Pin GY-SHT31 (I2C): SDA=GPIO 18, SCL=GPIO 19, Alamat=0x44 / 0x45
 *
 * Provisioning NVS lewat Serial Monitor (115200 baud):
 *   SET master_mac=AA:BB:CC:DD:EE:FF
 *   SET channel=1
 *   STATUS
 */

#include "dreamsheep_protocol.h"

#include <Adafruit_SHT31.h>
#include <Arduino.h>
#include <Preferences.h>
#include <WiFi.h>
#include <Wire.h>
#include <cstdio>
#include <cstring>
#include <esp_idf_version.h>
#include <esp_now.h>
#include <esp_task_wdt.h>
#include <esp_wifi.h>

using namespace dreamsheep;

namespace {

constexpr uint8_t kNodeId = 1;
constexpr int kI2cSdaPin = 18;
constexpr int kI2cSclPin = 19;
constexpr uint8_t kSht31Addresses[] = {0x44, 0x45};
constexpr uint32_t kSampleIntervalMs = 3'000;
constexpr uint8_t kDefaultChannel = 1;
constexpr uint32_t kWatchdogTimeoutSec = 20;

// Optional local-only compile-time fallback (empty in git; prefer Serial NVS `SET master_mac=...`).
constexpr char kDefaultMasterMac[] = "";

Adafruit_SHT31 g_sht31;
bool g_sht31_ok = false;
uint8_t g_sht31_addr = 0;
uint8_t g_master_mac[6] = {0};
bool g_has_master_mac = false;
uint8_t g_channel = kDefaultChannel;
uint32_t g_sequence = 0;
uint64_t g_last_send_ms = 0;
volatile uint32_t g_tx_ok = 0;
volatile uint32_t g_tx_fail = 0;

bool parse_mac(const String& text, uint8_t out[6]) {
  int vals[6] = {0};
  if (std::sscanf(text.c_str(), "%x:%x:%x:%x:%x:%x", &vals[0], &vals[1], &vals[2], &vals[3], &vals[4], &vals[5]) != 6) {
    return false;
  }
  for (int i = 0; i < 6; ++i) out[i] = static_cast<uint8_t>(vals[i] & 0xFF);
  return true;
}

/** Scans I2C addresses 0x44 and 0x45 to initialize or recover the GY-SHT31 sensor. */
bool init_sht31() {
  for (uint8_t addr : kSht31Addresses) {
    if (g_sht31.begin(addr)) {
      g_sht31_addr = addr;
      return true;
    }
  }
  return false;
}

/** Locks the ESP32 radio to `ch` so ESP-NOW stays aligned with the Master/router channel. */
void lock_espnow_channel(uint8_t ch) {
  WiFi.disconnect();
  esp_wifi_set_promiscuous(true);
  esp_wifi_set_channel(ch, WIFI_SECOND_CHAN_NONE);
  esp_wifi_set_promiscuous(false);
}

/** Loads Master MAC & ESP-NOW channel from NVS `ds_node`, falling back to `kDefaultMasterMac`. */
void load_node_provisioning() {
  String mac_str;
  Preferences prefs;
  if (prefs.begin("ds_node", true)) {
    mac_str = prefs.getString("master_mac", "");
    g_channel = static_cast<uint8_t>(prefs.getUChar("channel", kDefaultChannel));
    prefs.end();
  }
  if (mac_str.isEmpty()) mac_str = kDefaultMasterMac;
  g_has_master_mac = parse_mac(mac_str, g_master_mac);
}

/** Registers the Master MAC peer on `WIFI_IF_STA` for ESP32 Core 2.x/3.x/4.x ESP-NOW TX. */
void register_master_peer() {
  if (!g_has_master_mac) return;
  esp_now_peer_info_t peer{};
  std::memcpy(peer.peer_addr, g_master_mac, 6);
  peer.channel = g_channel;
  peer.ifidx = WIFI_IF_STA;
  peer.encrypt = false;
  esp_now_del_peer(g_master_mac);
  esp_now_add_peer(&peer);
}

/** Tracks ESP-NOW delivery counts; signature adapts to ESP-IDF >= 5.5 (`wifi_tx_info_t*`). */
#if defined(ESP_IDF_VERSION) && ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 5, 0)
void on_espnow_sent(const wifi_tx_info_t* /*info*/, esp_now_send_status_t status) {
#else
void on_espnow_sent(const uint8_t* /*mac_addr*/, esp_now_send_status_t status) {
#endif
  if (status == ESP_NOW_SEND_SUCCESS) {
    ++g_tx_ok;
  } else {
    ++g_tx_fail;
  }
}

void handle_serial_provisioning() {
  if (!Serial.available()) return;
  String line = Serial.readStringUntil('\n');
  line.trim();
  if (line == "STATUS") {
    Serial.printf("NODE %u: mac=%s master_set=%s channel=%u sht31_ok=%s addr=0x%02X tx_ok=%lu tx_fail=%lu\n",
                  kNodeId,
                  WiFi.macAddress().c_str(),
                  g_has_master_mac ? "true" : "false",
                  g_channel,
                  g_sht31_ok ? "true" : "false",
                  g_sht31_addr,
                  static_cast<unsigned long>(g_tx_ok),
                  static_cast<unsigned long>(g_tx_fail));
    return;
  }
  if (!line.startsWith("SET ")) return;
  const String rest = line.substring(4);
  const int eq = rest.indexOf('=');
  if (eq <= 0) return;
  const String key = rest.substring(0, eq);
  const String val = rest.substring(eq + 1);
  Preferences prefs;
  if (!prefs.begin("ds_node", false)) return;
  if (key == "master_mac") {
    uint8_t tmp[6]{};
    if (!parse_mac(val, tmp)) {
      prefs.end();
      Serial.println("ERR: invalid MAC format AA:BB:CC:DD:EE:FF");
      return;
    }
    prefs.putString("master_mac", val);
    prefs.end();
    load_node_provisioning();
    register_master_peer();
    Serial.println("OK: updated master_mac");
    return;
  }
  if (key == "channel") {
    const int ch = val.toInt();
    if (ch < 1 || ch > 13) {
      prefs.end();
      Serial.println("ERR: channel must be 1..13");
      return;
    }
    prefs.putUChar("channel", static_cast<uint8_t>(ch));
    prefs.end();
    g_channel = static_cast<uint8_t>(ch);
    lock_espnow_channel(g_channel);
    register_master_peer();
    Serial.printf("OK: updated channel=%u\n", g_channel);
    return;
  }
  prefs.end();
}

void init_watchdog(uint32_t timeout_sec) {
#if defined(ESP_IDF_VERSION) && ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 0, 0)
  esp_task_wdt_config_t twdt_cfg = {
      .timeout_ms = timeout_sec * 1000U,
      .idle_core_mask = 0,
      .trigger_panic = true,
  };
  esp_task_wdt_reconfigure(&twdt_cfg);
#else
  esp_task_wdt_init(timeout_sec, true);
#endif
  esp_task_wdt_add(nullptr);
}

} // namespace

void setup() {
  Serial.begin(115200);
  Wire.begin(kI2cSdaPin, kI2cSclPin);
  Wire.setClock(100000);
  g_sht31_ok = init_sht31();

  init_watchdog(kWatchdogTimeoutSec);

  WiFi.mode(WIFI_STA);
  load_node_provisioning();
  lock_espnow_channel(g_channel);
  if (esp_now_init() == ESP_OK) {
    esp_now_register_send_cb(on_espnow_sent);
    register_master_peer();
  }
}

void loop() {
  esp_task_wdt_reset();
  handle_serial_provisioning();

  const uint64_t now_ms = millis();
  if (now_ms - g_last_send_ms < kSampleIntervalMs) {
    delay(20);
    return;
  }
  g_last_send_ms = now_ms;

  if (!g_sht31_ok) {
    g_sht31_ok = init_sht31();
    if (!g_sht31_ok) return;
  }

  const float temp_c = g_sht31.readTemperature();
  const float rh_pct = g_sht31.readHumidity();
  if (!is_valid_temperature(temp_c) || !is_valid_humidity(rh_pct)) {
    g_sht31_ok = false;
    return;
  }

  EspNowNodePacket pkt{};
  pkt.node_id = kNodeId;
  pkt.sequence = ++g_sequence;
  pkt.temperature_c = temp_c;
  pkt.humidity_percent = rh_pct;
  seal_packet(pkt);

  if (g_has_master_mac) {
    esp_now_send(g_master_mac, reinterpret_cast<const uint8_t*>(&pkt), sizeof(pkt));
  }
}
