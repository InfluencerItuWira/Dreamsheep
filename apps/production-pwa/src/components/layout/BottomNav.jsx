import { LayoutGrid, BarChart2, User, Settings } from "lucide-react";

const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard", icon: LayoutGrid },
  { id: "history", label: "Histori", icon: BarChart2 },
  { id: "profile", label: "Profil", icon: User },
];

export default function BottomNav({ activeTab, onChangeTab, isAdmin }) {
  const items = isAdmin ? [...NAV_ITEMS, { id: "admin-settings", label: "Pengaturan", icon: Settings }] : NAV_ITEMS;
  const columns = isAdmin ? "grid-cols-4" : "grid-cols-3";

  return (
    <div className="fixed bottom-4 left-1/2 z-30 w-[calc(100%-2rem)] max-w-[520px] -translate-x-1/2 lg:hidden">
      <nav
        aria-label="Navigasi Mobile"
        className={`grid ${columns} items-center rounded-full border border-[#E5EBF1] bg-white/95 p-1.5 shadow-[0_8px_28px_rgba(15,35,61,0.14)] backdrop-blur-md`}
      >
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id || (item.id === "admin-settings" && activeTab === "admin-settings");
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeTab(item.id)}
              className={`flex-1 flex flex-col items-center justify-center py-2 px-3 rounded-full transition-all duration-200 cursor-pointer ${
                isActive
                  ? "bg-[#23436B] text-white shadow-sm"
                  : "text-[#5E6D7E] hover:text-[#101D2E]"
              }`}
            >
              <Icon size={18} strokeWidth={isActive ? 2.2 : 1.9} />
              <span className="text-[11px] font-semibold mt-0.5 leading-none">
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
