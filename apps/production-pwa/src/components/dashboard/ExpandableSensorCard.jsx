import { Thermometer, Droplets, Wind, Gauge } from "lucide-react";
import { ResponsiveContainer, AreaChart, Area, XAxis, Tooltip } from "recharts";

const ICON_MAP = {
  temperature: Thermometer,
  humidity: Droplets,
  ammonia: Wind,
  thi: Gauge,
};

/**
 * Kartu sensor interaktif sesuai 8 layar micro-interaction pada kanvas UI/UX:
 * - Mode ringkas (collapsed): 1 kolom dalam grid 2x2.
 * - Mode diperluas (expanded): melebar penuh (`col-span-2`) menampilkan
 *   "Tren {Metric} Hari Ini", Min/Max, grafik kurva halus 24 jam, dan detail Node 1/Node 2.
 */
export default function ExpandableSensorCard({
  config,
  value,
  badge,
  series24h = [],
  nodes,
  isExpanded,
  onToggleExpand,
}) {
  const Icon = ICON_MAP[config.key] || Gauge;
  const values = series24h.map((d) => Number(d[config.key] ?? 0));
  const minVal = values.length ? Math.min(...values) : value;
  const maxVal = values.length ? Math.max(...values) : value;

  const formatValue = (v) =>
    config.key === "humidity" || config.key === "thi"
      ? Number(v).toFixed(0)
      : Number(v).toFixed(1);

  if (isExpanded) {
    const gradientId = `grad-${config.key}`;
    return (
      <article
        onClick={onToggleExpand}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === "Enter" && onToggleExpand()}
        className="col-span-2 bg-white rounded-[20px] p-4 border border-[#E5EBF1] shadow-[0_2px_12px_rgba(15,35,61,0.04)] transition-all cursor-pointer active:scale-[0.99]"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: config.accentColor }}
            />
            <h3 className="text-xs font-bold text-[#101D2E]">{config.trendTitle}</h3>
          </div>
          <span className="text-[11px] font-medium text-[#8B99A8]">24 Jam Terakhir</span>
        </div>

        <div className="mt-2.5 flex items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-1">
            <span className="text-2xl font-extrabold text-[#101D2E] tracking-tight">
              {formatValue(value)}
            </span>
            <span className="text-xs font-semibold text-[#5E6D7E]">{config.unit}</span>
          </div>
          <div className="flex items-center gap-2.5 text-[11px] text-[#5E6D7E]">
            <span>
              Min <strong className="text-[#101D2E]">{formatValue(minVal)}{config.unit === "°C" ? "°" : ""}</strong>
            </span>
            <span>
              Max <strong className="text-[#101D2E]">{formatValue(maxVal)}{config.unit === "°C" ? "°" : ""}</strong>
            </span>
          </div>
        </div>

        <div className="mt-2 h-24 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series24h} margin={{ top: 8, right: 6, left: 6, bottom: 0 }}>
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={config.accentColor} stopOpacity={0.22} />
                  <stop offset="100%" stopColor={config.accentColor} stopOpacity={0.01} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="time"
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 10, fill: "#8B99A8" }}
                interval="preserveStartEnd"
              />
              <Tooltip
                contentStyle={{
                  borderRadius: "12px",
                  border: "1px solid #E5EBF1",
                  fontSize: "11px",
                  boxShadow: "0 4px 12px rgba(15,35,61,0.08)",
                }}
                formatter={(val) => [`${formatValue(val)} ${config.unit}`, config.label]}
              />
              <Area
                type="monotone"
                dataKey={config.key}
                stroke={config.accentColor}
                strokeWidth={2.2}
                fill={`url(#${gradientId})`}
                dot={(props) => {
                  const isLast = props.index === series24h.length - 1;
                  if (!isLast) return null;
                  return (
                    <circle
                      key={`dot-${props.index}`}
                      cx={props.cx}
                      cy={props.cy}
                      r={4}
                      fill="#FFFFFF"
                      stroke={config.accentColor}
                      strokeWidth={2.2}
                    />
                  );
                }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* Detail Per-Node (PRD KF-02: Node 1 & Node 2 SHT31) */}
        {config.supportsPerNode && nodes && (
          <div className="mt-3 pt-2.5 border-t border-[#F0F4F8] grid grid-cols-2 gap-2 text-[11px]">
            <div className="bg-[#F7F9FB] rounded-xl px-3 py-1.5 flex items-center justify-between">
              <span className="text-[#5E6D7E] font-medium">Node 1</span>
              <span className="font-bold text-[#101D2E]">
                {formatValue(nodes.node1[config.key])} {config.unit}
              </span>
            </div>
            <div className="bg-[#F7F9FB] rounded-xl px-3 py-1.5 flex items-center justify-between">
              <span className="text-[#5E6D7E] font-medium">Node 2</span>
              <span className="font-bold text-[#101D2E]">
                {formatValue(nodes.node2[config.key])} {config.unit}
              </span>
            </div>
          </div>
        )}
      </article>
    );
  }

  return (
    <article
      onClick={onToggleExpand}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === "Enter" && onToggleExpand()}
      className="bg-white rounded-[20px] p-4 border border-[#E5EBF1] shadow-[0_2px_12px_rgba(15,35,61,0.04)] hover:border-[#CBD7E4] transition-all cursor-pointer active:scale-[0.98]"
    >
      <div className="flex items-center justify-between gap-2">
        <div
          className="w-9 h-9 rounded-xl flex items-center justify-center"
          style={{ backgroundColor: config.softBg, color: config.accentColor }}
        >
          <Icon size={18} strokeWidth={2.2} />
        </div>
        <span
          className="px-2.5 py-1 rounded-full text-[10px] font-semibold"
          style={{ backgroundColor: badge?.bg ?? config.badgeBg, color: badge?.color ?? config.badgeColor }}
        >
          {badge?.text ?? config.badgeText}
        </span>
      </div>

      <p className="mt-4 text-xs font-medium text-[#5E6D7E]">{config.label}</p>
      <div className="mt-1 flex items-baseline gap-1">
        <span className="text-[22px] font-extrabold text-[#101D2E] leading-none tracking-tight">
          {formatValue(value)}
        </span>
        <span className="text-xs font-medium text-[#5E6D7E]">{config.unit}</span>
      </div>
    </article>
  );
}
