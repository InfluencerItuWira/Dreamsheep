import test from "node:test";
import assert from "node:assert/strict";
import { createSupabaseBridgeApi } from "../src/supabase.mjs";
import { createWahaNotifier, evaluateTelemetryConditions, formatCommandFailedAlert, normalizeWhatsAppChatId, runDeviceOfflineCheck } from "../src/alerts.mjs";
import { createWorker } from "../src/worker.mjs";

test("evaluateTelemetryConditions detects THI critical, temp, humidity, ammonia, and faults", () => {
  const conditions = evaluateTelemetryConditions(
    {
      device_id: "master-01",
      payload: { thi: 81.5, temperature_c: 31.2, humidity_percent: 88, ammonia_indicator: 27, sensor_fault: true, relay_fault: false },
    },
    { ammonia_pump_on: 25 },
  );
  const byType = Object.fromEntries(conditions.map((c) => [c.alertType, c]));
  assert.equal(byType.THI_CRITICAL.active, true);
  assert.equal(byType.THI_CRITICAL.category, "barn");
  assert.equal(byType.THI_CRITICAL.severity, "CRITICAL");
  assert.equal(byType.THI_CRITICAL.message.includes("*"), false);
  assert.match(byType.THI_CRITICAL.waText, /\*PERINGATAN KANDANG — THI KRITIS\*/);
  assert.match(byType.THI_CRITICAL.waText, /WIB/);
  assert.match(byType.THI_CRITICAL.recoveryWaText, /\*KANDANG KEMBALI NORMAL\*/);
  assert.doesNotMatch(byType.THI_CRITICAL.recoveryWaText, /\n\n\n/);
  assert.equal(byType.TEMP_HIGH.active, true);
  assert.equal(byType.TEMP_HIGH.category, "barn");
  assert.equal(byType.HUMIDITY_HIGH.active, true);
  assert.equal(byType.AMMONIA_HIGH.active, true);
  assert.equal(byType.SENSOR_FAULT.active, true);
  assert.equal(byType.SENSOR_FAULT.category, "system");
  assert.match(byType.SENSOR_FAULT.waText, /\*ALERT SISTEM — FAULT SENSOR\*/);
  assert.equal(byType.RELAY_FAULT.active, false);
  assert.equal(byType.RELAY_FAULT.category, "system");

  const cmdAlert = formatCommandFailedAlert({ device_id: "master-01", actuator: "fan", command_id: "c-99", status: "FAILED" }, "2026-12-06T05:25:00Z");
  assert.equal(cmdAlert.message.includes("*"), false);
  assert.match(cmdAlert.waText, /\*ALERT SISTEM — COMMAND GAGAL\*/);
  assert.match(cmdAlert.waText, /WIB/);
});

test("normalizeWhatsAppChatId handles 08 and 62 formats and rejects invalid numbers", () => {
  assert.equal(normalizeWhatsAppChatId("081234567890"), "6281234567890@c.us");
  assert.equal(normalizeWhatsAppChatId("+62 812-3456-7890"), "6281234567890@c.us");
  assert.equal(normalizeWhatsAppChatId("6281234567890@c.us"), "6281234567890@c.us");
  assert.equal(normalizeWhatsAppChatId("1234"), null);
});

test("createWahaNotifier sends X-Api-Key and retries failed delivery", async () => {
  let calls = 0;
  const notifier = createWahaNotifier({
    wahaUrl: "http://127.0.0.1:3000",
    apiKey: "waha-secret",
    session: "default",
    retryDelaysMs: [20],
    logger: { error() {} },
    fetchImpl: async (url, init) => {
      calls += 1;
      assert.equal(url, "http://127.0.0.1:3000/api/sendText");
      assert.equal(init.headers["X-Api-Key"], "waha-secret");
      const body = JSON.parse(init.body);
      assert.equal(body.chatId, "6281234567890@c.us");
      if (calls === 1) return { ok: false, status: 503, text: async () => "busy" };
      return { ok: true, status: 201, text: async () => "{}" };
    },
  });

  const first = await notifier.notify([{ id: "u-1", username: "admin", whatsapp_number: "081234567890" }], "alert!");
  assert.equal(first.failed, 1);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(calls, 2);
  notifier.close();
});

test("createSupabaseBridgeApi syncs alert open, cooldown, and recovery", async () => {
  const requests = [];
  let openAlerts = [];
  let latestAlerts = [];
  const api = createSupabaseBridgeApi({
    url: "https://db.example",
    serviceRoleKey: "secret",
    fetchImpl: async (url, init = {}) => {
      requests.push({ url, method: init.method || "GET", body: init.body ? JSON.parse(init.body) : null });
      if (url.includes("/rest/v1/alerts?device_id=eq.master-01&alert_type=eq.") && url.includes("state=eq.OPEN")) {
        return { ok: true, status: 200, text: async () => JSON.stringify(openAlerts) };
      }
      if (url.includes("/rest/v1/alerts?device_id=eq.master-01&alert_type=eq.") && url.includes("order=opened_at.desc")) {
        return { ok: true, status: 200, text: async () => JSON.stringify(latestAlerts) };
      }
      if (url.endsWith("/rest/v1/alerts") && init.method === "POST") {
        const created = { id: "alert-1", ...JSON.parse(init.body) };
        if (created.alert_type === "THI_CRITICAL") {
          openAlerts = [created];
          latestAlerts = [created];
        }
        return { ok: true, status: 201, text: async () => JSON.stringify([created]) };
      }
      if (url.includes("/rest/v1/alerts?id=eq.alert-1") && init.method === "PATCH") {
        const patched = { ...openAlerts[0], ...JSON.parse(init.body) };
        openAlerts = [];
        return { ok: true, status: 200, text: async () => JSON.stringify([patched]) };
      }
      if (url.includes("/rest/v1/devices?")) {
        return { ok: true, status: 200, text: async () => JSON.stringify([{ id: "master-01", farm_id: "farm-1" }]) };
      }
      if (url.includes("/rest/v1/farm_members?")) {
        return { ok: true, status: 200, text: async () => JSON.stringify([{ user_id: "farmer-1" }, { user_id: "farmer-2" }]) };
      }
      if (url.includes("/rest/v1/profiles?")) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify([
            { id: "admin-1", username: "admin", role: "admin", whatsapp_number: "6281111111111", receive_wa_alerts: true },
            { id: "farmer-1", username: "fahmi", role: "farmer", whatsapp_number: "6282222222222", receive_wa_alerts: true },
            { id: "farmer-2", username: "anomalindra", role: "farmer", whatsapp_number: "081111111111", receive_wa_alerts: true },
          ]),
        };
      }
      if (url.endsWith("/rest/v1/notifications") && init.method === "POST") {
        return { ok: true, status: 201, text: async () => "" };
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });

  const opened = await api.syncAlertCondition({
    deviceId: "master-01",
    alertType: "THI_CRITICAL",
    active: true,
    severity: "CRITICAL",
    title: "THI Kritis",
    message: "THI 82",
    nowIso: "2026-12-06T04:00:00Z",
  });
  assert.equal(opened.action, "OPENED");
  assert.equal(opened.category, "barn");
  assert.deepEqual(opened.waRecipients.map((r) => r.username), ["admin", "fahmi"]);

  const sysAlert = await api.syncAlertCondition({
    deviceId: "master-01",
    alertType: "COMMAND_FAILED",
    active: true,
    severity: "WARNING",
    title: "Command Gagal",
    message: "Command failed",
    bypassCooldown: true,
    nowIso: "2026-12-06T04:00:10Z",
  });
  assert.equal(sysAlert.action, "OPENED");
  assert.equal(sysAlert.category, "system");
  assert.deepEqual(sysAlert.waRecipients.map((r) => r.username), ["admin"]);

  const sensorFault = await api.syncAlertCondition({
    deviceId: "master-01",
    alertType: "SENSOR_FAULT",
    active: true,
    severity: "CRITICAL",
    title: "Fault Sensor",
    message: "Sensor fault",
    bypassCooldown: true,
    nowIso: "2026-12-06T04:00:20Z",
  });
  assert.equal(sensorFault.category, "system");
  assert.deepEqual(sensorFault.waRecipients.map((r) => r.username), ["admin"]);

  const recovered = await api.syncAlertCondition({
    deviceId: "master-01",
    alertType: "THI_CRITICAL",
    active: false,
    severity: "CRITICAL",
    title: "THI Kritis",
    message: "THI 68",
    nowIso: "2026-12-06T04:01:00Z",
  });
  assert.equal(recovered.action, "RECOVERED");
  assert.equal(recovered.category, "barn");
  assert.deepEqual(recovered.waRecipients.map((r) => r.username), ["admin", "fahmi"]);

  const cooldownBlocked = await api.syncAlertCondition({
    deviceId: "master-01",
    alertType: "THI_CRITICAL",
    active: true,
    severity: "CRITICAL",
    title: "THI Kritis",
    message: "THI 83",
    cooldownMin: 15,
    nowIso: "2026-12-06T04:05:00Z",
  });
  assert.equal(cooldownBlocked.action, "COOLDOWN");
});

test("worker invokes onCommandUpdate and onTelemetryPersisted without blocking spool", async () => {
  const updates = [];
  const persistedHooks = [];
  const worker = createWorker({
    brokerUrl: "mqtt://unused",
    spoolFile: ":memory:",
    publish: async () => {},
    persist: async () => {},
    onTelemetryPersisted: async (msg) => {
      persistedHooks.push(msg.message_id);
      throw new Error("alert failure should not block spool");
    },
    onCommandUpdate: async (cmd) => {
      updates.push(cmd.status);
    },
  });

  await worker.ingest(
    "dreamsheep/master-01/telemetry",
    JSON.stringify({ schema_version: 1, message_id: "m-99", device_id: "master-01", timestamp: "2026-12-06T04:00:00Z", type: "telemetry", payload: { thi: 70 } }),
  );
  assert.equal(worker.pendingCount(), 0);
  assert.deepEqual(persistedHooks, ["m-99"]);

  const now = Date.now();
  worker.createCommand({ commandId: "cmd-99", deviceId: "master-01", actuator: "fan", payload: { state: true }, now });
  await worker.sendCommand("cmd-99", now + 100);
  await worker.ingest(
    "dreamsheep/master-01/ack",
    JSON.stringify({ schema_version: 1, message_id: "ack-99", device_id: "master-01", timestamp: new Date().toISOString(), type: "ack", payload: { command_id: "cmd-99", status: "APPLIED" } }),
  );
  assert.deepEqual(updates, ["SENT", "APPLIED"]);
  await worker.close();
});

test("runDeviceOfflineCheck opens DEVICE_OFFLINE and notifies admin WA after 5m silence, then recovers", async () => {
  let now = Date.parse("2026-12-15T06:10:00Z");
  let deviceRow = { id: "master-01", connection: "ONLINE", last_seen_at: "2026-12-15T06:00:00Z" }; // 10m old
  const connectionUpdates = [];
  const alertSyncCalls = [];
  const waSent = [];
  let openState = false;

  const bridgeApi = {
    async listDevices() { return [deviceRow]; },
    async updateDeviceConnection(id, conn) {
      connectionUpdates.push({ id, conn });
      deviceRow = { ...deviceRow, connection: conn };
    },
    async syncAlertCondition(params) {
      alertSyncCalls.push(params);
      if (params.active && !openState) {
        openState = true;
        return { action: "OPENED", category: "system", waRecipients: [{ username: "admin", whatsapp_number: "62811" }] };
      }
      if (!params.active && openState) {
        openState = false;
        return { action: "RECOVERED", category: "system", waRecipients: [{ username: "admin", whatsapp_number: "62811" }] };
      }
      return { action: "NONE" };
    },
  };
  const waha = {
    async notify(recipients, text) {
      waSent.push({ recipients, text });
      return { sent: recipients.length, failed: 0 };
    },
  };

  const resOffline = await runDeviceOfflineCheck({ bridgeApi, waha, nowFn: () => now, logger: { log: () => {} } });
  assert.deepEqual(resOffline, [{ deviceId: "master-01", state: "OFFLINE", action: "OPENED" }]);
  assert.deepEqual(connectionUpdates, [{ id: "master-01", conn: "OFFLINE" }]);
  assert.equal(alertSyncCalls[0].alertType, "DEVICE_OFFLINE");
  assert.equal(alertSyncCalls[0].category, "system");
  assert.equal(waSent.length, 1);
  assert.match(waSent[0].text, /PERANGKAT OFFLINE/);

  // Telemetry resumes -> recovers and sends recovery WA
  deviceRow = { id: "master-01", connection: "ONLINE", last_seen_at: "2026-12-15T06:09:40Z" };
  const resOnline = await runDeviceOfflineCheck({ bridgeApi, waha, nowFn: () => now, logger: { log: () => {} } });
  assert.deepEqual(resOnline, [{ deviceId: "master-01", state: "ONLINE", action: "RECOVERED" }]);
  assert.equal(waSent.length, 2);
  assert.match(waSent[1].text, /\*SISTEM KEMBALI NORMAL\*/);
});
