import { useEffect, useState } from "react";
import { useServices } from "../services/ServiceContext";

export const DEVICE_ONLINE_MAX_AGE_MS = 120_000;
export const DEVICE_STALE_MAX_AGE_MS = 300_000;

/**
 * Computes ESP32 device connectivity purely from latest telemetry timestamp age (SRS §8).
 * Kept strictly independent from user browser connectivity (`navigator.onLine`).
 *
 * @param {string | undefined | null} recordedAt ISO-8601 timestamp of last telemetry row
 * @param {number} [nowMs=Date.now()] Current epoch milliseconds for freshness comparison
 * @returns {'ONLINE' | 'STALE' | 'OFFLINE'} Device readiness state (`<=120s` ONLINE, `<=300s` STALE, else OFFLINE)
 */
export function computeDeviceStatus(recordedAt, nowMs = Date.now()) {
  if (!recordedAt) return "OFFLINE";
  const ts = Date.parse(recordedAt);
  if (!Number.isFinite(ts)) return "OFFLINE";
  const ageMs = nowMs - ts;
  if (ageMs <= DEVICE_ONLINE_MAX_AGE_MS) return "ONLINE";
  if (ageMs <= DEVICE_STALE_MAX_AGE_MS) return "STALE";
  return "OFFLINE";
}

/**
 * SOLID — Single Responsibility Principle (SRP)
 * Menangani subscription telemetri real-time, evaluasi periodik kesegaran ESP32,
 * dan status jaringan browser (`navigator.onLine`) secara terpisah.
 *
 * @returns {{
 *   snapshot: import('../services/interfaces').TelemetrySnapshot | null,
 *   isBrowserOnline: boolean,
 *   deviceStatus: 'ONLINE' | 'STALE' | 'OFFLINE',
 *   isLiveOnline: boolean
 * }}
 */
export function useTelemetry() {
  const { monitoringService } = useServices();
  const [snapshot, setSnapshot] = useState(() => monitoringService.getCachedSnapshot());
  const [isBrowserOnline, setIsBrowserOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const handleOnline = () => setIsBrowserOnline(true);
    const handleOffline = () => setIsBrowserOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    const tick = setInterval(() => setNowMs(Date.now()), 15_000);

    const unsubscribe = monitoringService.subscribeTelemetry((nextData) => {
      setSnapshot(nextData);
      setNowMs(Date.now());
    });

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      clearInterval(tick);
      unsubscribe?.();
    };
  }, [monitoringService]);

  const deviceStatus = computeDeviceStatus(snapshot?.recordedAt, nowMs);

  return {
    snapshot,
    isBrowserOnline,
    deviceStatus,
    isLiveOnline: isBrowserOnline && deviceStatus === "ONLINE",
  };
}
