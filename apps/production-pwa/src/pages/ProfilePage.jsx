import { useRef, useState } from "react";
import { Camera, LogOut, Shield, Smartphone, Repeat, Trash2, AlertCircle, CheckCircle2 } from "lucide-react";
import { useServices } from "../services/ServiceContext";
import UserAvatar from "../components/common/UserAvatar";

export default function ProfilePage({
  user,
  onUserUpdated,
  onSwitchDemoRole,
  onLogout,
}) {
  const { authService } = useServices();
  const fileInputRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const isAdmin = user?.role === "admin";

  const handleFileChange = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !authService.uploadAvatar) return;
    setUploading(true);
    setFeedback(null);
    try {
      const updated = await authService.uploadAvatar(file);
      onUserUpdated?.(updated);
      setFeedback({ type: "success", text: "Foto profil diperbarui dan disinkronkan." });
    } catch (err) {
      setFeedback({ type: "error", text: err.message || "Gagal mengunggah foto profil." });
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveAvatar = async () => {
    if (!authService.removeAvatar) return;
    setUploading(true);
    setFeedback(null);
    try {
      const updated = await authService.removeAvatar();
      onUserUpdated?.(updated);
      setFeedback({ type: "success", text: "Foto profil dihapus." });
    } catch (err) {
      setFeedback({ type: "error", text: err.message || "Gagal menghapus foto profil." });
    } finally {
      setUploading(false);
    }
  };

  return (
    <main className="space-y-4 px-5 pb-28 pt-5 lg:px-8 lg:pb-10 lg:pt-8">
      <section className="bg-white rounded-[24px] p-5 border border-[#E5EBF1] shadow-[0_2px_12px_rgba(15,35,61,0.04)] space-y-4">
        <div className="flex items-center gap-4">
          <UserAvatar user={user} className="w-16 h-16 text-xl shrink-0 ring-2 ring-[#EEF4FC]" />
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-extrabold text-[#101D2E] truncate">{user?.fullName}</h2>
            <p className="text-xs text-[#5E6D7E] truncate">@{user?.username} • {user?.email}</p>
            <span
              className={`inline-flex items-center gap-1 mt-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                isAdmin
                  ? "bg-[#EEF4FC] text-[#23436B]"
                  : "bg-[#E7F8EF] text-[#15803D]"
              }`}
            >
              <Shield size={11} />
              {user?.role}
            </span>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={handleFileChange}
        />

        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[#F0F4F8]">
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EEF4FC] hover:bg-[#E1ECFA] text-[#23436B] text-xs font-semibold transition cursor-pointer disabled:opacity-50"
          >
            <Camera size={14} />
            <span>{uploading ? "Memproses..." : "Ubah Foto"}</span>
          </button>

          {user?.avatarUrl && (
            <button
              type="button"
              disabled={uploading}
              onClick={handleRemoveAvatar}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-semibold transition cursor-pointer disabled:opacity-50"
            >
              <Trash2 size={14} />
              <span>Hapus</span>
            </button>
          )}
          <span className="text-[11px] text-[#8B99A8] ml-auto">Otomatis dikompresi (256×256 WebP)</span>
        </div>

        {feedback && (
          <div
            className={`p-2.5 rounded-xl text-xs flex items-center gap-2 ${
              feedback.type === "error"
                ? "bg-rose-50 border border-rose-100 text-rose-700"
                : "bg-[#E7F8EF] border border-emerald-100 text-[#15803D]"
            }`}
          >
            {feedback.type === "error" ? <AlertCircle size={14} className="shrink-0" /> : <CheckCircle2 size={14} className="shrink-0" />}
            <span>{feedback.text}</span>
          </div>
        )}
      </section>

      {/* Info PWA */}
      <section className="bg-white rounded-[20px] p-4 border border-[#E5EBF1] space-y-2">
        <div className="flex items-center gap-2.5">
          <Smartphone size={17} className="text-[#9E6D3F]" />
          <h3 className="text-xs font-bold text-[#101D2E]">Mode PWA (Progressive Web App)</h3>
        </div>
        <p className="text-xs text-[#5E6D7E] leading-relaxed">
          Aplikasi mendukung pemasangan ke layar utama (Add to Home Screen) dan menyimpan
          snapshot data kandang terakhir agar tetap dapat dibaca saat koneksi terputus.
        </p>
      </section>

      {/* Switcher khusus preview/testing agar agent bisa menguji tampilan Admin vs Peternak */}
      {import.meta.env.DEV && <section className="bg-[#FFF3EB] rounded-[20px] p-4 border border-amber-200/70 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Repeat size={16} className="text-[#9E6D3F] shrink-0" />
          <div>
            <p className="text-xs font-bold text-[#101D2E]">Simulasi Peran (Dev Preview)</p>
            <p className="text-[11px] text-[#5E6D7E]">
              Uji hak akses tampilan Peternak vs Admin
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onSwitchDemoRole(isAdmin ? "peternak" : "admin")}
          className="px-3 py-1.5 rounded-xl bg-[#9E6D3F] text-white text-[11px] font-semibold shrink-0 cursor-pointer"
        >
          Ke {isAdmin ? "Peternak" : "Admin"}
        </button>
      </section>}

      <button
        type="button"
        onClick={onLogout}
        className="w-full py-3 rounded-2xl bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 font-semibold text-xs flex items-center justify-center gap-2 transition cursor-pointer"
      >
        <LogOut size={15} />
        <span>Keluar dari Akun</span>
      </button>
    </main>
  );
}
