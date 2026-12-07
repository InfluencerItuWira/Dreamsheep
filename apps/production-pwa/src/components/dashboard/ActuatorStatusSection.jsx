import { CloudRain, Fan, ShieldAlert } from "lucide-react";

export default function ActuatorStatusSection({ actuators }) {
  const fanOn = Boolean(actuators?.fanOn);
  const pumpState = actuators?.pumpState || "OFF";
  const isInterlocked = pumpState === "HELD_BY_INTERLOCK";

  return (
    <section aria-label="Status Aktuator" className="space-y-3">
      <h2 className="text-sm font-bold text-[#101D2E]">Status Aktuator</h2>
      <div className="grid grid-cols-2 gap-3">
        <div className="min-h-36.5 rounded-[20px] border border-[#E5EBF1] bg-white p-4 shadow-[0_2px_12px_rgba(15,35,61,0.04)]">
          <div className="flex items-center justify-between gap-1">
            <div className="flex size-9 items-center justify-center rounded-xl bg-[#1E3A5F] text-white">
              <Fan size={18} className={fanOn ? "animate-spin" : ""} style={{ animationDuration: "3s" }} />
            </div>
            <span className="text-[11px] font-semibold text-[#16A34A]">Otomatis</span>
          </div>
          <div className="mt-3">
            <p className="text-[13px] font-bold text-[#101D2E]">Kipas Sirkulasi</p>
            <p className={`mt-2.5 text-xs font-bold ${fanOn ? "text-[#16A34A]" : "text-[#5E6D7E]"}`}>
              {fanOn ? "ON" : "OFF"}
            </p>
          </div>
        </div>
        <div className="min-h-36.5 rounded-[20px] border border-[#E5EBF1] bg-white p-4 shadow-[0_2px_12px_rgba(15,35,61,0.04)]">
          <div className="flex items-center justify-between gap-1">
            <div className="flex size-9 items-center justify-center rounded-xl bg-[#1E3A5F] text-white"><CloudRain size={18} /></div>
            {isInterlocked && <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FFF3EB] px-2 py-0.5 text-[10px] font-semibold text-[#9E6D3F]"><ShieldAlert size={11} />Interlock</span>}
          </div>
          <div className="mt-3">
            <p className="text-[13px] font-bold text-[#101D2E]">Pompa Bioaktivator</p>
            <p className="mt-2.5 text-xs font-semibold text-[#5E6D7E]">{pumpState === "ON" ? "MENYEMPROT" : pumpState === "COOLDOWN" ? "COOLDOWN" : isInterlocked ? "OFF (Ditahan)" : "OFF"}</p>
          </div>
        </div>
      </div>
    </section>
  );
}
