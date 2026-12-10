/**
 * @fileoverview Evaluasi klasifikasi status lingkungan kandang berdasarkan rentang
 * firmware ESP32 lapangan (`THI_MATI=78`, `THI_BATAS=80`, `NH3_WASPADA=20`,
 * `NH3_BAHAYA=40`) yang dilengkapi ambang ekstrem LWSI (*Livestock Weather Safety Index*):
 * - Rumus THI: `0.8 * T + (RH / 100) * (T - 14.4) + 46.4` (Thom 1959; LCI 1970; Mader et al. 2006)
 * - Normal: THI < 78 & NH3 <= 20 ppm (kipas boleh OFF di firmware `THI_MATI = 78`)
 * - Waspada: 78 <= THI < 80 atau 20 < NH3 <= 40 ppm (zona histeresis / `NH3_WASPADA`)
 * - Bahaya: 80 <= THI < 84 atau NH3 > 40 ppm (`THI_BATAS = 80` kipas ON / LWSI Danger / `NH3_BAHAYA`)
 * - Darurat: THI >= 84 (LWSI Emergency; potensi heatstroke pada ternak ruminansia kecil)
 */

export const THI_LEVELS = {
  WASPADA: 78,
  BAHAYA: 80,
  DARURAT: 84,
};

export const NH3_LEVELS = {
  WASPADA: 20,
  BAHAYA: 40,
};

const SEVERITY_RANK = {
  Normal: 0,
  Waspada: 1,
  Bahaya: 2,
  Darurat: 3,
};

/** Mengembalikan level status dari nilai THI (`Normal` | `Waspada` | `Bahaya` | `Darurat`), atau `null` jika tidak valid. */
export function thiLevel(thi) {
  if (thi === null || thi === undefined || thi === "" || typeof thi === "boolean") return null;
  const val = Number(thi);
  if (!Number.isFinite(val)) return null;
  if (val >= THI_LEVELS.DARURAT) return "Darurat";
  if (val >= THI_LEVELS.BAHAYA) return "Bahaya";
  if (val >= THI_LEVELS.WASPADA) return "Waspada";
  return "Normal";
}

/** Mengembalikan level status dari indikator NH3 (`Normal` | `Waspada` | `Bahaya`), atau `null` saat pemanasan/tidak valid. */
export function ammoniaLevel(ppm, ammoniaStatus) {
  if (ammoniaStatus === "PEMANASAN") return null;
  if (ppm === null || ppm === undefined || ppm === "" || typeof ppm === "boolean") return null;
  const val = Number(ppm);
  if (!Number.isFinite(val)) return null;
  if (val > NH3_LEVELS.BAHAYA) return "Bahaya";
  if (val > NH3_LEVELS.WASPADA) return "Waspada";
  return "Normal";
}

/** Menggabungkan level THI dan NH3 serta mengambil kondisi terburuk (`Belum Ada Data` bila keduanya kosong). */
export function computeBarnStatus({ thi, ammonia, ammoniaStatus } = {}) {
  const tLevel = thiLevel(thi);
  const aLevel = ammoniaLevel(ammonia, ammoniaStatus);
  if (!tLevel && !aLevel) return "Belum Ada Data";
  if (!tLevel) return aLevel;
  if (!aLevel) return tLevel;
  return SEVERITY_RANK[tLevel] >= SEVERITY_RANK[aLevel] ? tLevel : aLevel;
}

/** Mengembalikan konfigurasi warna & label badge kartu sensor untuk level status kandang. */
export function levelBadge(level) {
  switch (level) {
    case "Normal":
      return { text: "Normal", bg: "#E7F8EF", color: "#15803D" };
    case "Waspada":
      return { text: "Waspada", bg: "#FEF3C7", color: "#B45309" };
    case "Bahaya":
      return { text: "Bahaya", bg: "#FFE4E6", color: "#BE123C" };
    case "Darurat":
      return { text: "Darurat", bg: "#FECACA", color: "#991B1B" };
    default:
      return { text: "Belum Ada Data", bg: "#F2F5F7", color: "#5E6D7E" };
  }
}
