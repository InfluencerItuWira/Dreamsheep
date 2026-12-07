import test from "node:test";
import assert from "node:assert/strict";
import { createWorker } from "../src/worker.mjs";

const message = { schema_version: 1, message_id: "integration-1", device_id: "master-01", timestamp: "2026-12-04T00:00:00Z", type: "telemetry", payload: { temperature_c: 29 } };

test("failed persistence stays in spool and replay retries it", async () => {
  let attempts = 0;
  const worker = createWorker({ brokerUrl: "mqtt://unused", spoolFile: ":memory:", persist: async () => { attempts += 1; if (attempts === 1) throw new Error("temporary outage"); } });
  await worker.ingest("dreamsheep/master-01/telemetry", JSON.stringify(message));
  assert.equal(worker.pendingCount(), 1);
  await worker.replay();
  assert.equal(worker.pendingCount(), 0);
  assert.equal(attempts, 2);
  await worker.close();
});
