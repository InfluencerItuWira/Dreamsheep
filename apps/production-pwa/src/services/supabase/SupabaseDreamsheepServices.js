/**
 * @fileoverview Adapter layanan produksi berbasis Supabase (SDD §2 & `interfaces.js`).
 * Mengimplementasikan `authService`, `monitoringService`, dan `adminSettingsService`
 * dengan cache snapshot lokal (`localStorage`) untuk mode offline browser.
 */
import { supabase } from "./client";
import { compressAvatarFile } from "../../utils/avatarImage";
import { ammoniaLevel, computeBarnStatus, thiLevel } from "../../utils/barnStatus";

function requireClient() {
  if (!supabase) throw new Error("Supabase belum dikonfigurasi. Isi VITE_SUPABASE_URL dan VITE_SUPABASE_PUBLISHABLE_KEY.");
  return supabase;
}

/**
 * Memetakan baris `public.profiles` menjadi objek `UserProfile` frontend.
 * Proyek ini didedikasikan untuk mitra tunggal sehingga memakai fallback `"Domba Kiloan Kandangku"`.
 */
function profile(row) {
  return row && {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    email: row.email || "",
    role: row.role === "admin" ? "admin" : "peternak",
    farmName: row.farm_name || "Domba Kiloan Kandangku",
    whatsappNumber: row.whatsapp_number || "",
    receiveWaAlerts: Boolean(row.receive_wa_alerts),
    isActive: row.is_active !== false,
    avatarUrl: row.avatar_url || "",
  };
}

/** Menormalisasi status pompa dari payload MQTT atau kolom boolean database. */
function normalizePumpState(rawPumpState) {
  if (rawPumpState === true || rawPumpState === "ON") return "ON";
  if (rawPumpState === "COOLDOWN") return "COOLDOWN";
  return "OFF";
}

const CACHE_KEY_SNAPSHOT = "dreamsheep_last_snapshot_v1";

/** Memformat timestamp ISO menjadi label jam WIB (`HH:mm`) untuk titik grafik 24 jam. */
function formatWibTimeLabel(iso) {
  const ms = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(ms)) return "--:--";
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .format(new Date(ms))
    .replace(".", ":");
}

/** Mengembalikan angka terbatas atau fallback jika null/kosong/tidak valid. */
function finiteOr(val, fallback) {
  if (val === null || val === undefined || val === "" || typeof val === "boolean") return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

/** Mengonversi satu baris `public.telemetry` menjadi titik seri grafik `series24h`. */
function toSeriesPoint(row) {
  const p = row?.payload || {};
  const n1 = p.nodes?.node1 || {};
  const n2 = p.nodes?.node2 || {};
  const temperature = finiteOr(row?.temperature_c ?? p.temperature_c, 0);
  const humidity = finiteOr(row?.humidity_percent ?? p.humidity_percent, 0);
  const thi = finiteOr(row?.thi ?? p.thi, 0);
  const ammonia = finiteOr(row?.ammonia_indicator ?? p.ammonia_indicator, 0);
  const fanOn = Boolean(row?.fan_state ?? p.fan_state);
  const pumpOn = normalizePumpState(p.pump_state ?? row?.pump_state) === "ON";
  return {
    time: formatWibTimeLabel(row?.recorded_at),
    temperature,
    humidity,
    ammonia,
    thi,
    node1Temp: finiteOr(n1.temperature_c, temperature),
    node2Temp: finiteOr(n2.temperature_c, temperature),
    node1Hum: finiteOr(n1.humidity_percent, humidity),
    node2Hum: finiteOr(n2.humidity_percent, humidity),
    node1Thi: finiteOr(n1.thi, thi),
    node2Thi: finiteOr(n2.thi, thi),
    fanOn,
    pumpOn,
  };
}

/** Mengonversi record `public.telemetry` menjadi `TelemetrySnapshot` terstandar dengan evaluasi kesegaran 120 detik. */
function snapshot(row, series24h = []) {
  const p = row?.payload || {};
  const n1 = p.nodes?.node1 || {};
  const n2 = p.nodes?.node2 || {};
  const recordedAt = row?.recorded_at || "";
  const recordedMs = recordedAt ? Date.parse(recordedAt) : NaN;
  const isDeviceOnline = Number.isFinite(recordedMs) && Date.now() - recordedMs <= 120_000;
  const rawThi = finiteOr(row?.thi ?? p.thi, null);
  const rawAmmonia = finiteOr(row?.ammonia_indicator ?? p.ammonia_indicator, null);
  const temperature = finiteOr(row?.temperature_c ?? p.temperature_c, 0);
  const humidity = finiteOr(row?.humidity_percent ?? p.humidity_percent, 0);
  const thi = rawThi ?? 0;
  const ammonia = rawAmmonia ?? 0;
  const fanOn = Boolean(row?.fan_state ?? p.fan_state);
  const pumpState = normalizePumpState(p.pump_state ?? row?.pump_state);
  const ammoniaStatus = p.ammonia_status ?? null;
  return {
    recordedAt,
    isDeviceOnline,
    barnStatus: computeBarnStatus({ thi: rawThi, ammonia: rawAmmonia, ammoniaStatus }),
    levels: {
      thi: thiLevel(rawThi),
      ammonia: ammoniaLevel(rawAmmonia, ammoniaStatus),
    },
    aggregated: { temperature, humidity, ammonia, thi },
    nodes: {
      node1: {
        nodeId: "node-01",
        label: "Node 1",
        temperature: finiteOr(n1.temperature_c, temperature),
        humidity: finiteOr(n1.humidity_percent, humidity),
        thi: finiteOr(n1.thi, thi),
        status: isDeviceOnline ? (n1.status || "ONLINE") : "OFFLINE",
      },
      node2: {
        nodeId: "node-02",
        label: "Node 2",
        temperature: finiteOr(n2.temperature_c, temperature),
        humidity: finiteOr(n2.humidity_percent, humidity),
        thi: finiteOr(n2.thi, thi),
        status: isDeviceOnline ? (n2.status || "ONLINE") : "OFFLINE",
      },
    },
    actuators: { fanOn, fanMode: "AUTO", pumpState },
    series24h,
  };
}

function readCachedSnapshot() {
  try {
    const raw = localStorage.getItem(CACHE_KEY_SNAPSHOT);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeCachedSnapshot(next) {
  try {
    if (!next) {
      localStorage.removeItem(CACHE_KEY_SNAPSHOT);
      return;
    }
    localStorage.setItem(CACHE_KEY_SNAPSHOT, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Membangun instance layanan produksi DREAMSHEEP yang terhubung ke Supabase Auth, PostgreSQL, Realtime, dan Storage.
 * @returns {{ authService: Object, monitoringService: Object, adminSettingsService: Object }}
 */
export function createSupabaseDreamsheepServices() {
  const client = requireClient();
  let cached = readCachedSnapshot();
  const listeners = new Set();
  let currentUser = null;
  const monitoringService = {
    async refresh() {
      let latestRow = null;
      let fallbackRows = null;

      const { data: rtData, error: rtError } = await client
        .from("telemetry")
        .select("*")
        .eq("device_id", "master-01")
        .or("payload->>source.is.null,payload->>source.neq.firebase-history")
        .order("recorded_at", { ascending: false })
        .limit(1);

      if (rtError) {
        const { data: recentData, error: recentError } = await client
          .from("telemetry")
          .select("*")
          .eq("device_id", "master-01")
          .order("recorded_at", { ascending: false })
          .limit(24);
        if (recentError) throw recentError;
        fallbackRows = (recentData || []).filter((r) => r.payload?.source !== "firebase-history");
        latestRow = fallbackRows[0] || null;
      } else {
        latestRow = rtData?.[0] || null;
      }

      if (!latestRow) {
        cached = null;
        writeCachedSnapshot(null);
        listeners.forEach((listener) => listener(null));
        return null;
      }

      const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { data: histRows } = await client
        .from("telemetry")
        .select("*")
        .eq("device_id", "master-01")
        .eq("payload->>source", "firebase-history")
        .gte("recorded_at", sinceIso)
        .order("recorded_at", { ascending: true })
        .limit(300);

      let seriesRows = Array.isArray(histRows) && histRows.length > 0 ? histRows : null;
      if (!seriesRows) {
        if (fallbackRows) {
          seriesRows = [...fallbackRows].reverse();
        } else {
          const { data: rtSeries } = await client
            .from("telemetry")
            .select("*")
            .eq("device_id", "master-01")
            .or("payload->>source.is.null,payload->>source.neq.firebase-history")
            .order("recorded_at", { ascending: false })
            .limit(24);
          seriesRows = rtSeries ? [...rtSeries].reverse() : [latestRow];
        }
      }

      const series24h = seriesRows.map(toSeriesPoint);
      cached = snapshot(latestRow, series24h);
      writeCachedSnapshot(cached);
      listeners.forEach((listener) => listener(cached));
      return cached;
    },
    subscribeTelemetry(listener) {
      listeners.add(listener);
      const safeRefresh = () => {
        if (typeof navigator !== "undefined" && navigator.onLine === false) return;
        this.refresh().catch(() => {});
      };
      safeRefresh();

      const channel = client
        .channel("dreamsheep-telemetry")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "telemetry", filter: "device_id=eq.master-01" },
          () => safeRefresh()
        )
        .subscribe();

      const pollTimer = setInterval(() => {
        if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
        safeRefresh();
      }, 10_000);

      const onVisibilityChange = () => {
        if (document.visibilityState === "visible") safeRefresh();
      };
      if (typeof window !== "undefined") {
        window.addEventListener("online", safeRefresh);
        window.addEventListener("focus", safeRefresh);
      }
      if (typeof document !== "undefined") {
        document.addEventListener("visibilitychange", onVisibilityChange);
      }

      return () => {
        listeners.delete(listener);
        clearInterval(pollTimer);
        if (typeof window !== "undefined") {
          window.removeEventListener("online", safeRefresh);
          window.removeEventListener("focus", safeRefresh);
        }
        if (typeof document !== "undefined") {
          document.removeEventListener("visibilitychange", onVisibilityChange);
        }
        client.removeChannel(channel);
      };
    },
    getCachedSnapshot() { return cached; },
    async getHistory({ node = "all", unlimited = false } = {}) {
      const baseQuery = () =>
        client
          .from("telemetry")
          .select("*")
          .eq("device_id", "master-01")
          .eq("payload->>source", "firebase-history")
          .order("recorded_at", { ascending: false });

      let rawRows = [];
      if (!unlimited) {
        const { data, error } = await baseQuery().limit(500);
        if (error) throw error;
        rawRows = data || [];
      } else {
        const batchSize = 1000;
        let from = 0;
        while (true) {
          const { data, error } = await baseQuery().range(from, from + batchSize - 1);
          if (error) throw error;
          const batch = data || [];
          rawRows.push(...batch);
          if (batch.length < batchSize) break;
          from += batchSize;
        }
      }

      return rawRows.map((row, id) => {
        const nodeData = node === "node1" || node === "node2" ? row.payload?.nodes?.[node] : null;
        return {
          id,
          time: row.recorded_at,
          logType: row.payload?.log_type ?? null,
          nodeLabel: node === "all" ? "Agregasi" : node === "node1" ? "Node 1" : "Node 2",
          temperature: finiteOr(nodeData?.temperature_c, row.temperature_c),
          humidity: finiteOr(nodeData?.humidity_percent, row.humidity_percent),
          thi: finiteOr(nodeData?.thi, row.thi),
          ammonia: row.ammonia_indicator,
          fanOn: row.fan_state,
          pumpOn: row.pump_state,
        };
      });
    },
    async getNotifications() { if (!currentUser) return []; const { data, error } = await client.from("notifications").select("*").eq("user_id", currentUser.id).order("created_at", { ascending: false }); if (error) throw error; return (data || []).map((row) => ({ id: row.id, title: row.title, body: row.body, isRead: Boolean(row.read_at), createdAt: row.created_at })); },
    async markNotificationRead(id) { const { error } = await client.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", id).eq("user_id", currentUser?.id); if (error) throw error; },
  };
  const authService = {
    async login(username, password) {
      const clean = String(username || "").trim().toLowerCase();
      const candidates = clean.includes("@") ? [clean] : [`${clean}@dreamsheep.web.id`, `${clean}@dreamsheep.local`];
      let authData = null;
      let lastError = null;
      for (const email of candidates) {
        const { data, error } = await client.auth.signInWithPassword({ email, password });
        if (!error && data?.user) {
          authData = data;
          lastError = null;
          break;
        }
        lastError = error;
      }
      if (!authData) {
        const msg = lastError?.message || "";
        if (/invalid login credentials/i.test(msg)) throw new Error("Username/email atau password salah.");
        throw lastError || new Error("Login gagal.");
      }
      const { data: row, error: profileError } = await client.from("profiles").select("*").eq("id", authData.user.id).single();
      if (profileError) throw profileError;
      if (row.is_active === false) {
        await client.auth.signOut();
        localStorage.removeItem("dreamsheep_user_v1");
        throw new Error("Akun ini dinonaktifkan oleh Admin.");
      }
      currentUser = profile({ ...row, email: authData.user.email });
      currentUser.id = authData.user.id;
      localStorage.setItem("dreamsheep_user_v1", JSON.stringify(currentUser));
      return currentUser;
    },
    async restoreSession() {
      const { data, error } = await client.auth.getSession();
      if (error || !data?.session?.user) {
        currentUser = null;
        localStorage.removeItem("dreamsheep_user_v1");
        return null;
      }
      const { data: row, error: profileError } = await client.from("profiles").select("*").eq("id", data.session.user.id).single();
      if (profileError || !row || row.is_active === false) {
        await client.auth.signOut();
        currentUser = null;
        localStorage.removeItem("dreamsheep_user_v1");
        return null;
      }
      currentUser = profile({ ...row, email: data.session.user.email });
      currentUser.id = data.session.user.id;
      localStorage.setItem("dreamsheep_user_v1", JSON.stringify(currentUser));
      return currentUser;
    },
    async logout() { await client.auth.signOut(); currentUser = null; localStorage.removeItem("dreamsheep_user_v1"); },
    async uploadAvatar(file) {
      if (!currentUser?.id) throw new Error("Sesi login tidak tersedia.");
      const { blob, contentType, extension } = await compressAvatarFile(file);
      const path = `${currentUser.id}/avatar.${extension}`;
      const upload = await client.storage.from("avatars").upload(path, blob, { upsert: true, contentType, cacheControl: "3600" });
      if (upload.error) throw upload.error;
      const { data: pub } = client.storage.from("avatars").getPublicUrl(path);
      const versionedUrl = `${pub.publicUrl}?v=${Date.now()}`;
      const { data: savedUrl, error: rpcError } = await client.rpc("set_own_avatar", { new_avatar_url: versionedUrl });
      if (rpcError) throw rpcError;
      currentUser = { ...currentUser, avatarUrl: savedUrl || versionedUrl };
      localStorage.setItem("dreamsheep_user_v1", JSON.stringify(currentUser));
      return currentUser;
    },
    async removeAvatar() {
      if (!currentUser?.id) throw new Error("Sesi login tidak tersedia.");
      await client.storage.from("avatars").remove([`${currentUser.id}/avatar.webp`, `${currentUser.id}/avatar.jpg`]).catch(() => {});
      const { error: rpcError } = await client.rpc("set_own_avatar", { new_avatar_url: "" });
      if (rpcError) throw rpcError;
      currentUser = { ...currentUser, avatarUrl: "" };
      localStorage.setItem("dreamsheep_user_v1", JSON.stringify(currentUser));
      return currentUser;
    },
    getCurrentUser() {
      try { currentUser ||= JSON.parse(localStorage.getItem("dreamsheep_user_v1")); } catch {}
      if (currentUser && (!currentUser.farmName || currentUser.farmName === "DREAMSHEEP")) {
        currentUser = { ...currentUser, farmName: "Domba Kiloan Kandangku" };
      }
      return currentUser;
    },
    switchDemoRole() { return currentUser; },
  };
  const adminSettingsService = {
    async getThresholds() {
      const { data, error } = await client.from("thresholds_config").select("*").eq("id", true).single();
      if (error) throw error;
      return { version: data.version, thiFanOn: data.thi_fan_on, thiFanOff: data.thi_fan_off, ammoniaPumpOn: data.ammonia_pump_on, pumpSprayDurationSec: data.pump_spray_duration_sec, pumpCooldownMin: data.pump_cooldown_min, alertCooldownMin: data.alert_cooldown_min, syncStatus: data.sync_status, updatedAt: data.updated_at, updatedBy: data.updated_by };
    },
    async updateThresholds(payload, actorUsername = "admin") {
      if (Number(payload.thiFanOff) >= Number(payload.thiFanOn)) throw new Error("Ambang THI OFF harus lebih kecil daripada ambang THI ON.");
      const { data, error } = await client.from("thresholds_config").update({ thi_fan_on: Number(payload.thiFanOn), thi_fan_off: Number(payload.thiFanOff), ammonia_pump_on: Number(payload.ammoniaPumpOn), pump_spray_duration_sec: Number(payload.pumpSprayDurationSec), pump_cooldown_min: Number(payload.pumpCooldownMin), alert_cooldown_min: Number(payload.alertCooldownMin), version: (await this.getThresholds()).version + 1, sync_status: "PENDING", updated_by: currentUser.id, updated_at: new Date().toISOString() }).eq("id", true).select().single();
      if (error) throw error;
      await client.from("audit_log").insert({ actor_id: currentUser.id, action: "THRESHOLD_UPDATE", target_type: "thresholds_config", target_id: "default", result: "PENDING", metadata: { actorUsername } });
      return { ...payload, version: data.version, syncStatus: data.sync_status, updatedAt: data.updated_at, updatedBy: actorUsername };
    },
    async getDevices() { const { data, error } = await client.from("devices").select("*").order("id"); if (error) throw error; return (data || []).map((d) => ({ id: d.id, code: d.id, name: d.name, location: d.name, firmwareVersion: "-", status: d.connection, readiness: d.readiness })); },
    async updateDeviceConfig(deviceId, payload) { const { data, error } = await client.from("devices").update(payload).eq("id", deviceId).select().single(); if (error) throw error; return data; },
    async getUsers() { const { data, error } = await client.from("profiles").select("*").order("created_at", { ascending: false }); if (error) throw error; return (data || []).map(profile); },
    async upsertUser(userPayload) { if (!userPayload.id) throw new Error("Buat akun Auth melalui Supabase Dashboard atau Edge Function terlebih dahulu."); const { data, error } = await client.from("profiles").upsert({ id: userPayload.id, username: userPayload.username.trim().toLowerCase(), full_name: userPayload.fullName.trim(), role: userPayload.role === "admin" ? "admin" : "farmer" }).select().single(); if (error) throw error; return profile(data); },
    async toggleUserActive(userId) { if (userId === currentUser?.id) throw new Error("Admin tidak dapat menonaktifkan akun yang sedang digunakan."); const { data: target, error: readError } = await client.from("profiles").select("id,role,is_active").eq("id", userId).single(); if (readError) throw readError; if (target.role === "admin" && target.is_active) { const { count, error } = await client.from("profiles").select("id", { count: "exact", head: true }).eq("role", "admin").eq("is_active", true); if (error) throw error; if (count <= 1) throw new Error("Tidak dapat menonaktifkan akun Admin aktif terakhir."); } const { error } = await client.from("profiles").update({ is_active: !target.is_active }).eq("id", userId); if (error) throw error; },
    async getFirmwareReleases() { const { data, error } = await client.from("firmware_releases").select("*").order("created_at", { ascending: false }); if (error) throw error; return (data || []).map((r) => ({ ...r, targetDevice: r.target_device, fileName: r.file_name, otaStatus: r.ota_status, uploadedAt: r.created_at })); },
    async triggerOtaUpdate({ version, changelog, file, fileName, targetDevice }) { if (!file && !fileName) throw new Error("Pilih file firmware .bin terlebih dahulu."); let storagePath = null; if (file) { if (!file.name.endsWith(".bin")) throw new Error("File firmware harus berformat .bin."); storagePath = `${targetDevice}/${Date.now()}-${file.name}`; const upload = await client.storage.from("firmware-bins").upload(storagePath, file, { upsert: false, contentType: "application/octet-stream" }); if (upload.error) throw upload.error; } const { data, error } = await client.from("firmware_releases").insert({ version, changelog: changelog || "", file_name: file?.name || fileName, storage_path: storagePath, target_device: targetDevice, created_by: currentUser.id }).select().single(); if (error) throw error; const command = await client.from("commands").insert({ device_id: targetDevice, actuator: "ota", requested_by: currentUser.id, payload: { release_id: data.id, version, storage_path: storagePath } }); if (command.error) throw command.error; return { ...data, targetDevice, fileName: data.file_name, otaStatus: data.ota_status }; },
    async getAuditLogs() { const { data, error } = await client.from("audit_log").select("*").order("created_at", { ascending: false }).limit(100); if (error) throw error; return (data || []).map((l) => ({ id: l.id, eventType: l.action, description: l.action, actor: l.actor_id, role: "admin", createdAt: l.created_at })); },
  };
  return { authService, monitoringService, adminSettingsService };
}
