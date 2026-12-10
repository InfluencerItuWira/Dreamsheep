import test from "node:test";
import assert from "node:assert/strict";
import { createStore, createWorker, validateEnvelope } from "../src/worker.mjs";

const message = { schema_version: 1, message_id: "m-1", device_id: "master-01", timestamp: "2026-12-04T00:00:00Z", type: "telemetry", payload: { temperature_c: 28 } };

test("validates envelope and rejects topic identity errors", () => {
  assert.deepEqual(validateEnvelope(message), message);
  assert.throws(() => validateEnvelope({ ...message, schema_version: 2 }), /Invalid MQTT envelope/);
});

test("spool deduplicates message ids", async () => {
  const store = createStore();
  await store.enqueue(message, "dreamsheep/master-01/telemetry");
  await store.enqueue(message, "dreamsheep/master-01/telemetry");
  assert.equal(store.pending().length, 1);
  await store.close();
});
