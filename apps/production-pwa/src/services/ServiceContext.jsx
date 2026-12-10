import { createContext, useContext, useMemo } from "react";
import { createMockDreamsheepServices } from "./mock/MockDreamsheepServices";
import { createSupabaseDreamsheepServices } from "./supabase/SupabaseDreamsheepServices";

/**
 * SOLID — Dependency Inversion Principle (DIP)
 * Komponen dan hooks hanya mengonsumsi abstraksi melalui `useServices()`.
 * Untuk migrasi ke produksi, cukup ganti `createMockDreamsheepServices()`
 * dengan `createSupabaseDreamsheepServices()` di satu tempat ini.
 */
const ServiceContext = createContext(null);

export function ServiceProvider({ children, servicesOverride = null }) {
  const services = useMemo(() => {
    if (servicesOverride) return servicesOverride;
    const hasSupabaseConfig = import.meta.env.VITE_SUPABASE_URL && (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY);
    if (hasSupabaseConfig) return createSupabaseDreamsheepServices();
    if (import.meta.env.DEV) return createMockDreamsheepServices();
    throw new Error("Supabase production belum dikonfigurasi.");
  }, [servicesOverride]);

  return <ServiceContext.Provider value={services}>{children}</ServiceContext.Provider>;
}

export function useServices() {
  const ctx = useContext(ServiceContext);
  if (!ctx) {
    throw new Error("useServices harus digunakan di dalam <ServiceProvider>.");
  }
  return ctx;
}
