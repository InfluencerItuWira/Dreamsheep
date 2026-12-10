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
constexpr bool kRelayActiveHigh = false; // Active-LOW 5V relay module (ON = LOW, OFF = HIGH)

// Timing constants
constexpr uint32_t kControlLoopMs = 1'000;
constexpr uint32_t kTelemetryPublishMs = 30'000;
constexpr uint32_t kStatusPublishMs = 60'000;
constexpr uint32_t kWatchdogTimeoutSec = 30;
constexpr uint32_t kWifiRetryMs = 30'000;
constexpr uint32_t kWifiAttemptMs = 8'000;
constexpr uint32_t kNh3WarmupMs = 30'000;
constexpr int kNh3SampleCount = 10;
constexpr uint16_t kMqttSocketTimeoutSec = 5;
constexpr uint8_t kEspNowChannel = 1;

// Analog conversion & calibration for SEN0567 (0..300 indicative ppm scale)
constexpr float kAdcMaxCounts = 4095.0f;
constexpr float kAdcRefVoltage = 3.3f;
constexpr float kNh3LoadResistorKohm = 47.0f;
constexpr float kNh3R0Kohm = 216.8f;
constexpr float kNh3CurveExponent = -3.56f;
constexpr float kNh3IndicativeScale = 300.0f;

} // namespace dreamsheep::cfg
