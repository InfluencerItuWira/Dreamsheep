import { Bell } from "lucide-react";
import MobileAccountMenu from "./MobileAccountMenu";

const MOBILE_DEVICE_BADGE = {
  ONLINE: {
    pillClass: "bg-[#E7F8EF] text-[#15803D]",
    dotClass: "bg-[#16A34A]",
    label: "ESP32 Online",
  },
  STALE: {
    pillClass: "bg-[#FEF3C7] text-[#B45309]",
    dotClass: "bg-[#D97706]",
    label: "ESP32 Tertunda",
  },
  OFFLINE: {
    pillClass: "bg-[#FEE2E2] text-[#B91C1C]",
    dotClass: "bg-[#DC2626]",
    label: "ESP32 Offline",
  },
};

/**
 * Header tampilan mobile yang menampilkan identitas farm, menu akun, notifikasi,
 * dan badge status perangkat ESP32 (`ONLINE` / `STALE` / `OFFLINE`) terpisah dari internet user.
 */
export default function AppHeader({
  farmName = "Domba Kiloan Kandangku",
  userName = "Fahmi",
  deviceStatus = "OFFLINE",
  unreadCount = 0,
  onOpenNotifications,
  onOpenProfile,
  user,
  onHelp,
  onAbout,
  onLogout,
}) {
  const badge = MOBILE_DEVICE_BADGE[deviceStatus] || MOBILE_DEVICE_BADGE.OFFLINE;

  return (
    <header className="px-5 pt-5 pb-3 flex items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <MobileAccountMenu user={user} onOpenProfile={onOpenProfile} onHelp={onHelp} onAbout={onAbout} onLogout={onLogout} />
        <div className="min-w-0">
          <p className="text-[11px] font-medium text-[#5E6D7E] truncate">{farmName}</p>
          <h1 className="text-[17px] font-bold text-[#101D2E] leading-tight truncate">
            Halo, {userName}
          </h1>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <span
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold ${badge.pillClass}`}
        >
          <span className={`w-2 h-2 rounded-full ${badge.dotClass}`} />
          {badge.label}
        </span>

        <button
          type="button"
          onClick={onOpenNotifications}
          aria-label="Buka Notifikasi"
          className="relative w-10 h-10 rounded-full bg-[#EEF4FC] hover:bg-[#E1ECFA] text-[#101D2E] flex items-center justify-center transition cursor-pointer"
        >
          <Bell size={18} strokeWidth={2} />
          {unreadCount > 0 && (
            <span className="absolute top-2 right-2.5 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-[#EEF4FC]" />
          )}
        </button>
      </div>
    </header>
  );
}
