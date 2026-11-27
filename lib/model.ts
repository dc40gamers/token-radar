// lib/model.ts — model nilai token-radar "radar-2".
//
// Model ini menilai satu hal: berapa nilai token sebuah protokol JIKA rekam jejaknya
// tetap seperti sekarang. Semua masukan berasal dari snapshot itu sendiri — TVL, laju
// tujuh hari, dan berapa lama protokol berjalan tanpa token. Tidak ada nama protokol
// yang di-hardcode; satu fungsi yang sama menilai setiap baris.
//
// Kenapa bukan sekadar TVL x pengali:
//
//  1. Dasar nilai memakai PANGKAT, bukan linear. TVL DeFi terdistribusi sangat miring
//     (median ~$28 juta, puncak $13,8 miliar, selisih ~485x). Dasar linear membuat
//     satu paus mengubur 300 protokol lain; pangkat menahan itu.
//  2. Stok TVL bukan satu-satunya sinyal. Yang membuat token layak dinanti adalah
//     TVL yang sedang naik DAN protokol yang sudah lama berjalan tanpa token —
//     keduanya adalah bukti permintaan yang belum punya cara diperdagangkan.
//  3. Umur diberi nilai puncak di sekitar 8-30 bulan, lalu melandai. Terlalu muda
//     berarti belum terbukti; terlalu tua tanpa token bisa berarti memang tak akan
//     pernah terbit. Kurva lonceng terbalik lebih jujur daripada garis naik lurus.
//  4. Kategori diberi bobot kecil karena jarak waktu-terbitnya berbeda secara
//     struktural (perpetual dan DEX lebih cepat terbit daripada RWA), tetapi bobot
//     ini tidak boleh mendominasi angka TVL.
//
// Setiap pengali dicatat di baris keluaran supaya pembaca bisa membantah angkanya.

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
  tvl_scale: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  age_peak_days: number;
  age_half_width: number;
  age_floor: number;
  category_weight: number;
  unknown_age_days: number;
}

export const MODEL: ModelConstants = {
  tvl_exponent: 0.62,
  tvl_scale: 1,
  growth_weight: 0.9,
  growth_floor: -55,
  growth_cap: 140,
  age_peak_days: 540,
  age_half_width: 420,
  age_floor: 0.45,
  category_weight: 0.18,
  unknown_age_days: 365,
};

export const MODEL_VERSION = 'radar-2';

/** Berapa baris protokol pra-token di bawah lantai yang ikut radar (temuan dini). */
export const EARLY_ROWS = 220;

/** Berapa protokol bertoken yang ditampilkan di panel pembanding. */
export const LIVE_ROWS = 30;

export interface FarmStep { text: string; cost: string; time: string }

export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    tvl_exponent: number;
    tvl_term: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    category_multiplier: number;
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

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) { super(message); this.name = 'SnapshotError'; }
}

const DAY_MS = 86_400_000;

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

/** Bobot kategori: seberapa cepat kategori ini biasanya menuju token. */
function categoryMultiplier(category: string | null, weight: number): number {
  const c = (category ?? '').toLowerCase();
  let lift = 0;
  const has = (...keys: string[]) => keys.some((k) => c.includes(k));
  if (has('perpetual', 'perp', 'derivative', 'options')) lift = 1.0;
  else if (has('dex', 'yield', 'leveraged')) lift = 0.85;
  else if (has('lend', 'cdp', 'collateral')) lift = 0.7;
  else if (has('basis', 'curator', 'allocator', 'vault')) lift = 0.6;
  else if (has('restak', 'staking', 'liquid')) lift = 0.45;
  else if (has('prediction', 'insurance')) lift = 0.35;
  else if (has('rwa', 'stable')) lift = 0.2;
  else if (has('bridge', 'canonical')) lift = 0.1;
  else if (has('cex', 'chain')) lift = -0.15;
  return 1 + lift * weight;
}

/**
 * Kurva umur: nilai puncak di sekitar `age_peak_days`, melandai ke dua arah dengan
 * lebar `age_half_width`, tak pernah turun di bawah `age_floor`.
 */
function maturityMultiplier(age: number | null, m: ModelConstants): number {
  const a = age ?? m.unknown_age_days;
  const dist = (a - m.age_peak_days) / m.age_half_width;
  const bell = Math.exp(-0.5 * dist * dist);
  return m.age_floor + (1 - m.age_floor) * bell;
}

export function impliedValue(p: SnapshotProtocol, asOf: string, m: ModelConstants) {
  const age = ageDays(asOf, p.listed_at);
  const rawGrowth = finite(p.change_7d, 0);
  const growthPct = Math.min(m.growth_cap, Math.max(m.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * m.growth_weight;
  const maturityMult = maturityMultiplier(age, m);
  const categoryMult = categoryMultiplier(p.category, m.category_weight);
  const tvlTerm = Math.pow(Math.max(p.tvl_usd, 1), m.tvl_exponent) * m.tvl_scale;
  const implied = Math.max(1, Math.round(tvlTerm * growthMult * maturityMult * categoryMult));
  return { implied, tvlTerm, growthPct, growthMult, maturityMult, categoryMult, age };
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED = /\b(wrapped|staked|staking|restaked|bridged)\b/i;
const EXCHANGE = /^(binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)\b/i;

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Boleh diranking: pra-token, bukan bursa, bukan pembungkus, bukan penanda versi. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category === 'CEX' || p.category === 'Bridge' || p.category === 'Canonical Bridge') return false;
  if (p.category === 'Liquid Staking' || p.category === 'Liquid Restaking') return false;
  if (p.category === 'Restaked BTC') return false;
  if (VERSIONED.test(p.name) || WRAPPED.test(p.name) || EXCHANGE.test(p.name)) return false;
  return true;
}

function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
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

  const scored = [...chosen.values()].map((p) => ({ p, ...impliedValue(p, snapshot.as_of, model) }));
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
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
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      category_multiplier: round4(s.categoryMult),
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
  return p.chains.length > 0 ? p.chains[0]! : 'jaringan utamanya';
}

function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 200;
  if (p.tvl_usd >= 1_000_000_000) return 120;
  if (p.tvl_usd >= 100_000_000) return 80;
  return 40;
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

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
 * Rencana farm enam langkah. Diturunkan dari catatan protokol itu sendiri
 * (kategori, rantai, TVL, umur) — tanpa satu pun daftar nama.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  const young = age !== null && age < 240;
  return [
    { text: `Pakai dompet baru yang hanya berisi dana untuk farm ini, dan simpan seed phrase-nya luring.`, cost: 'di bawah $3 gas untuk transaksi pertama', time: '5 menit' },
    { text: action, cost: `$${capital} modal dan sekitar $${capital >= 120 ? 8 : 4} gas`, time: '15 menit penyiapan' },
    { text: `Lakukan satu aksi yang dihitung tiap pekan: setor, pinjam, swap, atau voting.`, cost: 'sekitar $2 gas per pekan', time: '10 menit per pekan' },
    { text: `Tahan posisi minimal ${hold} hari supaya aktivitasnya tercatat di lebih dari satu snapshot.${young ? ' Protokol ini masih muda, jadi jendela kualifikasinya panjang.' : ''}`, cost: `$${capital} tetap berada di posisi`, time: `${hold} hari` },
    { text: `Sebelum menarik dana, buka halaman poin atau hadiah resmi protokol dan klaim hanya dari tautan yang ia terbitkan.`, cost: 'tanpa biaya untuk memeriksa, jangan pernah bayar untuk klaim', time: '10 menit' },
    { text: `Catat dompet, tanggal, dan setiap transaksi di log farm supaya posisi bisa diulang atau dibongkar.`, cost: 'hanya catatan', time: '5 menit' },
  ];
}

export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d }));
}

export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank, slug: row.slug, name: row.name, category: row.category, chains: row.chains,
    tvl_usd: row.tvl_usd, change_7d: row.change_7d, listed_at: row.listed_at, age_days: row.age_days,
    implied_value_usd: row.implied_value_usd, growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier, category_multiplier: row.model.category_multiplier,
  };
}

export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd, model,
    model_version: MODEL_VERSION, watchlist_size: snapshot.watchlist.length, board_size: board.length,
    early_size: early, live_size: live.length, rows: board.map(radarRow), live,
  };
  return { board, radar };
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new SnapshotError('snapshot.json bukan JSON'); }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json bukan objek');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json tanpa as_of');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json tanpa source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json tanpa floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json tanpa protocols');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json tanpa watchlist');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`protocol ${i} bukan objek`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) throw new SnapshotError(`protocol ${i} tanpa slug/nama/TVL`);
    return {
      slug: p.slug, name: p.name, category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `board melewatkan ${missing.length} watchlist: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} bernilai ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `baris ${i + 1} mengalahkan baris ${i}`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) return 'semua implied sama';
  for (const r of board) {
    const s = r.farm_steps;
    if (s.length < 3 || s.length > 12) return `${r.slug} punya ${s.length} langkah`;
    for (const x of s) if (x.length < 20 || x.length > 600) return `${r.slug} punya langkah ${x.length} karakter`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} implied ${r.implied_value_usd}`;
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
