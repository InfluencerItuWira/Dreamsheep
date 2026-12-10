import { CloudRain, Fan } from "lucide-react";

/**
 * Menampilkan status aktuator Kipas Sirkulasi & Pompa Bioaktivator (SRS §4 & §6).
 * Seluruh kendali berjalan otomatis lokal di ESP32 Master (*co-activation* tanpa interlock
 * dan tanpa kontrol manual di PWA); UI hanya menampilkan label `Otomatis` serta status `ON`/`OFF`.
 */
export default function ActuatorStatusSection({ actuators }) {
  const fanOn = Boolean(actuators?.fanOn);
  const pumpOn = actuators?.pumpState === "ON" || actuators?.pumpState === true;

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
            <span className="text-[11px] font-semibold text-[#16A34A]">Otomatis</span>
          </div>
          <div className="mt-3">
            <p className="text-[13px] font-bold text-[#101D2E]">Pompa Bioaktivator</p>
            <p className={`mt-2.5 text-xs font-bold ${pumpOn ? "text-[#16A34A]" : "text-[#5E6D7E]"}`}>
              {pumpOn ? "ON" : "OFF"}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
