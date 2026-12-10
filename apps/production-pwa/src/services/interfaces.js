/**
 * ============================================================================
 * SOLID — Interface Segregation Principle (ISP) & Open/Closed Principle (OCP)
 * ============================================================================
 * Kontrak abstrak untuk seluruh layanan frontend DREAMSHEEP.
 * Coding agent cukup mengimplementasikan kontrak yang sama pada
 * `SupabaseDreamsheepServices.js` tanpa menyentuh komponen UI.
 */

/**
 * @typedef {'admin' | 'peternak'} UserRole
 *
 * @typedef {Object} UserProfile
 * @property {string} id
 * @property {string} username
 * @property {string} fullName
 * @property {string} email
 * @property {UserRole} role
 * @property {string} farmName
 * @property {string} whatsappNumber
 * @property {boolean} receiveWaAlerts
 * @property {boolean} isActive
 *
 * @typedef {Object} NodeReading
 * @property {'node-01' | 'node-02'} nodeId
 * @property {string} label
 * @property {number} temperature
 * @property {number} humidity
 * @property {number} thi
 * @property {'ONLINE' | 'OFFLINE'} status
 *
 * @typedef {Object} TelemetrySnapshot
 * @property {string} recordedAt ISO timestamp
 * @property {boolean} isDeviceOnline
 * @property {'ONLINE' | 'STALE' | 'OFFLINE'} [deviceStatus]
 * @property {'Normal' | 'Waspada' | 'Bahaya' | 'Darurat' | 'Belum Ada Data'} barnStatus
 * @property {{ temperature: number, humidity: number, thi: number, ammonia: number }} aggregated
 * @property {{ node1: NodeReading, node2: NodeReading }} nodes
 * @property {{
 *   fanOn: boolean,
 *   fanMode: 'AUTO',
 *   pumpState: 'OFF' | 'ON' | 'COOLDOWN' | 'FAULT'
 * }} actuators
 * @property {Array<{ time: string, temperature: number, humidity: number, ammonia: number, thi: number, node1Temp: number, node2Temp: number, node1Hum: number, node2Hum: number, node1Thi: number, node2Thi: number, fanOn: boolean, pumpOn: boolean }>} series24h
 */

/**
 * Open/Closed Registry untuk 4 metrik sensor utama pada Dashboard.
 * Menambah sensor baru cukup mendaftarkan konfigurasi di registry ini.
 */
export const SENSOR_REGISTRY = [
  {
    key: "temperature",
    label: "Suhu Udara",
    trendTitle: "Tren Suhu Hari Ini",
    unit: "°C",
    accentColor: "#C05621",
    softBg: "#FFF3EB",
    badgeText: "Normal",
    badgeBg: "#E7F8EF",
    badgeColor: "#15803D",
    supportsPerNode: true,
  },
  {
    key: "humidity",
    label: "Kelembapan",
    trendTitle: "Tren Kelembapan Hari Ini",
    unit: "% RH",
    accentColor: "#2563EB",
    softBg: "#EDF5FF",
    badgeText: "Optimal",
    badgeBg: "#EDF5FF",
    badgeColor: "#1D4ED8",
    supportsPerNode: true,
  },
  {
    key: "ammonia",
    label: "Gas Amonia",
    trendTitle: "Tren Amonia Hari Ini",
    unit: "ppm",
    accentColor: "#16A34A",
    softBg: "#ECFDF3",
    badgeText: "Aman",
    badgeBg: "#E7F8EF",
    badgeColor: "#15803D",
    supportsPerNode: false,
  },
  {
    key: "thi",
    label: "Indeks THI",
    trendTitle: "Tren THI Hari Ini",
    unit: "THI",
    accentColor: "#B48309",
    softBg: "#FEF9E7",
    badgeText: "Normal",
    badgeBg: "#FEF3C7",
    badgeColor: "#B45309",
    supportsPerNode: true,
  },
];

/**
 * Kontrak layanan (dokumentasi eksplisit untuk implementasi Supabase produksi):
 *
 * IAuthService:
 *   - login(username, password) -> Promise<UserProfile>
 *   - logout() -> Promise<void>
 *   - getCurrentUser() -> UserProfile | null
 *   - switchDemoRole(role) -> UserProfile (khusus mode mock/preview)
 *
 * IMonitoringService:
 *   - subscribeTelemetry(onUpdate) -> () => void
 *   - getCachedSnapshot() -> TelemetrySnapshot | null
 *   - getHistory({ node, parameter, dateFrom, dateTo }) -> Promise<Array>
 *   - getNotifications() -> Promise<Array>
 *   - markNotificationRead(id) -> Promise<void>
 *
 * IActuatorControlService:
 *
 * IAdminSettingsService:
 *   - getThresholds() -> Promise<Object>
 *   - updateThresholds(payload, actorUsername) -> Promise<Object>
 *   - getDevices() -> Promise<Array>
 *   - updateDeviceConfig(deviceId, payload) -> Promise<Object>
 *   - getUsers() -> Promise<Array<UserProfile>>
 *   - upsertUser(userPayload) -> Promise<UserProfile>
 *   - toggleUserActive(userId) -> Promise<void>
 *   - getFirmwareReleases() -> Promise<Array>
 *   - triggerOtaUpdate({ version, changelog, fileName, targetDevice }) -> Promise<Object>
 *   - getAuditLogs() -> Promise<Array>
 */
