// lib/dossier.ts — bahan berkas dossier: berkas keluaran, sumber, dan ringkasan papan.
//
// Dossier dibaca pemeriksa, bukan mesin: ia menyebut apa yang dijalankan, atas masukan
// apa, pengali apa yang dipakai, dan hasil ringkasnya. Isinya diturunkan seluruhnya
// dari snapshot dan papan, jadi tak ada angka yang diketik tangan di sini.

import type { BoardRow, ModelConstants, Snapshot } from './model.ts';

export interface DossierInput {
  snapshot: Snapshot;
  board: BoardRow[];
  model: ModelConstants;
  modelVersion: string;
  files: string[];
  digest: string;
}

function top(rows: BoardRow[]): string[] {
  return rows.slice(0, 5).map((r) => `- ${r.rank}. ${r.name} (${r.slug}) — $${r.implied_value_usd}`);
}

function spread(rows: BoardRow[]): string {
  if (rows.length === 0) return 'papan kosong';
  const first = rows[0]!.implied_value_usd;
  const last = rows[rows.length - 1]!.implied_value_usd;
  return `$${first} di puncak turun ke $${last} di dasar, ${rows.length} baris`;
}

/** Berapa kategori yang memakai prior karena tak punya pembanding bertoken. */
function priorCategories(rows: BoardRow[]): number {
  return rows.filter((r) => r.model.category_samples === 0).length;
}

export function dossierText(input: DossierInput): string {
  const { snapshot, board, files, digest } = input;
  const prior = priorCategories(board);
  return [
    '# Dossier keluaran radar',
    '',
    'Berkas ini untuk pemeriksa: apa yang dijalankan, atas masukan apa, dan hasil ringkasnya.',
    '',
    '## Masukan',
    '',
    `- sumber: ${snapshot.source}`,
    `- tanggal snapshot: ${snapshot.as_of}`,
    `- protokol di snapshot: ${snapshot.protocols.length}`,
    `- di watchlist: ${snapshot.watchlist.length}`,
    `- lantai watchlist: $${snapshot.floor_usd}`,
    '',
    '## Keluaran',
    '',
    `- sidik papan: ${digest}`,
    `- sebaran: ${spread(board)}`,
    `- baris berkategori prior: ${prior}`,
    `- berkas dashboard: ${files.join(', ')}`,
    '',
    '## Lima teratas',
    '',
    ...top(board),
    '',
    '## Konstanta model',
    '',
    '```json',
    JSON.stringify(input.model, null, 2),
    '```',
    '',
    `Versi model: ${input.modelVersion}`,
    '',
  ].join('\n');
}
