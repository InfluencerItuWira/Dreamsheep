#pragma once

#include "dreamsheep_protocol.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <optional>
#include <string>
#include <vector>

namespace dreamsheep {

constexpr uint32_t kNodeStaleTimeoutMs = 30'000;
constexpr size_t kCommandDedupRingSize = 128;

struct Thresholds {
  uint64_t version = 0; // 0 = firmware fallback before admin provisioning
  float thi_fan_on = 70.0f;
  float thi_fan_off = 68.0f;
  float ammonia_pump_on = 25.0f;
  uint32_t pump_spray_duration_sec = 15;
  uint32_t pump_cooldown_min = 15;
  uint32_t alert_cooldown_min = 15;
};

inline bool validate_thresholds(const Thresholds& t) {
  if (!std::isfinite(t.thi_fan_on) || !std::isfinite(t.thi_fan_off) || !std::isfinite(t.ammonia_pump_on)) {
    return false;
  }
  if (t.thi_fan_off >= t.thi_fan_on) return false;
  if (t.thi_fan_off < 40.0f || t.thi_fan_on > 110.0f) return false;
  if (t.ammonia_pump_on <= 0.0f || t.ammonia_pump_on > kNh3MaxRaw) return false;
  if (t.pump_spray_duration_sec == 0 || t.pump_spray_duration_sec > 300) return false;
  if (t.pump_cooldown_min > 1440 || t.alert_cooldown_min > 1440) return false;
  return true;
}

/** Converts SEN0567 analog voltage (V) into indicative NH3 ppm clamped to [0, kNh3MaxRaw], or -1 on invalid input. */
inline float compute_nh3_ppm_from_voltage(float voltage_v) {
  if (!std::isfinite(voltage_v) || voltage_v < 0.0f) return -1.0f;
  const float clamped_v = std::max(voltage_v, 0.01f);
  float rs = 47.0f * (3.3f - clamped_v) / clamped_v;
  if (rs <= 0.0f) rs = 0.01f;
  float ratio = rs / 216.8f;
  if (ratio <= 0.01f) ratio = 0.01f;
  const float ppm = std::pow(ratio, -3.56f) - 1.0f;
  if (!std::isfinite(ppm) || ppm < 0.0f) return 0.0f;
  return std::min(ppm, kNh3MaxRaw);
}

/** Converts 12-bit ESP32 ADC raw counts (0..4095) into indicative NH3 ppm, or -1 on invalid count. */
inline float compute_nh3_ppm_from_adc(int raw_adc) {
  if (raw_adc < 0 || raw_adc > 4095) return -1.0f;
  const float voltage_v = static_cast<float>(raw_adc) * (3.3f / 4095.0f);
  return compute_nh3_ppm_from_voltage(voltage_v);
}

class ThresholdStorage {
public:
  virtual ~ThresholdStorage() = default;
  virtual bool load(Thresholds& out) = 0;
  virtual bool save(const Thresholds& in) = 0;
};

class InMemoryThresholdStorage : public ThresholdStorage {
public:
  bool load(Thresholds& out) override {
    if (!has_value_) return false;
    out = stored_;
    return true;
  }
  bool save(const Thresholds& in) override {
    stored_ = in;
    has_value_ = true;
    return true;
  }

private:
  bool has_value_ = false;
  Thresholds stored_{};
};

enum class SensorHealth { OK, PARTIAL, FAULT };

struct NodeSample {
  bool seen = false;
  uint32_t sequence = 0;
  uint64_t received_at_ms = 0;
  float temperature_c = 0.0f;
  float humidity_percent = 0.0f;
  float thi = 0.0f;
};

struct AggregatedReading {
  SensorHealth health = SensorHealth::FAULT;
  uint8_t valid_nodes = 0;
  float temperature_c = 0.0f;
  float humidity_percent = 0.0f;
  float thi = 0.0f;
  float ammonia_indicator = 0.0f;
  bool nh3_valid = false;
};

/**
 * Tracks ESP-NOW sensor packets from Node 1 & Node 2 with 30s stale timeout (SRS §5).
 * Averages valid online nodes (`OK` for 2 nodes, `PARTIAL` for 1, `FAULT` for 0).
 */
class NodeTracker {
public:
  bool ingest(const EspNowNodePacket& pkt, uint64_t now_ms) {
    if (!validate_node_packet(pkt)) return false;
    const size_t idx = static_cast<size_t>(pkt.node_id - 1);
    NodeSample& slot = nodes_[idx];
    // Reject duplicate/replayed sequence unless node rebooted with sequence <= 1.
    if (slot.seen && pkt.sequence <= slot.sequence && pkt.sequence > 1) {
      return false;
    }
    slot.seen = true;
    slot.sequence = pkt.sequence;
    slot.received_at_ms = now_ms;
    slot.temperature_c = pkt.temperature_c;
    slot.humidity_percent = pkt.humidity_percent;
    slot.thi = compute_thi(pkt.temperature_c, pkt.humidity_percent);
    return true;
  }

  bool is_node_online(uint8_t node_id, uint64_t now_ms) const {
    if (node_id < 1 || node_id > 2) return false;
    const NodeSample& slot = nodes_[static_cast<size_t>(node_id - 1)];
    if (!slot.seen || now_ms < slot.received_at_ms) return false;
    return (now_ms - slot.received_at_ms) <= kNodeStaleTimeoutMs;
  }

  AggregatedReading aggregate(float nh3_raw, uint64_t now_ms) const {
    AggregatedReading out{};
    out.nh3_valid = is_valid_nh3(nh3_raw);
    out.ammonia_indicator = out.nh3_valid ? nh3_raw : 0.0f;

    float sum_t = 0.0f;
    float sum_rh = 0.0f;
    float sum_thi = 0.0f;
    uint8_t count = 0;
    for (uint8_t id = 1; id <= 2; ++id) {
      if (is_node_online(id, now_ms)) {
        const NodeSample& slot = nodes_[static_cast<size_t>(id - 1)];
        sum_t += slot.temperature_c;
        sum_rh += slot.humidity_percent;
        sum_thi += slot.thi;
        ++count;
      }
    }

    out.valid_nodes = count;
    if (count == 2) {
      out.health = out.nh3_valid ? SensorHealth::OK : SensorHealth::PARTIAL;
      out.temperature_c = sum_t / 2.0f;
      out.humidity_percent = sum_rh / 2.0f;
      out.thi = sum_thi / 2.0f;
    } else if (count == 1) {
      out.health = SensorHealth::PARTIAL;
      out.temperature_c = sum_t;
      out.humidity_percent = sum_rh;
      out.thi = sum_thi;
    } else {
      out.health = SensorHealth::FAULT;
    }
    return out;
  }

  const NodeSample& node(uint8_t node_id) const {
    return nodes_[static_cast<size_t>(node_id == 2 ? 1 : 0)];
  }

private:
  std::array<NodeSample, 2> nodes_{};
};

enum class PumpState { OFF, ON, COOLDOWN };

inline const char* pump_state_str(PumpState state) {
  switch (state) {
    case PumpState::ON: return "ON";
    case PumpState::COOLDOWN: return "COOLDOWN";
    case PumpState::OFF:
    default: return "OFF";
  }
}

struct ActuatorSnapshot {
  bool fan_state = false;
  const char* fan_mode = "AUTO";
  PumpState pump_state = PumpState::OFF;
  bool sensor_fault = false;
  bool relay_fault = false;
};

/**
 * Evaluates local fail-safe fan & pump automation without cloud dependency (SRS §6).
 * Uses THI hysteresis for fan alone and co-activates fan + pump together when NH3 is high
 * (no fan-OFF interlock holding the pump).
 */
class AutomationController {
public:
  explicit AutomationController(Thresholds initial = {}) : thresholds_(initial) {}

  void set_thresholds(const Thresholds& t) {
    if (validate_thresholds(t)) thresholds_ = t;
  }
  const Thresholds& thresholds() const { return thresholds_; }

  ActuatorSnapshot step(const AggregatedReading& reading, uint64_t now_ms, bool relay_fault = false) {
    ActuatorSnapshot snap{};
    snap.fan_mode = "AUTO";
    snap.relay_fault = relay_fault;
    snap.sensor_fault = (reading.health == SensorHealth::FAULT);

    if (snap.sensor_fault || relay_fault) {
      if (spraying_) {
        spraying_ = false;
        cooldown_until_ms_ = now_ms + cooldown_ms();
      }
      fan_on_ = true; // Safe state ON on sensor/relay fault
      snap.fan_state = true;
      snap.pump_state = PumpState::OFF;
      return snap;
    }

    // Automatic THI control with hysteresis (kept separate from temporary NH3 fan co-activation).
    if (reading.thi >= thresholds_.thi_fan_on) {
      thi_high_ = true;
    } else if (reading.thi <= thresholds_.thi_fan_off) {
      thi_high_ = false;
    }

    const bool nh3_high = reading.nh3_valid && (reading.ammonia_indicator >= thresholds_.ammonia_pump_on);

    // Evaluate pump spray window, expiry, cooldown, and trigger independently of THI.
    if (spraying_) {
      if (now_ms >= spray_until_ms_) {
        spraying_ = false;
        cooldown_until_ms_ = now_ms + cooldown_ms();
        snap.pump_state = (cooldown_ms() > 0) ? PumpState::COOLDOWN : PumpState::OFF;
      } else {
        snap.pump_state = PumpState::ON;
      }
    } else if (now_ms < cooldown_until_ms_) {
      snap.pump_state = PumpState::COOLDOWN;
    } else if (nh3_high) {
      spraying_ = true;
      spray_until_ms_ = now_ms + static_cast<uint64_t>(thresholds_.pump_spray_duration_sec) * 1000ULL;
      snap.pump_state = PumpState::ON;
    } else {
      snap.pump_state = PumpState::OFF;
    }

    // Co-activate fan whenever THI is high, NH3 is high, or pump is actively spraying.
    fan_on_ = thi_high_ || nh3_high || spraying_;
    snap.fan_state = fan_on_;
    return snap;
  }

private:
  uint64_t cooldown_ms() const {
    return static_cast<uint64_t>(thresholds_.pump_cooldown_min) * 60'000ULL;
  }

  Thresholds thresholds_{};
  bool thi_high_ = false;
  bool fan_on_ = false;
  bool spraying_ = false;
  uint64_t spray_until_ms_ = 0;
  uint64_t cooldown_until_ms_ = 0;
};

enum class CommandKind { CONFIG, OTA, REJECTED };

/** Classifies inbound MQTT command topics and deduplicates 128 recent command IDs (SRS §7). */
class CommandRouter {
public:
  explicit CommandRouter(std::string device_id) : device_id_(std::move(device_id)) {}

  CommandKind classify_topic(const std::string& topic) const {
    const std::string prefix = "dreamsheep/" + device_id_ + "/cmd/";
    if (topic == prefix + "config") return CommandKind::CONFIG;
    if (topic == prefix + "ota") return CommandKind::OTA;
    return CommandKind::REJECTED; // Explicitly rejects cmd/fan or unknown topics.
  }

  bool mark_seen_if_new(const std::string& command_id) {
    if (command_id.empty()) return false;
    for (const auto& existing : ring_) {
      if (existing == command_id) return false;
    }
    ring_[head_] = command_id;
    head_ = (head_ + 1) % kCommandDedupRingSize;
    return true;
  }

private:
  std::string device_id_;
  std::array<std::string, kCommandDedupRingSize> ring_{};
  size_t head_ = 0;
};

/** Pure C++17 SHA-256 implementation for OTA verification and unit tests. */
class Sha256 {
public:
  Sha256() { reset(); }

  void reset() {
    state_ = {0x6a09e667U, 0xbb67ae85U, 0x3c6ef372U, 0xa54ff53aU,
              0x510e527fU, 0x9b05688cU, 0x1f83d9abU, 0x5be0cd19U};
    bit_len_ = 0;
    buf_len_ = 0;
  }

  void update(const uint8_t* data, size_t len) {
    for (size_t i = 0; i < len; ++i) {
      buf_[buf_len_++] = data[i];
      if (buf_len_ == 64) {
        transform();
        bit_len_ += 512;
        buf_len_ = 0;
      }
    }
  }

  std::string final_hex() {
    size_t i = buf_len_;
    if (buf_len_ < 56) {
      buf_[i++] = 0x80;
      while (i < 56) buf_[i++] = 0x00;
    } else {
      buf_[i++] = 0x80;
      while (i < 64) buf_[i++] = 0x00;
      transform();
      std::fill(buf_.begin(), buf_.begin() + 56, 0x00);
    }
    bit_len_ += static_cast<uint64_t>(buf_len_) * 8ULL;
    for (int j = 0; j < 8; ++j) {
      buf_[63 - j] = static_cast<uint8_t>((bit_len_ >> (j * 8)) & 0xFFU);
    }
    transform();

    static constexpr char kHex[] = "0123456789abcdef";
    std::string out(64, '0');
    for (int w = 0; w < 8; ++w) {
      for (int b = 0; b < 4; ++b) {
        const uint8_t byte = static_cast<uint8_t>((state_[w] >> ((3 - b) * 8)) & 0xFFU);
        out[w * 8 + b * 2] = kHex[(byte >> 4) & 0x0F];
        out[w * 8 + b * 2 + 1] = kHex[byte & 0x0F];
      }
    }
    return out;
  }

  static std::string hash_bytes(const uint8_t* data, size_t len) {
    Sha256 h;
    h.update(data, len);
    return h.final_hex();
  }

private:
  static inline uint32_t rotr(uint32_t x, uint32_t n) { return (x >> n) | (x << (32U - n)); }

  void transform() {
    static constexpr std::array<uint32_t, 64> kK = {
        0x428a2f98U, 0x71374491U, 0xb5c0fbcfU, 0xe9b5dba5U, 0x3956c25bU, 0x59f111f1U, 0x923f82a4U, 0xab1c5ed5U,
        0xd807aa98U, 0x12835b01U, 0x243185beU, 0x550c7dc3U, 0x72be5d74U, 0x80deb1feU, 0x9bdc06a7U, 0xc19bf174U,
        0xe49b69c1U, 0xefbe4786U, 0x0fc19dc6U, 0x240ca1ccU, 0x2de92c6fU, 0x4a7484aaU, 0x5cb0a9dcU, 0x76f988daU,
        0x983e5152U, 0xa831c66dU, 0xb00327c8U, 0xbf597fc7U, 0xc6e00bf3U, 0xd5a79147U, 0x06ca6351U, 0x14292967U,
        0x27b70a85U, 0x2e1b2138U, 0x4d2c6dfcU, 0x53380d13U, 0x650a7354U, 0x766a0abbU, 0x81c2c92eU, 0x92722c85U,
        0xa2bfe8a1U, 0xa81a664bU, 0xc24b8b70U, 0xc76c51a3U, 0xd192e819U, 0xd6990624U, 0xf40e3585U, 0x106aa070U,
        0x19a4c116U, 0x1e376c08U, 0x2748774cU, 0x34b0bcb5U, 0x391c0cb3U, 0x4ed8aa4aU, 0x5b9cca4fU, 0x682e6ff3U,
        0x748f82eeU, 0x78a5636fU, 0x84c87814U, 0x8cc70208U, 0x90befffaU, 0xa4506cebU, 0xbef9a3f7U, 0xc67178f2U};

    std::array<uint32_t, 64> w{};
    for (int i = 0; i < 16; ++i) {
      w[i] = (static_cast<uint32_t>(buf_[i * 4]) << 24) |
             (static_cast<uint32_t>(buf_[i * 4 + 1]) << 16) |
             (static_cast<uint32_t>(buf_[i * 4 + 2]) << 8) |
             static_cast<uint32_t>(buf_[i * 4 + 3]);
    }
    for (int i = 16; i < 64; ++i) {
      const uint32_t s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >> 3);
      const uint32_t s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >> 10);
      w[i] = w[i - 16] + s0 + w[i - 7] + s1;
    }

    uint32_t a = state_[0], b = state_[1], c = state_[2], d = state_[3];
    uint32_t e = state_[4], f = state_[5], g = state_[6], h = state_[7];
    for (int i = 0; i < 64; ++i) {
      const uint32_t s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const uint32_t ch = (e & f) ^ ((~e) & g);
      const uint32_t t1 = h + s1 + ch + kK[i] + w[i];
      const uint32_t s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const uint32_t maj = (a & b) ^ (a & c) ^ (b & c);
      const uint32_t t2 = s0 + maj;
      h = g; g = f; f = e; e = d + t1;
      d = c; c = b; b = a; a = t1 + t2;
    }
    state_[0] += a; state_[1] += b; state_[2] += c; state_[3] += d;
    state_[4] += e; state_[5] += f; state_[6] += g; state_[7] += h;
  }

  std::array<uint32_t, 8> state_{};
  std::array<uint8_t, 64> buf_{};
  uint64_t bit_len_ = 0;
  size_t buf_len_ = 0;
};

struct OtaRequest {
  std::string release_id;
  std::string version;
  std::string signed_url;
  std::string expected_sha256;
};

inline bool is_valid_sha256_hex(const std::string& hex) {
  if (hex.size() != 64) return false;
  for (char ch : hex) {
    const bool ok = (ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f') || (ch >= 'A' && ch <= 'F');
    if (!ok) return false;
  }
  return true;
}

inline std::string to_lower_ascii(std::string s) {
  for (char& ch : s) {
    if (ch >= 'A' && ch <= 'Z') ch = static_cast<char>(ch - 'A' + 'a');
  }
  return s;
}

/** Validates HTTPS/SHA-256 OTA metadata and models dual-partition rollback state (SRS §10). */
class OtaStateMachine {
public:
  explicit OtaStateMachine(std::string active_version = "1.0.0")
      : active_slot_(0), slots_{std::move(active_version), ""} {}

  const std::string& running_version() const { return slots_[active_slot_]; }
  int active_slot() const { return active_slot_; }
  bool pending_verify() const { return pending_verify_; }

  bool validate_request(const OtaRequest& req, std::string& err) const {
    if (req.release_id.empty() || req.version.empty()) {
      err = "missing release metadata";
      return false;
    }
    if (req.signed_url.rfind("https://", 0) != 0) {
      err = "OTA URL must use https";
      return false;
    }
    if (!is_valid_sha256_hex(req.expected_sha256)) {
      err = "invalid sha256 metadata";
      return false;
    }
    return true;
  }

  bool stage_image(const OtaRequest& req, const uint8_t* image_bytes, size_t image_len, std::string& err) {
    if (!validate_request(req, err)) return false;
    if (!image_bytes || image_len == 0) {
      err = "empty OTA payload";
      return false;
    }
    const std::string actual = Sha256::hash_bytes(image_bytes, image_len);
    if (actual != to_lower_ascii(req.expected_sha256)) {
      err = "sha256 checksum mismatch";
      return false;
    }
    const int inactive_slot = 1 - active_slot_;
    slots_[inactive_slot] = req.version;
    previous_slot_ = active_slot_;
    active_slot_ = inactive_slot;
    pending_verify_ = true;
    return true;
  }

  void confirm_boot_valid() {
    pending_verify_ = false;
  }

  bool rollback_if_unconfirmed() {
    if (!pending_verify_) return false;
    active_slot_ = previous_slot_;
    pending_verify_ = false;
    return true;
  }

private:
  int active_slot_ = 0;
  int previous_slot_ = 0;
  bool pending_verify_ = false;
  std::array<std::string, 2> slots_;
};

class MqttReconnectBackoff {
public:
  explicit MqttReconnectBackoff(uint32_t min_ms = 2'000, uint32_t max_ms = 30'000)
      : min_ms_(min_ms), max_ms_(max_ms), current_ms_(min_ms) {}

  uint32_t next_delay_ms() {
    const uint32_t delay = current_ms_;
    current_ms_ = std::min(max_ms_, current_ms_ * 2U);
    return delay;
  }

  void reset() { current_ms_ = min_ms_; }

private:
  uint32_t min_ms_;
  uint32_t max_ms_;
  uint32_t current_ms_;
};

inline std::string build_telemetry_json(
    const std::string& message_id,
    const std::string& device_id,
    const std::string& timestamp_iso,
    const AggregatedReading& reading,
    const ActuatorSnapshot& actuators,
    uint64_t config_version) {
  char buf[768];
  std::snprintf(
      buf,
      sizeof(buf),
      "{\"schema_version\":1,\"message_id\":\"%s\",\"device_id\":\"%s\",\"timestamp\":\"%s\","
      "\"type\":\"telemetry\",\"payload\":{\"temperature_c\":%.2f,\"humidity_percent\":%.2f,"
      "\"thi\":%.2f,\"ammonia_indicator\":%.2f,\"fan_state\":%s,\"fan_mode\":\"%s\","
      "\"pump_state\":\"%s\",\"sensor_fault\":%s,"
      "\"relay_fault\":%s,\"config_version\":%llu}}",
      message_id.c_str(),
      device_id.c_str(),
      timestamp_iso.c_str(),
      reading.temperature_c,
      reading.humidity_percent,
      reading.thi,
      reading.ammonia_indicator,
      actuators.fan_state ? "true" : "false",
      actuators.fan_mode,
      pump_state_str(actuators.pump_state),
      actuators.sensor_fault ? "true" : "false",
      actuators.relay_fault ? "true" : "false",
      static_cast<unsigned long long>(config_version));
  return std::string(buf);
}

inline std::string build_status_json(
    const std::string& message_id,
    const std::string& device_id,
    const std::string& timestamp_iso,
    const std::string& connection_state,
    const std::string& firmware_version) {
  char buf[384];
  std::snprintf(
      buf,
      sizeof(buf),
      "{\"schema_version\":1,\"message_id\":\"%s\",\"device_id\":\"%s\",\"timestamp\":\"%s\","
      "\"type\":\"status\",\"payload\":{\"connection\":\"%s\",\"firmware_version\":\"%s\"}}",
      message_id.c_str(),
      device_id.c_str(),
      timestamp_iso.c_str(),
      connection_state.c_str(),
      firmware_version.c_str());
  return std::string(buf);
}

inline std::string build_ack_json(
    const std::string& message_id,
    const std::string& device_id,
    const std::string& timestamp_iso,
    const std::string& command_id,
    const std::string& ref_id,
    const std::string& ack_type,
    const std::string& status,
    const std::string& diagnostic) {
  char buf[512];
  std::snprintf(
      buf,
      sizeof(buf),
      "{\"schema_version\":1,\"message_id\":\"%s\",\"device_id\":\"%s\",\"timestamp\":\"%s\","
      "\"type\":\"ack\",\"payload\":{\"command_id\":\"%s\",\"ref_id\":\"%s\",\"type\":\"%s\","
      "\"status\":\"%s\",\"message\":\"%s\",\"timestamp\":\"%s\"}}",
      message_id.c_str(),
      device_id.c_str(),
      timestamp_iso.c_str(),
      command_id.c_str(),
      ref_id.c_str(),
      ack_type.c_str(),
      status.c_str(),
      diagnostic.c_str(),
      timestamp_iso.c_str());
  return std::string(buf);
}

} // namespace dreamsheep
