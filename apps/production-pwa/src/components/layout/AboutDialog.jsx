import { useEffect } from "react";
import { CheckCircle2, X } from "lucide-react";

export default function AboutDialog({ open, onClose }) {
  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[#101D2E]/45 p-4 backdrop-blur-sm" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="about-dreamsheep-title" className="w-full max-w-md overflow-hidden rounded-3xl bg-white text-[#101D2E] shadow-[0_24px_70px_rgba(15,35,61,0.24)]">
        <div className="relative bg-[#F7F9FB] px-6 pb-6 pt-7 text-center">
          <button type="button" onClick={onClose} aria-label="Tutup About DreamSheep" className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full text-[#5E6D7E] hover:bg-white hover:text-[#101D2E]"><X size={18} /></button>
          <img src="/assets/dreamsheep-logo.png" alt="Logo DREAMSHEEP" className="mx-auto h-20 w-20 object-contain" />
          <p className="mt-4 text-[10px] font-bold uppercase tracking-[0.18em] text-[#8B5E3A]">Smart Livestock Monitoring</p>
          <h2 id="about-dreamsheep-title" className="mt-2 text-2xl font-extrabold tracking-tight">DREAMSHEEP</h2>
          <p className="mt-2 text-sm leading-6 text-[#5E6D7E]">Sistem pemantauan dan otomatisasi kandang domba berbasis IoT untuk membantu menjaga kesehatan ternak dan kondisi lingkungan kandang.</p>
        </div>
        <div className="space-y-3 p-6">
          <div className="flex items-center justify-between rounded-2xl border border-[#E5EBF1] bg-[#FAFCFD] px-4 py-3 text-sm"><span className="text-[#5E6D7E]">Versi aplikasi</span><strong>v1.0</strong></div>
          <div className="flex items-center gap-2 text-xs font-semibold text-[#15803D]"><CheckCircle2 size={16} /> Monitoring kandang aktif</div>
          <button type="button" onClick={onClose} className="mt-2 w-full rounded-2xl bg-[#23436B] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#183454]">Tutup</button>
        </div>
      </section>
    </div>
  );
}
