#pragma once

#include <cmath>
#include <cstddef>
#include <cstdint>

namespace dreamsheep {

constexpr uint16_t kEspNowMagic = 0x4453; // "DS"
constexpr uint8_t kEspNowVersion = 1;

constexpr float kTempMinC = -10.0f;
constexpr float kTempMaxC = 70.0f;
constexpr float kHumidityMinPct = 0.0f;
constexpr float kHumidityMaxPct = 100.0f;
constexpr float kNh3MinRaw = 0.0f;
constexpr float kNh3MaxRaw = 300.0f;

#pragma pack(push, 1)
struct EspNowNodePacket {
  uint16_t magic;
  uint8_t version;
  uint8_t node_id; // 1 or 2
  uint32_t sequence;
  float temperature_c;
  float humidity_percent;
  uint16_t crc16;
};
#pragma pack(pop)

static_assert(sizeof(EspNowNodePacket) == 18, "EspNowNodePacket must be 18 bytes");

/** Computes CRC-16/CCITT-FALSE over a byte buffer. */
inline uint16_t crc16_ccitt(const uint8_t* data, size_t len) {
  uint16_t crc = 0xFFFF;
  for (size_t i = 0; i < len; ++i) {
    crc ^= static_cast<uint16_t>(data[i]) << 8;
    for (int bit = 0; bit < 8; ++bit) {
      crc = (crc & 0x8000U) ? static_cast<uint16_t>((crc << 1) ^ 0x1021U)
                            : static_cast<uint16_t>(crc << 1);
    }
  }
  return crc;
}

inline uint16_t packet_checksum(const EspNowNodePacket& pkt) {
  return crc16_ccitt(reinterpret_cast<const uint8_t*>(&pkt), sizeof(EspNowNodePacket) - sizeof(pkt.crc16));
}

inline void seal_packet(EspNowNodePacket& pkt) {
  pkt.magic = kEspNowMagic;
  pkt.version = kEspNowVersion;
  pkt.crc16 = packet_checksum(pkt);
}

inline bool is_valid_temperature(float temp_c) {
  return std::isfinite(temp_c) && temp_c >= kTempMinC && temp_c <= kTempMaxC;
}

inline bool is_valid_humidity(float rh) {
  return std::isfinite(rh) && rh >= kHumidityMinPct && rh <= kHumidityMaxPct;
}

inline bool is_valid_nh3(float nh3) {
  return std::isfinite(nh3) && nh3 >= kNh3MinRaw && nh3 <= kNh3MaxRaw;
}

inline bool validate_node_packet(const EspNowNodePacket& pkt) {
  if (pkt.magic != kEspNowMagic || pkt.version != kEspNowVersion) return false;
  if (pkt.node_id < 1 || pkt.node_id > 2) return false;
  if (pkt.crc16 != packet_checksum(pkt)) return false;
  return is_valid_temperature(pkt.temperature_c) && is_valid_humidity(pkt.humidity_percent);
}

/** Computes DreamSheep Temperature-Humidity Index (THI). */
inline float compute_thi(float temp_c, float rh_pct) {
  const float tf = 1.8f * temp_c + 32.0f;
  return tf - (0.55f - 0.0055f * rh_pct) * (tf - 58.0f);
}

} // namespace dreamsheep
