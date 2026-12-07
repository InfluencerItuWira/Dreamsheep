import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const smokeEnv = Object.fromEntries(
  readFileSync(new URL("../../.env.smoke.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim() && !line.trim().startsWith("#"))
    .map((line) => {
      const index = line.indexOf("=");
      return [line.slice(0, index).trim(), line.slice(index + 1).trim().replace(/^['\"]|['\"]$/g, "")];
    }),
);
const env = { ...smokeEnv, ...process.env };

for (const key of [
  "SUPABASE_URL",
  "SUPABASE_PUBLISHABLE_KEY",
  "SMOKE_ADMIN_USERNAME",
  "SMOKE_ADMIN_PASSWORD",
  "SMOKE_FARMER_USERNAME",
  "SMOKE_FARMER_PASSWORD",
]) {
  assert.ok(env[key], `missing ${key}`);
}

const client = createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY);

async function login(username, password) {
  const { data, error } = await client.auth.signInWithPassword({
    email: `${username}@dreamsheep.local`,
    password,
  });
  assert.ifError(error);
  assert.ok(data.user?.id);
  return data.user.id;
}

const adminId = await login(
  env.SMOKE_ADMIN_USERNAME,
  env.SMOKE_ADMIN_PASSWORD,
);

const { data: admin, error: adminError } = await client
  .from("profiles")
  .select("id, username, role, is_active")
  .eq("id", adminId)
  .single();

assert.ifError(adminError);
assert.equal(admin.role, "admin");
assert.equal(admin.is_active, true);

await client.auth.signOut();

const farmerId = await login(
  env.SMOKE_FARMER_USERNAME,
  env.SMOKE_FARMER_PASSWORD,
);

const { data: farmer, error: farmerError } = await client
  .from("profiles")
  .select("id, username, role, is_active")
  .eq("id", farmerId)
  .single();

assert.ifError(farmerError);
assert.equal(farmer.role, "farmer");
assert.equal(farmer.is_active, true);

const { data: telemetry, error: telemetryError } = await client
  .from("telemetry")
  .select("id, device_id, recorded_at")
  .order("recorded_at", { ascending: false })
  .limit(1);

assert.ifError(telemetryError);
assert.ok(Array.isArray(telemetry));

const { data: thresholds, error: thresholdError } = await client
  .from("thresholds_config")
  .select("version,thi_fan_on, thi_fan_off")
  .eq("id", true)
  .single();

assert.ifError(thresholdError);
assert.ok(thresholds.thi_fan_off < thresholds.thi_fan_on);

const { data: farmerWriteRows, error: farmerWriteError } = await client
  .from("thresholds_config")
  .update({ version: thresholds.version + 1 })
  .eq("id", true)
  .select("id");

assert.ifError(farmerWriteError);
assert.equal(farmerWriteRows.length, 0, "farmer must not update thresholds");

await client.auth.signOut();

console.log("Supabase smoke test passed");
