import test from "node:test";
import assert from "node:assert/strict";
import { createSupabaseBridgeApi } from "../src/supabase.mjs";

test("syncAlertCondition enforces 1-hour reminder while OPEN and one-time recovery", async () => {
  let openAlerts = [];
  let latestAlerts = [];

  const api = createSupabaseBridgeApi({
    url: "https://db.example",
    serviceRoleKey: "secret",
    fetchImpl: async (url, init = {}) => {
      if (url.includes("/rest/v1/alerts?") && url.includes("state=eq.OPEN")) {
        return { ok: true, status: 200, text: async () => JSON.stringify(openAlerts) };
      }
      if (url.includes("/rest/v1/alerts?") && url.includes("order=opened_at.desc")) {
        return { ok: true, status: 200, text: async () => JSON.stringify(latestAlerts) };
      }
      if (url.endsWith("/rest/v1/alerts") && init.method === "POST") {
        const created = { id: "alert-1", ...JSON.parse(init.body) };
        openAlerts = [created];
        latestAlerts = [created];
        return { ok: true, status: 201, text: async () => JSON.stringify([created]) };
      }
      if (url.includes("/rest/v1/alerts?id=eq.alert-1") && init.method === "PATCH") {
        const body = JSON.parse(init.body);
        const patched = { ...openAlerts[0], ...body };
        openAlerts = body.state === "RECOVERED" ? [] : [patched];
        latestAlerts = [patched];
        return { ok: true, status: 200, text: async () => JSON.stringify([patched]) };
      }
      if (url.includes("/rest/v1/devices?")) {
        return { ok: true, status: 200, text: async () => JSON.stringify([{ id: "master-01", farm_id: "farm-1" }]) };
      }
      if (url.includes("/rest/v1/farm_members?")) {
        return { ok: true, status: 200, text: async () => JSON.stringify([{ user_id: "farmer-1" }]) };
      }
      if (url.includes("/rest/v1/profiles?")) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify([
            { id: "admin-1", username: "admin", role: "admin", whatsapp_number: "6281111111111", receive_wa_alerts: true },
            { id: "farmer-1", username: "fahmi", role: "farmer", whatsapp_number: "6282222222222", receive_wa_alerts: true },
          ]),
        };
      }
      if (url.endsWith("/rest/v1/notifications") && init.method === "POST") {
        return { ok: true, status: 201, text: async () => "" };
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });

  // 1. Masuk kondisi darurat -> kirim alert pertama
  const opened = await api.syncAlertCondition({
    deviceId: "master-01",
    alertType: "THI_CRITICAL",
    active: true,
    severity: "CRITICAL",
    title: "THI Kritis",
    message: "THI 82",
    cooldownMin: 60,
    nowIso: "2026-12-16T04:00:00Z",
  });
  assert.equal(opened.action, "OPENED");

  // 2. Masih darurat setelah 30 menit -> ditahan (tidak spam)
  const suppressed = await api.syncAlertCondition({
    deviceId: "master-01",
    alertType: "THI_CRITICAL",
    active: true,
    severity: "CRITICAL",
    title: "THI Kritis",
    message: "THI 82.5",
    cooldownMin: 60,
    nowIso: "2026-12-16T04:30:00Z",
  });
  assert.equal(suppressed.action, "ALREADY_OPEN");

  // 3. Masih darurat setelah 60 menit -> kirim pengingat 1 jam
  const reminded = await api.syncAlertCondition({
    deviceId: "master-01",
    alertType: "THI_CRITICAL",
    active: true,
    severity: "CRITICAL",
    title: "THI Kritis",
    message: "THI 83.0",
    cooldownMin: 60,
    nowIso: "2026-12-16T05:00:00Z",
  });
  assert.equal(reminded.action, "REMINDED");

  // 4. Kembali normal -> kirim recovery 1 kali saja
  const recovered = await api.syncAlertCondition({
    deviceId: "master-01",
    alertType: "THI_CRITICAL",
    active: false,
    severity: "CRITICAL",
    title: "THI Kritis",
    message: "THI 75.0",
    cooldownMin: 60,
    nowIso: "2026-12-16T05:10:00Z",
  });
  assert.equal(recovered.action, "RECOVERED");

  // 5. Tetap normal 2 jam kemudian -> tidak mengirim ulang notifikasi normal
  const stayNormal = await api.syncAlertCondition({
    deviceId: "master-01",
    alertType: "THI_CRITICAL",
    active: false,
    severity: "CRITICAL",
    title: "THI Kritis",
    message: "THI 74.0",
    cooldownMin: 60,
    nowIso: "2026-12-16T07:10:00Z",
  });
  assert.equal(stayNormal.action, "NONE");
});
