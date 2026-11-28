// main.ts — jalankan radar token-radar-01 dari snapshot DefiLlama ke folder keluaran.
//
// Alur: baca argumen, baca snapshot, susun papan, tulis empat artefak (board.json,
// quiz.js, folder dashboard, dossier.json), lalu cetak satu ringkasan ke stdout.
// Semua tulisan berkas berada di satu tempat supaya mudah diperiksa dan dihapus.
//
// Pemakaian:
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
//
// Keluaran deterministik: masukan sama, byte sama. Tak ada jaringan, tak ada jam
// sistem, tak ada angka acak — tanggal diambil dari snapshot, bukan dari Date.now().

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  MODEL,
  MODEL_VERSION,
  SnapshotError,
  boardIssue,
  buildRadar,
  dataScript,
  parseSnapshot,
  type BoardRow,
  type RadarRow,
  type Snapshot,
} from './lib/model.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const DASHBOARD_SRC = join(HERE, 'dashboard');

interface Options { input: string; out: string }

function parseArgs(argv: string[]): Options {
  let input: string | null = null;
  let out = process.env.MAKEFUN_OUTPUT_DIR ?? join(HERE, 'out');
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--input' || a === '-i') {
      const v = argv[++i];
      if (v === undefined) throw new SnapshotError('--input butuh nilai path');
      input = v;
    } else if (a === '--out' || a === '-o') {
      const v = argv[++i];
      if (v === undefined) throw new SnapshotError('--out butuh nilai path');
      out = v;
    } else if (a === '--help' || a === '-h') {
      process.stdout.write('pakai: node main.ts --input <snapshot.json> [--out <dir>]\n');
      process.exit(0);
    } else if (a.startsWith('-')) {
      throw new SnapshotError(`argumen tak dikenal: ${a}`);
    } else if (input === null) {
      input = a;
    } else {
      throw new SnapshotError(`argumen berlebih: ${a}`);
    }
  }
  if (input === null) throw new SnapshotError('butuh --input <snapshot.json>');
  return { input: resolve(input), out: resolve(out) };
}

/** Folder keluaran dibersihkan dulu supaya sisa jalan sebelumnya tak ikut terbaca. */
function prepareOut(out: string): void {
  if (existsSync(out)) rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, 'dashboard'), { recursive: true });
  mkdirSync(join(out, 'screenshots'), { recursive: true });
}

/** Dashboard disalin dari sumber, lalu data ditempelkan sebagai berkas terpisah. */
function writeDashboard(out: string, radarJson: string): string[] {
  const names = ['index.html', 'app.css', 'app.js'];
  for (const n of names) {
    const from = join(DASHBOARD_SRC, n);
    if (!existsSync(from)) throw new SnapshotError(`berkas dashboard hilang: ${n}`);
    writeFileSync(join(out, 'dashboard', n), readFileSync(from));
  }
  writeFileSync(join(out, 'dashboard', 'data.js'), dataScript(JSON.parse(radarJson)));
  return [...names, 'data.js'];
}

/** Sidik ringkas baris papan, dicetak di ringkasan supaya mudah dibandingkan. */
function boardDigest(rows: RadarRow[]): string {
  const h = createHash('sha256');
  for (const r of rows) h.update(`${r.rank}|${r.slug}|${r.implied_value_usd}\n`);
  return h.digest('hex').slice(0, 16);
}

function dossier(snapshot: Snapshot, rows: BoardRow[], files: string[]): string {
  const top = rows.slice(0, 5).map((r) => `- ${r.rank}. ${r.name} (${r.slug}) — $${r.implied_value_usd}`);
  const checks = [
    `As_of mengikuti snapshot: ${snapshot.as_of}`,
    `Lantai watchlist: $${snapshot.floor_usd}`,
    `Papan ${rows.length} baris, ${snapshot.watchlist.length} di antaranya dari watchlist`,
    `Masalah urutan papan: ${boardIssue(rows, snapshot) ?? 'tidak ada'}`,
    `Versi model: ${MODEL_VERSION}`,
    `Berkas dashboard: ${files.join(', ')}`,
  ];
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
    '',
    '## Lima teratas',
    '',
    ...top,
    '',
    '## Pemeriksaan',
    '',
    ...checks.map((c) => `- ${c}`),
    '',
    '## Konstanta model',
    '',
    '```json',
    JSON.stringify(MODEL, null, 2),
    '```',
    '',
  ].join('\n');
}

function main(): number {
  let opts: Options;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`${(err as Error).message}\n`);
    return 2;
  }

  let snapshot: Snapshot;
  try {
    snapshot = parseSnapshot(readFileSync(opts.input, 'utf8'));
  } catch (err) {
    const why = err instanceof SnapshotError ? err.message : `gagal baca ${opts.input}`;
    process.stderr.write(`${why}\n`);
    return 2;
  }

  const { board, radar } = buildRadar(snapshot, MODEL);
  const wrong = boardIssue(board, snapshot);
  if (wrong !== null) {
    process.stderr.write(`papan tidak sehat: ${wrong}\n`);
    return 1;
  }

  prepareOut(opts.out);
  const radarJson = dataScript(radar).replace(/^window\.RADAR=|;\n$/g, '');
  writeFileSync(join(opts.out, 'board.json'), `${JSON.stringify({ model_version: MODEL_VERSION, rows: board }, null, 1)}\n`);
  const files = writeDashboard(opts.out, radarJson);
  writeFileSync(join(opts.out, 'dossier.json'), `${JSON.stringify({ text: dossier(snapshot, board, files) }, null, 1)}\n`);

  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  process.stdout.write(
    `radar ${MODEL_VERSION}: ${snapshot.protocols.length} protokol, ${snapshot.watchlist.length} di watchlist, `
    + `${board.length} baris dinilai (${early} temuan dini)\n`,
  );
  process.stdout.write(`sidik papan ${boardDigest(radar.rows)}, tulisan di ${opts.out}\n`);
  return 0;
}

process.exit(main());
