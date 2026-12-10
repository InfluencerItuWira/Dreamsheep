import { useState } from "react";
import { SENSOR_REGISTRY } from "../services/interfaces";
import { ammoniaLevel, levelBadge, thiLevel } from "../utils/barnStatus";
import HeroSummaryCard from "../components/dashboard/HeroSummaryCard";
import DashboardFilterTabs from "../components/dashboard/DashboardFilterTabs";
import ExpandableSensorCard from "../components/dashboard/ExpandableSensorCard";
import ActuatorStatusSection from "../components/dashboard/ActuatorStatusSection";

/**
 * Halaman Dashboard utama (SRS §4 & §5).
 * Menampilkan ringkasan kondisi kandang (`HeroSummaryCard`), pengalih tampilan sensor
 * (`Agregasi`, `Node 1`, `Node 2`) beserta grafik 24 jam, dan status aktuator otomatis.
 */
export default function DashboardPage({ snapshot }) {
  const [activeFilter, setActiveFilter] = useState("all");
  // Set of expanded sensor keys — supports expanding 1 or more cards smoothly like the 8 Figma states
  const [expandedKeys, setExpandedKeys] = useState(() => new Set());
  // Selected node view when user wants to inspect Node 1 / Node 2 directly in Sensor tab
  const [selectedNode, setSelectedNode] = useState("aggregated");

  const toggleExpand = (key) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const getMetricValue = (key) => {
    if (selectedNode === "node1" && key !== "ammonia") {
      return snapshot?.nodes?.node1?.[key] ?? 0;
    }
    if (selectedNode === "node2" && key !== "ammonia") {
      return snapshot?.nodes?.node2?.[key] ?? 0;
    }
    return snapshot?.aggregated?.[key] ?? 0;
  };

  const getSensorBadge = (key) => {
    if (key === "thi") {
      return snapshot ? levelBadge(thiLevel(getMetricValue("thi"))) : levelBadge(null);
    }
    if (key === "ammonia") {
      if (!snapshot) return levelBadge(null);
      return levelBadge(snapshot.levels?.ammonia ?? ammoniaLevel(snapshot.aggregated?.ammonia));
    }
    return undefined;
  };

  const showSensors = activeFilter === "all" || activeFilter === "sensor";
  const showActuators = activeFilter === "all" || activeFilter === "actuator";

  return (
    <main className="mx-auto w-full max-w-[480px] min-w-0 space-y-5 overflow-x-hidden px-4 pb-28 pt-5 md:max-w-2xl lg:max-w-6xl lg:px-6 lg:pb-10 lg:pt-6">
      <HeroSummaryCard
        desktop
        temperature={snapshot?.aggregated?.temperature ?? null}
        humidity={snapshot?.aggregated?.humidity ?? null}
        ammonia={snapshot?.aggregated?.ammonia ?? null}
        barnStatus={snapshot?.barnStatus ?? "Belum Ada Data"}
      />

      <DashboardFilterTabs activeFilter={activeFilter} onChangeFilter={setActiveFilter} />

      {/* Node switcher tampil di tab Sensor untuk melihat detail Node 1 & Node 2 sesuai PRD KF-02 */}
      {activeFilter === "sensor" && (
        <div className="flex items-center gap-1.5 bg-white p-1 rounded-xl border border-[#E5EBF1]">
          {[
            { id: "aggregated", label: "Agregasi" },
            { id: "node1", label: "Node 1" },
            { id: "node2", label: "Node 2" },
          ].map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => setSelectedNode(n.id)}
              className={`flex-1 py-1.5 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                selectedNode === n.id
                  ? "bg-[#EEF4FC] text-[#23436B]"
                  : "text-[#5E6D7E] hover:text-[#101D2E]"
              }`}
            >
              {n.label}
            </button>
          ))}
        </div>
      )}

      {showSensors && (
        <section aria-label="Kondisi Sensor" className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
          {SENSOR_REGISTRY.map((sensor) => (
            <ExpandableSensorCard
              key={sensor.key}
              config={sensor}
              value={getMetricValue(sensor.key)}
              badge={getSensorBadge(sensor.key)}
              series24h={snapshot?.series24h || []}
              nodes={snapshot?.nodes}
              isExpanded={activeFilter === "sensor" || expandedKeys.has(sensor.key)}
              onToggleExpand={() => toggleExpand(sensor.key)}
            />
          ))}
        </section>
      )}

      {showActuators && <ActuatorStatusSection actuators={snapshot?.actuators} />}
    </main>
  );
}
