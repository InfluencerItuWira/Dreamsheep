import { ArrowLeft, CheckCheck, AlertTriangle, Info } from "lucide-react";

export default function NotificationsPage({ notifications = [], onMarkRead, onBack }) {
  return (
    <main className="space-y-4 px-5 pb-28 pt-5 lg:px-8 lg:pb-10 lg:pt-8">
      <div className="flex items-center gap-3 pt-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="Kembali"
          className="w-9 h-9 rounded-full bg-white border border-[#E5EBF1] flex items-center justify-center text-[#101D2E] cursor-pointer lg:hidden"
        >
          <ArrowLeft size={16} />
        </button>
        <div>
          <h2 className="text-lg font-extrabold text-[#101D2E]">Notifikasi</h2>
          <p className="text-xs text-[#5E6D7E]">Peringatan lingkungan & status pengiriman WAHA</p>
        </div>
      </div>

      {notifications.length === 0 ? (
        <div className="bg-white rounded-[20px] p-8 text-center border border-[#E5EBF1]">
          <p className="text-sm font-semibold text-[#101D2E]">Belum ada notifikasi</p>
          <p className="text-xs text-[#5E6D7E] mt-1">
            Peringatan THI, amonia, dan gangguan perangkat akan muncul di sini.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {notifications.map((n) => {
            const isWarn = n.severity === "WARNING" || n.severity === "CRITICAL";
            return (
              <article
                key={n.id}
                className={`bg-white rounded-[20px] p-4 border shadow-[0_2px_12px_rgba(15,35,61,0.04)] ${
                  n.isRead ? "border-[#E5EBF1]" : "border-[#9E6D3F]/50"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                        isWarn
                          ? "bg-[#FEF3C7] text-[#B45309]"
                          : "bg-[#EDF5FF] text-[#2563EB]"
                      }`}
                    >
                      {isWarn ? <AlertTriangle size={16} /> : <Info size={16} />}
                    </span>
                    <div>
                      <p className="text-xs font-bold text-[#101D2E]">{n.parameter}</p>
                      <p className="text-[10px] text-[#8B99A8]">{n.createdAt}</p>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#F2F5F7] text-[#5E6D7E]">
                    {n.waDeliveryStatus}
                  </span>
                </div>

                <p className="mt-2.5 text-xs text-[#101D2E] leading-relaxed">{n.message}</p>

                <div className="mt-3 pt-2.5 border-t border-[#F0F4F8] flex items-center justify-between text-[11px]">
                  <span className="text-[#5E6D7E]">
                    Nilai: <strong className="text-[#101D2E]">{n.measuredValue}</strong> (Ambang{" "}
                    {n.thresholdValue})
                  </span>
                  {!n.isRead && (
                    <button
                      type="button"
                      onClick={() => onMarkRead(n.id)}
                      className="inline-flex items-center gap-1 font-semibold text-[#23436B] hover:underline cursor-pointer"
                    >
                      <CheckCheck size={13} />
                      <span>Tandai dibaca</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
