import { Thermometer } from "lucide-react";

/**
 * Kartu ringkasan kondisi agregasi kandang di bagian atas Dashboard.
 * Menampilkan `"--"` dan `"Belum Ada Data"` ketika telemetri belum tersedia (tanpa nilai dummy),
 * serta menandai status 4 tingkat (`Normal`, `Waspada`, `Bahaya`, `Darurat`).
 *
 * @param {{ temperature?: number | null, humidity?: number | null, ammonia?: number | null, barnStatus?: string }} props
 */
export default function HeroSummaryCard({
  temperature = null,
  humidity = null,
  ammonia = null,
  barnStatus = "Belum Ada Data",
}) {
  const statusColorClass =
    barnStatus === "Darurat"
      ? "text-rose-300"
      : barnStatus === "Bahaya"
        ? "text-orange-300"
        : barnStatus === "Waspada"
          ? "text-amber-200"
          : barnStatus === "Normal"
            ? "text-[#6EE787]"
            : "text-white/75";

  const tempLabel = Number.isFinite(temperature) ? `${temperature.toFixed(1)}°C` : "--";
  const humidityLabel = Number.isFinite(humidity) ? `${humidity}%` : "--";
  const ammoniaLabel = Number.isFinite(ammonia) ? ammonia.toFixed(1) : "--";

  return (
    <section
      aria-label="Ringkasan Kondisi Kandang"
      className="relative overflow-hidden rounded-[24px] bg-[#8B5E3A] p-5 text-white shadow-[0_10px_24px_rgba(139,94,58,0.22)] lg:p-6"
    >
      {/* Overlapping decorative organic circles matching Figma design */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-10 -right-8 w-44 h-44 rounded-full bg-[#B68959]/45"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-16 -left-6 w-48 h-48 rounded-full bg-[#A97C4A]/45"
      />

      <div className="relative z-10 flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start justify-between lg:items-center lg:gap-4">
          <div>
            <p className="mb-1 hidden text-[11px] font-semibold uppercase tracking-wider text-white/75 lg:block">Kondisi Agregasi Kandang</p>
            <p className="text-[34px] font-extrabold tracking-tight leading-none lg:text-[38px]">
              {tempLabel}
            </p>
          </div>
          <div className="w-10 h-10 rounded-full bg-white/15 backdrop-blur-[2px] flex items-center justify-center">
            <Thermometer size={19} className="text-white" />
          </div>
        </div>

        <div className="grid min-w-0 grid-cols-3 gap-2 lg:flex lg:items-center lg:gap-10">
          <div>
            <p className="text-[11px] text-white/75 font-medium">Kelembapan</p>
            <p className="text-[15px] font-bold mt-0.5">
              {humidityLabel} <span className="text-[11px] font-medium text-white/80">RH</span>
            </p>
          </div>

          <div>
            <p className="text-[11px] text-white/75 font-medium">Amonia</p>
            <p className="text-[15px] font-bold mt-0.5">
              {ammoniaLabel}{" "}
              <span className="text-[11px] font-medium text-white/80">ppm</span>
            </p>
          </div>

          <div>
            <p className="truncate text-[11px] text-white/75 font-medium">Status</p>
            <p className={`text-[15px] font-bold mt-0.5 ${statusColorClass}`}>{barnStatus}</p>
          </div>
        </div>
      </div>
    </section>
  );
}
