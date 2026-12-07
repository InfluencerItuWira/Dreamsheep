import test from "node:test";
import assert from "node:assert/strict";
import { TOPIC, validateEnvelope } from "../src/worker.mjs";

test("local MQTT contract accepts telemetry topic and envelope", () => {
  const topic = "dreamsheep/master-01/telemetry";
  const match = TOPIC.exec(topic);
  assert.equal(match?.[1], "master-01");
  assert.equal(match?.[2], "telemetry");
  assert.equal(validateEnvelope({ schema_version: 1, message_id: "local-1", device_id: "master-01", timestamp: "2026-12-04T00:00:00Z", type: "telemetry", payload: { thi: 72 } }).device_id, "master-01");
});
