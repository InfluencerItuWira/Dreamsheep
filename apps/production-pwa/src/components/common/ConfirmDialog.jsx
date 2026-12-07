export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Ya, Lanjutkan",
  cancelLabel = "Batal",
  tone = "navy",
  onConfirm,
  onCancel,
}) {
  if (!open) return null;

  const confirmClass =
    tone === "danger"
      ? "bg-rose-600 hover:bg-rose-700 text-white"
      : tone === "brown"
        ? "bg-[#9E6D3F] hover:bg-[#8B5E3A] text-white"
        : "bg-[#23436B] hover:bg-[#193354] text-white";

  return (
    <div className="fixed inset-0 z-50 bg-[#0F233D]/45 backdrop-blur-[2px] flex items-center justify-center p-5">
      <div className="w-full max-w-[360px] bg-white rounded-3xl p-6 shadow-xl border border-[#E5EBF1]">
        <h3 className="text-base font-bold text-[#101D2E]">{title}</h3>
        <p className="text-xs text-[#5E6D7E] leading-relaxed mt-2">{message}</p>
        <div className="mt-5 flex items-center gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 py-2.5 rounded-xl border border-[#E5EBF1] text-xs font-semibold text-[#5E6D7E] hover:bg-slate-50 transition cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`flex-1 py-2.5 rounded-xl text-xs font-semibold transition cursor-pointer ${confirmClass}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
