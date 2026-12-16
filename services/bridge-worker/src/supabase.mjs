import { alertCategoryForType, normalizeWhatsAppChatId } from "./alerts.mjs";

/** Menormalisasi status pompa menjadi boolean untuk kolom `public.telemetry.pump_state`. */
export function normalizePumpBoolean(raw) {
  if (raw === true || raw === "ON") return true;
  if (raw === false || raw === "OFF" || raw === "COOLDOWN") return false;
  return null;
}

export function createSupabasePersistence({ url, serviceRoleKey, fetchImpl = fetch }) {
  if (!url || !serviceRoleKey) throw new Error("Supabase persistence requires url and serviceRoleKey");
  return async (message) => {
    const response = await fetchImpl(`${url.replace(/\/$/, "")}/rest/v1/telemetry`, {
      method: "POST",
      headers: { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}`, "Content-Type": "application/json", Prefer: "resolution=ignore-duplicates,return=minimal" },
      body: JSON.stringify({
        device_id: message.device_id,
        message_id: message.message_id,
        recorded_at: message.timestamp,
        sequence: Number.isInteger(message.payload.sequence) ? message.payload.sequence : 0,
        temperature_c: message.payload.temperature_c ?? null,
        humidity_percent: message.payload.humidity_percent ?? null,
        thi: message.payload.thi ?? null,
        ammonia_indicator: message.payload.ammonia_indicator ?? null,
        fan_state: message.payload.fan_state ?? null,
        pump_state: normalizePumpBoolean(message.payload.pump_state),
        payload: message.payload,
      }),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`Supabase telemetry write failed: ${response.status}${detail ? ` ${detail}` : ""}`);
    }
  };
}

/** Menulis batch baris histori ke `public.telemetry` secara idempoten (`on_conflict=message_id`). */
export function createSupabaseHistoryWriter({ url, serviceRoleKey, fetchImpl = fetch }) {
  if (!url || !serviceRoleKey) throw new Error("Supabase history writer requires url and serviceRoleKey");
  const baseUrl = url.replace(/\/$/, "");
  return async (rows) => {
    if (!Array.isArray(rows) || rows.length === 0) return;
    const response = await fetchImpl(`${baseUrl}/rest/v1/telemetry?on_conflict=message_id`, {
      method: "POST",
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        "Content-Type": "application/json",
        Prefer: "resolution=ignore-duplicates,return=minimal",
      },
      body: JSON.stringify(rows),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`Supabase history write failed: ${response.status}${detail ? ` ${detail}` : ""}`);
    }
  };
}

const DEFAULT_THRESHOLDS = { thi_fan_on: 75, thi_fan_off: 72, ammonia_pump_on: 25, alert_cooldown_min: 60 };

/** Creates Supabase REST helper for devices, commands, thresholds, alerts, and notifications. */
export function createSupabaseBridgeApi({ url, serviceRoleKey, fetchImpl = fetch }) {
  if (!url || !serviceRoleKey) throw new Error("Supabase bridge API requires url and serviceRoleKey");
  const baseUrl = url.replace(/\/$/, "");
  const authHeaders = { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}`, "Content-Type": "application/json" };
  let cachedRequesterId = null;
  let cachedThresholds = null;
  let thresholdsFetchedAt = 0;

  async function request(path, { method = "GET", headers = {}, body } = {}) {
    const response = await fetchImpl(`${baseUrl}/rest/v1/${path}`, {
      method,
      headers: { ...authHeaders, ...headers },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`Supabase ${method} ${path} failed: ${response.status}${detail ? ` ${detail}` : ""}`);
    }
    if (response.status === 204) return null;
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  }

  return {
    async listDevices() {
      const rows = await request("devices?select=id,connection,last_seen_at");
      return Array.isArray(rows) ? rows : [];
    },

    async updateDeviceConnection(deviceId, connection) {
      await request(`devices?id=eq.${encodeURIComponent(deviceId)}`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: { connection },
      });
    },

    async updateDeviceSeen(deviceId, recordedAt) {
      await request(`devices?id=eq.${encodeURIComponent(deviceId)}`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: { last_seen_at: recordedAt, connection: "ONLINE" },
      });
    },

    async getDefaultRequesterId() {
      if (cachedRequesterId) return cachedRequesterId;
      const admins = await request("profiles?role=eq.admin&is_active=eq.true&select=id&limit=1");
      if (admins?.[0]?.id) {
        cachedRequesterId = admins[0].id;
        return cachedRequesterId;
      }
      const anyProfile = await request("profiles?select=id&limit=1");
      cachedRequesterId = anyProfile?.[0]?.id || null;
      return cachedRequesterId;
    },

    async expireStaleCommands(nowIso = new Date().toISOString()) {
      const rows = await request(
        `commands?status=in.(PENDING,SENT,ACKNOWLEDGED)&expires_at=lte.${encodeURIComponent(nowIso)}`,
        { method: "PATCH", headers: { Prefer: "return=representation" }, body: { status: "EXPIRED" } },
      );
      return Array.isArray(rows) ? rows : [];
    },

    async fetchPendingCommands() {
      const rows = await request("commands?status=eq.PENDING&order=created_at.asc&limit=20");
      return Array.isArray(rows) ? rows : [];
    },

    async upsertCommandRow(row) {
      const rows = await request("commands?on_conflict=id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=representation" },
        body: row,
      });
      return Array.isArray(rows) ? rows[0] || null : rows;
    },

    async updateCommandRow(id, patch) {
      const rows = await request(`commands?id=eq.${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: patch,
      });
      return Array.isArray(rows) ? rows[0] || null : rows;
    },

    async getCommandRow(id) {
      const rows = await request(`commands?id=eq.${encodeURIComponent(id)}&limit=1`);
      return Array.isArray(rows) ? rows[0] || null : null;
    },

    async getThresholds() {
      if (cachedThresholds && Date.now() - thresholdsFetchedAt < 30_000) return cachedThresholds;
      try {
        const rows = await request("thresholds_config?id=eq.true&limit=1");
        cachedThresholds = rows?.[0] ? { ...DEFAULT_THRESHOLDS, ...rows[0] } : DEFAULT_THRESHOLDS;
        thresholdsFetchedAt = Date.now();
      } catch {
        cachedThresholds ||= DEFAULT_THRESHOLDS;
      }
      return cachedThresholds;
    },

    async getAlertTargets(deviceId, category = "all") {
      const devices = await request(`devices?id=eq.${encodeURIComponent(deviceId)}&select=id,farm_id&limit=1`);
      const farmId = devices?.[0]?.farm_id;
      const [members, profiles] = await Promise.all([
        farmId ? request(`farm_members?farm_id=eq.${encodeURIComponent(farmId)}&select=user_id`) : Promise.resolve([]),
        request("profiles?is_active=eq.true&select=id,username,role,whatsapp_number,receive_wa_alerts"),
      ]);
      const memberIds = new Set((members || []).map((m) => m.user_id));
      const eligible = (profiles || []).filter((p) => p.role === "admin" || memberIds.has(p.id));
      let waPool = eligible;
      if (category === "barn") {
        waPool = eligible.filter((p) => p.role === "admin" || (p.role === "farmer" && memberIds.has(p.id)));
      } else if (category === "system") {
        waPool = eligible.filter((p) => p.role === "admin");
      }
      const seenChatIds = new Set();
      const waRecipients = [];
      for (const p of waPool) {
        if (p.receive_wa_alerts !== true || typeof p.whatsapp_number !== "string") continue;
        const trimmed = p.whatsapp_number.trim();
        const chatId = normalizeWhatsAppChatId(trimmed);
        if (!chatId || seenChatIds.has(chatId)) continue;
        seenChatIds.add(chatId);
        waRecipients.push({ id: p.id, username: p.username, whatsapp_number: trimmed });
      }
      return {
        inAppUserIds: eligible.map((p) => p.id),
        waRecipients,
      };
    },
// fungsi async trigger notifikasi
    async syncAlertCondition({ deviceId, alertType, category, active, severity, title, message, cooldownMin = 60, bypassCooldown = false, nowIso = new Date().toISOString() }) {
      const resolvedCategory = category || alertCategoryForType(alertType);
      const nowMs = Date.parse(nowIso);
      const intervalMs = Math.max(1, Number(cooldownMin || 60)) * 60_000;

      const openRows = await request(
        `alerts?device_id=eq.${encodeURIComponent(deviceId)}&alert_type=eq.${encodeURIComponent(alertType)}&state=eq.OPEN&order=opened_at.desc&limit=1`,
      );
      const openAlert = openRows?.[0] || null;

      // 1. Kembali normal -> kirim sekali saja saat transisi OPEN -> RECOVERED
      if (!active) {
        if (!openAlert) return { action: "NONE" };
        const updated = await request(`alerts?id=eq.${encodeURIComponent(openAlert.id)}`, {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: { state: "RECOVERED", recovered_at: nowIso },
        });
        const targets = await this.getAlertTargets(deviceId, resolvedCategory);
        return { action: "RECOVERED", category: resolvedCategory, alert: updated?.[0] || openAlert, waRecipients: targets.waRecipients };
      }

      // 2. Masih dalam kondisi darurat (OPEN) -> ulangi hanya jika >= 1 jam belum membaik
      if (openAlert && !bypassCooldown) {
        const lastNotifiedMs = Date.parse(openAlert.last_notified_at || openAlert.opened_at);
        if (Number.isFinite(lastNotifiedMs) && nowMs - lastNotifiedMs < intervalMs) {
          return { action: "ALREADY_OPEN", alert: openAlert };
        }
        const updated = await request(`alerts?id=eq.${encodeURIComponent(openAlert.id)}`, {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: { last_notified_at: nowIso, message },
        });
        const targets = await this.getAlertTargets(deviceId, resolvedCategory);
        return { action: "REMINDED", category: resolvedCategory, alert: updated?.[0] || openAlert, waRecipients: targets.waRecipients, title, body: message };
      }

      // 3. Cegah flapping (normal sebentar lalu darurat lagi dalam < 1 jam)
      if (!bypassCooldown && cooldownMin > 0) {
        const latestRows = await request(
          `alerts?device_id=eq.${encodeURIComponent(deviceId)}&alert_type=eq.${encodeURIComponent(alertType)}&order=opened_at.desc&limit=1`,
        );
        const latest = latestRows?.[0];
        const lastSentMs = Date.parse(latest?.last_notified_at || latest?.opened_at || "");
        if (Number.isFinite(lastSentMs) && nowMs - lastSentMs < intervalMs) {
          return { action: "COOLDOWN", alert: latest };
        }
      }

      // 4. Kondisi darurat baru -> buka alert + catat last_notified_at
      const inserted = await request("alerts", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: { device_id: deviceId, alert_type: alertType, severity, message, state: "OPEN", opened_at: nowIso, last_notified_at: nowIso },
      });
      const alert = inserted?.[0] || null;
      const targets = await this.getAlertTargets(deviceId, resolvedCategory);
      if (targets.inAppUserIds.length > 0) {
        await request("notifications", {
          method: "POST",
          headers: { Prefer: "return=minimal" },
          body: targets.inAppUserIds.map((userId) => ({
            user_id: userId,
            alert_id: alert?.id ?? null,
            title,
            body: message,
          })),
        });
      }
      return { action: "OPENED", category: resolvedCategory, alert, waRecipients: targets.waRecipients, title, body: message };
    },
  };
}
