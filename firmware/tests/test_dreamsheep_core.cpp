#include "dreamsheep_core.h"

#include <cassert>
#include <cmath>
#include <cstring>
#include <iostream>
#include <limits>
#include <string>
#include <vector>

using namespace dreamsheep;

namespace {

EspNowNodePacket make_pkt(uint8_t node_id, uint32_t seq, float temp_c, float rh_pct) {
  EspNowNodePacket pkt{};
  pkt.node_id = node_id;
  pkt.sequence = seq;
  pkt.temperature_c = temp_c;
  pkt.humidity_percent = rh_pct;
  seal_packet(pkt);
  return pkt;
}

void test_sensor_valid_and_invalid() {
  assert(is_valid_temperature(29.5f));
  assert(!is_valid_temperature(std::numeric_limits<float>::quiet_NaN()));
  assert(!is_valid_temperature(90.0f));
  assert(is_valid_humidity(70.0f));
  assert(!is_valid_humidity(-1.0f));
  assert(is_valid_nh3(25.0f));
  assert(!is_valid_nh3(350.0f));

  EspNowNodePacket valid = make_pkt(1, 1, 29.0f, 70.0f);
  assert(validate_node_packet(valid));

  EspNowNodePacket bad_crc = valid;
  bad_crc.temperature_c = 31.0f;
  assert(!validate_node_packet(bad_crc));
}

void test_espnow_connect_timeout_and_reconnect() {
  NodeTracker tracker;
  assert(tracker.ingest(make_pkt(1, 1, 28.0f, 60.0f), 1'000));
  assert(tracker.ingest(make_pkt(2, 1, 30.0f, 70.0f), 1'500));

  AggregatedReading both = tracker.aggregate(10.0f, 5'000);
  assert(both.health == SensorHealth::OK);
  assert(both.valid_nodes == 2);
  assert(std::fabs(both.temperature_c - 29.0f) < 0.01f);

  // Node 1 times out after 30s -> PARTIAL using Node 2 only.
  assert(tracker.ingest(make_pkt(2, 2, 30.0f, 70.0f), 32'000));
  AggregatedReading one = tracker.aggregate(10.0f, 35'000);
  assert(one.health == SensorHealth::PARTIAL);
  assert(one.valid_nodes == 1);

  // Both timeout -> FAULT.
  AggregatedReading none = tracker.aggregate(10.0f, 70'000);
  assert(none.health == SensorHealth::FAULT);
  assert(none.valid_nodes == 0);

  // Node 1 reconnects (even with reboot sequence 1).
  assert(tracker.ingest(make_pkt(1, 1, 27.0f, 65.0f), 71'000));
  AggregatedReading back = tracker.aggregate(10.0f, 71'500);
  assert(back.health == SensorHealth::PARTIAL);
  assert(back.valid_nodes == 1);
}

void test_thi_thresholds_and_hysteresis() {
  Thresholds t{};
  t.thi_fan_on = 75.0f;
  t.thi_fan_off = 72.0f;
  AutomationController ctrl(t);

  AggregatedReading r{};
  r.health = SensorHealth::OK;
  r.valid_nodes = 2;
  r.nh3_valid = true;
  r.ammonia_indicator = 5.0f;

  // Below thi_fan_off -> OFF
  r.thi = 70.0f;
  assert(ctrl.step(r, 1'000).fan_state == false);

  // Between thi_fan_off and thi_fan_on -> holds OFF (hysteresis)
  r.thi = 73.5f;
  assert(ctrl.step(r, 2'000).fan_state == false);

  // >= thi_fan_on -> ON
  r.thi = 75.0f;
  ActuatorSnapshot on_snap = ctrl.step(r, 3'000);
  assert(on_snap.fan_state == true);
  assert(std::string(on_snap.fan_mode) == "AUTO");

  // Between thi_fan_off and thi_fan_on -> holds ON (hysteresis prevents oscillation)
  r.thi = 73.0f;
  assert(ctrl.step(r, 4'000).fan_state == true);

  // <= thi_fan_off -> OFF
  r.thi = 72.0f;
  assert(ctrl.step(r, 5'000).fan_state == false);
}

void test_pump_spray_cooldown_and_fan_coactivation() {
  Thresholds t{};
  t.thi_fan_on = 75.0f;
  t.thi_fan_off = 72.0f;
  t.ammonia_pump_on = 25.0f;
  t.pump_spray_duration_sec = 15;
  t.pump_cooldown_min = 15;
  AutomationController ctrl(t);

  // High NH3 with low THI -> BOTH fan and pump activate immediately (no interlock holding pump)
  AggregatedReading r{};
  r.health = SensorHealth::OK;
  r.valid_nodes = 2;
  r.nh3_valid = true;
  r.ammonia_indicator = 30.0f;
  r.thi = 70.0f;

  ActuatorSnapshot spray1 = ctrl.step(r, 1'000);
  assert(spray1.fan_state == true);
  assert(spray1.pump_state == PumpState::ON);

  // Mid-spray (t = 10s) -> both fan and pump remain ON
  ActuatorSnapshot mid = ctrl.step(r, 10'000);
  assert(mid.fan_state == true);
  assert(mid.pump_state == PumpState::ON);

  // After 15s (1000 + 15000 = 16000) -> pump enters 15-min cooldown; high NH3 keeps fan ON
  ActuatorSnapshot cool = ctrl.step(r, 16'000);
  assert(cool.pump_state == PumpState::COOLDOWN);
  assert(cool.fan_state == true);

  // When NH3 drops to normal while THI is in deadband (never crossed thi_fan_on) -> fan turns OFF, cooldown holds
  r.ammonia_indicator = 10.0f;
  r.thi = 73.5f;
  ActuatorSnapshot settled = ctrl.step(r, 30'000);
  assert(settled.fan_state == false);
  assert(settled.pump_state == PumpState::COOLDOWN);

  // Still blocked during cooldown even if NH3 rises again (while fan co-activates for NH3)
  r.ammonia_indicator = 30.0f;
  r.thi = 70.0f;
  ActuatorSnapshot blocked_cool = ctrl.step(r, 60'000);
  assert(blocked_cool.pump_state == PumpState::COOLDOWN);
  assert(blocked_cool.fan_state == true);

  // After 15-min cooldown expires (16000 + 900000 = 916000) with high NH3 + low THI -> both ON again
  ActuatorSnapshot spray2 = ctrl.step(r, 916'000);
  assert(spray2.fan_state == true);
  assert(spray2.pump_state == PumpState::ON);

  // Let second spray finish, then test high THI alone -> fan ON, pump OFF
  assert(ctrl.step(r, 931'000).pump_state == PumpState::COOLDOWN);
  r.ammonia_indicator = 10.0f;
  r.thi = 76.0f;
  ActuatorSnapshot thi_only = ctrl.step(r, 1'832'000);
  assert(thi_only.fan_state == true);
  assert(thi_only.pump_state == PumpState::OFF);
}

void test_offline_automation_and_fault_safe_state() {
  AutomationController ctrl{};
  // No MQTT object is involved; local sensor loop keeps running and enforces safe state on fault.
  AggregatedReading fault{};
  fault.health = SensorHealth::FAULT;
  ActuatorSnapshot snap = ctrl.step(fault, 5'000);
  assert(snap.sensor_fault == true);
  assert(snap.fan_state == true); // Safe state ON
  assert(snap.pump_state == PumpState::OFF);
}

void test_mqtt_backoff_lwt_and_no_manual_fan() {
  MqttReconnectBackoff backoff(2'000, 30'000);
  assert(backoff.next_delay_ms() == 2'000);
  assert(backoff.next_delay_ms() == 4'000);
  assert(backoff.next_delay_ms() == 8'000);
  backoff.reset();
  assert(backoff.next_delay_ms() == 2'000);

  const std::string lwt = build_status_json("lwt-1", "master-01", "2026-12-07T00:00:00Z", "OFFLINE", "1.0.0-prod");
  const std::string online = build_status_json("on-1", "master-01", "2026-12-07T00:00:01Z", "ONLINE", "1.0.0-prod");
  assert(lwt.find("\"connection\":\"OFFLINE\"") != std::string::npos);
  assert(online.find("\"connection\":\"ONLINE\"") != std::string::npos);

  CommandRouter router("master-01");
  assert(router.classify_topic("dreamsheep/master-01/cmd/config") == CommandKind::CONFIG);
  assert(router.classify_topic("dreamsheep/master-01/cmd/ota") == CommandKind::OTA);
  assert(router.classify_topic("dreamsheep/master-01/cmd/fan") == CommandKind::REJECTED);

  // Deduplicate 128+ command IDs
  assert(router.mark_seen_if_new("cmd-1") == true);
  assert(router.mark_seen_if_new("cmd-1") == false);
}

void test_config_ack_and_power_cycle_persistence() {
  InMemoryThresholdStorage storage;
  Thresholds updated{2, 76.0f, 72.5f, 28.0f, 20, 10, 15};
  assert(validate_thresholds(updated));
  assert(storage.save(updated));

  Thresholds invalid = updated;
  invalid.thi_fan_off = 77.0f; // Invalid: >= thi_fan_on
  assert(!validate_thresholds(invalid));

  // Simulated power-cycle: new storage read + new AutomationController instance.
  Thresholds rebooted{};
  assert(storage.load(rebooted));
  AutomationController after_reboot(rebooted);
  assert(after_reboot.thresholds().version == 2);
  assert(std::fabs(after_reboot.thresholds().thi_fan_on - 76.0f) < 0.01f);

  const std::string ack = build_ack_json(
      "ack-1", "master-01", "2026-12-07T00:00:00Z", "cmd-cfg-1", "2", "CONFIG", "APPLIED", "thresholds updated");
  assert(ack.find("\"type\":\"CONFIG\"") != std::string::npos);
  assert(ack.find("\"status\":\"APPLIED\"") != std::string::npos);
  assert(ack.find("\"ref_id\":\"2\"") != std::string::npos);
}

void test_ota_checksum_rollback_and_confirm() {
  const std::vector<uint8_t> image = {'D', 'S', '-', 'F', 'W', '-', '2', '.', '0'};
  const std::string valid_sha = Sha256::hash_bytes(image.data(), image.size());

  OtaStateMachine ota("1.0.0");
  std::string err;

  // Checksum mismatch rejected without changing active slot.
  OtaRequest bad_req{"rel-1", "2.0.0", "https://example.supabase.co/storage/v1/object/sign/fw.bin", std::string(64, '0')};
  assert(!ota.stage_image(bad_req, image.data(), image.size(), err));
  assert(ota.running_version() == "1.0.0");

  // Valid OTA stages into inactive slot, then fails boot check -> rolls back to 1.0.0.
  OtaRequest good_req{"rel-2", "2.0.0", "https://example.supabase.co/storage/v1/object/sign/fw.bin", valid_sha};
  assert(ota.stage_image(good_req, image.data(), image.size(), err));
  assert(ota.running_version() == "2.0.0");
  assert(ota.pending_verify() == true);
  assert(ota.rollback_if_unconfirmed() == true);
  assert(ota.running_version() == "1.0.0");

  // Re-stage and confirm healthy boot.
  assert(ota.stage_image(good_req, image.data(), image.size(), err));
  ota.confirm_boot_valid();
  assert(!ota.pending_verify());
  assert(ota.running_version() == "2.0.0");
  assert(ota.rollback_if_unconfirmed() == false);
}

void test_telemetry_payload_contract() {
  AggregatedReading r{SensorHealth::OK, 2, 29.1f, 70.0f, 67.9f, 8.5f, true};
  ActuatorSnapshot s{false, "AUTO", PumpState::OFF, false, false};
  const std::string tel = build_telemetry_json("m-1", "master-01", "2026-12-07T00:00:00Z", r, s, 2);
  assert(tel.find("\"fan_mode\":\"AUTO\"") != std::string::npos);
  assert(tel.find("\"pump_state\":\"OFF\"") != std::string::npos);
  assert(tel.find("interlock") == std::string::npos);
  assert(tel.find("\"ammonia_indicator\":8.50") != std::string::npos);
}

void test_nh3_calibration_conversion() {
  // Clean-air / baseline voltage (~0.50V) -> 0.0 ppm
  const float clean_ppm = compute_nh3_ppm_from_voltage(0.50f);
  assert(is_valid_nh3(clean_ppm));
  assert(std::fabs(clean_ppm) < 0.01f);

  // Clean-air ADC near R0 (~0.588V / ADC 730) -> ~0 ppm
  const float r0_ppm = compute_nh3_ppm_from_adc(730);
  assert(is_valid_nh3(r0_ppm));
  assert(r0_ppm >= 0.0f && r0_ppm < 0.1f);

  // Warning threshold range (~1.11V / ADC 1378) -> ~19..22 ppm
  const float warn_v_ppm = compute_nh3_ppm_from_voltage(1.11f);
  const float warn_adc_ppm = compute_nh3_ppm_from_adc(1378);
  assert(is_valid_nh3(warn_v_ppm));
  assert(is_valid_nh3(warn_adc_ppm));
  assert(warn_v_ppm >= 19.0f && warn_v_ppm <= 22.0f);
  assert(warn_adc_ppm >= 19.0f && warn_adc_ppm <= 22.0f);

  // Saturated high voltage (3.29V, 3.30V / ADC 4095) -> clamped to kNh3MaxRaw (300.0f)
  const float sat_329 = compute_nh3_ppm_from_voltage(3.29f);
  const float sat_330 = compute_nh3_ppm_from_voltage(3.30f);
  const float sat_adc = compute_nh3_ppm_from_adc(4095);
  assert(is_valid_nh3(sat_329) && std::fabs(sat_329 - kNh3MaxRaw) < 0.01f);
  assert(is_valid_nh3(sat_330) && std::fabs(sat_330 - kNh3MaxRaw) < 0.01f);
  assert(is_valid_nh3(sat_adc) && std::fabs(sat_adc - kNh3MaxRaw) < 0.01f);

  // Invalid inputs -> -1.0f (!is_valid_nh3)
  assert(!is_valid_nh3(compute_nh3_ppm_from_voltage(std::numeric_limits<float>::quiet_NaN())));
  assert(!is_valid_nh3(compute_nh3_ppm_from_voltage(-0.5f)));
  assert(!is_valid_nh3(compute_nh3_ppm_from_adc(-1)));
  assert(!is_valid_nh3(compute_nh3_ppm_from_adc(5000)));
}

} // namespace

int main() {
  test_sensor_valid_and_invalid();
  test_espnow_connect_timeout_and_reconnect();
  test_thi_thresholds_and_hysteresis();
  test_pump_spray_cooldown_and_fan_coactivation();
  test_offline_automation_and_fault_safe_state();
  test_mqtt_backoff_lwt_and_no_manual_fan();
  test_config_ack_and_power_cycle_persistence();
  test_ota_checksum_rollback_and_confirm();
  test_telemetry_payload_contract();
  test_nh3_calibration_conversion();
  std::cout << "ALL_FIRMWARE_CORE_TESTS_PASSED (10 suites)" << std::endl;
  return 0;
}
