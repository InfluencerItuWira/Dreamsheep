const FILTER_OPTIONS = [
  { id: "all", label: "Lihat Semua" },
  { id: "sensor", label: "Sensor" },
  { id: "actuator", label: "Aktuator" },
];

export default function DashboardFilterTabs({ activeFilter, onChangeFilter }) {
  return (
    <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
      {FILTER_OPTIONS.map((tab) => {
        const isActive = activeFilter === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChangeFilter(tab.id)}
            className={`px-4 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
              isActive
                ? "bg-[#0F233D] text-white shadow-sm"
                : "bg-white text-[#5E6D7E] border border-[#E5EBF1] hover:text-[#101D2E]"
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
