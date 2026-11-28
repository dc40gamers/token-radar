// lib/overview.ts — angka ringkasan papan untuk dossier dan baris cetak.
//
// Semua fungsi di sini bekerja atas papan yang sudah tersusun; tak ada yang membaca
// snapshot lagi, jadi angka yang keluar tak bisa menyimpang dari yang ditampilkan.

import type { BoardRow } from './model.ts';

export interface Overview {
  rows: number;
  early: number;
  watchlist: number;
  top: number;
  bottom: number;
  ratio: number;
  fresh: number;
  middle: number;
}

/** Rekap papan: sebaran nilai, jumlah temuan dini, dan jumlah protokol muda. */
export function overview(board: BoardRow[], watchSlugs: string[]): Overview {
  const watch = new Set(watchSlugs);
  const values = board.map((r) => r.implied_value_usd);
  const top = values[0] ?? 0;
  const bottom = values[values.length - 1] ?? 0;
  const fresh = board.filter((r) => r.age_days !== null && r.age_days < 120).length;
  return {
    rows: board.length,
    early: board.filter((r) => !watch.has(r.slug)).length,
    watchlist: board.length - board.filter((r) => !watch.has(r.slug)).length,
    top,
    bottom,
    ratio: bottom > 0 ? Math.round(top / bottom) : 0,
    fresh,
    middle: values[Math.floor(values.length / 2)] ?? 0,
  };
}

/** Satu baris ringkas untuk stdout — sengaja pendek supaya mudah dibaca di log. */
export function summaryLine(o: Overview, protocols: number, version: string): string {
  return [
    `radar ${version}: ${protocols} protokol, papan ${o.rows} baris`,
    `(${o.early} temuan dini, ${o.watchlist} watchlist)`,
    `sebaran $${o.top} sampai $${o.bottom} (${o.ratio}x)`,
    `median $${o.middle}, ${o.fresh} protokol muda`,
  ].join(', ');
}
