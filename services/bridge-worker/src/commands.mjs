export const COMMAND_TTL_MS = 30_000;
export const ACK_TIMEOUT_MS = 10_000;
export const MAX_RETRIES = 2;

export function createCommand({ commandId, deviceId, actuator, payload, now = Date.now() }) {
  if (!commandId || !deviceId || !actuator) throw new Error("Command requires id, device, and actuator");
  return { command_id: commandId, device_id: deviceId, actuator, payload, status: "PENDING", retries: 0, created_at: now, expires_at: now + COMMAND_TTL_MS, sent_at: null, acknowledged_at: null, applied_at: null };
}

export function markSent(command, now = Date.now()) {
  if (command.status !== "PENDING" && command.status !== "SENT") throw new Error(`Cannot send command in ${command.status}`);
  if (now >= command.expires_at) return { ...command, status: "EXPIRED" };
  return { ...command, status: "SENT", retries: command.retries + 1, sent_at: now };
}

export function applyAck(command, ack, now = Date.now()) {
  if (ack.command_id !== command.command_id) return command;
  if (now >= command.expires_at) return { ...command, status: "EXPIRED" };
  if (ack.status === "ACKNOWLEDGED") return { ...command, status: "ACKNOWLEDGED", acknowledged_at: now };
  if (ack.status === "APPLIED") return { ...command, status: "APPLIED", acknowledged_at: command.acknowledged_at ?? now, applied_at: now };
  if (ack.status === "FAILED") return { ...command, status: "FAILED" };
  return command;
}

export function commandTopic(command) {
  return `dreamsheep/${command.device_id}/cmd/${command.actuator}`;
}

export function commandEnvelope(command, now = Date.now()) {
  return { schema_version: 1, message_id: command.command_id, device_id: command.device_id, timestamp: new Date(now).toISOString(), type: "command", payload: { command_id: command.command_id, actuator: command.actuator, ...command.payload, expires_at: new Date(command.expires_at).toISOString() } };
}

export function nextAction(command, now = Date.now()) {
  if (["APPLIED", "FAILED", "EXPIRED", "CANCELLED"].includes(command.status)) return "DONE";
  if (now >= command.expires_at) return "EXPIRE";
  if (command.status === "SENT" && now - command.sent_at >= ACK_TIMEOUT_MS) return command.retries <= MAX_RETRIES ? "RETRY" : "FAIL";
  return command.status === "PENDING" ? "SEND" : "WAIT";
}
