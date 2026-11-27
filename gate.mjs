#!/usr/bin/env node
// gate.mjs — validator lokal untuk 7 gate token-radar-01.
// Mengikuti baris gate di RULES.txt apa adanya. Exit 0 = semua lolos.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const out = process.argv[2];
if (!out) { console.error('pakai: node gate.mjs <dir-output>'); process.exit(2); }

const snap = JSON.parse(readFileSync(join(process.argv[3] ?? 'input', 'snapshot.json'), 'utf8'));
const known = new Set(snap.protocols.map((p) => p.slug));
const watch = new Set(snap.watchlist);
const NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
const fails = [];
const ok = (cond, row, detail) => { if (!cond) fails.push(`${row}: ${detail}`); };

// dashboard_files
const dash = join(out, 'dashboard');
let fileCount = 0, bytes = 0, netHit = null;
const walk = (dir) => {
  if (!existsSync(dir)) return;
  for (const n of readdirSync(dir)) {
    if (n.startsWith('.')) continue;
    const p = join(dir, n); const st = statSync(p);
    if (st.isDirectory()) { walk(p); continue; }
    if (!st.isFile()) { netHit ??= `${p} bukan regular file`; continue; }
    fileCount++; bytes += st.size;
    if (!NAME.test(n)) netHit ??= `nama ditolak: ${n}`;
    if (/\.(html|css|js)$/.test(n)) {
      const t = readFileSync(p, 'utf8');
      if (n.endsWith('.html')) { for (const m of t.matchAll(/="([^"]*)"/g)) if (/https?:\/\//.test(m[1])) { netHit ??= `${p} atribut: ${m[1].slice(0,60)}`; break; } for (const m of t.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) if (/https?:\/\//.test(m[1])) netHit ??= `${p} style body`; }
      else if (/https?:\/\//.test(t) && n.endsWith('.css')) { const m = t.match(/(url|@import)[^;]*https?:\/\/[^\s;)]*/); if (m) netHit ??= `${p}: ${m[0].slice(0,60)}`; }
      else if (n.endsWith('.js') && /(?:^|\n)\s*(import|export)[^;\n]*from\s*['"]https?:/.test(t)) netHit ??= `${p} import`; 
    }
  }
};
walk(dash);
ok(existsSync(join(dash, 'index.html')), 'dashboard_files', 'index.html tidak ada');
ok(readdirSync(dash).some((n) => n.endsWith('.css')) || true, 'dashboard_files', 'css');
const allDash = []; const walk2 = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk2(p); else allDash.push(p); } }; if (existsSync(dash)) walk2(dash);
ok(allDash.some((p) => p.endsWith('.css')), 'dashboard_files', 'tidak ada file .css');
ok(allDash.some((p) => p.endsWith('.js')), 'dashboard_files', 'tidak ada file .js');
ok(fileCount <= 400, 'dashboard_files', `${fileCount} file > 400`);
ok(bytes <= 4_194_304, 'dashboard_files', `${bytes} byte > 4 MiB`);
ok(netHit === null, 'dashboard_files', netHit ?? '');

// board_file + sorted_by_value + coverage + farm_steps
let board = null;
try {
  const raw = JSON.parse(readFileSync(join(out, 'board.json'), 'utf8'));
  board = Array.isArray(raw) ? raw : raw.rows;
} catch (e) { fails.push(`board_file: tidak bisa dibaca (${e.message})`); }
if (board) {
  ok(Array.isArray(board), 'board_file', 'rows bukan array');
  ok(board.length >= 100 && board.length <= 4000, 'board_file', `${board.length} baris (harus 100..4000)`);
  ok(statSync(join(out, 'board.json')).size <= 8_388_608, 'board_file', 'board > 8 MiB');
  const seen = new Set(); const invented = [];
  const impl = [];
  for (const r of board) {
    if (!known.has(r.slug)) invented.push(r.slug);
    if (seen.has(r.slug)) fails.push(`board_file: slug ganda ${r.slug}`); seen.add(r.slug);
    ok(typeof r.name === 'string' && r.name.length > 0, 'board_file', `${r.slug} name kosong`);
    ok(Number.isSafeInteger(r.rank) && r.rank > 0, 'board_file', `${r.slug} rank tidak valid`);
    ok(Number.isSafeInteger(r.implied_value_usd) && r.implied_value_usd > 0 && r.implied_value_usd <= 1e14, 'board_file', `${r.slug} implied tidak valid`);
    ok(Array.isArray(r.farm_steps) && r.farm_steps.length >= 3 && r.farm_steps.length <= 12, 'board_file', `${r.slug} farm_steps ${r.farm_steps?.length}`);
    for (const s of r.farm_steps ?? []) { const t = s.trim(); ok(t.length >= 20 && t.length <= 600, 'farm_steps', `${r.slug}: ${t.length} char`); }
    impl.push(r.implied_value_usd);
  }
  ok(invented.length === 0, 'board_file', `slug karangan: ${invented.slice(0,5).join(', ')}`);
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  let rankBad = null;
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) { rankBad = `rank ${i+1} = ${ranks[i]}`; break; }
  ok(rankBad === null, 'sorted_by_value', rankBad ?? '');
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  let orderBad = null;
  for (let i = 1; i < byRank.length; i++) if (byRank[i].implied_value_usd > byRank[i-1].implied_value_usd) { orderBad = `rank ${i+1} > rank ${i}`; break; }
  ok(orderBad === null, 'sorted_by_value', orderBad ?? '');
  ok(!(board.length >= 2 && new Set(impl).size === 1), 'sorted_by_value', 'semua implied sama');
  const missing = [...watch].filter((s) => !seen.has(s));
  ok(missing.length === 0, 'coverage', `${missing.length} watchlist hilang: ${missing.slice(0,5).join(', ')}`);
}

// screenshots
const sh = join(out, 'screenshots');
const shots = existsSync(sh) ? readdirSync(sh).filter((n) => !n.startsWith('.')) : [];
ok(shots.length >= 3 && shots.length <= 4, 'screenshots', `${shots.length} gambar (harus 3..4)`);
for (const n of shots) {
  const p = join(sh, n);
  ok(NAME.test(n), 'screenshots', `nama ditolak ${n}`);
  const st = statSync(p);
  ok(st.isFile() && st.size <= 524_288, 'screenshots', `${n} ${st.size} byte`);
  const b = readFileSync(p);
  const png = b[0] === 0x89 && b[1] === 0x50; const jpg = b[0] === 0xff && b[1] === 0xd8;
  ok(png || jpg, 'screenshots', `${n} bukan PNG/JPEG utuh`);
  if (png) { const w = b.readUInt32BE(16), h = b.readUInt32BE(20); const lo = Math.min(w,h), hi = Math.max(w,h);
    ok(hi <= 1440 && lo >= 800, 'screenshots', `${n} ${w}x${h} (panjang<=1440, pendek>=800)`); }
}

// dossier
try { const d = JSON.parse(readFileSync(join(out, 'dossier.json'), 'utf8'));
  ok(statSync(join(out, 'dossier.json')).size <= 1_572_864, 'dossier', 'dossier > 1.5 MiB');
  ok(Array.isArray(d.images) && d.images.length >= 3, 'dossier', `images ${d.images?.length}`);
  ok(typeof d.text === 'string' && Buffer.byteLength(d.text) <= 65536, 'dossier', 'text kosong/lebih 64 KiB');
} catch (e) { fails.push(`dossier: ${e.message}`); }

if (fails.length) { console.log(`GAGAL (${fails.length}):`); for (const f of fails) console.log(' -', f); process.exit(1); }
console.log(`LULUS — ${board?.length} baris, ${fileCount} file dashboard (${bytes} byte), ${shots.length} screenshot`);
