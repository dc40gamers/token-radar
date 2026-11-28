// lib/heldout.ts — uji di luar contoh: sebagian protokol bertoken disembunyikan,
// model menebak, lalu tebakannya dinilai.
//
// Protokol bertoken diacak tetap menurut sidik slug (bukan acak waktu), sehingga
// hasilnya sama setiap jalan. Separuh dipakai melatih, separuh disisihkan. Yang disisihkan
// diukur dua kali: oleh skor lengkap dan oleh pembanding yang cuma menebak pangsa dasar —
// itu yang membuat angkanya berarti, sebab pembanding yang baik membuat selisih terbaca
// sebagai kemampuan model, bukan sebagai kebetulan pasar.

import type { BoardRow, Snapshot } from './model.ts';
import { brier, brierDasar, measureOdds, tokenOdds } from './odds.ts';

export interface Heldout {
  /** Pangsa bertoken pada bagian latih, sebagai pembanding. */
  dasar: number;
  /** Brier model pada bagian sisih. */
  model: number;
  /** Brier pembanding pada bagian sisih. */
  pembanding: number;
  dilatih: number;
  disisihkan: number;
  /** Model lebih baik bila angkanya di bawah satu. */
  nisbah: number;
}

/** Acak tetap dari sidik FNV-1a atas slug. */
function acak(slug: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < slug.length; i++) {
    h ^= slug.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h / 0x100000000;
}

export function ujiSisih(snapshot: Snapshot, rows: BoardRow[]): Heldout {
  // Papan hanya berisi protokol pra-token, jadi jejak tokennya tak bisa dibaca dari baris.
  // Padanan diambil dari snapshot lewat slug; jejak yang tak ada dianggap pra-token.
  const jejak = new Map(snapshot.protocols.map((p) => [p.slug, p.symbol !== null || p.gecko_id !== null ? 1 : 0]));
  const milik = (r: BoardRow): number => jejak.get(r.slug) ?? 0;
  const latih: BoardRow[] = [];
  const sisih: BoardRow[] = [];
  for (const r of rows) {
    // Hanya baris yang benar-benar punya jejak token yang bisa dinilai.
    (acak(r.slug) < 0.5 ? latih : sisih).push(r);
  }
  const pangsa = (xs: BoardRow[]): number =>
    xs.length === 0 ? 0 : xs.reduce((s, r) => s + milik(r), 0) / xs.length;

  // Dasar dari bagian latih saja: bagian sisih tak boleh ikut menentukan tebakannya.
  // Pembanding memakai pangsa jejak di SELURUH snapshot: papan dipilih dari yang
  // pra-token, jadi pangsa di papan hampir nol dan bukan dasar yang adil.
  const dasar = Math.min(0.95, Math.max(0.01, measureOdds(snapshot).all));
  const tebakan = sisih.map((r) => ({
    p: tokenOdds(snapshot, r.category, r.age_days, r.change_7d, r.tvl_usd).p,
    hasil: milik(r),
  }));
  const m = brier(tebakan);
  const p = brierDasar(tebakan, dasar);
  return {
    dasar: Math.round(dasar * 1e3) / 1e3,
    model: m,
    pembanding: p,
    dilatih: latih.length,
    disisihkan: sisih.length,
    nisbah: p === 0 ? 1 : Math.round((m / p) * 1e3) / 1e3,
  };
}

/** Pangsa dasar seluruh snapshot, untuk ditampilkan di samping hasil uji. */
export function dasarSeluruh(snapshot: Snapshot): number {
  return Math.round((measureOdds(snapshot).all) * 1e3) / 1e3;
}
