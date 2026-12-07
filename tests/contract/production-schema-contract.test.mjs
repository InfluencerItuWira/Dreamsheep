import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const sql = readFileSync(new URL("../../supabase/migrations/202612040001_production_core.sql", import.meta.url), "utf8");
for (const required of ["create table public.profiles", "create table public.devices", "create table public.telemetry", "create table public.commands", "alter table public.devices enable row level security", "create policy commands_create"]) {
  assert.ok(sql.includes(required), `missing schema contract: ${required}`);
}
assert.match(sql, /expires_at timestamptz not null default \(now\(\) \+ interval '30 seconds'\)/);
console.log("production schema contract passed");
