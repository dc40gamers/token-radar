// lib/odds.ts — peluang protokol menerbitkan token, diukur dari catatan protokol sebaya.
//
// Ambang kategori diturunkan dari snapshot itu sendiri: untuk setiap kategori dihitung
// pangsa anggotanya yang sudah bertoken, lalu dipakai sebagai dasar. Usia dan laju ikut
// menyesuaikan dasar itu, sebab keduanya yang membedakan protokol yang baru berjalan dari
// yang sudah lama menganggur. Semua angka perantara ikut dikembalikan supaya halaman bisa
// menunjukkan hitungannya, bukan cuma hasilnya.

import { ageDays, type Snapshot, type SnapshotProtocol } from './model.ts';

export interface Odds {
  /** Peluang 0..1 sesudah semua penyesuaian. */
  p: number;
  /** Pangsa token di kategori protokol ini, dasar sebelum penyesuaian. */
  base: number;
  samples: number;
  baseRate: number;
  age_factor: number;
  growth_factor: number;
  tvl_factor: number;
}

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
const round3 = (n: number): number => Math.round(n * 1e3) / 1e3;

/** Pangsa bertoken per kategori, dan pangsa seluruh snapshot sebagai dasar cadangan. */
export function measureOdds(snapshot: Snapshot): { byCategory: Map<string, { p: number; n: number }>; all: number } {
  const tally = new Map<string, { token: number; n: number }>();
  let bertoken = 0;
  for (const p of snapshot.protocols) {
    const key = p.category ?? '';
    const t = tally.get(key) ?? { token: 0, n: 0 };
    t.n += 1;
    if (p.symbol !== null || p.gecko_id !== null || p.mcap_usd !== null) t.token += 1;
    tally.set(key, t);
    if (p.symbol !== null || p.gecko_id !== null || p.mcap_usd !== null) bertoken += 1;
  }
  const byCategory = new Map<string, { p: number; n: number }>();
  for (const [k, t] of tally) {
    // Pangsa kategori kecil ditarik ke pangsa keseluruhan (aturan Laplace) supaya satu
    // anggota tak langsung berarti peluang 0 atau 1.
    const p = (t.token + bertoken / snapshot.protocols.length * 4) / (t.n + 4);
    byCategory.set(k, { p: clamp(p, 0.01, 0.95), n: t.n });
  }
  return { byCategory, all: clamp(bertoken / Math.max(1, snapshot.protocols.length), 0.01, 0.95) };
}

/** Usia menaikkan peluang sampai titik jenuh: makin lama berjalan tanpa token, makin
 * mungkin peluncurannya sudah dekat; lewat setahun penyesuaiannya mendatar. */
export function ageFactor(ageDays: number | null): number {
  if (ageDays === null) return 1;
  const jenuh = Math.min(ageDays, 365);
  return 0.7 + (jenuh / 365) * 0.6;
}

/** Laju pertumbuhan TVL: tumbuh cepat menandakan tim aktif, menyusut menandakan mundur. */
export function growthFactor(change7d: number | null): number {
  if (change7d === null) return 1;
  const g = clamp(change7d, -50, 100);
  return clamp(1 + g / 200, 0.75, 1.4);
}

/** Ukuran TVL: protokol besar lebih sering punya rencana token yang sudah berjalan. */
export function tvlFactor(tvl: number, floor: number): number {
  const k = tvl / Math.max(1, floor);
  return clamp(0.85 + Math.log10(Math.max(1, k)) * 0.12, 0.85, 1.25);
}

/** Sama dengan tokenOdds, tetapi memakai tabel yang sudah diukur sekali — dipakai saat
 * menghitung ratusan baris supaya tabel kategori tak diulang tiap baris. */
export function oddsFor(snapshot: Snapshot, m: ReturnType<typeof measureOdds>, p: SnapshotProtocol): Odds {
  const cat = m.byCategory.get(p.category ?? '') ?? { p: m.all, n: 0 };
  const age = ageDays(snapshot.as_of, p.listed_at);
  const a = ageFactor(age);
  const g = growthFactor(p.change_7d);
  const v = tvlFactor(p.tvl_usd, snapshot.floor_usd);
  const peluang = clamp(cat.p * a * g * v, 0.01, 0.97);
  return {
    p: round3(peluang), base: round3(cat.p), samples: cat.n, baseRate: round3(m.all),
    age_factor: round3(a), growth_factor: round3(g), tvl_factor: round3(v),
  };
}

export function tokenOdds(
  snapshot: Snapshot, category: string | null, ageDays: number | null,
  change7d: number | null, tvl: number,
): Odds {
  const m = measureOdds(snapshot);
  const cat = m.byCategory.get(category ?? '') ?? { p: m.all, n: 0 };
  const a = ageFactor(ageDays);
  const g = growthFactor(change7d);
  const v = tvlFactor(tvl, snapshot.floor_usd);
  // Batas atas 0,97: catatan ini tak pernah memberi kepastian.
  const p = clamp(cat.p * a * g * v, 0.01, 0.97);
  return {
    p: round3(p), base: round3(cat.p), samples: cat.n, baseRate: round3(m.all),
    age_factor: round3(a), growth_factor: round3(g), tvl_factor: round3(v),
  };
}

/** Skor Brier: rata-rata kuadrat selisih peluang dan hasil. Makin kecil makin baik. */
export function brier(pairs: { p: number; hasil: number }[]): number {
  if (pairs.length === 0) return 0;
  const jumlah = pairs.reduce((s, x) => s + (x.p - x.hasil) ** 2, 0);
  return Math.round((jumlah / pairs.length) * 1e4) / 1e4;
}

/** Brier pembanding: menebak dengan pangsa dasar setiap kali, tanpa melihat ciri apa pun. */
export function brierDasar(pairs: { p: number; hasil: number }[], dasar: number): number {
  return brier(pairs.map((x) => ({ p: dasar, hasil: x.hasil })));
}
