import { useState } from "react";

const SLIDES = [
  {
    id: 0,
    image: "/assets/onboarding-barn.webp",
    subtitle: "Jaga Kesehatan Ternak",
    title: "Cegah stres panas dan jaga kenyamanan lingkungan kandang domba",
    cta: "Lanjut",
  },
  {
    id: 1,
    image: "/assets/onboarding-tablet.webp",
    subtitle: "Pemantauan Real-Time",
    title: "Pantau suhu, kelembapan, amonia, dan THI langsung dari genggaman",
    cta: "Lanjut",
  },
  {
    id: 2,
    image: "/assets/onboarding-automation.webp",
    subtitle: "Otomatisasi & Peringatan Dini",
    title: "Kipas, pompa, dan notifikasi WhatsApp aktif otomatis saat kondisi kritis",
    cta: "Mulai Sekarang",
  },
];

export default function OnboardingPage({ onComplete }) {
  const [step, setStep] = useState(0);
  const current = SLIDES[step];

  const handleNext = () => {
    if (step < SLIDES.length - 1) {
      setStep((s) => s + 1);
    } else {
      onComplete?.();
    }
  };

  return (
    <main className="flex-1 min-h-screen bg-[#F7FAFE] flex flex-col justify-between px-6 pt-10 pb-8">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-between">
      {/* Top 3-pill step indicator */}
      <div className="flex items-center justify-center gap-2">
        {SLIDES.map((s, idx) => (
          <button
            key={s.id}
            type="button"
            aria-label={`Langkah ${idx + 1}`}
            onClick={() => setStep(idx)}
            className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
              idx === step ? "w-7 bg-[#9E6D3F]" : "w-5 bg-[#D9E0E8]"
            }`}
          />
        ))}
      </div>

      {/* Center illustration & copy */}
      <div className="flex flex-col items-center text-center my-auto py-8">
        <div className="w-64 h-64 flex items-center justify-center mb-8">
          <img
            src={current.image}
            alt={current.subtitle}
            className="max-w-full max-h-full object-contain"
          />
        </div>

        <p className="text-sm font-bold text-[#9E6D3F]">{current.subtitle}</p>
        <h1 className="mt-2.5 text-[21px] font-extrabold text-[#101D2E] leading-snug max-w-[300px]">
          {current.title}
        </h1>
      </div>

      {/* Bottom warm-brown CTA button */}
      <div className="space-y-2.5">
        <button
          type="button"
          onClick={handleNext}
          className="w-full py-3.5 rounded-xl bg-[#9E6D3F] hover:bg-[#8B5E3A] active:scale-[0.99] text-white font-semibold text-sm shadow-sm transition cursor-pointer"
        >
          {current.cta}
        </button>
        {step < SLIDES.length - 1 && (
          <button
            type="button"
            onClick={onComplete}
            className="w-full py-2 text-xs font-medium text-[#5E6D7E] hover:text-[#101D2E] transition cursor-pointer"
          >
            Lewati
          </button>
        )}
      </div>
      </div>
    </main>
  );
}
