/*
 * DreamSheep ESP32 Node 1 Firmware (Arduino IDE)
 *
 * Pengaturan Arduino IDE:
 * - Board: ESP32 Dev Module (package: esp32 by Espressif Systems)
 * - Library (Library Manager): Adafruit SHT31 Library (by Adafruit)
 * - Pin GY-SHT31 (I2C): SDA=GPIO 21, SCL=GPIO 22, Alamat=0x44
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
#include <esp_idf_version.h>
#include <esp_now.h>
#include <esp_task_wdt.h>
#include <esp_wifi.h>

using namespace dreamsheep;

namespace {

constexpr uint8_t kNodeId = 1;
constexpr int kI2cSdaPin = 21;
constexpr int kI2cSclPin = 22;
constexpr uint8_t kSht31Address = 0x44;
constexpr uint32_t kSampleIntervalMs = 5'000;
constexpr uint8_t kDefaultChannel = 1;
constexpr uint32_t kWatchdogTimeoutSec = 20;

Adafruit_SHT31 g_sht31;
uint8_t g_master_mac[6] = {0};
bool g_has_master_mac = false;
uint8_t g_channel = kDefaultChannel;
uint32_t g_sequence = 0;
uint64_t g_last_send_ms = 0;

bool parse_mac(const String& text, uint8_t out[6]) {
  int vals[6] = {0};
  if (std::sscanf(text.c_str(), "%x:%x:%x:%x:%x:%x", &vals[0], &vals[1], &vals[2], &vals[3], &vals[4], &vals[5]) != 6) {
    return false;
  }
  for (int i = 0; i < 6; ++i) out[i] = static_cast<uint8_t>(vals[i] & 0xFF);
  return true;
}

void load_node_provisioning() {
  Preferences prefs;
  if (!prefs.begin("ds_node", true)) return;
  const String mac_str = prefs.getString("master_mac", "");
  g_channel = static_cast<uint8_t>(prefs.getUChar("channel", kDefaultChannel));
  prefs.end();
  g_has_master_mac = parse_mac(mac_str, g_master_mac);
}

void register_master_peer() {
  if (!g_has_master_mac) return;
  esp_now_peer_info_t peer{};
  std::memcpy(peer.peer_addr, g_master_mac, 6);
  peer.channel = g_channel;
  peer.encrypt = false;
  esp_now_del_peer(g_master_mac);
  esp_now_add_peer(&peer);
}

void handle_serial_provisioning() {
  if (!Serial.available()) return;
  String line = Serial.readStringUntil('\n');
  line.trim();
  if (line == "STATUS") {
    Serial.printf("NODE %u: mac=%s master_set=%s channel=%u\n",
                  kNodeId,
                  WiFi.macAddress().c_str(),
                  g_has_master_mac ? "true" : "false",
                  g_channel);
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
    esp_wifi_set_channel(g_channel, WIFI_SECOND_CHAN_NONE);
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
  g_sht31.begin(kSht31Address);

  init_watchdog(kWatchdogTimeoutSec);

  WiFi.mode(WIFI_STA);
  load_node_provisioning();
  esp_wifi_set_channel(g_channel, WIFI_SECOND_CHAN_NONE);
  if (esp_now_init() == ESP_OK) {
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

  const float temp_c = g_sht31.readTemperature();
  const float rh_pct = g_sht31.readHumidity();
  if (!is_valid_temperature(temp_c) || !is_valid_humidity(rh_pct)) {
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
