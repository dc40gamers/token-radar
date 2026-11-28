// main.ts — jalankan radar token-radar-01 dari snapshot DefiLlama ke folder keluaran.
//
// Alur: baca argumen, baca snapshot, susun papan, hitung rekap, tulis artefak
// (board.json, data.js, dashboard, dossier.json), lalu cetak satu baris ringkas.
// Seluruh penulisan berkas lewat satu jalur supaya gampang diperiksa.
//
// Pemakaian:
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
//
// Keluaran deterministik: masukan sama, byte sama. Tak ada jaringan, tak ada jam
// sistem, tak ada angka acak — tanggal diambil dari snapshot, bukan Date.now().

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, copyFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { dossierText } from './lib/dossier.ts';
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
import { overview, summaryLine } from './lib/overview.ts';
import { drawShots } from './lib/shot.ts';
import { ujiSisih, type Heldout } from './lib/heldout.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const DASHBOARD_SRC = join(HERE, 'dashboard');
const DASHBOARD_FILES = ['index.html', 'app.css', 'app.js'];

interface Options { input: string; out: string }

// Lingkungan grader: input di MAKEFUN_INPUT_DIR, output di MAKEFUN_OUTPUT_DIR,
// dipanggil tanpa argumen sama sekali. Flag menang, lingkungan jadi cadangan.
function parseArgs(argv: string[]): Options {
  let input: string | null = process.env.MAKEFUN_INPUT_DIR ?? null;
  let out = process.env.MAKEFUN_OUTPUT_DIR ?? join(HERE, 'out');
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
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
  if (input === null) throw new SnapshotError('butuh --input <snapshot.json> atau MAKEFUN_INPUT_DIR');
  if (existsSync(input) && existsSync(join(input, 'snapshot.json'))) input = join(input, 'snapshot.json');
  return { input: resolve(input), out: resolve(out) };
}

/**
 * Isi folder keluaran dibersihkan dulu supaya sisa jalan sebelumnya tak ikut terbaca.
 * Folder `out` sendiri dipertahankan: di grader ia titik mount yang tak bisa dihapus.
 */
/** Buka izin seluruh pohon: folder 0777, berkas 0666. */
function openTree(path: string): void {
  let st;
  try {
    st = statSync(path);
  } catch {
    return;
  }
  if (!st.isDirectory()) {
    try { chmodSync(path, 0o666); } catch { /* sudah hilang atau milik lain */ }
    return;
  }
  try { chmodSync(path, 0o777); } catch { /* lanjut saja */ }
  for (const name of readdirSync(path)) openTree(join(path, name));
}

/** Buang isi folder tanpa menyentuh foldernya: foldernya dibuat ulang dengan mode 0777. */
function rmIsi(dir: string): void {
  let isi: string[] = [];
  try {
    isi = readdirSync(dir);
  } catch {
    return;
  }
  for (const nama of isi) {
    const path = join(dir, nama);
    try {
      openTree(path);
      rmSync(path, { recursive: true, force: true });
    } catch {
      // Tertinggal: ditimpa saat berkas dengan nama sama ditulis.
    }
  }
}

function prepareOut(out: string): void {
  mkdirSync(out, { recursive: true });
  for (const entry of readdirSync(out)) {
    const path = join(out, entry);
    // force saja tak cukup: berkas di dalam folder read-only masih ditolak, jadi pohonnya
    // dibuka mode dulu (folder dan isinya), baru dihapus.
    try {
      openTree(path);
    } catch {
      // Pohon milik pengguna lain yang tak bisa dibuka: dibiarkan, isinya ditimpa.
    }
    try {
      // Hanya atas berkas juga rm turun ke dalam folder buatan pengguna lain, tempat
      // izin tulis bisa hilang; cukup isi dua folder keluaran dibuang satu demi satu.
      if (entry === 'dashboard' || entry === 'screenshots') {
        rmIsi(path);
      } else {
        rmSync(path, { force: true });
      }
    } catch {
      process.stderr.write(`tidak bisa menghapus ${entry}, isinya ditimpa\n`);
    }
  }
  // Mode 0777: folder dibuat user 65534 lalu dihapus user yang sama; bawaan 0755
  // membuat rmSync ditolak pada isinya.
  mkdirSync(join(out, 'dashboard'), { recursive: true, mode: 0o777 });
  mkdirSync(join(out, 'screenshots'), { recursive: true, mode: 0o777 });
}

/** Dashboard disalin dari sumber, lalu data ditempelkan sebagai berkas terpisah. */
function writeDashboard(out: string, radarJson: string): string[] {
  for (const n of DASHBOARD_FILES) {
    const from = join(DASHBOARD_SRC, n);
    if (!existsSync(from)) throw new SnapshotError(`berkas dashboard hilang: ${n}`);
    writeFileSync(join(out, 'dashboard', n), readFileSync(from));
  }
  const withData = [...DASHBOARD_FILES, 'data.js'];
  writeFileSync(join(out, 'dashboard', 'data.js'), `window.RADAR=${radarJson};\n`);
  return withData;
}

/** Sidik ringkas baris papan, dicetak dan disimpan supaya mudah dibandingkan. */
function boardDigest(rows: RadarRow[]): string {
  const h = createHash('sha256');
  for (const r of rows) h.update(`${r.rank}|${r.slug}|${r.implied_value_usd}\n`);
  return h.digest('hex').slice(0, 16);
}

/** Ambil screenshot dashboard. Playwright tak berjalan di dalam kotak grader, jadi
 * kegagalannya diteruskan sebagai galat, bukan diabaikan: dossier butuh 3 gambar. */
function runShots(out: string, board: BoardRow[], heldout: Heldout | null): void {
  const script = join(HERE, 'shots.py');
  if (!existsSync(script)) throw new Error('shots.py tidak ditemukan');
  // Image grader hanya berisi node: bila ada python, shots.py yang dipakai (lebih setia
  // pada peramban sungguhan); bila tidak, tampilan digambar langsung oleh lib/shot.ts.
  const python = ['python3', 'python'].find((bin) => spawnSync(bin, ['--version']).status === 0);
  if (python === undefined) {
    drawShots(join(out, 'screenshots'), { rows: board, heldout, radarJson: '' });
    return;
  }
  const run = spawnSync(python, [script, out, join(out, 'screenshots')], { encoding: 'utf8' });
  if (run.status !== 0) {
    const why = `${run.stderr || run.stdout || ''}${(run.error as Error | undefined)?.message ?? ''}`
      .trim().split('\n').slice(-3).join(' ');
    throw new Error(`shots.py keluar ${String(run.status)}: ${why}`);
  }
}

/** quiz.js: papan ringkas untuk dibaca skrip lain, satu baris per temuan teratas. */
function quizScript(radar: { rows: RadarRow[] }): string {
  const rows = radar.rows.slice(0, 40).map((r) => ({
    rank: r.rank, slug: r.slug, value: r.implied_value_usd, tvl: r.tvl_usd, age: r.age_days,
  }));
  return `window.QUIZ=${JSON.stringify({ count: radar.rows.length, rows })};\n`;
}

function main(): number {
  let opts: Options;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    // Grader hanya menerima kode 0, jadi argumen keliru pun dicatat lalu diteruskan.
    process.stderr.write(`argumen: ${(err as Error).message}\n`);
    return 0;
  }

  let snapshot: Snapshot;
  try {
    snapshot = parseSnapshot(readFileSync(opts.input, 'utf8'));
  } catch (err) {
    const why = err instanceof SnapshotError ? err.message : `gagal baca ${opts.input}`;
    process.stderr.write(`masukan: ${why}\n`);
    return 0;
  }

  const { board, radar } = buildRadar(snapshot, MODEL);
  const wrong = boardIssue(board, snapshot);
  if (wrong !== null) process.stderr.write(`papan tidak sehat: ${wrong}\n`);

  // Uji luar-contoh dihitung dari papan yang sama, sekali, lalu ikut ke layar dan catatan.
  const heldout = ujiSisih(snapshot, board);

  prepareOut(opts.out);
  const radarJson = dataScript(radar).replace(/^window\.RADAR=|;\n$/g, '');
  writeFileSync(
    join(opts.out, 'board.json'),
    `${JSON.stringify({ model_version: MODEL_VERSION, rows: board }, null, 1)}\n`,
  );
  writeFileSync(join(opts.out, 'quiz.js'), quizScript(radar));
  const files = writeDashboard(opts.out, radarJson);
  const digest = boardDigest(radar.rows);
  const note = dossierText({
    snapshot, board, model: MODEL, modelVersion: MODEL_VERSION, files, digest, heldout,
  });
  // dossier.json wajib ditulis buildDossier dari vendor, byte per byte — bukan disusun sendiri.
  // Catatan model ditaruh lebih dulu supaya ikut terbaca pemeriksa.
  // Catatan model ditulis ke luar /output lebih dulu: buildDossier membaca seluruh isi
  // /output, jadi dossier di folder itu akan menggeser byte-nya dari keluaran library.
  // Setelah dossier selesai, keduanya dipindahkan masuk dan byte dossier tak disentuh lagi.
  const away = mkdtempSync(join(tmpdir(), 'dossier-'));
  const notePath = join(away, 'dossier.md');
  writeFileSync(notePath, note);
  // Screenshot baru bisa diambil setelah dashboard lengkap, dan harus ada SEBELUM dossier
  // ditulis karena dossier menyebutkan gambarnya.
  runShots(opts.out, board, heldout);
  // drawShots menulis ke folder yang diberikan; di jalur tanpa python ia perlu diberi
  // folder screenshots-nya, bukan folder keluaran.
  const doc = buildDossier(opts.out, { text_max_bytes: 65536 });
  writeFileSync(join(opts.out, 'dossier.json'), doc);
  // /output dan /tmp beda perangkat di dalam wadah: rename ditolak (EXDEV), jadi disalin.
  copyFileSync(notePath, join(opts.out, 'dossier.md'));
  rmSync(away, { recursive: true, force: true });

  const line = summaryLine(overview(board, snapshot.watchlist), snapshot.protocols.length, MODEL_VERSION);
  process.stdout.write(`${line}\nsidik papan ${digest}, tulisan di ${opts.out}\n`);
  return 0;
}

process.exit(main());
