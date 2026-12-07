import { useEffect, useState } from "react";
import { useServices } from "../services/ServiceContext";

/**
 * SOLID — Single Responsibility Principle (SRP)
 * Menangani subscription telemetri real-time dan fallback offline snapshot PWA.
 */
export function useTelemetry() {
  const { monitoringService } = useServices();
  const [snapshot, setSnapshot] = useState(() => monitoringService.getCachedSnapshot());
  const [isBrowserOnline, setIsBrowserOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsBrowserOnline(true);
    const handleOffline = () => setIsBrowserOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    const unsubscribe = monitoringService.subscribeTelemetry((nextData) => {
      setSnapshot(nextData);
    });

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      unsubscribe?.();
    };
  }, [monitoringService]);

  return {
    snapshot,
    isBrowserOnline,
    isLiveOnline: isBrowserOnline && Boolean(snapshot?.isDeviceOnline),
  };
}
