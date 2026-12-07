import test from "node:test";
import assert from "node:assert/strict";
import { createSupabasePersistence } from "../src/supabase.mjs";

test("Supabase persistence sends telemetry with service-role headers", async () => {
  let request;
  const persist = createSupabasePersistence({ url: "https://db.example", serviceRoleKey: "secret", fetchImpl: async (...args) => { request = args; return { ok: true }; } });
  await persist({ device_id: "master-01", message_id: "m-1", timestamp: "2026-12-04T00:00:00Z", payload: { thi: 72 } });
  assert.equal(request[0], "https://db.example/rest/v1/telemetry");
  assert.equal(request[1].headers.apikey, "secret");
  const body = JSON.parse(request[1].body);
  assert.equal(body.message_id, "m-1");
  assert.equal(body.sequence, 0);
  assert.equal(body.thi, 72);
  assert.deepEqual(body.payload, { thi: 72 });
});
