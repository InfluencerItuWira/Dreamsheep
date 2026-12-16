export const BARN_ALERT_TYPES = new Set(["THI_CRITICAL", "TEMP_HIGH", "HUMIDITY_HIGH", "AMMONIA_HIGH"]);

/** Maps an alert type to its WhatsApp routing category ("barn" or "system"). */
export function alertCategoryForType(alertType) {
  return BARN_ALERT_TYPES.has(alertType) ? "barn" : "system";
}

/** Formats an ISO timestamp or Date into WIB (Asia/Jakarta) human-readable string. */
export function formatWibTimestamp(isoOrDate = new Date()) {
  const parsed = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (!Number.isFinite(parsed.getTime())) return String(isoOrDate);
  const formatted = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(parsed);
  return `${formatted.replace(".", ":")} WIB`;
}

function formatBarnWaMessage({ severity, heading, deviceId, metricLine, contextLine, hint, timestamp, isReminder = false }) {
  const icon = isReminder ? "⏳" : (severity === "CRITICAL" ? "🚨" : "⚠️");
  const prefix = isReminder ? "PENGINGAT 1 JAM" : "PERINGATAN KANDANG";
  const note = isReminder
    ? `Kondisi belum membaik selama 1 jam terakhir. ${hint || ""}`.trim()
    : hint;
  const lines = [
    `${icon} *${prefix} — ${heading}*`,
    "",
    metricLine,
  ];
  if (contextLine) lines.push(contextLine);
  if (note) lines.push("", `_${note}_`);
  lines.push(`_${formatWibTimestamp(timestamp)} · ${deviceId}_`);
  return lines.join("\n");
}

function formatSystemWaMessage({ heading, deviceId, detailLines, hint, timestamp }) {
  const lines = [
    `🛠️ *ALERT SISTEM — ${heading}*`,
    "",
    `• *Perangkat:* ${deviceId}`,
    ...detailLines.map((line) => `• ${line}`),
    `• *Waktu:* ${formatWibTimestamp(timestamp)}`,
  ];
  if (hint) lines.push("", `_Tindakan: ${hint}_`);
  return lines.join("\n");
}

function formatRecoveryWaMessage({ category, metricLine, contextLine, heading, detailLine, deviceId, timestamp }) {
  const banner = category === "barn" ? "KANDANG KEMBALI NORMAL" : "SISTEM KEMBALI NORMAL";
  const primaryLine = metricLine || (heading && detailLine ? `*${heading}:* ${detailLine}` : (heading || detailLine || ""));
  const lines = [`✅ *${banner}*`, ""];
  if (primaryLine) lines.push(primaryLine);
  if (contextLine) lines.push(contextLine);
  lines.push("", `_Kondisi sudah kembali aman._`, `_${formatWibTimestamp(timestamp)} · ${deviceId}_`);
  return lines.join("\n");
}

/** Formats command failure alert strings for both DB/PWA (plain) and WhatsApp (rich). */
export function formatCommandFailedAlert(command, nowIso = new Date().toISOString()) {
  const deviceId = command.device_id;
  const actuator = command.actuator || "fan";
  const commandId = command.command_id;
  const status = command.status;
  return {
    title: "Command Gagal",
    message: `DreamSheep (${deviceId}): Command ${actuator} (${commandId}) berstatus ${status}.`,
    waText: formatSystemWaMessage({
      heading: "COMMAND GAGAL",
      deviceId,
      detailLines: [
        `*Aktuator:* ${actuator}`,
        `*Status:* ${status}`,
        `*Command ID:* \`${commandId}\``,
      ],
      hint: "Periksa koneksi MQTT/perangkat dan riwayat command di dashboard Admin.",
      timestamp: nowIso,
    }),
  };
}

/** Formats device offline & recovery alert strings for DB/PWA and WhatsApp. */
export function formatDeviceOfflineAlert({ deviceId, lastSeenAt, offlineForMin = 5, nowIso = new Date().toISOString() }) {
  return {
    title: "Perangkat Offline",
    message: `DreamSheep (${deviceId}): Tidak ada telemetri masuk selama ${offlineForMin} menit terakhir.`,
    waText: formatSystemWaMessage({
      heading: "PERANGKAT OFFLINE",
      deviceId,
      detailLines: [
        `*Status:* Tidak mengirim data selama >= ${offlineForMin} menit`,
        `*Terakhir Aktif:* ${lastSeenAt ? formatWibTimestamp(lastSeenAt) : "-"}`,
      ],
      hint: "Periksa catu daya ESP32 Master, koneksi Wi-Fi kandang, atau Firebase RTDB.",
      timestamp: nowIso,
    }),
    recoveryWaText: formatRecoveryWaMessage({
      category: "system",
      heading: "Perangkat kembali online",
      deviceId,
      detailLine: "Telemetri aktif diterima",
      timestamp: nowIso,
    }),
  };
}

/**
 * Evaluates registered devices for >5m telemetry silence, updates `devices.connection`,
 * and dispatches `DEVICE_OFFLINE` open/recovery alerts to admin WhatsApp recipients.
 */
export async function runDeviceOfflineCheck({
  bridgeApi,
  waha,
  offlineThresholdMs = 300_000,
  staleThresholdMs = 120_000,
  nowFn = Date.now,
  logger = console,
}) {
  const devices = await bridgeApi.listDevices();
  const nowMs = nowFn();
  const nowIso = new Date(nowMs).toISOString();
  const results = [];

  for (const device of devices) {
    if (!device?.id || !device?.last_seen_at) continue;
    const lastSeenMs = Date.parse(device.last_seen_at);
    if (!Number.isFinite(lastSeenMs)) continue;

    const ageMs = nowMs - lastSeenMs;
    const offlineForMin = Math.max(1, Math.floor(ageMs / 60_000));
    const formatted = formatDeviceOfflineAlert({
      deviceId: device.id,
      lastSeenAt: device.last_seen_at,
      offlineForMin,
      nowIso,
    });

    if (ageMs > offlineThresholdMs) {
      if (device.connection !== "OFFLINE") {
        await bridgeApi.updateDeviceConnection(device.id, "OFFLINE");
      }
      const alertResult = await bridgeApi.syncAlertCondition({
        deviceId: device.id,
        alertType: "DEVICE_OFFLINE",
        category: "system",
        active: true,
        severity: "CRITICAL",
        title: formatted.title,
        message: formatted.message,
        cooldownMin: 15,
        nowIso,
      });
      if (alertResult.action === "OPENED") {
        const delivery = await waha.notify(alertResult.waRecipients, formatted.waText);
        logger.log(`WAHA alert: type=DEVICE_OFFLINE action=OPENED category=${alertResult.category} sent=${delivery.sent} failed=${delivery.failed}`);
      }
      results.push({ deviceId: device.id, state: "OFFLINE", action: alertResult.action });
    } else {
      if (ageMs > staleThresholdMs && device.connection === "ONLINE") {
        await bridgeApi.updateDeviceConnection(device.id, "STALE");
      }
      const alertResult = await bridgeApi.syncAlertCondition({
        deviceId: device.id,
        alertType: "DEVICE_OFFLINE",
        category: "system",
        active: false,
        severity: "CRITICAL",
        title: formatted.title,
        message: formatted.message,
        cooldownMin: 15,
        nowIso,
      });
      if (alertResult.action === "RECOVERED") {
        const delivery = await waha.notify(alertResult.waRecipients, formatted.recoveryWaText);
        logger.log(`WAHA alert: type=DEVICE_OFFLINE action=RECOVERED category=${alertResult.category} sent=${delivery.sent} failed=${delivery.failed}`);
      }
      results.push({ deviceId: device.id, state: ageMs > staleThresholdMs ? "STALE" : "ONLINE", action: alertResult.action });
    }
  }
  return results;
}

/** Evaluates telemetry payload against safety thresholds and returns alert conditions. */
export function evaluateTelemetryConditions(message, thresholds = {}) {
  const deviceId = message.device_id;
  const p = message.payload || {};
  const timestamp = message.timestamp || new Date().toISOString();
  const nh3Threshold = Number(thresholds.ammonia_pump_on ?? 25);
  const conditions = [];

  const envParts = [];
  if (Number.isFinite(p.temperature_c)) envParts.push(`Suhu ${p.temperature_c}°C`);
  if (Number.isFinite(p.humidity_percent)) envParts.push(`Kelembapan ${p.humidity_percent}%`);
  if (Number.isFinite(p.thi)) envParts.push(`THI ${p.thi}`);
  const contextLine = envParts.length > 0 ? envParts.join(" | ") : "";

  if (Number.isFinite(p.thi)) {
    conditions.push({
      alertType: "THI_CRITICAL",
      category: alertCategoryForType("THI_CRITICAL"),
      severity: "CRITICAL",
      active: p.thi >= 80,
      title: "THI Kritis",
      message: `DreamSheep KRITIS (${deviceId}): THI ${p.thi} melampaui batas kritis (>= 80).`,
      waText: formatBarnWaMessage({
        severity: "CRITICAL",
        heading: "THI KRITIS",
        deviceId,
        metricLine: `*THI:* ${p.thi} (batas kritis >= 80)`,
        contextLine,
        hint: "Pastikan kipas kandang aktif dan cek ventilasi kandang.",
        timestamp,
      }),
      // Contoh untuk THI_CRITICAL:
      recoveryWaText: formatRecoveryWaMessage({
        category: "barn",
        metricLine: `*Indeks THI:* *${p.thi}* _(normal < 80)_`,
        contextLine,
        deviceId,
        timestamp,
      }),
    });
  }
  if (Number.isFinite(p.temperature_c)) {
    conditions.push({
      alertType: "TEMP_HIGH",
      category: alertCategoryForType("TEMP_HIGH"),
      severity: "WARNING",
      active: p.temperature_c >= 30,
      title: "Suhu Kandang Tinggi",
      message: `DreamSheep WASPADA (${deviceId}): Suhu ${p.temperature_c}°C (>= 30°C).`,
      waText: formatBarnWaMessage({
        severity: "WARNING",
        heading: "SUHU TINGGI",
        deviceId,
        metricLine: `*Suhu:* ${p.temperature_c}°C (ambang >= 30°C)`,
        contextLine,
        hint: "Pantau sirkulasi udara dan status kipas di aplikasi DreamSheep.",
        timestamp,
      }),
      recoveryWaText: formatRecoveryWaMessage({
        category: "barn",
        heading: "Suhu kembali normal",
        deviceId,
        detailLine: `Suhu ${p.temperature_c}°C`,
        timestamp,
      }),
    });
  }
  if (Number.isFinite(p.humidity_percent)) {
    conditions.push({
      alertType: "HUMIDITY_HIGH",
      category: alertCategoryForType("HUMIDITY_HIGH"),
      severity: "WARNING",
      active: p.humidity_percent >= 85,
      title: "Kelembapan Tinggi",
      message: `DreamSheep WASPADA (${deviceId}): Kelembapan ${p.humidity_percent}% (>= 85%).`,
      waText: formatBarnWaMessage({
        severity: "WARNING",
        heading: "KELEMBAPAN TINGGI",
        deviceId,
        metricLine: `*Kelembapan:* ${p.humidity_percent}% (ambang >= 85%)`,
        contextLine,
        hint: "Pastikan ventilasi lancar agar kandang tidak terlalu lembap.",
        timestamp,
      }),
      recoveryWaText: formatRecoveryWaMessage({
        category: "barn",
        heading: "Kelembapan kembali normal",
        deviceId,
        detailLine: `Kelembapan ${p.humidity_percent}%`,
        timestamp,
      }),
    });
  }
  if (Number.isFinite(p.ammonia_indicator)) {
    conditions.push({
      alertType: "AMMONIA_HIGH",
      category: alertCategoryForType("AMMONIA_HIGH"),
      severity: "WARNING",
      active: p.ammonia_indicator >= nh3Threshold,
      title: "Indikator NH3 Tinggi",
      message: `DreamSheep WASPADA (${deviceId}): Indikator NH3 ${p.ammonia_indicator} (>= ${nh3Threshold}).`,
      waText: formatBarnWaMessage({
        severity: "WARNING",
        heading: "INDIKATOR NH3 TINGGI",
        deviceId,
        metricLine: `*Indikator NH3:* ${p.ammonia_indicator} (ambang >= ${nh3Threshold})`,
        contextLine,
        hint: "Cek kipas dan penyemprotan bioaktivator / kebersihan alas kandang.",
        timestamp,
      }),
      recoveryWaText: formatRecoveryWaMessage({
        category: "barn",
        heading: "Indikator NH3 kembali normal",
        deviceId,
        detailLine: `NH3 ${p.ammonia_indicator}`,
        timestamp,
      }),
    });
  }
  if (typeof p.sensor_fault === "boolean" || p.status === "FAULT") {
    conditions.push({
      alertType: "SENSOR_FAULT",
      category: alertCategoryForType("SENSOR_FAULT"),
      severity: "CRITICAL",
      active: p.sensor_fault === true || p.status === "FAULT",
      title: "Fault Sensor",
      message: `DreamSheep KRITIS (${deviceId}): Sensor fault terdeteksi.`,
      waText: formatSystemWaMessage({
        heading: "FAULT SENSOR",
        deviceId,
        detailLines: ["*Status:* Pembacaan sensor tidak valid / timeout"],
        hint: "Periksa catu daya Node sensor, kabel I2C SHT31, atau koneksi ESP-NOW.",
        timestamp,
      }),
      recoveryWaText: formatRecoveryWaMessage({
        category: "system",
        heading: "Sensor kembali normal",
        deviceId,
        detailLine: "Telemetry valid diterima",
        timestamp,
      }),
    });
  }
  if (typeof p.relay_fault === "boolean") {
    conditions.push({
      alertType: "RELAY_FAULT",
      category: alertCategoryForType("RELAY_FAULT"),
      severity: "CRITICAL",
      active: p.relay_fault === true,
      title: "Fault Relay",
      message: `DreamSheep KRITIS (${deviceId}): Logical relay fault terdeteksi.`,
      waText: formatSystemWaMessage({
        heading: "FAULT RELAY",
        deviceId,
        detailLines: ["*Status:* Logical relay state tidak konsisten"],
        hint: "Periksa modul relay, kabel kontrol GPIO, dan catu daya aktuator.",
        timestamp,
      }),
      recoveryWaText: formatRecoveryWaMessage({
        category: "system",
        heading: "Logical relay kembali normal",
        deviceId,
        detailLine: "State relay konsisten",
        timestamp,
      }),
    });
  }
  return conditions;
}

/** Normalizes a phone number into a WAHA chatId (`<digits>@c.us`) or returns null if invalid. */
export function normalizeWhatsAppChatId(rawPhone) {
  if (typeof rawPhone !== "string") return null;
  const trimmed = rawPhone.trim();
  if (!trimmed) return null;
  if (trimmed.endsWith("@c.us") || trimmed.endsWith("@g.us")) return trimmed;
  let digits = trimmed.replace(/\D/g, "");
  if (digits.startsWith("0")) digits = `62${digits.slice(1)}`;
  if (digits.length < 9) return null;
  return `${digits}@c.us`;
}

/** Creates WAHA HTTP text notifier with 1/5/15m background retries for failed deliveries. */
export function createWahaNotifier({
  wahaUrl = "",
  apiKey = "",
  session = "default",
  fetchImpl = fetch,
  retryDelaysMs = [60_000, 300_000, 900_000],
  logger = console,
}) {
  const baseUrl = (wahaUrl || "").replace(/\/$/, "");
  const pendingTimers = new Set();

  async function sendOnce(recipient, text) {
    const chatId = normalizeWhatsAppChatId(recipient.whatsapp_number);
    if (!chatId) throw new Error("Invalid WhatsApp number");
    const response = await fetchImpl(`${baseUrl}/api/sendText`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(apiKey ? { "X-Api-Key": apiKey } : {}),
      },
      body: JSON.stringify({ session, chatId, text }),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`HTTP ${response.status}${detail ? ` ${detail}` : ""}`);
    }
  }

  function scheduleRetry(recipient, text, attempt = 0) {
    if (attempt >= retryDelaysMs.length) return;
    const timer = setTimeout(async () => {
      pendingTimers.delete(timer);
      try {
        await sendOnce(recipient, text);
      } catch (err) {
        logger.error(`WAHA retry ${attempt + 1} failed for ${recipient.username || recipient.id}: ${err.message}`);
        scheduleRetry(recipient, text, attempt + 1);
      }
    }, retryDelaysMs[attempt]);
    timer.unref?.();
    pendingTimers.add(timer);
  }

  return {
    async notify(recipients, text) {
      if (!baseUrl || !Array.isArray(recipients) || recipients.length === 0) {
        return { sent: 0, failed: 0, skipped: !baseUrl };
      }
      let sent = 0;
      let failed = 0;
      for (const recipient of recipients) {
        try {
          await sendOnce(recipient, text);
          sent += 1;
        } catch (err) {
          failed += 1;
          logger.error(`WAHA delivery failed for ${recipient.username || recipient.id}: ${err.message}`);
          scheduleRetry(recipient, text, 0);
        }
      }
      return { sent, failed, skipped: false };
    },
    close() {
      for (const timer of pendingTimers) clearTimeout(timer);
      pendingTimers.clear();
    },
  };
}
