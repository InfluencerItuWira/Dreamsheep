#pragma once

#include <cstdint>

namespace dreamsheep::cfg {

constexpr char kFirmwareVersion[] = "1.0.0-prod";
constexpr char kMqttHost[] = "mqtt.dreamsheep.web.id";
constexpr uint16_t kMqttPort = 8883;

// Hardware pin map (ESP32 Main)
constexpr int kPinFanRelay = 27;
constexpr int kPinPumpRelay = 26;
constexpr int kPinNh3Adc = 34; // DFRobot Fermion MEMS NH3 (SEN0567) analog output
constexpr bool kRelayActiveHigh = true;

// Timing constants
constexpr uint32_t kControlLoopMs = 1'000;
constexpr uint32_t kTelemetryPublishMs = 30'000;
constexpr uint32_t kStatusPublishMs = 60'000;
constexpr uint32_t kWatchdogTimeoutSec = 30;
constexpr uint8_t kEspNowChannel = 1;

// Analog conversion baseline for SEN0567 (0..300 indicative scale)
constexpr float kAdcMaxCounts = 4095.0f;
constexpr float kNh3IndicativeScale = 300.0f;

} // namespace dreamsheep::cfg
