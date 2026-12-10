/*
 * DreamSheep ESP32 Main Firmware (Arduino IDE)
 *
 * Kompatibel dengan ESP32 Arduino Core 2.x, 3.x, dan 4.x (pure C++17 Sha256 & POSIX strftime).
 * Hardware Master (sesuai kalibrasi lapangan):
 * - Relay Kipas: GPIO 27 (active-LOW), Relay Pompa: GPIO 26 (active-LOW)
 * - Sensor NH3 (SEN0567): GPIO 34 (ADC_11db, 10x avg, 30s warmup, kurva Rs/R0)
 *
 * Pengaturan Arduino IDE:
 * - Board: ESP32 Dev Module (package: esp32 by Espressif Systems)
 * - Partition Scheme: Minimal SPIFFS (1.9MB APP with OTA/190KB SPIFFS)
 * - Libraries (Library Manager):
 *   1. PubSubClient (by Nick O'Leary)
 *   2. ArduinoJson (by Benoit Blanchon, v7.x)
 *
 * Provisioning NVS lewat Serial Monitor (115200 baud, tanpa hardcode secret):
 *   SET device_id=master-01
 *   SET wifi_ssid=<NAMA_WIFI>
 *   SET wifi_pass=<PASSWORD_WIFI>
 *   SET mqtt_user=<MQTT_USERNAME>
 *   SET mqtt_pass=<MQTT_PASSWORD>
 *   STATUS
 */

#include "config.h"
#include "ca_cert.h"
#include "dreamsheep_core.h"
#include "provisioning.h"

#include <Arduino.h>
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <PubSubClient.h>
#include <Update.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <esp_idf_version.h>
#include <esp_now.h>
#include <esp_ota_ops.h>
#include <esp_system.h>
#include <esp_task_wdt.h>
#include <esp_wifi.h>
#include <time.h>

using namespace dreamsheep;

namespace {

nvs::NvsThresholdStorage g_threshold_store;
nvs::ProvisionedSecrets g_secrets;
NodeTracker g_nodes;
AutomationController g_controller;
CommandRouter* g_router = nullptr;
MqttReconnectBackoff g_mqtt_backoff;

WiFiClientSecure g_tls_client;
PubSubClient g_mqtt(g_tls_client);

portMUX_TYPE g_espnow_mux = portMUX_INITIALIZER_UNLOCKED;
volatile bool g_has_pending_pkt[2] = {false, false};
EspNowNodePacket g_pending_pkt[2]{};

bool g_updating_ota = false;
uint64_t g_last_control_ms = 0;
uint64_t g_last_telemetry_ms = 0;
uint64_t g_last_status_ms = 0;
uint64_t g_next_mqtt_attempt_ms = 0;

/** Generates an RFC-4122 UUIDv4 string required by Supabase `public.telemetry.message_id uuid`. */
String make_message_id(const char* /*prefix*/) {
  uint8_t b[16];
  for (int i = 0; i < 4; ++i) {
    const uint32_t r = esp_random();
    b[i * 4 + 0] = static_cast<uint8_t>((r >> 24) & 0xFF);
    b[i * 4 + 1] = static_cast<uint8_t>((r >> 16) & 0xFF);
    b[i * 4 + 2] = static_cast<uint8_t>((r >> 8) & 0xFF);
    b[i * 4 + 3] = static_cast<uint8_t>(r & 0xFF);
  }
  b[6] = static_cast<uint8_t>((b[6] & 0x0F) | 0x40);
  b[8] = static_cast<uint8_t>((b[8] & 0x3F) | 0x80);
  char buf[37];
  std::snprintf(
      buf, sizeof(buf),
      "%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x",
      b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7],
      b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15]);
  return String(buf);
}

String utc_iso_now() {
  time_t now = time(nullptr);
  if (now < 1700000000) {
    char fallback[40];
    std::snprintf(fallback, sizeof(fallback), "1970-01-01T00:00:%02luZ", static_cast<unsigned long>((millis() / 1000) % 60));
    return String(fallback);
  }
  struct tm tm_utc{};
  gmtime_r(&now, &tm_utc);
  char buf[32];
  strftime(buf, sizeof(buf), "%Y-%m-%dT%H:%M:%SZ", &tm_utc);
  return String(buf);
}

/** Applies logical fan and pump relay levels using active-LOW hardware polarity (SRS §6). */
void write_relays(const ActuatorSnapshot& snap) {
  const int on_level = cfg::kRelayActiveHigh ? HIGH : LOW;
  const int off_level = cfg::kRelayActiveHigh ? LOW : HIGH;
  digitalWrite(cfg::kPinFanRelay, snap.fan_state ? on_level : off_level);
  digitalWrite(cfg::kPinPumpRelay, (snap.pump_state == PumpState::ON) ? on_level : off_level);
}

/** Samples PIN_NH3 10 times with 2ms spacing to reduce ADC switching noise. */
int read_nh3_raw_averaged() {
  long total = 0;
  for (int i = 0; i < cfg::kNh3SampleCount; ++i) {
    total += analogRead(cfg::kPinNh3Adc);
    delay(2);
  }
  return static_cast<int>(total / cfg::kNh3SampleCount);
}

/** Returns calibrated indicative NH3 ppm (0 during initial 30s sensor warmup). */
float read_nh3_indicative(uint64_t now_ms) {
  const int raw = read_nh3_raw_averaged();
  if (now_ms < cfg::kNh3WarmupMs) {
    return 0.0f;
  }
  return compute_nh3_ppm_from_adc(raw);
}

/** Non-blocking Wi-Fi reconnect manager that keeps ESP-NOW locked on kEspNowChannel when offline. */
void manage_wifi(uint64_t now_ms) {
  static bool trying = false;
  static bool first_attempt = true;
  static bool ntp_configured = false;
  static uint64_t attempt_started_ms = 0;

  if (!nvs::is_provisioned(g_secrets)) return;

  if (WiFi.status() == WL_CONNECTED) {
    trying = false;
    if (!ntp_configured) {
      configTime(0, 0, "pool.ntp.org", "time.google.com");
      ntp_configured = true;
    }
    return;
  }

  if (!trying) {
    if (first_attempt || (now_ms - attempt_started_ms >= cfg::kWifiRetryMs)) {
      first_attempt = false;
      trying = true;
      attempt_started_ms = now_ms;
      WiFi.begin(g_secrets.wifi_ssid.c_str(), g_secrets.wifi_pass.c_str());
    }
  } else if (now_ms - attempt_started_ms >= cfg::kWifiAttemptMs) {
    trying = false;
    attempt_started_ms = now_ms;
    WiFi.disconnect(false);
    esp_wifi_set_channel(cfg::kEspNowChannel, WIFI_SECOND_CHAN_NONE);
  }
}

#if defined(ESP_IDF_VERSION) && ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 0, 0)
void on_espnow_recv(const esp_now_recv_info_t* /*info*/, const uint8_t* data, int len) {
#else
void on_espnow_recv(const uint8_t* /*mac*/, const uint8_t* data, int len) {
#endif
  if (len != sizeof(EspNowNodePacket)) return;
  EspNowNodePacket pkt{};
  std::memcpy(&pkt, data, sizeof(pkt));
  if (!validate_node_packet(pkt)) return;
  const size_t idx = static_cast<size_t>(pkt.node_id - 1);
  portENTER_CRITICAL_ISR(&g_espnow_mux);
  g_pending_pkt[idx] = pkt;
  g_has_pending_pkt[idx] = true;
  portEXIT_CRITICAL_ISR(&g_espnow_mux);
}

void drain_espnow_packets(uint64_t now_ms) {
  for (size_t idx = 0; idx < 2; ++idx) {
    EspNowNodePacket pkt{};
    bool has = false;
    portENTER_CRITICAL(&g_espnow_mux);
    if (g_has_pending_pkt[idx]) {
      pkt = g_pending_pkt[idx];
      g_has_pending_pkt[idx] = false;
      has = true;
    }
    portEXIT_CRITICAL(&g_espnow_mux);
    if (has) g_nodes.ingest(pkt, now_ms);
  }
}

void publish_ack(const String& command_id, const String& ref_id, const char* ack_type, const char* status, const char* msg) {
  if (!g_mqtt.connected()) return;
  const String topic = "dreamsheep/" + g_secrets.device_id + "/ack";
  const std::string body = build_ack_json(
      make_message_id("ack").c_str(),
      g_secrets.device_id.c_str(),
      utc_iso_now().c_str(),
      command_id.c_str(),
      ref_id.c_str(),
      ack_type,
      status,
      msg);
  g_mqtt.publish(topic.c_str(), body.c_str(), false);
}

/** Validates, persists to NVS, and applies updated automation thresholds (SRS §7). */
void handle_config_command(JsonObject payload, const String& command_id) {
  Thresholds next = g_controller.thresholds();
  next.version = payload["config_version"] | payload["version"] | (next.version + 1);
  if (payload["thi_fan_on"].is<float>()) next.thi_fan_on = payload["thi_fan_on"].as<float>();
  if (payload["thi_fan_off"].is<float>()) next.thi_fan_off = payload["thi_fan_off"].as<float>();
  if (payload["ammonia_pump_on"].is<float>()) next.ammonia_pump_on = payload["ammonia_pump_on"].as<float>();
  if (payload["pump_spray_duration_sec"].is<uint32_t>()) next.pump_spray_duration_sec = payload["pump_spray_duration_sec"].as<uint32_t>();
  if (payload["pump_cooldown_min"].is<uint32_t>()) next.pump_cooldown_min = payload["pump_cooldown_min"].as<uint32_t>();
  if (payload["alert_cooldown_min"].is<uint32_t>()) next.alert_cooldown_min = payload["alert_cooldown_min"].as<uint32_t>();

  const String ref = String(static_cast<unsigned long long>(next.version));
  if (!validate_thresholds(next) || !g_threshold_store.save(next)) {
    publish_ack(command_id, ref, "CONFIG", "FAILED", "invalid threshold payload or NVS error");
    return;
  }
  g_controller.set_thresholds(next);
  publish_ack(command_id, ref, "CONFIG", "APPLIED", "thresholds updated");
}

/** Streams HTTPS OTA binary to inactive flash partition while verifying SHA-256 (SRS §10). */
void handle_ota_command(JsonObject payload, const String& command_id) {
  OtaRequest req{};
  req.release_id = payload["release_id"] | "";
  req.version = payload["version"] | "";
  req.signed_url = payload["signed_url"] | "";
  req.expected_sha256 = payload["sha256"] | "";

  OtaStateMachine ota_validator(cfg::kFirmwareVersion);
  std::string err;
  if (!ota_validator.validate_request(req, err)) {
    publish_ack(command_id, String(req.release_id.c_str()), "OTA", "FAILED", err.c_str());
    return;
  }

  g_updating_ota = true;
  WiFiClientSecure ota_tls;
  ota_tls.setCACert(tls::kIsrgRootX1Pem);
  HTTPClient http;
  if (!http.begin(ota_tls, req.signed_url.c_str())) {
    g_updating_ota = false;
    publish_ack(command_id, String(req.release_id.c_str()), "OTA", "FAILED", "https init failed");
    return;
  }

  const int code = http.GET();
  const int content_len = http.getSize();
  if (code != HTTP_CODE_OK || content_len <= 0) {
    http.end();
    g_updating_ota = false;
    publish_ack(command_id, String(req.release_id.c_str()), "OTA", "FAILED", "https download failed");
    return;
  }

  if (!Update.begin(static_cast<size_t>(content_len))) {
    http.end();
    g_updating_ota = false;
    publish_ack(command_id, String(req.release_id.c_str()), "OTA", "FAILED", "insufficient flash partition");
    return;
  }

  Sha256 sha;

  WiFiClient* stream = http.getStreamPtr();
  uint8_t buf[1024];
  int remaining = content_len;
  while (http.connected() && remaining > 0) {
    esp_task_wdt_reset();
    const size_t avail = stream->available();
    if (avail == 0) {
      delay(5);
      continue;
    }
    const size_t to_read = std::min(avail, sizeof(buf));
    const int n = stream->readBytes(buf, to_read);
    if (n <= 0) break;
    sha.update(buf, static_cast<size_t>(n));
    if (Update.write(buf, static_cast<size_t>(n)) != static_cast<size_t>(n)) {
      Update.abort();
      http.end();
      g_updating_ota = false;
      publish_ack(command_id, String(req.release_id.c_str()), "OTA", "FAILED", "flash write error");
      return;
    }
    remaining -= n;
  }
  http.end();

  const std::string actual_hex = sha.final_hex();

  if (actual_hex != to_lower_ascii(req.expected_sha256) || !Update.end(true)) {
    Update.abort();
    g_updating_ota = false;
    publish_ack(command_id, String(req.release_id.c_str()), "OTA", "FAILED", "sha256 mismatch or update finalize error");
    return;
  }

  publish_ack(command_id, String(req.release_id.c_str()), "OTA", "APPLIED", "ota staged; rebooting");
  g_mqtt.loop();
  delay(200);
  ESP.restart();
}

void on_mqtt_message(char* raw_topic, uint8_t* raw_payload, unsigned int length) {
  if (!g_router || g_updating_ota) return;
  const std::string topic(raw_topic);
  const CommandKind kind = g_router->classify_topic(topic);
  if (kind == CommandKind::REJECTED) return;

  JsonDocument doc;
  if (deserializeJson(doc, raw_payload, length)) return;
  JsonObject payload = doc["payload"].as<JsonObject>();
  if (payload.isNull()) return;

  const String command_id = payload["command_id"] | (doc["message_id"] | "");
  if (!g_router->mark_seen_if_new(command_id.c_str())) return;

  if (kind == CommandKind::CONFIG) handle_config_command(payload, command_id);
  else if (kind == CommandKind::OTA) handle_ota_command(payload, command_id);
}

/** Connects to Mosquitto TLS 8883 with exponential backoff and LWT OFFLINE/ONLINE status (SDD §3). */
void ensure_mqtt_connected(uint64_t now_ms) {
  if (!nvs::is_provisioned(g_secrets) || WiFi.status() != WL_CONNECTED) return;
  if (g_mqtt.connected()) {
    g_mqtt_backoff.reset();
    return;
  }
  if (now_ms < g_next_mqtt_attempt_ms) return;

  const String lwt_topic = "dreamsheep/" + g_secrets.device_id + "/status";
  const std::string lwt_msg = build_status_json(
      "lwt-offline", g_secrets.device_id.c_str(), utc_iso_now().c_str(), "OFFLINE", cfg::kFirmwareVersion);
  const String client_id = "dreamsheep-" + g_secrets.device_id;

  if (g_mqtt.connect(
          client_id.c_str(),
          g_secrets.mqtt_user.c_str(),
          g_secrets.mqtt_pass.c_str(),
          lwt_topic.c_str(),
          1,
          true,
          lwt_msg.c_str())) {
    g_mqtt_backoff.reset();
    const String cmd_cfg = "dreamsheep/" + g_secrets.device_id + "/cmd/config";
    const String cmd_ota = "dreamsheep/" + g_secrets.device_id + "/cmd/ota";
    g_mqtt.subscribe(cmd_cfg.c_str(), 1);
    g_mqtt.subscribe(cmd_ota.c_str(), 1);

    const std::string online_msg = build_status_json(
        make_message_id("status").c_str(),
        g_secrets.device_id.c_str(),
        utc_iso_now().c_str(),
        "ONLINE",
        cfg::kFirmwareVersion);
    g_mqtt.publish(lwt_topic.c_str(), online_msg.c_str(), true);
  } else {
    g_next_mqtt_attempt_ms = now_ms + g_mqtt_backoff.next_delay_ms();
  }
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
  const int off_level = cfg::kRelayActiveHigh ? LOW : HIGH;
  pinMode(cfg::kPinFanRelay, OUTPUT);
  pinMode(cfg::kPinPumpRelay, OUTPUT);
  digitalWrite(cfg::kPinFanRelay, off_level);
  digitalWrite(cfg::kPinPumpRelay, off_level);
  analogReadResolution(12);
  analogSetPinAttenuation(cfg::kPinNh3Adc, ADC_11db);

  init_watchdog(cfg::kWatchdogTimeoutSec);

  // Tandai image OTA sehat agar bootloader membatalkan rollback.
  esp_ota_mark_app_valid_cancel_rollback();

  Thresholds saved{};
  if (g_threshold_store.load(saved)) g_controller.set_thresholds(saved);
  g_secrets = nvs::load_provisioned_secrets();
  g_router = new CommandRouter(g_secrets.device_id.c_str());

  WiFi.mode(WIFI_STA);
  WiFi.persistent(false);
  WiFi.setAutoReconnect(false);
  esp_wifi_set_channel(cfg::kEspNowChannel, WIFI_SECOND_CHAN_NONE);

  if (esp_now_init() == ESP_OK) {
    esp_now_register_recv_cb(on_espnow_recv);
  }

  g_tls_client.setCACert(tls::kIsrgRootX1Pem);
  g_tls_client.setTimeout(cfg::kMqttSocketTimeoutSec);
  g_mqtt.setBufferSize(1024); // Wajib di Arduino IDE karena flag -DMQTT_MAX_PACKET_SIZE tidak diteruskan ke library.
  g_mqtt.setSocketTimeout(cfg::kMqttSocketTimeoutSec);
  g_mqtt.setServer(cfg::kMqttHost, cfg::kMqttPort);
  g_mqtt.setCallback(on_mqtt_message);

  manage_wifi(millis());
}

void loop() {
  esp_task_wdt_reset();
  nvs::handle_serial_provisioning(g_secrets);

  const uint64_t now_ms = millis();
  manage_wifi(now_ms);
  drain_espnow_packets(now_ms);

  if (now_ms - g_last_control_ms >= cfg::kControlLoopMs) {
    g_last_control_ms = now_ms;
    const AggregatedReading reading = g_nodes.aggregate(read_nh3_indicative(now_ms), now_ms);
    const ActuatorSnapshot snap = g_controller.step(reading, now_ms);
    write_relays(snap);

    if (now_ms - g_last_telemetry_ms >= cfg::kTelemetryPublishMs) {
      g_last_telemetry_ms = now_ms;
      if (g_mqtt.connected()) {
        const String topic = "dreamsheep/" + g_secrets.device_id + "/telemetry";
        const std::string json = build_telemetry_json(
            make_message_id("tel").c_str(),
            g_secrets.device_id.c_str(),
            utc_iso_now().c_str(),
            reading,
            snap,
            g_controller.thresholds().version);
        g_mqtt.publish(topic.c_str(), json.c_str(), false);
      }
    }

    if (now_ms - g_last_status_ms >= cfg::kStatusPublishMs) {
      g_last_status_ms = now_ms;
      if (g_mqtt.connected()) {
        const String topic = "dreamsheep/" + g_secrets.device_id + "/status";
        const std::string json = build_status_json(
            make_message_id("st").c_str(),
            g_secrets.device_id.c_str(),
            utc_iso_now().c_str(),
            "ONLINE",
            cfg::kFirmwareVersion);
        g_mqtt.publish(topic.c_str(), json.c_str(), true);
      }
    }
  }

  ensure_mqtt_connected(now_ms);
  if (g_mqtt.connected()) g_mqtt.loop();
  delay(20);
}
