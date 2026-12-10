import { createMockDreamsheepServices } from "./MockDreamsheepServices";

export async function runMockServiceSmokeTest() {
  const services = createMockDreamsheepServices();
  const user = await services.authService.login("admin", "password");
  if (user.role !== "admin") throw new Error("Mock auth role mismatch");
  const snapshot = services.monitoringService.getCachedSnapshot();
  if (!snapshot?.aggregated) throw new Error("Mock telemetry missing");
  const thresholds = await services.adminSettingsService.getThresholds();
  if (!(thresholds.thiFanOff < thresholds.thiFanOn)) throw new Error("Threshold invariant failed");
  await services.adminSettingsService.getAuditLogs();
  return true;
}
