import { PanelLeft, Wifi, WifiOff } from "lucide-react";
import AccountMenu from "./AccountMenu";

const DEVICE_BADGE = {
  ONLINE: {
    pillClass: "bg-[#E7F8EF] text-[#15803D]",
    label: "ESP32 Online",
    onlineIcon: true,
  },
  STALE: {
    pillClass: "bg-[#FEF3C7] text-[#B45309]",
    label: "ESP32 Data Tertunda",
    onlineIcon: true,
  },
  OFFLINE: {
    pillClass: "bg-[#FEE2E2] text-[#B91C1C]",
    label: "ESP32 Offline",
    onlineIcon: false,
  },
};

/**
 * Shell tata letak desktop dengan sidebar collapsible dan header status perangkat IoT (`deviceStatus`).
 * Badge header murni merepresentasikan kesegaran telemetri ESP32 (`ONLINE` / `STALE` / `OFFLINE`),
 * terpisah dari banner koneksi browser di `MobileShell`.
 */
export default function DesktopShell({ children, sidebar, header, user, unreadCount, onOpenProfile, onOpenNotifications, onHelp, onAbout, onLogout, collapsed, onToggle, deviceStatus = "OFFLINE" }) {
  const badge = DEVICE_BADGE[deviceStatus] || DEVICE_BADGE.OFFLINE;

  return (
    <div className="hidden min-h-screen w-full bg-[#F7F9FB] lg:flex">
      <aside
        className={`shrink-0 border-r border-[#E5EBF1] bg-white text-[#101D2E] transition-[width] duration-200 ${
          collapsed ? "w-[76px]" : "w-[248px]"
        }`}
      >
        <div className="flex h-full min-h-screen flex-col">
          <div className={`flex items-center justify-between gap-2 border-b border-[#F0F4F8] ${collapsed ? "flex-col px-3 py-4" : "px-4 py-4"}`}>
            <div className={`flex min-w-0 items-center ${collapsed ? "justify-center" : "gap-2.5"}`}>
              <img src="/assets/dreamsheep-logo.png" alt="Ikon DREAMSHEEP" className="h-9 w-9 shrink-0 object-contain" />
              {!collapsed && <div className="min-w-0"><p className="truncate bg-clip-text text-[15px] font-extrabold leading-none tracking-tight text-transparent" style={{ backgroundImage: "linear-gradient(90deg, #23436B 0%, #3F6EA8 46%, #8B5E3A 76%, #C99A5B 100%)" }}>DREAMSHEEP</p><p className="mt-0.5 truncate text-[10px] font-medium text-[#8B99A8]">Smart Livestock</p></div>}
            </div>
            <button type="button" onClick={onToggle} aria-label={collapsed ? "Perluas sidebar" : "Minimize sidebar"} title={collapsed ? "Perluas Sidebar" : "Minimize Sidebar"} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#E5EBF1] bg-[#F7F9FB] text-[#23436B] hover:bg-[#EEF4FC]"><PanelLeft size={16} /></button>
          </div>
          <div className="flex-1">{sidebar}</div>
          <div className="border-t border-[#F0F4F8] p-4 text-[10px] text-[#8A98A8]">{collapsed ? "v1.0" : "DREAMSHEEP v1.0"}</div>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-[#E5EBF1] bg-white px-6 py-4">
          <div className="min-w-0"><h1 className="truncate text-base font-extrabold text-[#101D2E]">Dashboard</h1><p className="truncate text-[11px] text-[#5E6D7E]">DreamSheep Monitoring System • {user.farmName}</p></div>
          <div className="ml-auto flex shrink-0 items-center gap-2.5"><span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold ${badge.pillClass}`}>{badge.onlineIcon ? <Wifi size={14} /> : <WifiOff size={14} />}{badge.label}</span>
            <AccountMenu user={user} unreadCount={unreadCount} onOpenProfile={onOpenProfile} onOpenNotifications={onOpenNotifications} onHelp={onHelp} onAbout={onAbout} onLogout={onLogout} />
          </div>
        </header>
        <main className="min-w-0 flex-1 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
}
