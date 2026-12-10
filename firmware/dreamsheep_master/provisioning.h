#pragma once

#include "dreamsheep_core.h"

#include <Arduino.h>
#include <Preferences.h>

namespace dreamsheep::nvs {

// Optional local-only compile-time fallback (DO NOT COMMIT REAL CREDENTIALS).
// Leave empty to provision via Serial Monitor NVS (`SET <key>=<value>`).
// See untracked guide: firmware/PROVISIONING_CREDENTIALS.local.md
constexpr char kDefaultDeviceId[] = "master-01";
constexpr char kDefaultWifiSsid[] = "";
constexpr char kDefaultWifiPass[] = "";
constexpr char kDefaultMqttUser[] = "";
constexpr char kDefaultMqttPass[] = "";

struct ProvisionedSecrets {
  String wifi_ssid;
  String wifi_pass;
  String device_id = kDefaultDeviceId;
  String mqtt_user;
  String mqtt_pass;
};

inline bool is_real_credential(const String& v) {
  return !v.isEmpty() && !v.startsWith("CHANGE_ME");
}

class NvsThresholdStorage : public ThresholdStorage {
public:
  bool load(Thresholds& out) override {
    Preferences prefs;
    if (!prefs.begin("ds_thresh", true)) return false;
    if (!prefs.isKey("version")) {
      prefs.end();
      return false;
    }
    Thresholds candidate{};
    candidate.version = prefs.getULong64("version", 0);
    candidate.thi_fan_on = prefs.getFloat("fan_on", 70.0f);
    candidate.thi_fan_off = prefs.getFloat("fan_off", 68.0f);
    candidate.ammonia_pump_on = prefs.getFloat("nh3_on", 25.0f);
    candidate.pump_spray_duration_sec = prefs.getUInt("spray_s", 15);
    candidate.pump_cooldown_min = prefs.getUInt("cool_m", 15);
    candidate.alert_cooldown_min = prefs.getUInt("alert_m", 15);
    prefs.end();
    if (!validate_thresholds(candidate)) return false;
    out = candidate;
    return true;
  }

  bool save(const Thresholds& in) override {
    if (!validate_thresholds(in)) return false;
    Preferences prefs;
    if (!prefs.begin("ds_thresh", false)) return false;
    prefs.putULong64("version", in.version);
    prefs.putFloat("fan_on", in.thi_fan_on);
    prefs.putFloat("fan_off", in.thi_fan_off);
    prefs.putFloat("nh3_on", in.ammonia_pump_on);
    prefs.putUInt("spray_s", in.pump_spray_duration_sec);
    prefs.putUInt("cool_m", in.pump_cooldown_min);
    prefs.putUInt("alert_m", in.alert_cooldown_min);
    prefs.end();
    return true;
  }
};

inline ProvisionedSecrets load_provisioned_secrets() {
  ProvisionedSecrets out;
  Preferences prefs;
  if (prefs.begin("ds_prov", true)) {
    out.wifi_ssid = prefs.getString("wifi_ssid", "");
    out.wifi_pass = prefs.getString("wifi_pass", "");
    out.device_id = prefs.getString("device_id", "");
    out.mqtt_user = prefs.getString("mqtt_user", "");
    out.mqtt_pass = prefs.getString("mqtt_pass", "");
    prefs.end();
  }
  if (out.wifi_ssid.isEmpty()) out.wifi_ssid = kDefaultWifiSsid;
  if (out.wifi_pass.isEmpty()) out.wifi_pass = kDefaultWifiPass;
  if (out.device_id.isEmpty()) out.device_id = kDefaultDeviceId;
  if (out.mqtt_user.isEmpty()) out.mqtt_user = kDefaultMqttUser;
  if (out.mqtt_pass.isEmpty()) out.mqtt_pass = kDefaultMqttPass;
  return out;
}

inline bool is_provisioned(const ProvisionedSecrets& s) {
  return is_real_credential(s.wifi_ssid) &&
         is_real_credential(s.device_id) &&
         is_real_credential(s.mqtt_user) &&
         is_real_credential(s.mqtt_pass);
}

/** Handles interactive USB-serial provisioning commands without echoing secret values. */
inline void handle_serial_provisioning(ProvisionedSecrets& secrets) {
  if (!Serial.available()) return;
  String line = Serial.readStringUntil('\n');
  line.trim();
  if (line.isEmpty()) return;

  if (line == "STATUS") {
    Serial.printf(
        "PROVISIONING: device_id=%s wifi_ssid=%s mqtt_user=%s wifi_pass=%s mqtt_pass=%s\n",
        secrets.device_id.c_str(),
        secrets.wifi_ssid.isEmpty() ? "<unset>" : secrets.wifi_ssid.c_str(),
        secrets.mqtt_user.isEmpty() ? "<unset>" : secrets.mqtt_user.c_str(),
        secrets.wifi_pass.isEmpty() ? "<unset>" : "<set>",
        secrets.mqtt_pass.isEmpty() ? "<unset>" : "<set>");
    return;
  }

  if (!line.startsWith("SET ")) return;
  const String rest = line.substring(4);
  const int eq = rest.indexOf('=');
  if (eq <= 0) {
    Serial.println("ERR: use SET <key>=<value>");
    return;
  }
  const String key = rest.substring(0, eq);
  const String val = rest.substring(eq + 1);

  Preferences prefs;
  if (!prefs.begin("ds_prov", false)) {
    Serial.println("ERR: NVS open failed");
    return;
  }
  if (key == "wifi_ssid" || key == "wifi_pass" || key == "device_id" || key == "mqtt_user" || key == "mqtt_pass") {
    prefs.putString(key.c_str(), val);
    prefs.end();
    secrets = load_provisioned_secrets();
    Serial.printf("OK: updated %s (value hidden)\n", key.c_str());
    return;
  }
  prefs.end();
  Serial.println("ERR: unknown key (allowed: wifi_ssid, wifi_pass, device_id, mqtt_user, mqtt_pass)");
}

} // namespace dreamsheep::nvs
