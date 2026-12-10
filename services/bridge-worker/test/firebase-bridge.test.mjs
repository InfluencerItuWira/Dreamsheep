import test from "node:test";
import assert from "node:assert/strict";
import {
  createFirebaseAuthClient,
  createFirebaseHistorySync,
  createFirebaseToMqttBridge,
  deterministicMessageId,
  transformFirebaseHistoryEntry,
  transformFirebaseSnapshot,
} from "../src/firebase-bridge.mjs";
import { validateEnvelope } from "../src/worker.mjs";

const UUID_V5_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const SAMPLE_MASTER = {
  Amonia_PPM: 5.05698,
  Amonia_Raw: 1083,
  LastUpdate: 1796899377208,
  LastUpdate_WIB: "2026-12-10 17:42:57",
  Status_Amonia: "AMAN",
  Status_Kipas: "MENYALA",
  Status_Pompa: "MATI",
  Voltase_NH3: 0.87275,
};

const SAMPLE_NODES = {
  Node1: {
    Kelembapan: 87.2,
    PaketDiterima: 101,
    Status: "ONLINE",
    Suhu: 29.57,
    THI: 83.28424,
  },
  Node2: {
    Kelembapan: 81.6,
    PaketDiterima: 91,
    Status: "ONLINE",
    Suhu: 30.01,
    THI: 83.14576,
  },
};

test("transforms dual-node Firebase snapshot into valid MQTT v1 envelope", () => {
  const envelope = transformFirebaseSnapshot({
    master: SAMPLE_MASTER,
    nodes: SAMPLE_NODES,
    deviceId: "master-01",
    sequence: 4,
  });

  assert.ok(envelope);
  assert.doesNotThrow(() => validateEnvelope(envelope));
  assert.match(envelope.message_id, UUID_V5_RE);
  assert.equal(envelope.device_id, "master-01");
  assert.equal(envelope.timestamp, new Date(SAMPLE_MASTER.LastUpdate).toISOString());
  assert.equal(envelope.payload.source, "firebase-rtdb");
  assert.equal(envelope.payload.sequence, 4);
  assert.equal(envelope.payload.temperature_c, 29.79);
  assert.equal(envelope.payload.humidity_percent, 84.4);
  assert.equal(envelope.payload.thi, 83.22);
  assert.equal(envelope.payload.ammonia_indicator, 5.06);
  assert.equal(envelope.payload.fan_state, true);
  assert.equal(envelope.payload.pump_state, "OFF");
  assert.equal(envelope.payload.sensor_fault, false);
  assert.deepEqual(envelope.payload.nodes.node1, {
    status: "ONLINE",
    temperature_c: 29.57,
    humidity_percent: 87.2,
    thi: 83.28,
    packets: 101,
  });
  assert.deepEqual(envelope.payload.nodes.node2, {
    status: "ONLINE",
    temperature_c: 30.01,
    humidity_percent: 81.6,
    thi: 83.15,
    packets: 91,
  });
});

test("deterministicMessageId is stable for same timestamp and distinct across updates", () => {
  const idA1 = deterministicMessageId("master-01", 1796899377208);
  const idA2 = deterministicMessageId("master-01", 1796899377208);
  const idB = deterministicMessageId("master-01", 1796899382208);

  assert.match(idA1, UUID_V5_RE);
  assert.equal(idA1, idA2);
  assert.notEqual(idA1, idB);
});

test("degrades cleanly to single online node and sets sensor_fault when both nodes offline", () => {
  const singleNode = transformFirebaseSnapshot({
    master: { ...SAMPLE_MASTER, Status_Pompa: "MENYALA" },
    nodes: {
      Node1: SAMPLE_NODES.Node1,
      Node2: { Status: "TERPUTUS", PaketDiterima: 0 },
    },
  });
  assert.equal(singleNode.payload.sensor_fault, false);
  assert.equal(singleNode.payload.temperature_c, 29.57);
  assert.equal(singleNode.payload.humidity_percent, 87.2);
  assert.equal(singleNode.payload.pump_state, "ON");
  assert.equal(singleNode.payload.nodes.node2.status, "OFFLINE");
  assert.equal(singleNode.payload.nodes.node2.temperature_c, null);

  const bothOffline = transformFirebaseSnapshot({
    master: SAMPLE_MASTER,
    nodes: {
      Node1: { Status: "TERPUTUS" },
      Node2: { Status: "TERPUTUS" },
    },
  });
  assert.equal(bothOffline.payload.sensor_fault, true);
  assert.equal(bothOffline.payload.temperature_c, null);
  assert.equal(bothOffline.payload.humidity_percent, null);
  assert.equal(bothOffline.payload.thi, null);
});

test("maps PEMANASAN ammonia status to 0 indicative ppm", () => {
  const envelope = transformFirebaseSnapshot({
    master: {
      LastUpdate: 1796899377208,
      Status_Amonia: "PEMANASAN",
      Status_Kipas: "MATI",
      Status_Pompa: "MATI",
    },
    nodes: SAMPLE_NODES,
  });
  assert.equal(envelope.payload.ammonia_indicator, 0);
  assert.equal(envelope.payload.fan_state, false);
  assert.equal(envelope.payload.pump_state, "OFF");
});

test("bridge deduplicates unchanged LastUpdate and skips initial stale data", async () => {
  let now = 1_796_900_000_000;
  let currentMaster = { ...SAMPLE_MASTER, LastUpdate: now - 600_000 }; // older than 300s
  const published = [];

  const fetchImpl = async (url) => {
    if (url.includes("accounts:signUp")) {
      return { ok: true, status: 200, json: async () => ({ idToken: "tok-1", refreshToken: "ref-1", expiresIn: "3600" }) };
    }
    if (url.includes("/Master.json")) {
      return { ok: true, status: 200, json: async () => currentMaster };
    }
    if (url.includes("/Nodes.json")) {
      return { ok: true, status: 200, json: async () => SAMPLE_NODES };
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const bridge = createFirebaseToMqttBridge({
    databaseUrl: "https://example-rtdb.firebaseio.com",
    apiKey: "test-api-key",
    maxInitialStaleMs: 300_000,
    fetchImpl,
    nowFn: () => now,
    publish: async (topic, envelope) => published.push({ topic, envelope }),
  });

  // Initial stale snapshot skipped
  const r1 = await bridge.pollOnce();
  assert.equal(r1.published, false);
  assert.equal(r1.reason, "stale_initial");
  assert.equal(published.length, 0);

  // Fresh update publishes once
  now += 5_000;
  currentMaster = { ...SAMPLE_MASTER, LastUpdate: now - 2_000 };
  const r2 = await bridge.pollOnce();
  assert.equal(r2.published, true);
  assert.equal(published.length, 1);
  assert.equal(published[0].topic, "dreamsheep/master-01/telemetry");

  // Unchanged LastUpdate is deduplicated
  const r3 = await bridge.pollOnce();
  assert.equal(r3.published, false);
  assert.equal(r3.reason, "unchanged");
  assert.equal(published.length, 1);

  // Advancing LastUpdate publishes again
  now += 5_000;
  currentMaster = { ...SAMPLE_MASTER, LastUpdate: now - 1_000 };
  const r4 = await bridge.pollOnce();
  assert.equal(r4.published, true);
  assert.equal(published.length, 2);
  assert.equal(published[1].envelope.payload.sequence, 2);
});

test("auth client signs up anonymously, refreshes expiring token, and retries 401", async () => {
  let now = 1_796_900_000_000;
  let authCalls = 0;
  let refreshCalls = 0;
  let rtdbAttempts = 0;
  const published = [];

  const fetchImpl = async (url) => {
    if (url.includes("identitytoolkit.googleapis.com")) {
      authCalls += 1;
      return { ok: true, status: 200, json: async () => ({ idToken: "id-initial", refreshToken: "ref-1", expiresIn: "3600" }) };
    }
    if (url.includes("securetoken.googleapis.com")) {
      refreshCalls += 1;
      return { ok: true, status: 200, json: async () => ({ id_token: "id-refreshed", refresh_token: "ref-2", expires_in: "3600" }) };
    }
    if (url.includes("/Master.json") || url.includes("/Nodes.json")) {
      rtdbAttempts += 1;
      if (url.includes("auth=id-initial")) {
        return { ok: false, status: 401, json: async () => ({ error: "Unauthorized" }) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => (url.includes("/Master.json") ? { ...SAMPLE_MASTER, LastUpdate: now - 1_000 } : SAMPLE_NODES),
      };
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const auth = createFirebaseAuthClient({ apiKey: "secret-key", fetchImpl, nowFn: () => now });
  assert.equal(await auth.getToken(), "id-initial");
  assert.equal(authCalls, 1);

  now += 3_400_000; // inside 300s refresh margin
  assert.equal(await auth.getToken(), "id-refreshed");
  assert.equal(refreshCalls, 1);

  const bridge = createFirebaseToMqttBridge({
    databaseUrl: "https://example-rtdb.firebaseio.com",
    apiKey: "secret-key",
    fetchImpl,
    nowFn: () => now,
    publish: async (topic, envelope) => published.push({ topic, envelope }),
  });

  const res = await bridge.pollOnce();
  assert.equal(res.published, true);
  assert.equal(published.length, 1);
  assert.ok(rtdbAttempts >= 4); // 2 failed with id-initial (401), then 2 succeeded with id-refreshed
});

test("transformFirebaseHistoryEntry transforms real Firebase History record and handles fallbacks", () => {
  const realEntry = {
    amonia_ppm: 5.27693,
    amonia_raw: 1091,
    kipas: "MENYALA",
    nodes: {
      Node1: { kelembapan: 86.95, status: "ONLINE", suhu: 29.75, thi: 83.54682 },
      Node2: { kelembapan: 82.45, status: "ONLINE", suhu: 30.35, thi: 83.83077 },
    },
    pompa: "MATI",
    status_amonia: "AMAN",
    thi_max: 83.83077,
    timestamp: "2026-12-10 17:38:24",
    timestamp_server: 1796899104751,
    tipe_log: "HEARTBEAT_AMAN",
    voltase_nh3: 0.87919,
  };

  const row = transformFirebaseHistoryEntry("-P8UX5UiaBeoJMrZvzOn", realEntry, "master-01");
  assert.ok(row);
  assert.equal(row.device_id, "master-01");
  assert.match(row.message_id, UUID_V5_RE);
  assert.equal(row.recorded_at, new Date(1796899104751).toISOString());
  assert.equal(row.temperature_c, 30.05);
  assert.equal(row.humidity_percent, 84.7);
  assert.equal(row.thi, 83.69);
  assert.equal(row.ammonia_indicator, 5.28);
  assert.equal(row.fan_state, true);
  assert.equal(row.pump_state, false);
  assert.equal(row.payload.source, "firebase-history");
  assert.equal(row.payload.log_type, "HEARTBEAT_AMAN");
  assert.equal(row.payload.firebase_key, "-P8UX5UiaBeoJMrZvzOn");

  // Deterministic per pushKey
  const rowAgain = transformFirebaseHistoryEntry("-P8UX5UiaBeoJMrZvzOn", realEntry, "master-01");
  const rowOtherKey = transformFirebaseHistoryEntry("-P8UX5UiaBeoJMrZvzOo", realEntry, "master-01");
  assert.equal(row.message_id, rowAgain.message_id);
  assert.notEqual(row.message_id, rowOtherKey.message_id);

  // "Waktu Gagal Didapat" with valid timestamp_server still succeeds
  const rowWithBrokenText = transformFirebaseHistoryEntry("-P8UU3s", {
    ...realEntry,
    timestamp: "Waktu Gagal Didapat",
    timestamp_server: 1796898311705,
  });
  assert.equal(rowWithBrokenText.recorded_at, new Date(1796898311705).toISOString());

  // Missing timestamp_server falls back to WIB timestamp
  const { timestamp_server: _omitted, ...wibOnly } = realEntry;
  const rowWib = transformFirebaseHistoryEntry("-P8Wib", wibOnly);
  assert.equal(rowWib.recorded_at, "2026-12-10T10:38:24.000Z");

  // Missing both timestamps returns null
  assert.equal(transformFirebaseHistoryEntry("-P8None", { ...wibOnly, timestamp: "Waktu Gagal Didapat" }), null);

  // Both nodes offline marks sensor_fault: true and nulls sensor metrics
  const offlineRow = transformFirebaseHistoryEntry("-P8Off", {
    ...realEntry,
    nodes: { Node1: { status: "TERPUTUS" }, Node2: { status: "TERPUTUS" } },
  });
  assert.equal(offlineRow.payload.sensor_fault, true);
  assert.equal(offlineRow.temperature_c, null);
  assert.equal(offlineRow.humidity_percent, null);
  assert.equal(offlineRow.thi, null);
});

test("createFirebaseHistorySync fetches bounded initial and incremental windows and retries 401", async () => {
  const urls = [];
  const persistedBatches = [];
  let authorizedAfterRetry = false;

  const fetchImpl = async (url) => {
    urls.push(url);
    if (url.includes("identitytoolkit.googleapis.com")) {
      return { ok: true, status: 200, json: async () => ({ idToken: authorizedAfterRetry ? "tok-2" : "tok-1", refreshToken: "", expiresIn: "3600" }) };
    }
    if (url.includes("/History.json")) {
      if (url.includes("auth=tok-1")) {
        authorizedAfterRetry = true;
        return { ok: false, status: 401, json: async () => ({ error: "Unauthorized" }) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          "-P1": {
            timestamp_server: 1796899104751,
            amonia_ppm: 5.1,
            kipas: "MENYALA",
            pompa: "MATI",
            status_amonia: "AMAN",
            tipe_log: "HEARTBEAT_AMAN",
            nodes: { Node1: { status: "ONLINE", suhu: 29.5, kelembapan: 80.0, thi: 82.0 } },
          },
        }),
      };
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const sync = createFirebaseHistorySync({
    databaseUrl: "https://example-rtdb.firebaseio.com",
    apiKey: "secret-key",
    initialLimit: 1000,
    incrementalLimit: 20,
    fetchImpl,
    persistRows: async (rows) => persistedBatches.push(rows),
  });

  const first = await sync.syncOnce();
  assert.equal(first.synced, 1);
  assert.ok(urls.some((u) => u.includes("orderBy=%22%24key%22&limitToLast=1000")));
  assert.equal(persistedBatches.length, 1);
  assert.equal(persistedBatches[0][0].payload.source, "firebase-history");

  const second = await sync.syncOnce();
  assert.equal(second.synced, 1);
  assert.ok(urls.some((u) => u.includes("orderBy=%22%24key%22&limitToLast=20")));
  assert.equal(sync.getStatus().initialBackfillDone, true);
  assert.equal(sync.getStatus().syncedCount, 2);
});
