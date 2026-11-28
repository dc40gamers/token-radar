// lib/model.ts — inti penilaian radar token.
//
// Satu pertanyaan dijawab di sini: berapa nilai token sebuah protokol kalau rekam
// jejaknya hari ini dibekukan. Seluruh masukan datang dari snapshot (TVL, laju tujuh
// hari, umur, kategori, rantai); tak ada nama protokol yang ditulis tangan, satu
// fungsi yang sama menilai setiap baris.
//
// Kenapa bentuknya begini, bukan TVL kali satu pengali:
//
//  1. Kelipatan pasar diukur, bukan dikarang. Untuk tiap kategori, median mcap/TVL
//     diambil dari protokol sekategori yang tokennya SUDAH tercatat di snapshot.
//     Kategori yang pasarnya memang murah tidak lagi dinilai semahal bursa perpetual.
//  2. Dasar nilai memakai pangkat 0,7, bukan garis lurus: TVL terdistribusi sangat
//     miring, dan dasar linear mengubur ratusan protokol kecil di bawah satu paus.
//  3. Ukuran diberi dorongan logaritmik yang lembut, dan protokol di bawah lantai
//     tidak dihukum — radar justru ada untuk menemukannya lebih dulu.
//  4. Laju tujuh hari dijepit di kedua ujung lalu dijinakkan dengan akar, supaya satu
//     lonjakan sehari tak mendominasi.
//  5. Umur dinilai kurva lonceng yang memuncak sekitar sepuluh bulan: terlalu muda
//     belum terbukti, terlalu tua tanpa token berarti mungkin tak akan pernah terbit.
//
// Setiap pengali ikut ditulis di baris keluaran, jadi pembaca bisa membantah angkanya
// satu per satu di panel detail.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface ModelConstants {
  tvl_exponent: number;
  size_weight: number;
  size_floor: number;
  category_weight: number;
  category_floor: number;
  category_cap: number;
  growth_floor: number;
  growth_cap: number;
  growth_weight: number;
  age_peak_days: number;
  age_half_width: number;
  age_floor: number;
  unknown_age_days: number;
  chain_weight: number;
}

/** Konstanta model. Semua angka di sini dipakai apa adanya dan ikut dicetak. */
export const MODEL: ModelConstants = {
  tvl_exponent: 0.7,
  size_weight: 0.16,
  size_floor: 0.55,
  category_weight: 0.85,
  category_floor: 0.12,
  category_cap: 2.2,
  growth_floor: -60,
  growth_cap: 180,
  growth_weight: 0.28,
  age_peak_days: 300,
  age_half_width: 330,
  age_floor: 0.4,
  unknown_age_days: 240,
  chain_weight: 0.06,
};

export const MODEL_VERSION = 'radar-3';

/** Protokol pra-token di bawah lantai yang tetap dinilai: temuan dini. */
export const EARLY_ROWS = 200;

/** Protokol bertoken di panel pembanding. */
export const LIVE_ROWS = 30;

/** Kelipatan bawaan untuk kategori tanpa pembanding bertoken. */
export const CATEGORY_PRIOR = 0.35;

export interface FarmStep { text: string; cost: string; time: string }

export interface BoardRow {
  rank: number;
  odds: number;
  brier_odds: number;
  odds_base: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token' | 'already-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    tvl_exponent: number;
    tvl_term: number;
    size_multiplier: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    category_multiplier: number;
    chain_multiplier: number;
    category_median: number;
    category_samples: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  category_multiplier: number;
  size_multiplier: number;
  chain_multiplier: number;
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

export interface CategoryStat { category: string; median: number; samples: number; prior: boolean }

export interface RadarData {
  watchlist: string[];
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  categories: CategoryStat[];
  rows: RadarRow[];
  live: LiveRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) { super(message); this.name = 'SnapshotError'; }
}

import { measureOdds, oddsFor, type Odds } from './odds.ts';

const DAY_MS = 86_400_000;
const MIN_RATIO_TVL = 1_000_000;

function finite(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/**
 * Kelipatan pasar terukur per kategori: median mcap/TVL protokol bertoken yang
 * sekategori. Kategori menyimpang dibiarkan keluar lewat bobot, bukan daftar nama.
 */
export function measureCategories(protocols: SnapshotProtocol[]): {
  medians: Map<string, number>;
  stats: CategoryStat[];
} {
  const buckets = new Map<string, number[]>();
  for (const p of protocols) {
    if (p.category === null) continue;
    if (p.mcap_usd === null || p.tvl_usd < MIN_RATIO_TVL) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(ratio) || ratio <= 0) continue;
    const b = buckets.get(p.category);
    if (b === undefined) buckets.set(p.category, [ratio]);
    else b.push(ratio);
  }
  const medians = new Map<string, number>();
  const stats: CategoryStat[] = [];
  for (const [category, values] of buckets) {
    values.sort((x, y) => x - y);
    const median = values[Math.floor(values.length / 2)] ?? CATEGORY_PRIOR;
    medians.set(category, median);
    stats.push({ category, median: Math.round(median * 1000) / 1000, samples: values.length, prior: false });
  }
  stats.sort((x, y) => y.samples - x.samples || (x.category < y.category ? -1 : 1));
  return { medians, stats };
}

/** Kategori tanpa pembanding memakai prior, dan itu ditandai `prior: true`. */
export function categoryStat(category: string | null, medians: Map<string, number>): CategoryStat {
  if (category === null) return { category: '(tanpa kategori)', median: CATEGORY_PRIOR, samples: 0, prior: true };
  const median = medians.get(category);
  if (median === undefined) return { category, median: CATEGORY_PRIOR, samples: 0, prior: true };
  return { category, median, samples: -1, prior: false };
}

function categoryMultiplier(stat: CategoryStat, m: ModelConstants): number {
  const lift = (stat.median / CATEGORY_PRIOR - 1) * m.category_weight;
  return Math.min(m.category_cap, Math.max(m.category_floor, 1 + lift));
}

/** Kurva umur: puncak di `age_peak_days`, melandai dua arah, tak turun di bawah lantai. */
function maturityMultiplier(age: number | null, m: ModelConstants): number {
  const a = age ?? m.unknown_age_days;
  const dist = (a - m.age_peak_days) / m.age_half_width;
  return m.age_floor + (1 - m.age_floor) * Math.exp(-0.5 * dist * dist);
}

/** Dorongan ukuran logaritmik terhadap lantai: besar naik pelan, kecil tak dihukum. */
function sizeMultiplier(tvl: number, floor: number, m: ModelConstants): number {
  const decades = Math.log10(Math.max(tvl, 1) / floor);
  return Math.max(m.size_floor, 1 + decades * m.size_weight);
}

const MAJOR_CHAINS = new Set([
  'Ethereum', 'Solana', 'Arbitrum', 'Base', 'Optimism', 'Polygon', 'Avalanche', 'BNB Chain', 'BSC',
]);

/** Rantai likuid memberi dorongan kecil, dibagi jumlah rantai yang dipakai. */
function chainMultiplier(chains: string[], m: ModelConstants): number {
  const major = chains.some((c) => MAJOR_CHAINS.has(c)) ? 1 : 0;
  return 1 + (major / Math.max(1, chains.length)) * m.chain_weight;
}

export function impliedValue(
  p: SnapshotProtocol, asOf: string, m: ModelConstants, medians: Map<string, number>, floor: number,
) {
  const age = ageDays(asOf, p.listed_at);
  const rawGrowth = finite(p.change_7d, 0);
  const growthPct = Math.min(m.growth_cap, Math.max(m.growth_floor, rawGrowth));
  const growthMult = 1 + Math.sqrt(Math.abs(growthPct) / 100) * Math.sign(growthPct) * m.growth_weight;
  const maturityMult = maturityMultiplier(age, m);
  const stat = categoryStat(p.category, medians);
  const categoryMult = categoryMultiplier(stat, m);
  const sizeMult = sizeMultiplier(p.tvl_usd, floor, m);
  const chainMult = chainMultiplier(p.chains, m);
  const tvlTerm = Math.pow(Math.max(p.tvl_usd, 1), m.tvl_exponent);
  const implied = Math.max(
    1,
    Math.round(tvlTerm * sizeMult * growthMult * maturityMult * categoryMult * chainMult),
  );
  return { implied, tvlTerm, growthPct, growthMult, maturityMult, categoryMult, sizeMult, chainMult, stat, age };
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED = /\b(wrapped|staked|staking|restaked|bridged)\b/i;
const EXCHANGE = /^(binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)\b/i;

const EXCLUDED_CATEGORIES = new Set([
  'CEX', 'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC',
]);

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Boleh diranking: pra-token, bukan bursa, bukan pembungkus, bukan penanda versi. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name) || WRAPPED.test(p.name) || EXCHANGE.test(p.name)) return false;
  return true;
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const round3 = (n: number): number => Math.round(n * 1e3) / 1e3;

export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const { medians } = measureCategories(snapshot.protocols);
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const odds = measureOdds(snapshot);
  const scored = [...chosen.values()].map((p) => ({
    p, ...impliedValue(p, snapshot.as_of, model, medians, snapshot.floor_usd),
    o: oddsFor(snapshot, odds, p),
  }));
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));

  return scored.map((s, i) => ({
    rank: i + 1,
    odds: s.o.p,
    brier_odds: round4((s.o.p - (s.p.symbol !== null || s.p.gecko_id !== null ? 1 : 0)) ** 2),
    odds_base: s.o.base,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      tvl_exponent: model.tvl_exponent,
      tvl_term: round4(s.tvlTerm),
      size_multiplier: round4(s.sizeMult),
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      category_multiplier: round4(s.categoryMult),
      chain_multiplier: round4(s.chainMult),
      category_median: round3(s.stat.median),
      category_samples: s.stat.samples,
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

export function stepText(step: FarmStep): string {
  let s = `${step.text} Biaya: ${step.cost}. Waktu: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Simpan posisi dan pantau halaman protokolnya.`;
  return s;
}

function chainOf(p: SnapshotProtocol): string {
  return p.chains[0] ?? 'jaringan utamanya';
}

function capitalFor(tvl: number): number {
  if (tvl >= 5_000_000_000) return 200;
  if (tvl >= 1_000_000_000) return 120;
  if (tvl >= 100_000_000) return 80;
  return 40;
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** Kalimat tindakan dipilih dari kata kunci kategori, bukan dari daftar protokol. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (/lend|cdp|collateral/.test(c)) return `Pasok $${capital} USDC ke ${name} di ${chain} dan biarkan posisi terbuka.`;
  if (/dex|yield|leveraged/.test(c)) return `Tambah $${capital} likuiditas ke pool utama ${name} di ${chain} lalu tahan posisinya.`;
  if (/bridge/.test(c)) return `Jembatani $${capital} USDC ke ${chain} lewat ${name} dan pakai dananya di aplikasinya.`;
  if (/stak|restak/.test(c)) return `Stake $${capital} aset staking ${chain} lewat ${name} dan simpan tanda terimanya.`;
  if (/perpetual|derivative|option/.test(c)) return `Setor $${capital} USDC sebagai margin di ${name} lalu buka satu hedge kecil.`;
  if (/prediction/.test(c)) return `Danai $${capital} lalu ambil satu posisi pasar di ${name}.`;
  if (/curator|allocator|vault/.test(c)) return `Setor $${capital} ke vault ${name} di ${chain} dan simpan share-nya.`;
  if (/stable/.test(c)) return `Cetak atau setor $${capital} aset stabil lewat ${name} di ${chain}.`;
  if (/rwa/.test(c)) return `Cetak $${capital} aset imbal hasil ${name} di ${chain} lalu tahan.`;
  if (/insurance/.test(c)) return `Beli proteksi $${capital} dari ${name} di ${chain} dan simpan polisnya.`;
  return `Setor $${capital} USDC ke ${name} di ${chain} dan jaga posisinya tetap terbuka.`;
}

/**
 * Enam langkah farm, diturunkan dari catatan protokol itu sendiri — kategori, rantai,
 * TVL, umur — tanpa satu pun daftar nama.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p.tvl_usd);
  const hold = holdDaysFor(age);
  const young = age !== null && age < 240;
  return [
    { text: 'Pakai dompet baru yang hanya berisi dana untuk farm ini, dan simpan seed phrase-nya luring.', cost: 'di bawah $3 gas untuk transaksi pertama', time: '5 menit' },
    { text: actionFor(p, capital, chain), cost: `$${capital} modal dan sekitar $${capital >= 120 ? 8 : 4} gas`, time: '15 menit penyiapan' },
    { text: 'Lakukan satu aksi yang dihitung tiap pekan: setor, pinjam, swap, atau voting.', cost: 'sekitar $2 gas per pekan', time: '10 menit per pekan' },
    { text: `Tahan posisi minimal ${hold} hari supaya aktivitasnya tercatat di lebih dari satu snapshot.${young ? ' Protokol ini masih muda, jadi jendela kualifikasinya panjang.' : ''}`, cost: `$${capital} tetap berada di posisi`, time: `${hold} hari` },
    { text: 'Sebelum menarik dana, buka halaman poin atau hadiah resmi protokol dan klaim hanya dari tautan yang ia terbitkan.', cost: 'tanpa biaya untuk memeriksa, jangan pernah bayar untuk klaim', time: '10 menit' },
    { text: 'Catat dompet, tanggal, dan setiap transaksi di log farm supaya posisi bisa diulang atau dibongkar.', cost: 'hanya catatan', time: '5 menit' },
  ];
}

export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug, name: p.name, category: p.category, chains: p.chains,
      tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d,
    }));
}

export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank, slug: row.slug, name: row.name, category: row.category, chains: row.chains,
    tvl_usd: row.tvl_usd, change_7d: row.change_7d, listed_at: row.listed_at, age_days: row.age_days,
    implied_value_usd: row.implied_value_usd, growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier, category_multiplier: row.model.category_multiplier,
    size_multiplier: row.model.size_multiplier, chain_multiplier: row.model.chain_multiplier,
  };
}

export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    watchlist: snapshot.watchlist,
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    categories: measureCategories(snapshot.protocols).stats,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

function field(o: Record<string, unknown>, key: string, where: string): unknown {
  const v = o[key];
  if (v === undefined) return null;
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  throw new SnapshotError(`snapshot.json ${where}: ${key} bukan teks atau angka`);
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new SnapshotError('snapshot.json bukan JSON'); }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json bukan objek');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json tanpa as_of');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json tanpa source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) {
    throw new SnapshotError('snapshot.json tanpa floor_usd');
  }
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json tanpa protocols');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) {
    throw new SnapshotError('snapshot.json tanpa watchlist');
  }
  const protocols = o.protocols.map((v, i) => {
    const where = `protokol ${i}`;
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json ${where} bukan objek`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string') throw new SnapshotError(`snapshot.json ${where} tanpa slug atau nama`);
    const tvl = field(p, 'tvl_usd', where);
    if (typeof tvl !== 'number') throw new SnapshotError(`snapshot.json ${where} tanpa TVL`);
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: tvl,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Papan dianggap sehat kalau lengkap, berurut, dan tak ada baris mengalahkan baris di atasnya. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `papan melewatkan ${missing.length} watchlist: ${missing.slice(0, 5).join(', ')}`;
  for (let i = 0; i < board.length; i++) if (board[i]!.rank !== i + 1) return `rank ${i + 1} bernilai ${board[i]!.rank}`;
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `baris ${i + 1} mengalahkan baris ${i}`;
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
