/**
 * @fileoverview Firebase RTDB -> MQTT Telemetry Bridge Adapter (SDD §2.3 / §4.1).
 * Membaca snapshot live `/Dream-Sheep/Master` dan `/Dream-Sheep/Nodes` dari Firebase
 * RTDB menggunakan Anonymous Auth tanpa menarik `/History`, lalu mengonversinya ke
 * amplop MQTT v1 (`dreamsheep/<device_id>/telemetry`) untuk diproses oleh Mosquitto,
 * Bridge Worker, Supabase, PWA, dan notifikasi WAHA.
 */

import { createHash } from "node:crypto";

const DEFAULT_HTTP_TIMEOUT_MS = 8_000;
const TOKEN_REFRESH_MARGIN_MS = 300_000;

/** Memvalidasi angka terbatas (menolak null, string kosong, boolean, NaN, Infinity). */
function toFiniteNumber(value) {
  if (value === null || value === undefined || value === "" || typeof value === "boolean") {
    return null;
  }
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

/** Membulatkan angka terbatas ke 2 angka di belakang koma, atau `null` jika tidak valid. */
export function round2(value) {
  const num = toFiniteNumber(value);
  return num === null ? null : Math.round(num * 100) / 100;
}

/** Menghitung Temperature-Humidity Index (THI) sesuai rumus SRS §5. */
export function computeThi(tempC, humidityPercent) {
  return 0.8 * tempC + (humidityPercent / 100) * (tempC - 14.4) + 46.4;
}

/**
 * Menghasilkan UUID deterministik RFC-4122 (versi 5) dari `deviceId` dan `lastUpdateMs`
 * agar kolom `public.telemetry.message_id uuid unique` melakukan deduplikasi otomatis.
 */
export function deterministicMessageId(deviceId, lastUpdateMs) {
  const digest = createHash("sha256")
    .update(`dreamsheep-firebase-rtdb:${deviceId}:${lastUpdateMs}`)
    .digest();
  const bytes = Uint8Array.from(digest.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Buffer.from(bytes).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function parseFirebaseNode(raw) {
  const status = raw?.Status === "ONLINE" ? "ONLINE" : "OFFLINE";
  const temperature_c = round2(raw?.Suhu);
  const humidity_percent = round2(raw?.Kelembapan);
  let thi = round2(raw?.THI);
  if (thi === null && temperature_c !== null && humidity_percent !== null) {
    thi = round2(computeThi(temperature_c, humidity_percent));
  }
  const rawPackets = toFiniteNumber(raw?.PaketDiterima);
  const packets = rawPackets !== null && rawPackets >= 0 ? Math.trunc(rawPackets) : 0;
  const usable = status === "ONLINE" && temperature_c !== null && humidity_percent !== null;
  return {
    data: { status, temperature_c, humidity_percent, thi, packets },
    usable,
  };
}

function averageField(items, field) {
  const values = items.map((item) => item[field]).filter((val) => val !== null);
  if (values.length === 0) return null;
  const sum = values.reduce((acc, val) => acc + val, 0);
  return round2(sum / values.length);
}

/**
 * Mengonversi payload Firebase RTDB (`Master` + `Nodes`) menjadi amplop telemetri MQTT v1.
 * Mengembalikan `null` jika `Master.LastUpdate` belum tersedia atau tidak valid.
 */
export function transformFirebaseSnapshot({ master, nodes, deviceId = "master-01", sequence = 0 }) {
  if (!master || typeof master !== "object") return null;
  const rawLastUpdate = toFiniteNumber(master.LastUpdate);
  if (rawLastUpdate === null || rawLastUpdate <= 0) return null;
  const lastUpdateMs = Math.trunc(rawLastUpdate);

  const parsed1 = parseFirebaseNode(nodes?.Node1);
  const parsed2 = parseFirebaseNode(nodes?.Node2);
  const usableNodes = [parsed1, parsed2].filter((entry) => entry.usable).map((entry) => entry.data);

  const sensor_fault = usableNodes.length === 0;
  const temperature_c = sensor_fault ? null : averageField(usableNodes, "temperature_c");
  const humidity_percent = sensor_fault ? null : averageField(usableNodes, "humidity_percent");
  const thi = sensor_fault ? null : averageField(usableNodes, "thi");

  let ammonia_indicator = null;
  if (master.Status_Amonia === "PEMANASAN") {
    ammonia_indicator = 0;
  } else {
    const ppm = toFiniteNumber(master.Amonia_PPM);
    if (ppm !== null) {
      ammonia_indicator = round2(Math.max(0, ppm));
    }
  }

  const fan_state = master.Status_Kipas === "MENYALA";
  const pump_state = master.Status_Pompa === "MENYALA" ? "ON" : "OFF";

  return {
    schema_version: 1,
    message_id: deterministicMessageId(deviceId, lastUpdateMs),
    device_id: deviceId,
    timestamp: new Date(lastUpdateMs).toISOString(),
    type: "telemetry",
    payload: {
      sequence: Number.isInteger(sequence) && sequence >= 0 ? sequence : 0,
      source: "firebase-rtdb",
      temperature_c,
      humidity_percent,
      thi,
      ammonia_indicator,
      ammonia_status: typeof master.Status_Amonia === "string" ? master.Status_Amonia : null,
      fan_state,
      fan_mode: "AUTO",
      pump_state,
      sensor_fault,
      relay_fault: false,
      nodes: {
        node1: parsed1.data,
        node2: parsed2.data,
      },
    },
  };
}

function timeoutSignal(ms = DEFAULT_HTTP_TIMEOUT_MS) {
  return typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(ms) : undefined;
}

/**
 * Mengelola autentikasi Firebase Anonymous Auth dan refresh token otomatis tanpa
 * pernah membocorkan `apiKey`, `idToken`, atau `refreshToken` ke pesan error/log.
 */
export function createFirebaseAuthClient({ apiKey, fetchImpl = fetch, nowFn = Date.now }) {
  if (!apiKey) throw new Error("Firebase auth client requires apiKey");
  let idToken = "";
  let refreshToken = "";
  let expiresAtMs = 0;

  async function requestAnonymousSignUp() {
    const response = await fetchImpl(
      `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ returnSecureToken: true }),
        signal: timeoutSignal(),
      },
    );
    if (!response.ok) {
      throw new Error(`Firebase anonymous auth failed: HTTP ${response.status}`);
    }
    const data = await response.json();
    if (!data?.idToken) {
      throw new Error("Firebase anonymous auth failed: missing token");
    }
    const expiresInSec = toFiniteNumber(data.expiresIn) ?? 3600;
    idToken = data.idToken;
    refreshToken = data.refreshToken || "";
    expiresAtMs = nowFn() + expiresInSec * 1000;
    return idToken;
  }

  async function requestTokenRefresh() {
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }).toString();
    const response = await fetchImpl(
      `https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
        signal: timeoutSignal(),
      },
    );
    if (!response.ok) {
      throw new Error(`Firebase token refresh failed: HTTP ${response.status}`);
    }
    const data = await response.json();
    if (!data?.id_token) {
      throw new Error("Firebase token refresh failed: missing token");
    }
    const expiresInSec = toFiniteNumber(data.expires_in) ?? 3600;
    idToken = data.id_token;
    refreshToken = data.refresh_token || refreshToken;
    expiresAtMs = nowFn() + expiresInSec * 1000;
    return idToken;
  }

  return {
    async getToken(forceRefresh = false) {
      if (!forceRefresh && idToken && nowFn() < expiresAtMs - TOKEN_REFRESH_MARGIN_MS) {
        return idToken;
      }
      if (refreshToken) {
        try {
          return await requestTokenRefresh();
        } catch {
          refreshToken = "";
          idToken = "";
          expiresAtMs = 0;
        }
      }
      return requestAnonymousSignUp();
    },
  };
}

function normalizeRootPath(rootPath) {
  const trimmed = String(rootPath || "/Dream-Sheep").trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

/**
 * Membangun adapter polling Firebase RTDB -> MQTT untuk membelokkan telemetri
 * dari firmware eksisting tanpa memodifikasi perangkat ESP32 di kandang.
 */
export function createFirebaseToMqttBridge({
  databaseUrl,
  apiKey,
  rootPath = "/Dream-Sheep",
  deviceId = "master-01",
  pollIntervalMs = 10_000,
  maxInitialStaleMs = 300_000,
  publish,
  fetchImpl = fetch,
  nowFn = Date.now,
  logger = console,
}) {
  if (!databaseUrl) throw new Error("Firebase bridge requires databaseUrl");
  if (!apiKey) throw new Error("Firebase bridge requires apiKey");
  if (typeof publish !== "function") throw new Error("Firebase bridge requires publish callback");

  const baseUrl = databaseUrl.replace(/\/+$/, "");
  const cleanRoot = normalizeRootPath(rootPath);
  const auth = createFirebaseAuthClient({ apiKey, fetchImpl, nowFn });

  let timer = null;
  let polling = false;
  let lastUpdateMs = null;
  let sequence = 0;
  let publishedCount = 0;
  let lastPollAt = null;
  let lastPublishedAt = null;
  let lastError = null;

  async function fetchRtdbJson(subPath, token) {
    const response = await fetchImpl(
      `${baseUrl}${cleanRoot}/${subPath}.json?auth=${encodeURIComponent(token)}`,
      { signal: timeoutSignal() },
    );
    return response;
  }

  async function fetchSnapshotWithRetry() {
    let token = await auth.getToken(false);
    let [masterRes, nodesRes] = await Promise.all([
      fetchRtdbJson("Master", token),
      fetchRtdbJson("Nodes", token),
    ]);
    if (masterRes.status === 401 || masterRes.status === 403 || nodesRes.status === 401 || nodesRes.status === 403) {
      token = await auth.getToken(true);
      [masterRes, nodesRes] = await Promise.all([
        fetchRtdbJson("Master", token),
        fetchRtdbJson("Nodes", token),
      ]);
    }
    if (!masterRes.ok) {
      throw new Error(`Firebase Master fetch failed: HTTP ${masterRes.status}`);
    }
    if (!nodesRes.ok) {
      throw new Error(`Firebase Nodes fetch failed: HTTP ${nodesRes.status}`);
    }
    const [master, nodes] = await Promise.all([masterRes.json(), nodesRes.json()]);
    return { master, nodes };
  }

  async function pollOnce() {
    if (polling) return { published: false, reason: "busy" };
    polling = true;
    lastPollAt = new Date(nowFn()).toISOString();
    try {
      const { master, nodes } = await fetchSnapshotWithRetry();
      const rawUpdate = toFiniteNumber(master?.LastUpdate);
      if (rawUpdate === null || rawUpdate <= 0) {
        lastError = null;
        return { published: false, reason: "missing_timestamp" };
      }
      const updateMs = Math.trunc(rawUpdate);
      if (lastUpdateMs !== null && updateMs <= lastUpdateMs) {
        lastError = null;
        return { published: false, reason: "unchanged" };
      }
      if (lastUpdateMs === null && maxInitialStaleMs > 0 && nowFn() - updateMs > maxInitialStaleMs) {
        lastUpdateMs = updateMs;
        lastError = null;
        return { published: false, reason: "stale_initial" };
      }

      const nextSequence = sequence + 1;
      const envelope = transformFirebaseSnapshot({
        master,
        nodes,
        deviceId,
        sequence: nextSequence,
      });
      if (!envelope) {
        lastError = null;
        return { published: false, reason: "invalid_snapshot" };
      }

      await publish(`dreamsheep/${deviceId}/telemetry`, envelope);
      lastUpdateMs = updateMs;
      sequence = nextSequence;
      publishedCount += 1;
      lastPublishedAt = new Date(nowFn()).toISOString();
      lastError = null;
      return { published: true, messageId: envelope.message_id, sequence };
    } catch (err) {
      lastError = err?.message || "Unknown Firebase bridge error";
      logger.error(`Firebase bridge poll error: ${lastError}`);
      return { published: false, reason: "error", error: lastError };
    } finally {
      polling = false;
    }
  }

  return {
    async start() {
      await pollOnce();
      if (!timer) {
        timer = setInterval(() => {
          pollOnce().catch(() => {});
        }, pollIntervalMs);
        timer.unref?.();
      }
    },
    stop() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },
    pollOnce,
    getStatus() {
      return {
        enabled: true,
        deviceId,
        pollIntervalMs,
        lastPollAt,
        lastPublishedAt,
        lastUpdateMs,
        publishedCount,
        lastError,
      };
    },
  };
}
