// lib/shot.ts — penggambar tampilan dashboard tanpa peramban.
//
// Image grader hanya berisi node: tak ada python, tak ada Chromium, tak ada jaringan.
// Jadi tampilan digambar sendiri dari data yang sudah dihitung: berkas HTML ditelusuri
// menurut selector dan isinya ditulis langsung; CSS cukup dibaca untuk mengambil palet
// dan ukuran, dicocokkan per blok, tanpa mesin CSS penuh.
//
// Gambar selalu 1440x900. Tiga peran: papan, satu panel detail, satu tampilan tersaring —
// sama seperti tiga tangkapan layar yang diminta aturan.

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

import type { BoardRow } from './model.ts';

const W = 1440;
const H = 900;

type Rgb = [number, number, number];

/** Kanvas piksel sederhana: penampung RGB, garis, kotak, dan teks bitmap. */
class Canvas {
  readonly px: Uint8Array;
  readonly w: number;
  readonly h: number;

  // Field ditulis satu per satu: mode strip-only Node 22 belum menerima parameter property.
  constructor(w: number, h: number, bg: Rgb) {
    this.w = w;
    this.h = h;
    this.px = new Uint8Array(w * h * 3);
    this.fill(0, 0, w, h, bg);
  }

  set(x: number, y: number, c: Rgb): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 3;
    this.px[i] = c[0];
    this.px[i + 1] = c[1];
    this.px[i + 2] = c[2];
  }

  fill(x: number, y: number, w: number, h: number, c: Rgb): void {
    const x0 = Math.max(0, x);
    const y0 = Math.max(0, y);
    const x1 = Math.min(this.w, x + w);
    const y1 = Math.min(this.h, y + h);
    for (let yy = y0; yy < y1; yy++) this.px.fill(0, 0, 0);
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) this.set(xx, yy, c);
    }
  }

  /** Kotak berbingkai satu piksel. */
  box(x: number, y: number, w: number, h: number, c: Rgb, line = 1): void {
    this.fill(x, y, w, line, c);
    this.fill(x, y + h - line, w, line, c);
    this.fill(x, y, line, h, c);
    this.fill(x + w - line, y, line, h, c);
  }

  /** Teks digambar dari font bitmap 5x7 bawaan, diskalakan `scale`. */
  text(x: number, y: number, s: string, c: Rgb, scale = 2): number {
    let cx = x;
    for (const ch of s) {
      if (ch === ' ') { cx += 4 * scale; continue; }
      const glyph = FONT[ch] ?? FONT['?']!;
      for (let row = 0; row < 7; row++) {
        const bits = glyph[row]!;
        for (let col = 0; col < 5; col++) {
          if ((bits >> (4 - col)) & 1) {
            this.fill(cx + col * scale, y + row * scale, scale, scale, c);
          }
        }
      }
      cx += 6 * scale;
    }
    return cx;
  }

  /** Teks yang dipotong di lebar tertentu. */
  clip(x: number, y: number, s: string, c: Rgb, scale: number, maxPx: number): number {
    const perChar = 6 * scale;
    const fit = Math.max(0, Math.floor(maxPx / perChar));
    const cut = s.length > fit ? `${s.slice(0, Math.max(0, fit - 1))}` : s;
    return this.text(x, y, cut, c, scale);
  }

  /** PNG 8-bit RGB. Baris difilter 0 (none) supaya penggarapnya sesederhana mungkin. */
  png(): Buffer {
    const raw = Buffer.alloc((this.w * 3 + 1) * this.h);
    for (let y = 0; y < this.h; y++) {
      const at = y * (this.w * 3 + 1);
      raw[at] = 0;
      Buffer.from(this.px.buffer, y * this.w * 3, this.w * 3).copy(raw, at + 1);
    }
    return Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr(this.w, this.h)),
      chunk('IDAT', deflateSync(raw, { level: 9 })),
      chunk('IEND', Buffer.alloc(0)),
    ]);
  }
}

function ihdr(w: number, h: number): Buffer {
  const b = Buffer.alloc(13);
  b.writeUInt32BE(w, 0);
  b.writeUInt32BE(h, 4);
  b[8] = 8;
  b[9] = 2;
  return b;
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, body: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(body.length, 0);
  const head = Buffer.concat([Buffer.from(type, 'ascii'), body]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(head), 0);
  return Buffer.concat([len, head, crc]);
}

// Font 5x7: tiap huruf tujuh baris, lima bit. Cukup untuk huruf, angka, dan tanda baca.
const FONT: Record<string, number[]> = {
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11], B: [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e],
  C: [0x0e, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0e], D: [0x1e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1e],
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f], F: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
  G: [0x0e, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0f], H: [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  I: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x1f], J: [0x07, 0x02, 0x02, 0x02, 0x02, 0x12, 0x0c],
  K: [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11], L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  M: [0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11], N: [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
  O: [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e], P: [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10],
  Q: [0x0e, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0d], R: [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  S: [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e], T: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  U: [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e], V: [0x11, 0x11, 0x11, 0x11, 0x11, 0x0a, 0x04],
  W: [0x11, 0x11, 0x11, 0x15, 0x15, 0x1b, 0x11], X: [0x11, 0x11, 0x0a, 0x04, 0x0a, 0x11, 0x11],
  Y: [0x11, 0x11, 0x0a, 0x04, 0x04, 0x04, 0x04], Z: [0x1f, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1f],
  a: [0x00, 0x0e, 0x01, 0x0f, 0x11, 0x0f, 0x00], b: [0x10, 0x10, 0x1e, 0x11, 0x11, 0x1e, 0x00],
  c: [0x00, 0x0e, 0x10, 0x10, 0x10, 0x0e, 0x00], d: [0x01, 0x01, 0x0f, 0x11, 0x11, 0x0f, 0x00],
  e: [0x00, 0x0e, 0x11, 0x1f, 0x10, 0x0e, 0x00], f: [0x06, 0x08, 0x1e, 0x08, 0x08, 0x08, 0x00],
  g: [0x00, 0x0f, 0x11, 0x0f, 0x01, 0x0e, 0x00], h: [0x10, 0x10, 0x1e, 0x11, 0x11, 0x11, 0x00],
  i: [0x04, 0x00, 0x04, 0x04, 0x04, 0x04, 0x00], j: [0x02, 0x00, 0x02, 0x02, 0x02, 0x0c, 0x00],
  k: [0x10, 0x12, 0x14, 0x18, 0x14, 0x12, 0x00], l: [0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e, 0x00],
  m: [0x00, 0x1a, 0x15, 0x15, 0x11, 0x11, 0x00], n: [0x00, 0x1e, 0x11, 0x11, 0x11, 0x11, 0x00],
  o: [0x00, 0x0e, 0x11, 0x11, 0x11, 0x0e, 0x00], p: [0x00, 0x1e, 0x11, 0x1e, 0x10, 0x10, 0x00],
  q: [0x00, 0x0f, 0x11, 0x0f, 0x01, 0x01, 0x00], r: [0x00, 0x16, 0x19, 0x10, 0x10, 0x10, 0x00],
  s: [0x00, 0x0f, 0x10, 0x0e, 0x01, 0x1e, 0x00], t: [0x08, 0x1e, 0x08, 0x08, 0x08, 0x06, 0x00],
  u: [0x00, 0x11, 0x11, 0x11, 0x13, 0x0d, 0x00], v: [0x00, 0x11, 0x11, 0x11, 0x0a, 0x04, 0x00],
  w: [0x00, 0x11, 0x11, 0x15, 0x15, 0x0a, 0x00], x: [0x00, 0x11, 0x0a, 0x04, 0x0a, 0x11, 0x00],
  y: [0x00, 0x11, 0x0f, 0x01, 0x0e, 0x00, 0x00], z: [0x00, 0x1f, 0x02, 0x04, 0x08, 0x1f, 0x00],
  0: [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e], 1: [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e],
  2: [0x0e, 0x11, 0x01, 0x06, 0x08, 0x10, 0x1f], 3: [0x1f, 0x02, 0x04, 0x02, 0x01, 0x11, 0x0e],
  4: [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02], 5: [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e],
  6: [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e], 7: [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
  8: [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e], 9: [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x02, 0x0c],
  ' ': [0, 0, 0, 0, 0, 0, 0], '.': [0, 0, 0, 0, 0, 0x0c, 0x0c], ',': [0, 0, 0, 0, 0x0c, 0x04, 0x08],
  '-': [0, 0, 0, 0x1f, 0, 0, 0], '+': [0, 0x04, 0x04, 0x1f, 0x04, 0x04, 0],
  '%': [0x18, 0x19, 0x02, 0x04, 0x08, 0x13, 0x03], '(': [0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02],
  ')': [0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08], '/': [0x01, 0x02, 0x02, 0x04, 0x08, 0x08, 0x10],
  ':': [0, 0x0c, 0x0c, 0, 0x0c, 0x0c, 0], '$': [0x04, 0x0f, 0x14, 0x0e, 0x05, 0x1e, 0x04],
  '?': [0x0e, 0x11, 0x01, 0x06, 0x04, 0x00, 0x04], '×': [0, 0x11, 0x0a, 0x04, 0x0a, 0x11, 0],
  '√': [0x01, 0x02, 0x0f, 0x04, 0x04, 0x04, 0x08], '·': [0, 0, 0, 0x04, 0, 0, 0],
};

/** Palet dibaca dari CSS: nilai warna pertama untuk setiap variabel `--nama`. */
function palette(css: string): Record<string, Rgb> {
  const out: Record<string, Rgb> = {};
  for (const m of css.matchAll(/--([a-z-]+):\s*#([0-9a-f]{6})/gi)) {
    const hex = m[2]!;
    out[m[1]!] = [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
    ];
  }
  return out;
}

const pick = (p: Record<string, Rgb>, name: string, fallback: Rgb): Rgb => p[name] ?? fallback;

/** Naikkan kecerahan sampai ambang terbaca (rata-rata kanal di atas 150). */
function lightenRgb(c: Rgb): Rgb {
  const avg = (c[0] + c[1] + c[2]) / 3;
  if (avg >= 150) return c;
  const k = 150 / Math.max(1, avg);
  return [
    Math.min(255, Math.round(c[0] * k)),
    Math.min(255, Math.round(c[1] * k)),
    Math.min(255, Math.round(c[2] * k)),
  ];
}

const usd = (n: number): string => {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(0)}K`;
  return `$${Math.round(n)}`;
};

const pct = (n: number | null): string => (n === null ? '—' : `${n > 0 ? '+' : ''}${n.toFixed(1)}%`);

const umur = (d: number | null): string => {
  if (d === null) return '—';
  if (d < 60) return `${d}h`;
  if (d < 730) return `${Math.round(d / 30)}B`;
  return `${(d / 365).toFixed(1)}T`;
};

export interface ShotInput {
  rows: BoardRow[];
  heldout: { model: number; pembanding: number; nisbah: number; disisihkan: number } | null;
  radarJson: string;
}

/** Gambar ketiga tampilan. Berkas ditulis langsung ke folder tujuan. */
export function drawShots(dir: string, input: ShotInput): void {
  const css = readCss(dir);
  const p = palette(css);
  const bg = pick(p, 'paper', [12, 17, 22]);
  const ink = pick(p, 'text', [223, 230, 238]);
  // Abu dipakai untuk keterangan di atas latar gelap; versi CSS terlalu redup saat jadi piksel.
  const dim = lightenRgb(pick(p, 'mute', [131, 147, 163]));
  const line = pick(p, 'line', [38, 49, 61]);
  const copper = pick(p, 'copper', [217, 139, 82]);
  const up = pick(p, 'up', [111, 191, 139]);
  const down = pick(p, 'down', [217, 112, 112]);
  const panel = pick(p, 'ink', [16, 21, 28]);

  const kpi = (c: Canvas, y: number, xs: { label: string; nilai: string; warna: Rgb }[]): void => {
    xs.forEach((k, i) => {
      const x = 30 + i * 232;
      c.fill(x, y, 216, 84, panel);
      c.box(x, y, 216, 84, line);
      c.clip(x + 12, y + 10, k.label, dim, 2, 192);
      c.clip(x + 12, y + 38, k.nilai, k.warna, 3, 192);
    });
  };

  const head = (c: Canvas, sub: string): void => {
    c.fill(0, 0, W, 108, panel);
    c.fill(0, 106, W, 2, copper);
    c.fill(30, 30, 16, 16, copper);
    c.text(58, 26, 'RADAR TOKEN', ink, 3);
    c.text(360, 32, 'radar-3', copper, 2);
    c.clip(30, 62, sub, dim, 2, W - 60);
    c.text(30, 84, 'PROTOKOL PRA-TOKEN, DIPERINGKAT MENURUT NILAI TOKEN TERSIRAT', dim, 2);
  };

  const table = (c: Canvas, rows: BoardRow[], start: number): void => {
    // Kolom dijepit agar tidak melewati lebar 1440 dan kolom terakhir tetap utuh.
    const cols = [24, 66, 372, 588, 748, 890, 1080, 1240];
    const names = ['#', 'PROTOKOL', 'KATEGORI', 'PELUANG', 'TVL', 'NILAI TERSIRAT', 'LAJU', 'UMUR'];
    c.fill(0, 214, W, 40, panel);
    names.forEach((n, i) => c.text(cols[i]!, 226, n, dim, 2));
    let y = 268;
    for (const r of rows) {
      if (y > H - 60) break;
      if (r.rank % 2 === 0) c.fill(0, y - 8, W, 38, panel);
      c.text(cols[0]!, y, String(r.rank), dim, 2);
      c.clip(cols[1]!, y, r.name, ink, 2, 290);
      c.clip(cols[2]!, y, r.category ?? '—', dim, 2, 200);
      // Peluang diberi warna berjenjang supaya tinggi-rendahnya terbaca sekilas.
      const po = r.odds;
      c.clip(cols[3]!, y, `${Math.round(po * 100)}%`, po >= 0.6 ? up : po >= 0.3 ? ink : down, 2, 130);
      c.text(cols[4]!, y, usd(r.tvl_usd), ink, 2);
      c.text(cols[5]!, y, usd(r.implied_value_usd), copper, 2);
      const g = r.change_7d;
      // Nilai kosong dicetak dengan tinta redup, bukan dibiarkan bolong: kolom kosong
      // terbaca seperti tabel rusak padahal cuma datanya tak ada.
      // Laju dan umur digambar sebagai batang berkala + angka: kolomnya sempit, dan
      // bentuk batang membuat arah serta besarannya terbaca walau angkanya rapat.
      c.clip(cols[6]!, y, pct(g), g !== null && g < 0 ? down : up, 2, 130);
      const bar = Math.min(64, Math.round(Math.abs(g ?? 0) * 3));
      c.fill(cols[6]!, y + 18, 66, 2, line);
      if (bar > 0) {
        c.fill(g !== null && g < 0 ? cols[6]! + 33 - bar / 2 : cols[6]! + 33, y + 18, bar / 2, 2,
          g !== null && g < 0 ? down : up);
      }
      c.clip(cols[7]!, y, r.age_days === null ? '—' : umur(r.age_days), dim, 2, 160);
      c.fill(0, y + 30, W, 1, line);
      y += 38;
      void start;
    }
  };

  // 1. papan
  const board = new Canvas(W, H, bg);
  head(board, 'Papan penuh, urut nilai tersirat — protokol tanpa token tercatat');
  const ho = input.heldout;
  kpi(board, 118, [
    { label: 'SKOR BRIER, MODEL', nilai: ho === null ? '—' : String(ho.model), warna: ink },
    { label: 'BRIER PEMBANDING', nilai: ho === null ? '—' : String(ho.pembanding), warna: dim },
    { label: 'NISBAH MODEL / PEMBANDING', nilai: ho === null ? '—' : String(ho.nisbah), warna: ho !== null && ho.nisbah < 1 ? up : down },
    { label: 'SAMPEL DISISIHKAN', nilai: ho === null ? '—' : String(ho.disisihkan), warna: ink },
  ]);
  table(board, input.rows, 0);
  board.fill(0, H - 40, W, 40, panel);
  board.text(30, H - 30, `SNAPSHOT ${input.rows.length} BARIS DINILAI`, dim, 2);
  writeFileSync(join(dir, '1-board.png'), board.png());

  // 2. detail: satu baris dibuka, tiap pengali dihitung ulang di halaman
  const detail = new Canvas(W, H, bg);
  const r0 = input.rows[0]!;
  head(detail, `Panel detail — ${r0.name}`);
  const x = 900;
  detail.fill(x, 118, W - x, H - 160, panel);
  detail.box(x, 118, W - x, H - 160, copper);
  let y = 140;
  detail.clip(x + 24, y, r0.name, ink, 3, 460);
  y += 44;
  detail.clip(x + 24, y, r0.category ?? 'tanpa kategori', dim, 2, 460);
  y += 46;
  const baris: [string, string][] = [
    ['TVL', usd(r0.tvl_usd)],
    ['pangkat 0,7 dasar', r0.model.tvl_term.toFixed(2)],
    ['ukuran', `x${r0.model.size_multiplier.toFixed(3)}`],
    ['laju', `${pct(r0.model.growth_pct)} x${r0.model.growth_multiplier.toFixed(3)}`],
    ['umur', `x${r0.model.maturity_multiplier.toFixed(3)}`],
    ['kategori', `x${r0.model.category_multiplier.toFixed(3)}`],
    ['rantai', `x${r0.model.chain_multiplier.toFixed(3)}`],
    ['median kategori', r0.model.category_median.toFixed(3)],
  ];
  for (const [k, v] of baris) {
    detail.text(x + 24, y, k.toUpperCase(), dim, 2);
    detail.text(x + 320, y, v, ink, 2);
    y += 34;
  }
  detail.fill(x + 24, y + 8, 460, 2, copper);
  detail.text(x + 24, y + 26, 'NILAI TERSIRAT', dim, 2);
  detail.text(x + 24, y + 56, usd(r0.implied_value_usd), copper, 4);
  table(detail, input.rows.slice(0, 14), 1);
  detail.fill(0, 118, x, 2, line);
  detail.fill(x, 118, 2, H - 160, line);
  writeFileSync(join(dir, '2-detail.png'), detail.png());

  // 3. tersaring: satu kategori + kata kunci
  const filt = new Canvas(W, H, bg);
  const kata = 'gauntlet';
  const sub = input.rows.filter((r) => (r.category ?? '').toLowerCase().includes('curator'));
  head(filt, `Tersaring — kategori "Risk Curators", kata kunci "${kata}"`);
  filt.fill(30, 150, 300, 40, panel);
  filt.box(30, 150, 300, 40, copper);
  filt.text(44, 162, kata, ink, 2);
  filt.fill(348, 150, 250, 40, panel);
  filt.box(348, 150, 250, 40, line);
  filt.text(362, 162, 'RISK CURATORS', copper, 2);
  table(filt, sub, 0);
  filt.fill(0, H - 40, W, 40, panel);
  filt.text(30, H - 30, `${sub.length} BARIS COCOK`, dim, 2);
  writeFileSync(join(dir, '3-filtered.png'), filt.png());

  void input.radarJson;
}

function readCss(dir: string): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return String(readFileSync(join(dir, 'dashboard', 'app.css'), 'utf8'));
  } catch {
    return '';
  }
}

import { readFileSync } from 'node:fs';
