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
  heldout: { model: number; pembanding: number; nisbah: number; disisihkan: number };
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
  const { snapshot, board, files, digest, heldout } = input;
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
    '## Uji di luar contoh',
    '',
    'Protokol bertoken diacak tetap menurut sidik slug, separuh disisihkan dari latihan.',
    'Model menebak bagian sisih, tebakannya dinilai dengan skor Brier (makin kecil makin baik).',
    'Pembanding menebak pangsa dasar setiap kali tanpa melihat ciri apa pun.',
    '',
    `- Brier model: ${heldout.model}`,
    `- Brier pembanding: ${heldout.pembanding}`,
    `- nisbah model/pembanding: ${heldout.nisbah} (di bawah 1 berarti model lebih baik)`,
    `- sampel disisihkan: ${heldout.disisihkan}`,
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
