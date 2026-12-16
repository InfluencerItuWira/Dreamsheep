import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip } from "recharts";
import { useServices } from "../services/ServiceContext";

const PAGE_SIZE = 10;

export default function HistoryPage() {
  const { monitoringService } = useServices();
  const [nodeFilter, setNodeFilter] = useState("all");
  const [paramFilter, setParamFilter] = useState("thi");
  const [rows, setRows] = useState([]);
  const [page, setPage] = useState(1);
  const [exportingCsv, setExportingCsv] = useState(false);

  useEffect(() => {
    setPage(1);
  }, [nodeFilter]);

  useEffect(() => {
    let active = true;
    const loadHistory = () => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      monitoringService
        .getHistory({ node: nodeFilter })
        .then((data) => {
          if (active) setRows(data);
        })
        .catch(() => {});
    };

    loadHistory();
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      loadHistory();
    }, 60_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") loadHistory();
    };
    window.addEventListener("online", loadHistory);
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("online", loadHistory);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [monitoringService, nodeFilter]);

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const paginatedRows = rows.slice(startIdx, startIdx + PAGE_SIZE);
  // Tabel menampilkan terbaru di atas, grafik harus terlama (kiri) → terbaru (kanan).
  const chartData = [...rows].reverse();

  const handleExportCsv = async () => {
    if (exportingCsv) return;
    setExportingCsv(true);
    try {
      let exportRows = rows;
      if (typeof navigator === "undefined" || navigator.onLine !== false) {
        try {
          exportRows = await monitoringService.getHistory({ node: nodeFilter, unlimited: true });
        } catch {
          exportRows = rows;
        }
      }
      const header = "Waktu,Node,Suhu(C),Kelembapan(%),THI,Amonia(ppm),Kipas,Pompa\n";
      const body = exportRows
        .map(
          (r) =>
            `${r.time},${r.nodeLabel},${r.temperature},${r.humidity},${r.thi},${r.ammonia},${r.fanOn ? "ON" : "OFF"},${r.pumpOn ? "ON" : "OFF"}`
        )
        .join("\n");
      const blob = new Blob([header + body], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `dreamsheep-riwayat-${nodeFilter}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExportingCsv(false);
    }
  };

  return (
    <main className="space-y-4 px-5 pb-28 pt-5 lg:px-8 lg:pb-10 lg:pt-8">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-extrabold text-[#101D2E]">Riwayat Data</h2>
          <p className="text-xs text-[#5E6D7E]">Pantau tren historis & unduh laporan CSV</p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          disabled={exportingCsv}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#23436B] hover:bg-[#193354] disabled:opacity-60 text-white text-xs font-semibold transition cursor-pointer"
        >
          <Download size={14} />
          <span>{exportingCsv ? "Mengunduh..." : "CSV"}</span>
        </button>
      </div>

      {/* Filter Node & Parameter */}
      <div className="bg-white rounded-[20px] p-3.5 border border-[#E5EBF1] space-y-2.5">
        <div className="grid grid-cols-3 gap-1.5">
          {[
            { id: "all", label: "Agregasi" },
            { id: "node1", label: "Node 1" },
            { id: "node2", label: "Node 2" },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setNodeFilter(opt.id)}
              className={`py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                nodeFilter === opt.id
                  ? "bg-[#0F233D] text-white"
                  : "bg-[#F7F9FB] text-[#5E6D7E]"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {[
            { id: "thi", label: "THI" },
            { id: "temperature", label: "Suhu (°C)" },
            { id: "humidity", label: "Kelembapan (%)" },
            { id: "ammonia", label: "Amonia (ppm)" },
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setParamFilter(p.id)}
              className={`px-3 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap transition cursor-pointer ${
                paramFilter === p.id
                  ? "bg-[#9E6D3F] text-white"
                  : "bg-[#F2F5F7] text-[#5E6D7E]"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Grafik Historis */}
      <section className="bg-white rounded-[20px] p-4 border border-[#E5EBF1] shadow-[0_2px_12px_rgba(15,35,61,0.04)]">
        <p className="text-xs font-bold text-[#101D2E] mb-3">Grafik Historis</p>
        <div className="h-44 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 6, right: 8, left: -24, bottom: 0 }}>
              <XAxis dataKey="time" tick={{ fontSize: 10, fill: "#8B99A8" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 10, fill: "#8B99A8" }} axisLine={false} tickLine={false} />
              <Tooltip
                contentStyle={{
                  borderRadius: "12px",
                  border: "1px solid #E5EBF1",
                  fontSize: "11px",
                }}
              />
              <Line
                type="monotone"
                dataKey={paramFilter}
                stroke="#23436B"
                strokeWidth={2.4}
                connectNulls
                dot={false}
                activeDot={{ r: 4, fill: "#FFFFFF", stroke: "#23436B", strokeWidth: 2 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Tabel Riwayat (Scrollable horizontal di layar kecil sesuai SKPL, 10 baris/halaman) */}
      <section className="bg-white rounded-[20px] border border-[#E5EBF1] overflow-hidden shadow-[0_2px_12px_rgba(15,35,61,0.04)]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs whitespace-nowrap">
            <thead className="bg-[#F7F9FB] text-[#5E6D7E] border-b border-[#E5EBF1]">
              <tr>
                <th className="px-3.5 py-2.5 font-semibold">Waktu</th>
                <th className="px-3.5 py-2.5 font-semibold">Suhu</th>
                <th className="px-3.5 py-2.5 font-semibold">RH</th>
                <th className="px-3.5 py-2.5 font-semibold">THI</th>
                <th className="px-3.5 py-2.5 font-semibold">NH3</th>
                <th className="px-3.5 py-2.5 font-semibold">Kipas</th>
                <th className="px-3.5 py-2.5 font-semibold">Pompa</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0F4F8]">
              {paginatedRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3.5 py-6 text-center text-xs text-[#8B99A8]">
                    Belum ada data riwayat.
                  </td>
                </tr>
              ) : (
                paginatedRows.map((r) => (
                  <tr key={r.id} className="text-[#101D2E]">
                    <td className="px-3.5 py-2.5 font-medium">{r.time}</td>
                    <td className="px-3.5 py-2.5">{r.temperature}°C</td>
                    <td className="px-3.5 py-2.5">{r.humidity}%</td>
                    <td className="px-3.5 py-2.5 font-semibold">{r.thi}</td>
                    <td className="px-3.5 py-2.5">{r.ammonia} ppm</td>
                    <td className="px-3.5 py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          r.fanOn
                            ? "bg-[#E7F8EF] text-[#15803D]"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {r.fanOn ? "ON" : "OFF"}
                      </span>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          r.pumpOn
                            ? "bg-[#E7F8EF] text-[#15803D]"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {r.pumpOn ? "ON" : "OFF"}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {rows.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[#F7F9FB] border-t border-[#E5EBF1] text-[11px] text-[#5E6D7E]">
            <span>
              Menampilkan {startIdx + 1}–{Math.min(startIdx + PAGE_SIZE, rows.length)} dari {rows.length} data
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#CBD7E4] bg-white text-[#23436B] font-semibold disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronLeft size={13} />
                <span>Sebelumnya</span>
              </button>
              <span className="px-2 font-semibold text-[#101D2E]">
                Hal {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#CBD7E4] bg-white text-[#23436B] font-semibold disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                <span>Berikutnya</span>
                <ChevronRight size={13} />
              </button>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
