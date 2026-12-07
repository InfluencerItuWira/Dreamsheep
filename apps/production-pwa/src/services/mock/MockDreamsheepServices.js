/**
 * ============================================================================
 * MockDreamsheepServices — Implementasi Mock Lengkap & Offline-Ready
 * ============================================================================
 * TODO(supabase): Buat `src/services/supabase/SupabaseDreamsheepServices.js`
 * dengan method signature yang identik, lalu tukar di `ServiceContext.jsx`.
 */

import { compressAvatarFile } from "../../utils/avatarImage";

const CACHE_KEY_SNAPSHOT = "dreamsheep_last_snapshot_v1";
const CACHE_KEY_USER = "dreamsheep_user_v1";

const INITIAL_SERIES_24H = [
  {
    time: "00:00",
    temperature: 23.2,
    humidity: 68,
    ammonia: 6.2,
    thi: 70.4,
    node1Temp: 23.0,
    node2Temp: 23.4,
    node1Hum: 67,
    node2Hum: 69,
    node1Thi: 70.1,
    node2Thi: 70.7,
    fanOn: false,
    pumpOn: false,
  },
  {
    time: "06:00",
    temperature: 22.0,
    humidity: 64,
    ammonia: 6.8,
    thi: 69.2,
    node1Temp: 21.8,
    node2Temp: 22.2,
    node1Hum: 63,
    node2Hum: 65,
    node1Thi: 68.9,
    node2Thi: 69.5,
    fanOn: false,
    pumpOn: false,
  },
  {
    time: "12:00",
    temperature: 27.6,
    humidity: 58,
    ammonia: 8.4,
    thi: 75.8,
    node1Temp: 27.9,
    node2Temp: 27.3,
    node1Hum: 57,
    node2Hum: 59,
    node1Thi: 76.2,
    node2Thi: 75.4,
    fanOn: true,
    pumpOn: false,
  },
  {
    time: "18:00",
    temperature: 25.1,
    humidity: 62,
    ammonia: 7.1,
    thi: 73.1,
    node1Temp: 25.3,
    node2Temp: 24.9,
    node1Hum: 61,
    node2Hum: 63,
    node1Thi: 73.4,
    node2Thi: 72.8,
    fanOn: true,
    pumpOn: false,
  },
  {
    time: "Sekarang",
    temperature: 26.4,
    humidity: 65,
    ammonia: 7.5,
    thi: 74.0,
    node1Temp: 26.7,
    node2Temp: 26.1,
    node1Hum: 64,
    node2Hum: 66,
    node1Thi: 74.5,
    node2Thi: 73.5,
    fanOn: true,
    pumpOn: false,
  },
];

export function createMockDreamsheepServices() {
  let currentUser = (() => {
    try {
      const saved = localStorage.getItem(CACHE_KEY_USER);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  })();

  let thresholds = {
    version: 3,
    thiFanOn: 75.0,
    thiFanOff: 72.0,
    thiAlertCritical: 80.0,
    tempAlertHigh: 30.0,
    humidityAlertHigh: 85.0,
    ammoniaPumpOn: 25.0,
    pumpSprayDurationSec: 15,
    pumpCooldownMin: 15,
    alertCooldownMin: 15,
    syncStatus: "Tersinkronisasi",
    updatedAt: new Date().toISOString(),
    updatedBy: "admin",
  };

  let snapshot = {
    recordedAt: new Date().toISOString(),
    isDeviceOnline: true,
    barnStatus: "Normal",
    aggregated: {
      temperature: 26.4,
      humidity: 65,
      ammonia: 7.5,
      thi: 74,
    },
    nodes: {
      node1: {
        nodeId: "node-01",
        label: "Node 1 (Sisi Timur)",
        temperature: 26.7,
        humidity: 64,
        thi: 74.5,
        status: "ONLINE",
      },
      node2: {
        nodeId: "node-02",
        label: "Node 2 (Sisi Barat)",
        temperature: 26.1,
        humidity: 66,
        thi: 73.5,
        status: "ONLINE",
      },
    },
    actuators: {
      fanOn: true,
      fanMode: "AUTO",
      pumpState: "OFF",
      pumpHeldReason: "",
    },
    series24h: INITIAL_SERIES_24H,
  };

  let notifications = [
    {
      id: "notif-1",
      severity: "WARNING",
      parameter: "Indeks THI",
      measuredValue: "76.2 THI",
      thresholdValue: "75.0 THI",
      message: "THI Node 1 melampaui ambang aktivasi kipas. Kipas otomatis dinyalakan.",
      waDeliveryStatus: "Terkirim via WAHA",
      isRead: false,
      createdAt: "Hari ini, 12:14 WIB",
    },
    {
      id: "notif-2",
      severity: "INFO",
      parameter: "Gas Amonia",
      measuredValue: "7.5 ppm",
      thresholdValue: "25.0 ppm",
      message: "Kadar amonia kembali stabil pada zona aman setelah sirkulasi udara.",
      waDeliveryStatus: "In-App Only",
      isRead: true,
      createdAt: "Hari ini, 09:30 WIB",
    },
  ];

  let users = [
    {
      id: "u-1",
      username: "fahmi",
      fullName: "Fahmi Pratama",
      email: "fahmi@dreamsheep.local",
      role: "admin",
      farmName: "Domba Kiloan Kandangku",
      whatsappNumber: "6281234567890",
      receiveWaAlerts: true,
      isActive: true,
      avatarUrl: "",
    },
    {
      id: "u-2",
      username: "peternak1",
      fullName: "Kang Asep",
      email: "peternak1@dreamsheep.local",
      role: "peternak",
      farmName: "Domba Kiloan Kandangku",
      whatsappNumber: "6285678901234",
      receiveWaAlerts: true,
      isActive: true,
      avatarUrl: "",
    },
  ];

  let devices = [
    {
      id: "dev-master",
      code: "master-01",
      name: "ESP32 Main (Gateway & Relay)",
      location: "Panel Utama Kandang",
      status: "ONLINE",
      firmwareVersion: "v1.0.2",
      readIntervalSec: 5,
      sendIntervalSec: 10,
      lastSeenAt: "Baru saja",
    },
    {
      id: "dev-node1",
      code: "node-01",
      name: "ESP32 Node 1 (SHT31)",
      location: "Kandang Sisi Timur",
      status: "ONLINE",
      firmwareVersion: "v1.0.1",
      readIntervalSec: 5,
      sendIntervalSec: 5,
      lastSeenAt: "Baru saja",
    },
    {
      id: "dev-node2",
      code: "node-02",
      name: "ESP32 Node 2 (SHT31)",
      location: "Kandang Sisi Barat",
      status: "ONLINE",
      firmwareVersion: "v1.0.1",
      readIntervalSec: 5,
      sendIntervalSec: 5,
      lastSeenAt: "Baru saja",
    },
  ];

  let firmwareReleases = [
    {
      id: "fw-1",
      version: "v1.0.2",
      targetDevice: "master-01",
      fileName: "dreamsheep-master-v1.0.2.bin",
      changelog: "Dukungan interlock pompa & MQTT LWT stabil.",
      otaStatus: "SUCCESS",
      uploadedAt: "01 Des 2026, 14:20 WIB",
    },
  ];

  let auditLogs = [
    {
      id: "log-1",
      actor: "fahmi",
      role: "admin",
      eventType: "THRESHOLD_UPDATE",
      description: "Memperbarui ambang batas THI ON=75, Amonia=25 ppm (Tersinkronisasi MQTT).",
      createdAt: "03 Des 2026, 10:15 WIB",
    },
    {
      id: "log-2",
      actor: "peternak1",
      role: "peternak",
      eventType: "LOGIN",
      description: "Berhasil masuk ke aplikasi PWA.",
      createdAt: "03 Des 2026, 08:02 WIB",
    },
  ];

  const listeners = new Set();

  function persistAndEmit() {
    try {
      localStorage.setItem(CACHE_KEY_SNAPSHOT, JSON.stringify(snapshot));
    } catch {
      // Ignore storage quota errors
    }
    listeners.forEach((cb) => cb({ ...snapshot }));
  }

  // Persist initial snapshot immediately for offline readiness
  persistAndEmit();

  const authService = {
    async login(username, password) {
      const clean = username.trim().toLowerCase();
      if (!/^[a-z0-9_.-]+$/.test(clean)) {
        throw new Error("Masukkan username yang valid tanpa simbol @.");
      }
      if (!password || password.length < 4) {
        throw new Error("Username atau password salah. Silakan coba lagi.");
      }
      const matched = users.find((u) => u.username === clean && u.isActive);
      const demoPasswords = { fahmi: "password", peternak1: "password" };
      if (!matched || demoPasswords[clean] !== password) {
        throw new Error("Username atau password salah. Silakan coba lagi.");
      }
      currentUser = matched;
      localStorage.setItem(CACHE_KEY_USER, JSON.stringify(currentUser));
      auditLogs.unshift({
        id: `log-${Date.now()}`,
        actor: currentUser.username,
        role: currentUser.role,
        eventType: "LOGIN",
        description: `Login PWA sebagai ${currentUser.role}.`,
        createdAt: "Baru saja",
      });
      return currentUser;
    },
    async logout() {
      currentUser = null;
      localStorage.removeItem(CACHE_KEY_USER);
    },
    async uploadAvatar(file) {
      if (!currentUser) throw new Error("Sesi login tidak tersedia.");
      const { blob } = await compressAvatarFile(file);
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Gagal membaca hasil kompresi avatar."));
        reader.readAsDataURL(blob);
      });
      currentUser = { ...currentUser, avatarUrl: dataUrl };
      users = users.map((u) => (u.id === currentUser.id ? { ...u, avatarUrl: dataUrl } : u));
      localStorage.setItem(CACHE_KEY_USER, JSON.stringify(currentUser));
      return currentUser;
    },
    async removeAvatar() {
      if (!currentUser) throw new Error("Sesi login tidak tersedia.");
      currentUser = { ...currentUser, avatarUrl: "" };
      users = users.map((u) => (u.id === currentUser.id ? { ...u, avatarUrl: "" } : u));
      localStorage.setItem(CACHE_KEY_USER, JSON.stringify(currentUser));
      return currentUser;
    },
    getCurrentUser() {
      return currentUser;
    },
    switchDemoRole(role) {
      if (!currentUser) return null;
      currentUser = { ...currentUser, role };
      localStorage.setItem(CACHE_KEY_USER, JSON.stringify(currentUser));
      return currentUser;
    },
  };

  const monitoringService = {
    subscribeTelemetry(onUpdate) {
      listeners.add(onUpdate);
      onUpdate({ ...snapshot });
      return () => listeners.delete(onUpdate);
    },
    getCachedSnapshot() {
      try {
        const raw = localStorage.getItem(CACHE_KEY_SNAPSHOT);
        return raw ? JSON.parse(raw) : snapshot;
      } catch {
        return snapshot;
      }
    },
    async getHistory({ node = "all" } = {}) {
      return snapshot.series24h.map((row, idx) => {
        if (node === "node1") {
          return {
            id: idx + 1,
            time: row.time,
            nodeLabel: "Node 1",
            temperature: row.node1Temp,
            humidity: row.node1Hum,
            thi: row.node1Thi,
            ammonia: row.ammonia,
            fanOn: row.fanOn,
            pumpOn: row.pumpOn,
          };
        }
        if (node === "node2") {
          return {
            id: idx + 1,
            time: row.time,
            nodeLabel: "Node 2",
            temperature: row.node2Temp,
            humidity: row.node2Hum,
            thi: row.node2Thi,
            ammonia: row.ammonia,
            fanOn: row.fanOn,
            pumpOn: row.pumpOn,
          };
        }
        return {
          id: idx + 1,
          time: row.time,
          nodeLabel: "Agregasi",
          temperature: row.temperature,
          humidity: row.humidity,
          thi: row.thi,
          ammonia: row.ammonia,
          fanOn: row.fanOn,
          pumpOn: row.pumpOn,
        };
      });
    },
    async getNotifications() {
      return [...notifications];
    },
    async markNotificationRead(id) {
      notifications = notifications.map((n) => (n.id === id ? { ...n, isRead: true } : n));
    },
  };

  const adminSettingsService = {
    async getThresholds() {
      return { ...thresholds };
    },
    async updateThresholds(payload, actorUsername = "admin") {
      if (Number(payload.thiFanOff) >= Number(payload.thiFanOn)) {
        throw new Error("Ambang THI OFF harus lebih kecil daripada ambang THI ON.");
      }
      thresholds = {
        ...thresholds,
        ...payload,
        version: thresholds.version + 1,
        syncStatus: "Tersinkronisasi",
        updatedAt: new Date().toISOString(),
        updatedBy: actorUsername,
      };
      auditLogs.unshift({
        id: `log-${Date.now()}`,
        actor: actorUsername,
        role: "admin",
        eventType: "THRESHOLD_UPDATE",
        description: `Update ambang v${thresholds.version}: THI ON=${thresholds.thiFanOn}, NH3=${thresholds.ammoniaPumpOn} ppm.`,
        createdAt: "Baru saja",
      });
      return { ...thresholds };
    },
    async getDevices() {
      return [...devices];
    },
    async updateDeviceConfig(deviceId, payload) {
      devices = devices.map((d) => (d.id === deviceId ? { ...d, ...payload } : d));
      return devices.find((d) => d.id === deviceId);
    },
    async getUsers() {
      return [...users];
    },
    async upsertUser(userPayload) {
      const cleanUsername = userPayload.username.trim().toLowerCase();
      const email = userPayload.email?.trim() || `${cleanUsername}@dreamsheep.local`;
      const newUser = {
        id: userPayload.id || `u-${Date.now()}`,
        username: cleanUsername,
        fullName: userPayload.fullName.trim(),
        email,
        role: userPayload.role || "peternak",
        farmName: "Domba Kiloan Kandangku",
        whatsappNumber: userPayload.whatsappNumber.trim(),
        receiveWaAlerts: Boolean(userPayload.receiveWaAlerts),
        isActive: true,
      };
      const exists = users.some((u) => u.id === newUser.id);
      users = exists ? users.map((u) => (u.id === newUser.id ? newUser : u)) : [newUser, ...users];
      auditLogs.unshift({
        id: `log-${Date.now()}`,
        actor: currentUser?.username || "admin",
        role: "admin",
        eventType: "USER_MANAGE",
        description: `${exists ? "Memperbarui" : "Menambahkan"} akun @${newUser.username} (${newUser.role}).`,
        createdAt: "Baru saja",
      });
      return newUser;
    },
    async toggleUserActive(userId) {
      const target = users.find((u) => u.id === userId);
      if (!target) return;
      if (target.id === currentUser?.id) {
        throw new Error("Admin tidak dapat menonaktifkan akun yang sedang digunakan.");
      }
      const activeAdmins = users.filter((u) => u.role === "admin" && u.isActive);
      if (target.role === "admin" && target.isActive && activeAdmins.length <= 1) {
        throw new Error("Tidak dapat menonaktifkan akun Admin aktif terakhir.");
      }
      users = users.map((u) => (u.id === userId ? { ...u, isActive: !u.isActive } : u));
    },
    async getFirmwareReleases() {
      return [...firmwareReleases];
    },
    async triggerOtaUpdate({ version, changelog, fileName, targetDevice }) {
      const release = {
        id: `fw-${Date.now()}`,
        version,
        targetDevice,
        fileName: fileName || `dreamsheep-${targetDevice}-${version}.bin`,
        changelog,
        otaStatus: "SUCCESS",
        uploadedAt: "Baru saja",
      };
      firmwareReleases = [release, ...firmwareReleases];
      devices = devices.map((d) =>
        d.code === targetDevice ? { ...d, firmwareVersion: version } : d
      );
      auditLogs.unshift({
        id: `log-${Date.now()}`,
        actor: currentUser?.username || "admin",
        role: "admin",
        eventType: "OTA_UPDATE",
        description: `Trigger OTA ${version} (${release.fileName}) ke ${targetDevice}.`,
        createdAt: "Baru saja",
      });
      return release;
    },
    async getAuditLogs() {
      return [...auditLogs];
    },
  };

  return {
    authService,
    monitoringService,
    adminSettingsService,
  };
}
