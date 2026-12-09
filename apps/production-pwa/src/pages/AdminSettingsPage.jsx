import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Sliders,
  Cpu,
  Users,
  FileClock,
  UploadCloud,
  CheckCircle2,
  UserPlus,
} from "lucide-react";
import { useServices } from "../services/ServiceContext";
import ConfirmDialog from "../components/common/ConfirmDialog";
import UserAvatar from "../components/common/UserAvatar";

const TABS = [
  { id: "thresholds", label: "Ambang Batas", icon: Sliders },
  { id: "ota", label: "Perangkat & OTA", icon: Cpu },
  { id: "users", label: "Pengguna & WA", icon: Users },
  { id: "logs", label: "Audit Log", icon: FileClock },
];

export default function AdminSettingsPage({ currentUser, onBack }) {
  const { adminSettingsService } = useServices();
  const [activeTab, setActiveTab] = useState("thresholds");
  const [feedback, setFeedback] = useState("");
  const [loading, setLoading] = useState(true);

  // State per modul
  const [thresholds, setThresholds] = useState(null);
  const [devices, setDevices] = useState([]);
  const [releases, setReleases] = useState([]);
  const [users, setUsers] = useState([]);
  const [logs, setLogs] = useState([]);

  // Form OTA
  const [otaForm, setOtaForm] = useState({
    targetDevice: "master-01",
    version: "v1.0.3",
    changelog: "",
    file: null,
    fileName: "",
  });
  const [confirmOtaOpen, setConfirmOtaOpen] = useState(false);

  // Form Tambah Pengguna
  const [newUser, setNewUser] = useState({
    fullName: "",
    username: "",
    email: "",
    role: "peternak",
    whatsappNumber: "628",
    receiveWaAlerts: true,
  });

  const loadAll = async () => {
    setLoading(true);
    try {
      const [t, d, r, u, l] = await Promise.all([
        adminSettingsService.getThresholds(),
        adminSettingsService.getDevices(),
        adminSettingsService.getFirmwareReleases(),
        adminSettingsService.getUsers(),
        adminSettingsService.getAuditLogs(),
      ]);
      setThresholds(t);
      setDevices(d);
      setReleases(r);
      setUsers(u);
      setLogs(l);
    } catch (err) {
      flashMessage(err.message || "Gagal memuat pengaturan.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const flashMessage = (msg) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(""), 3500);
  };

  const handleSaveThresholds = async (e) => {
    e.preventDefault();
    try {
      const updated = await adminSettingsService.updateThresholds(
        {
          thiFanOn: Number(thresholds.thiFanOn),
          thiFanOff: Number(thresholds.thiFanOff),
          ammoniaPumpOn: Number(thresholds.ammoniaPumpOn),
          pumpSprayDurationSec: Number(thresholds.pumpSprayDurationSec),
          pumpCooldownMin: Number(thresholds.pumpCooldownMin),
          alertCooldownMin: Number(thresholds.alertCooldownMin),
        },
        currentUser?.username
      );
      setThresholds(updated);
      flashMessage("Ambang batas disimpan & dikirim ke ESP32 melalui MQTT.");
      setLogs(await adminSettingsService.getAuditLogs());
    } catch (err) {
      flashMessage(err.message);
    }
  };

  const handleConfirmOta = async () => {
    setConfirmOtaOpen(false);
    await adminSettingsService.triggerOtaUpdate(otaForm);
    flashMessage(`OTA ${otaForm.version} berhasil dikirim ke ${otaForm.targetDevice}.`);
    await loadAll();
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    if (!newUser.fullName || !newUser.username) return;
    await adminSettingsService.upsertUser(newUser);
    setNewUser({
      fullName: "",
      username: "",
      email: "",
      role: "peternak",
      whatsappNumber: "628",
      receiveWaAlerts: true,
    });
    flashMessage("Pengguna & konfigurasi nomor WhatsApp berhasil disimpan.");
    await loadAll();
  };

  const handleToggleUser = async (userId) => {
    try {
      await adminSettingsService.toggleUserActive(userId);
      await loadAll();
    } catch (err) {
      flashMessage(err.message);
    }
  };

  return (
    <main className="space-y-4 px-5 pb-28 pt-5 lg:px-8 lg:pb-10 lg:pt-8">
      <div className="flex items-center gap-3 pt-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="Kembali ke Profil"
          className="w-9 h-9 rounded-full bg-white border border-[#E5EBF1] flex items-center justify-center text-[#101D2E] cursor-pointer"
        >
          <ArrowLeft size={16} />
        </button>
        <div>
          <h2 className="text-lg font-extrabold text-[#101D2E]">Pengaturan Sistem</h2>
          <p className="text-xs text-[#5E6D7E]">Panel Administrasi Khusus Admin</p>
        </div>
      </div>

      {loading && <div className="rounded-xl border border-[#E5EBF1] bg-white p-4 text-xs text-[#5E6D7E]">Memuat pengaturan...</div>}

      {feedback && (
        <div className="p-3 rounded-xl bg-[#E7F8EF] border border-emerald-200 text-[#15803D] text-xs font-medium flex items-center gap-2">
          <CheckCircle2 size={15} className="shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Sub-navigation pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                active
                  ? "bg-[#0F233D] text-white"
                  : "bg-white text-[#5E6D7E] border border-[#E5EBF1]"
              }`}
            >
              <Icon size={13} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: AMBANG BATAS (KF-05) */}
      {activeTab === "thresholds" && thresholds && (
        <form
          onSubmit={handleSaveThresholds}
          className="bg-white rounded-[20px] p-4 border border-[#E5EBF1] space-y-3.5"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-[#101D2E]">Parameter Otomatisasi ESP32</p>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#E7F8EF] text-[#15803D]">
              {thresholds.syncStatus} (v{thresholds.version})
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="font-semibold text-[#5E6D7E]">THI Kipas ON</span>
              <input
                type="number"
                step="0.5"
                value={thresholds.thiFanOn}
                onChange={(e) => setThresholds({ ...thresholds, thiFanOn: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD7E4] font-semibold"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-[#5E6D7E]">THI Kipas OFF</span>
              <input
                type="number"
                step="0.5"
                value={thresholds.thiFanOff}
                onChange={(e) => setThresholds({ ...thresholds, thiFanOff: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD7E4] font-semibold"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-[#5E6D7E]">Amonia Kipas &amp; Pompa (ppm)</span>
              <input
                type="number"
                step="0.5"
                value={thresholds.ammoniaPumpOn}
                onChange={(e) => setThresholds({ ...thresholds, ammoniaPumpOn: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD7E4] font-semibold"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-[#5E6D7E]">Durasi Semprot (dtk)</span>
              <input
                type="number"
                value={thresholds.pumpSprayDurationSec}
                onChange={(e) =>
                  setThresholds({ ...thresholds, pumpSprayDurationSec: e.target.value })
                }
                className="w-full px-3 py-2 rounded-xl border border-[#CBD7E4] font-semibold"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-[#5E6D7E]">Cooldown Pompa (mnt)</span>
              <input
                type="number"
                value={thresholds.pumpCooldownMin}
                onChange={(e) =>
                  setThresholds({ ...thresholds, pumpCooldownMin: e.target.value })
                }
                className="w-full px-3 py-2 rounded-xl border border-[#CBD7E4] font-semibold"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-[#5E6D7E]">Jeda Alert WA (mnt)</span>
              <input
                type="number"
                value={thresholds.alertCooldownMin}
                onChange={(e) =>
                  setThresholds({ ...thresholds, alertCooldownMin: e.target.value })
                }
                className="w-full px-3 py-2 rounded-xl border border-[#CBD7E4] font-semibold"
              />
            </label>
          </div>

          <button
            type="submit"
            className="w-full py-2.5 rounded-xl bg-[#23436B] hover:bg-[#193354] text-white text-xs font-semibold cursor-pointer"
          >
            Simpan & Sinkronkan via MQTT
          </button>
        </form>
      )}

      {/* TAB 2: PERANGKAT & OTA FIRMWARE (KF-06, KF-10, KF-12) */}
      {activeTab === "ota" && (
        <div className="space-y-3.5">
          <section className="bg-white rounded-[20px] p-4 border border-[#E5EBF1] space-y-2.5">
            <h3 className="text-xs font-bold text-[#101D2E]">Status Perangkat IoT</h3>
            {devices.map((d) => (
              <div
                key={d.id}
                className="p-3 rounded-xl bg-[#F7F9FB] flex items-center justify-between gap-2"
              >
                <div>
                  <p className="text-xs font-bold text-[#101D2E]">{d.name}</p>
                  <p className="text-[11px] text-[#5E6D7E]">
                    {d.location} • FW {d.firmwareVersion}
                  </p>
                </div>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#E7F8EF] text-[#15803D]">
                  {d.status}
                </span>
              </div>
            ))}
          </section>

          <section className="bg-white rounded-[20px] p-4 border border-[#E5EBF1] space-y-3">
            <div className="flex items-center gap-2">
              <UploadCloud size={17} className="text-[#9E6D3F]" />
              <h3 className="text-xs font-bold text-[#101D2E]">OTA Firmware Update (.bin)</h3>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <label className="space-y-1">
                <span className="font-semibold text-[#5E6D7E]">Perangkat Target</span>
                <select
                  value={otaForm.targetDevice}
                  onChange={(e) => setOtaForm({ ...otaForm, targetDevice: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#CBD7E4] bg-white"
                >
                  <option value="master-01">ESP32 Main (master-01)</option>
                  <option value="node-01">Node 1 (node-01)</option>
                  <option value="node-02">Node 2 (node-02)</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-[#5E6D7E]">Versi Baru</span>
                <input
                  type="text"
                  value={otaForm.version}
                  onChange={(e) => setOtaForm({ ...otaForm, version: e.target.value })}
                  placeholder="v1.0.3"
                  className="w-full px-3 py-2 rounded-xl border border-[#CBD7E4]"
                />
              </label>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-[#5E6D7E]">File Binary (.bin)</span>
              <input
                type="file"
                accept=".bin"
                onChange={(e) =>
                  setOtaForm({ ...otaForm, file: e.target.files?.[0] || null, fileName: e.target.files?.[0]?.name || "" })
                }
                className="w-full text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-[#EEF4FC] file:text-[#23436B] file:font-semibold"
              />
            </label>

            <input
              type="text"
              value={otaForm.changelog}
              onChange={(e) => setOtaForm({ ...otaForm, changelog: e.target.value })}
              placeholder="Catatan rilis / changelog singkat"
              className="w-full px-3 py-2 rounded-xl border border-[#CBD7E4] text-xs"
            />

            <button
              type="button"
              onClick={() => setConfirmOtaOpen(true)}
              className="w-full py-2.5 rounded-xl bg-[#9E6D3F] hover:bg-[#8B5E3A] text-white text-xs font-semibold cursor-pointer"
            >
              Unggah & Mulai Update OTA
            </button>

            {releases.length > 0 && (
              <div className="pt-2 border-t border-[#F0F4F8] space-y-1.5">
                <p className="text-[11px] font-bold text-[#5E6D7E]">Riwayat Rilis OTA</p>
                {releases.map((r) => (
                  <div key={r.id} className="text-[11px] flex items-center justify-between">
                    <span className="font-semibold text-[#101D2E]">
                      {r.version} ({r.targetDevice})
                    </span>
                    <span className="text-[#15803D] font-bold">{r.otaStatus}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: PENGGUNA & PENERIMA WHATSAPP WAHA (KF-04, KF-09) */}
      {activeTab === "users" && (
        <div className="space-y-3.5">
          <form
            onSubmit={handleCreateUser}
            className="bg-white rounded-[20px] p-4 border border-[#E5EBF1] space-y-2.5 text-xs"
          >
            <div className="flex items-center gap-2">
              <UserPlus size={16} className="text-[#23436B]" />
              <h3 className="font-bold text-[#101D2E]">Tambah Pengguna & Nomor WAHA</h3>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                placeholder="Nama lengkap"
                value={newUser.fullName}
                onChange={(e) => setNewUser({ ...newUser, fullName: e.target.value })}
                className="px-3 py-2 rounded-xl border border-[#CBD7E4]"
              />
              <input
                type="text"
                required
                placeholder="Username (tanpa @)"
                value={newUser.username}
                onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
                className="px-3 py-2 rounded-xl border border-[#CBD7E4]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="No. WA (628xxx)"
                value={newUser.whatsappNumber}
                onChange={(e) => setNewUser({ ...newUser, whatsappNumber: e.target.value })}
                className="px-3 py-2 rounded-xl border border-[#CBD7E4]"
              />
              <select
                value={newUser.role}
                onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}
                className="px-3 py-2 rounded-xl border border-[#CBD7E4] bg-white"
              >
                <option value="peternak">Peternak</option>
                <option value="admin">Admin</option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-[11px] text-[#5E6D7E]">
              <input
                type="checkbox"
                checked={newUser.receiveWaAlerts}
                onChange={(e) => setNewUser({ ...newUser, receiveWaAlerts: e.target.checked })}
              />
              <span>Aktifkan alert WhatsApp (WAHA) untuk nomor ini</span>
            </label>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-[#23436B] text-white font-semibold cursor-pointer"
            >
              Simpan Akun
            </button>
          </form>

          <section className="space-y-2">
            {users.map((u) => (
              <div
                key={u.id}
                className="bg-white rounded-[18px] p-3.5 border border-[#E5EBF1] flex items-center justify-between gap-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <UserAvatar user={u} className="w-9 h-9 text-xs shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#101D2E] truncate">
                      {u.fullName}{" "}
                      <span className="text-[10px] font-semibold uppercase text-[#23436B]">
                        ({u.role})
                      </span>
                    </p>
                    <p className="text-[11px] text-[#5E6D7E] truncate">
                      @{u.username} • WA: {u.whatsappNumber}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleUser(u.id)}
                  className={`px-2.5 py-1 rounded-full text-[10px] font-bold cursor-pointer ${
                    u.isActive
                      ? "bg-[#E7F8EF] text-[#15803D]"
                      : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {u.isActive ? "Aktif" : "Nonaktif"}
                </button>
              </div>
            ))}
          </section>
        </div>
      )}

      {/* TAB 4: AUDIT LOG (KF-10) */}
      {activeTab === "logs" && (
        <section className="space-y-2.5">
          {logs.map((log) => (
            <article
              key={log.id}
              className="bg-white rounded-[18px] p-3.5 border border-[#E5EBF1]"
            >
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-bold text-[#23436B] bg-[#EEF4FC] px-2 py-0.5 rounded-full">
                  {log.eventType}
                </span>
                <span className="text-[#8B99A8]">{log.createdAt}</span>
              </div>
              <p className="mt-1.5 text-xs text-[#101D2E]">{log.description}</p>
              <p className="mt-1 text-[10px] text-[#5E6D7E]">
                Aktor: @{log.actor} ({log.role})
              </p>
            </article>
          ))}
        </section>
      )}

      <ConfirmDialog
        open={confirmOtaOpen}
        title="Mulai Pembaruan Firmware OTA?"
        message={`Firmware ${otaForm.version} akan dikirim ke ${otaForm.targetDevice}. Perangkat akan reboot otomatis setelah verifikasi SHA-256 selesai.`}
        confirmLabel="Ya, Jalankan OTA"
        tone="brown"
        onConfirm={handleConfirmOta}
        onCancel={() => setConfirmOtaOpen(false)}
      />
    </main>
  );
}
