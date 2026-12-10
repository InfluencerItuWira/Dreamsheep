import mqtt from "mqtt";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { applyAck, commandEnvelope, commandTopic, createCommand, markSent, nextAction } from "./commands.mjs";

export const TOPIC = /^dreamsheep\/([^/]+)\/(telemetry|status|ack|event)$/;

export function validateEnvelope(message) {
  if (!message || message.schema_version !== 1 || typeof message.message_id !== "string" || typeof message.device_id !== "string" || typeof message.timestamp !== "string" || typeof message.type !== "string" || message.payload === null || typeof message.payload !== "object") throw new Error("Invalid MQTT envelope");
  if (!Number.isFinite(Date.parse(message.timestamp))) throw new Error("Invalid MQTT timestamp");
  return message;
}

export function createStore(filename = ":memory:") {
  let rows = [];
  const memory = filename === ":memory:";
  const load = async () => { if (!memory) { try { rows = JSON.parse(await readFile(filename, "utf8")); } catch (error) { if (error.code !== "ENOENT") throw error; } } };
  const save = async () => { if (!memory) { await mkdir(filename.substring(0, filename.lastIndexOf("/")) || ".", { recursive: true }); const temporary = `${filename}.tmp`; await writeFile(temporary, JSON.stringify(rows)); const { rename } = await import("node:fs/promises"); await rename(temporary, filename); } };
  return { async ready() { await load(); return this; }, async enqueue(message, topic) { if (!rows.some((row) => row.message_id === message.message_id)) rows.push({ id: randomUUID(), message_id: message.message_id, device_id: message.device_id, topic, payload: JSON.stringify(message), created_at: new Date().toISOString(), attempts: 0 }); await save(); }, pending() { return rows; }, async remove(id) { rows = rows.filter((row) => row.id !== id); await save(); }, async close() { await save(); } };
}

export function createWorker({
  brokerUrl,
  mqttOptions = {},
  spoolFile = "./data/bridge-spool.json",
  publish = async () => {},
  persist = async () => {},
  onTelemetryPersisted = async () => {},
  onCommandUpdate = async () => {},
}) {
  const store = createStore(spoolFile);
  const commands = new Map();
  let client;
  let replaying = false;

  async function notifyCommandUpdate(next, prev) {
    try {
      await onCommandUpdate(next, prev);
    } catch (err) {
      console.error(`Command sync error (${next?.command_id}): ${err.message}`);
    }
  }

  async function notifyTelemetryPersisted(message, topic) {
    try {
      await onTelemetryPersisted(message, topic);
    } catch (err) {
      console.error(`Telemetry hook error (${message?.message_id}): ${err.message}`);
    }
  }

  async function ingest(topic, raw) {
    const match = TOPIC.exec(topic);
    if (!match) throw new Error(`Unsupported MQTT topic: ${topic}`);
    const message = validateEnvelope(JSON.parse(raw.toString()));
    if (message.device_id !== match[1]) throw new Error("Topic/device mismatch");
    if (message.type === "ack") {
      const commandId = message.payload.command_id;
      const command = commands.get(commandId);
      if (command) {
        const updated = applyAck(command, message.payload);
        commands.set(command.command_id, updated);
        if (updated.status !== command.status) await notifyCommandUpdate(updated, command);
      } else if (commandId) {
        const now = Date.now();
        await notifyCommandUpdate({
          command_id: commandId,
          device_id: message.device_id,
          actuator: message.payload.actuator || "fan",
          status: message.payload.status,
          acknowledged_at: now,
          applied_at: message.payload.status === "APPLIED" ? now : null,
        }, null);
      }
      return;
    }
    await store.enqueue(message, topic);
    try {
      await persist(message, topic);
      for (const row of store.pending().filter((item) => item.message_id === message.message_id)) await store.remove(row.id);
      await notifyTelemetryPersisted(message, topic);
    } catch { /* spool retained for retry */ }
  }

  async function publishMessage(topic, envelope) {
    if (client?.connected) {
      await new Promise((resolve, reject) => client.publish(topic, JSON.stringify(envelope), { qos: 1 }, (error) => error ? reject(error) : resolve()));
      return;
    }
    await publish(topic, envelope);
  }

  async function sendCommand(id, now = Date.now()) {
    const command = commands.get(id);
    if (!command) throw new Error("Unknown command");
    const next = markSent(command, now);
    commands.set(id, next);
    if (next.status === "SENT") {
      await publishMessage(commandTopic(next), commandEnvelope(next, now));
    }
    if (next.status !== command.status || next.sent_at !== command.sent_at) {
      await notifyCommandUpdate(next, command);
    }
    return next;
  }

  return {
    async start() {
      await store.ready();
      client = mqtt.connect(brokerUrl, { clientId: `dreamsheep-bridge-${randomUUID()}`, reconnectPeriod: 2_000, ...mqttOptions });
      client.on("message", (topic, raw) => ingest(topic, raw).catch((error) => console.error(error.message)));
      client.on("error", (error) => console.error(`MQTT: ${error.message}`));
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`MQTT connection timeout: ${brokerUrl}`)), 15_000);
        client.once("connect", () => { clearTimeout(timer); resolve(); });
      });
      await new Promise((resolve, reject) => client.subscribe(["dreamsheep/+/telemetry", "dreamsheep/+/ack", "dreamsheep/+/cmd/#"], (error) => error ? reject(error) : resolve()));
      await this.replay();
      return client;
    },
    pendingCount() { return store.pending().length; },
    createCommand(input) {
      const command = createCommand(input);
      commands.set(command.command_id, command);
      return command;
    },
    registerCommand(record) {
      if (!record?.command_id || commands.has(record.command_id)) return commands.get(record?.command_id);
      const normalized = {
        command_id: record.command_id,
        device_id: record.device_id,
        actuator: record.actuator,
        payload: record.payload || {},
        status: record.status || "PENDING",
        retries: record.retries ?? 0,
        created_at: record.created_at ?? Date.now(),
        expires_at: record.expires_at ?? (Date.now() + 30_000),
        sent_at: record.sent_at ?? null,
        acknowledged_at: record.acknowledged_at ?? null,
        applied_at: record.applied_at ?? null,
      };
      commands.set(normalized.command_id, normalized);
      return normalized;
    },
    commandStatus(id) { return commands.get(id); },
    publishMessage,
    sendCommand,
    commandAction(id, now = Date.now()) { const command = commands.get(id); return command ? nextAction(command, now) : "UNKNOWN"; },
    async tickCommands(now = Date.now()) {
      for (const [id, command] of [...commands.entries()]) {
        const action = nextAction(command, now);
        if (action === "RETRY") {
          try { await sendCommand(id, now); } catch (err) { console.error(`Retry command ${id} failed: ${err.message}`); }
        } else if (action === "FAIL" || action === "EXPIRE") {
          const next = { ...command, status: action === "FAIL" ? "FAILED" : "EXPIRED" };
          commands.set(id, next);
          await notifyCommandUpdate(next, command);
        }
      }
    },
    async replay() {
      if (replaying) return;
      replaying = true;
      try {
        await store.ready();
        for (const row of [...store.pending()]) {
          try {
            const parsed = JSON.parse(row.payload);
            await persist(parsed, row.topic);
            await store.remove(row.id);
            await notifyTelemetryPersisted(parsed, row.topic);
          } catch { break; }
        }
      } finally { replaying = false; }
    },
    ingest,
    async close() { client?.end(true); await store.close(); },
  };
}
