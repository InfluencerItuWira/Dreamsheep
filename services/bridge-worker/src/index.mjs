import { readFileSync } from "node:fs";
import { createWorker } from "./worker.mjs";
import { createSupabaseBridgeApi, createSupabaseHistoryWriter, createSupabasePersistence } from "./supabase.mjs";
import { createWahaNotifier, evaluateTelemetryConditions, formatCommandFailedAlert, runDeviceOfflineCheck } from "./alerts.mjs";
import { createFirebaseAuthClient, createFirebaseHistorySync, createFirebaseToMqttBridge } from "./firebase-bridge.mjs";
import { startHealthServer } from "./health.mjs";

const env = Object.fromEntries(process.argv.slice(2).filter((value) => value.includes("=")).map((value) => value.split(/=(.*)/s, 2)));
const config = { ...process.env, ...env };

const bridgeApi = createSupabaseBridgeApi({ url: config.SUPABASE_URL, serviceRoleKey: config.SUPABASE_SERVICE_ROLE_KEY });
const waha = createWahaNotifier({
  wahaUrl: config.WAHA_URL || "",
  apiKey: config.WAHA_API_KEY || "",
  session: config.WAHA_SESSION || "default",
});

async function handleTelemetryPersisted(message) {
  await bridgeApi.updateDeviceSeen(message.device_id, message.timestamp);
  const thresholds = await bridgeApi.getThresholds();
  const cooldownMin = Number(thresholds.alert_cooldown_min ?? 60);
  const conditions = evaluateTelemetryConditions(message, thresholds);
  for (const cond of conditions) {
    const result = await bridgeApi.syncAlertCondition({
      deviceId: message.device_id,
      alertType: cond.alertType,
      category: cond.category,
      active: cond.active,
      severity: cond.severity,
      title: cond.title,
      message: cond.message,
      cooldownMin,
      nowIso: message.timestamp,
    });
    if (result.action === "OPENED") {
      const delivery = await waha.notify(result.waRecipients, cond.waText || result.body);
      console.log(`WAHA alert: type=${cond.alertType} action=OPENED category=${result.category} sent=${delivery.sent} failed=${delivery.failed}`);
    } else if (result.action === "REMINDED") {
      const delivery = await waha.notify(result.waRecipients, cond.reminderWaText || cond.waText || result.body);
      console.log(`WAHA alert: type=${cond.alertType} action=REMINDED category=${result.category} sent=${delivery.sent} failed=${delivery.failed}`);
    } else if (result.action === "RECOVERED" && cond.recoveryWaText) {
      const delivery = await waha.notify(result.waRecipients, cond.recoveryWaText);
      console.log(`WAHA alert: type=${cond.alertType} action=RECOVERED category=${result.category} sent=${delivery.sent} failed=${delivery.failed}`);
    }
  }
}

async function handleCommandUpdate(command, previous) {
  const patch = { status: command.status };
  if (command.sent_at) patch.sent_at = new Date(command.sent_at).toISOString();
  if (command.status === "APPLIED") patch.applied_at = new Date(command.applied_at || Date.now()).toISOString();
  await bridgeApi.updateCommandRow(command.command_id, patch);

  const wasActive = previous && ["PENDING", "SENT", "ACKNOWLEDGED"].includes(previous.status);
  if (command.status === "FAILED" || (command.status === "EXPIRED" && wasActive && previous.status === "SENT")) {
    const formatted = formatCommandFailedAlert(command);
    const result = await bridgeApi.syncAlertCondition({
      deviceId: command.device_id,
      alertType: "COMMAND_FAILED",
      category: "system",
      active: true,
      severity: "WARNING",
      title: formatted.title,
      message: formatted.message,
      bypassCooldown: true,
    });
    if (result.action === "OPENED") {
      const delivery = await waha.notify(result.waRecipients, formatted.waText);
      console.log(`WAHA alert: type=COMMAND_FAILED action=OPENED category=${result.category} sent=${delivery.sent} failed=${delivery.failed}`);
    }
  }
}

const worker = createWorker({
  brokerUrl: config.MQTT_URL || "mqtt://127.0.0.1:1883",
  mqttOptions: {
    username: config.MQTT_USERNAME,
    password: config.MQTT_PASSWORD,
    ...(config.MQTT_CA_FILE ? { ca: readFileSync(config.MQTT_CA_FILE) } : {}),
    rejectUnauthorized: config.MQTT_TLS_VERIFY !== "false",
  },
  spoolFile: config.SPOOL_FILE || "./data/bridge-spool.json",
  persist: createSupabasePersistence({ url: config.SUPABASE_URL, serviceRoleKey: config.SUPABASE_SERVICE_ROLE_KEY }),
  onTelemetryPersisted: handleTelemetryPersisted,
  onCommandUpdate: handleCommandUpdate,
});

const firebaseEnabled = config.FIREBASE_BRIDGE_ENABLED === "true" && Boolean(config.FIREBASE_DATABASE_URL) && Boolean(config.FIREBASE_API_KEY);
const firebaseAuth = firebaseEnabled
  ? createFirebaseAuthClient({ apiKey: config.FIREBASE_API_KEY })
  : null;

const firebaseBridge = firebaseEnabled
  ? createFirebaseToMqttBridge({
      databaseUrl: config.FIREBASE_DATABASE_URL,
      apiKey: config.FIREBASE_API_KEY,
      auth: firebaseAuth,
      rootPath: config.FIREBASE_ROOT_PATH || "/Dream-Sheep",
      deviceId: config.FIREBASE_DEVICE_ID || "master-01",
      pollIntervalMs: Number(config.FIREBASE_POLL_INTERVAL_MS || 30_000),
      maxInitialStaleMs: Number(config.FIREBASE_MAX_INITIAL_STALE_MS || 300_000),
      publish: (topic, envelope) => worker.publishMessage(topic, envelope),
    })
  : null;

const firebaseHistory = (firebaseEnabled && config.FIREBASE_HISTORY_ENABLED !== "false")
  ? createFirebaseHistorySync({
      databaseUrl: config.FIREBASE_DATABASE_URL,
      apiKey: config.FIREBASE_API_KEY,
      auth: firebaseAuth,
      rootPath: config.FIREBASE_ROOT_PATH || "/Dream-Sheep",
      deviceId: config.FIREBASE_DEVICE_ID || "master-01",
      pollIntervalMs: Number(config.FIREBASE_HISTORY_POLL_INTERVAL_MS || 60_000),
      persistRows: createSupabaseHistoryWriter({ url: config.SUPABASE_URL, serviceRoleKey: config.SUPABASE_SERVICE_ROLE_KEY }),
    })
  : null;

const health = startHealthServer({
  port: Number(config.HEALTH_PORT || 8080),
  host: config.HEALTH_HOST || "127.0.0.1",
  getStatus: () => ({
    ok: true,
    service: "bridge-worker",
    pending: worker.pendingCount?.() ?? 0,
    firebaseBridge: firebaseBridge ? firebaseBridge.getStatus() : { enabled: false },
    firebaseHistory: firebaseHistory ? firebaseHistory.getStatus() : { enabled: false },
  }),
  commandToken: config.HEALTH_COMMAND_TOKEN,
  getCommand: async (id) => worker.commandStatus(id) || await bridgeApi.getCommandRow(id),
});

await worker.start();
await worker.replay();
if (firebaseBridge) {
  await firebaseBridge.start();
  console.log("Firebase RTDB -> MQTT bridge aktif");
}
if (firebaseHistory) {
  await firebaseHistory.start();
  console.log("Firebase History -> Supabase sync aktif");
}

let polling = false;
async function pollCommands() {
  if (polling) return;
  polling = true;
  try {
    await worker.tickCommands();
    await bridgeApi.expireStaleCommands();
    const pendingRows = await bridgeApi.fetchPendingCommands();
    for (const row of pendingRows) {
      if (worker.commandStatus(row.id)) continue;
      const normalizedPayload = row.actuator === "fan"
        ? { ...row.payload, state: typeof row.payload?.state === "boolean" ? row.payload.state : Boolean(row.payload?.turn_on) }
        : (row.payload || {});
      worker.registerCommand({
        command_id: row.id,
        device_id: row.device_id,
        actuator: row.actuator,
        payload: normalizedPayload,
        status: row.status,
        created_at: Date.parse(row.created_at),
        expires_at: Date.parse(row.expires_at),
      });
      await worker.sendCommand(row.id);
    }
  } catch (err) {
    console.error(`Command poll error: ${err.message}`);
  } finally {
    polling = false;
  }
}

await pollCommands();
const pollTimer = setInterval(pollCommands, 2000);
pollTimer.unref?.();

let checkingOffline = false;
async function pollDeviceOffline() {
  if (checkingOffline) return;
  checkingOffline = true;
  try {
    await runDeviceOfflineCheck({ bridgeApi, waha });
  } catch (err) {
    console.error(`Offline watchdog error: ${err.message}`);
  } finally {
    checkingOffline = false;
  }
}

await pollDeviceOffline();
const offlineTimer = setInterval(pollDeviceOffline, 60_000);
offlineTimer.unref?.();

console.log("DreamSheep Bridge Worker aktif");

let stopping = false;
async function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  console.log(`Shutdown: ${signal}`);
  clearInterval(pollTimer);
  clearInterval(offlineTimer);
  firebaseHistory?.stop();
  firebaseBridge?.stop();
  waha.close();
  health.close();
  await worker.close();
  process.exit(0);
}
process.once("SIGTERM", () => shutdown("SIGTERM"));
process.once("SIGINT", () => shutdown("SIGINT"));
