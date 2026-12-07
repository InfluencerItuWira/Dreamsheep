import test from "node:test";
import assert from "node:assert/strict";
import { createSupabasePersistence } from "../src/supabase.mjs";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const deviceId = process.env.SMOKE_DEVICE_ID;

test("live Supabase telemetry insert rejects unknown device", { skip: !url || !key, timeout: 15000 }, async () => {
  const persist = createSupabasePersistence({ url, serviceRoleKey: key });
  await assert.rejects(
    persist({ device_id: "local-test-device", message_id: crypto.randomUUID(), timestamp: new Date().toISOString(), payload: { sequence: 0, thi: 68 } }),
    /Supabase telemetry write failed/,
  );
});

test("live Supabase telemetry insert accepts registered device", { skip: !url || !key || !deviceId, timeout: 15000 }, async () => {
  const persist = createSupabasePersistence({ url, serviceRoleKey: key });
  await persist({ device_id: deviceId, message_id: crypto.randomUUID(), timestamp: new Date().toISOString(), payload: { sequence: 0, temperature_c: 29, humidity_percent: 70, thi: 68 } });
});
