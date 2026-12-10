import { WifiOff } from "lucide-react";

/**
 * Container PWA mobile-first (maks 430px terpusat di desktop, full-bleed di ponsel).
 * Menampilkan banner penanda saat koneksi internet perangkat pengguna terputus.
 */
export default function MobileShell({ children, isBrowserOnline = true, lastUpdatedLabel = "" }) {
  return (
    <div className="min-h-screen w-full bg-[#E5EBF1] flex justify-center">
      <div className="relative w-full min-h-screen bg-[#F2F5F7] flex flex-col shadow-[0_0_40px_rgba(15,35,61,0.08)] overflow-x-hidden lg:max-w-none lg:shadow-none">
        {!isBrowserOnline && (
          <div className="bg-[#FEF3C7] text-[#92400E] px-4 py-2 text-xs font-medium flex items-center justify-center gap-2 border-b border-amber-200">
            <WifiOff size={14} className="shrink-0" />
            <span>
              Internet Anda terputus — menampilkan data terakhir
              {lastUpdatedLabel ? ` (${lastUpdatedLabel})` : ""}
            </span>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
