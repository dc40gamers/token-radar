// Radar Token — halaman biasa, tanpa jaringan.
// Membaca window.RADAR (ditulis main.ts ke data.js di folder induk) dan merender papan
// peringkat, saringan, dan panel detail yang membuka SELURUH aritmetika model untuk satu
// protokol: TVL, pangkatnya, dorongan ukuran, laju, kurva umur, kelipatan kategori
// terukur, dorongan rantai. Tiap angka dihitung ulang di sini dari data.js dan
// dicocokkan dengan baris board.json; selisih ditandai.
(function () {
  'use strict';
  var D = window.RADAR;
  var view = document.getElementById('view');
  var drawer = document.getElementById('drawer');
  var scrim = document.getElementById('scrim');
  if (!D) { view.textContent = 'data.js tidak termuat'; return; }
  var M = D.model;
  var st = { tab: 'pre', sort: 'implied', dir: -1, q: '', cat: 'all' };

  function usd(n) {
    if (n == null || !isFinite(n)) return '—';
    if (n >= 1e12) return '$' + (n / 1e12).toFixed(2) + 'T';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function pct(n) {
    if (n == null || !isFinite(n)) return '—';
    var s = n > 0 ? '+' : '';
    return s + n.toFixed(1) + '%';
  }
  function days(n) {
    if (n == null) return '—';
    if (n < 60) return n + ' hari';
    if (n < 730) return Math.round(n / 30) + ' bulan';
    return (n / 365).toFixed(1) + ' tahun';
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }
  function mult(x) { return x.toFixed(2) + '×'; }

  // Satu jalur hitung yang sama dengan model.ts, dipakai untuk memeriksa board.json.
  function recompute(r) {
    var tvlTerm = Math.pow(Math.max(r.tvl_usd, 1), M.tvl_exponent);
    var decades = Math.log10(Math.max(r.tvl_usd, 1) / D.floor_usd);
    var sizeMult = Math.max(0.55, 1 + decades * M.size_weight);
    var g = Math.min(M.growth_cap, Math.max(M.growth_floor, r.change_7d == null ? 0 : r.change_7d));
    var growthMult = 1 + Math.sqrt(Math.abs(g) / 100) * Math.sign(g) * M.growth_weight;
    var a = r.age_days == null ? M.unknown_age_days : r.age_days;
    var dist = (a - M.age_peak_days) / M.age_half_width;
    var maturityMult = M.age_floor + (1 - M.age_floor) * Math.exp(-0.5 * dist * dist);
    return {
      tvlTerm: tvlTerm, sizeMult: sizeMult, growthMult: growthMult, maturityMult: maturityMult,
      implied: Math.round(tvlTerm * sizeMult * growthMult * maturityMult * r.category_multiplier * r.chain_multiplier)
    };
  }

  function head() {
    document.getElementById('ver').textContent = D.model_version;
    document.getElementById('dek').textContent =
      D.watchlist_size + ' protokol tanpa token di lantai ' + usd(D.floor_usd) + ' plus ' + D.early_size +
      ' protokol di bawah lantai, diperingkat menurut nilai token tersirat. Snapshot ' + D.as_of + '.';
    document.getElementById('n-pre').textContent = String(D.watchlist_size);
    document.getElementById('n-early').textContent = String(D.early_size);
    document.getElementById('n-live').textContent = String(D.live_size);
    var cats = [['all', 'Semua kategori']];
    var seen = {};
    (D.rows || []).forEach(function (r) { var c = r.category || 'tanpa kategori'; if (!seen[c]) { seen[c] = 1; cats.push([c, c]); } });
    cats.sort(function (x, y) { return x[0] < y[0] ? -1 : 1; });
    var sel = document.getElementById('cat');
    cats.forEach(function (c) { var o = el('option', null, c[1]); o.value = c[0]; sel.appendChild(o); });
  }

  function rows() {
    var out = (D.rows || []).filter(function (r) {
      if (st.tab === 'pre' && D.watchlist_index && !D.watchlist_index[r.slug]) return false;
      if (st.tab === 'early' && D.watchlist_index && D.watchlist_index[r.slug]) return false;
      if (st.cat !== 'all' && (r.category || 'tanpa kategori') !== st.cat) return false;
      if (st.q) {
        var q = st.q.toLowerCase();
        if ((r.name + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase().indexOf(q) < 0) return false;
      }
      return true;
    });
    var k = st.sort;
    out.sort(function (a, b) {
      var va = a[k], vb = b[k];
      if (k === 'name') return (va < vb ? -1 : va > vb ? 1 : 0) * st.dir;
      return ((va == null ? -Infinity : va) - (vb == null ? -Infinity : vb)) * st.dir;
    });
    return out;
  }

  function board() {
    var list = rows();
    var wrap = el('div', 'board');
    var t = el('table');
    var th = el('thead');
    var hr = el('tr');
    ['#', 'Protokol', 'Kategori', 'TVL', 'Nilai tersirat', 'Laju 7h', 'Umur', ''].forEach(function (h) { hr.appendChild(el('th', null, h)); });
    th.appendChild(hr);
    t.appendChild(th);
    var tb = el('tbody');
    list.forEach(function (r) {
      var chk = recompute(r);
      var tr = el('tr');
      tr.appendChild(el('td', 'num', String(r.rank)));
      var nm = el('td');
      nm.appendChild(el('span', 'nm', r.name));
      nm.appendChild(el('div', 'sub', r.chains.join(' · ') || '—'));
      tr.appendChild(nm);
      tr.appendChild(el('td', 'cat', r.category || '—'));
      tr.appendChild(el('td', 'num', usd(r.tvl_usd)));
      var iv = el('td', 'num strong', usd(r.implied_value_usd));
      if (chk.implied !== r.implied_value_usd) iv.appendChild(el('span', 'bad', ' ≠ hitung ' + usd(chk.implied)));
      tr.appendChild(iv);
      var g = el('td', 'num ' + (r.change_7d == null ? '' : r.change_7d >= 0 ? 'up' : 'down'), pct(r.change_7d));
      tr.appendChild(g);
      tr.appendChild(el('td', 'num', days(r.age_days)));
      tr.appendChild(el('td', 'go', '›'));
      tr.addEventListener('click', function () { detail(r); });
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    wrap.appendChild(t);
    if (!list.length) wrap.appendChild(el('p', 'empty', 'Tidak ada protokol yang cocok dengan saringan ini.'));
    view.innerHTML = '';
    view.appendChild(wrap);
  }

  function detail(r) {
    var chk = recompute(r);
    var g = Math.min(M.growth_cap, Math.max(M.growth_floor, r.change_7d == null ? 0 : r.change_7d));
    var stat = null;
    for (var i = 0; i < (D.categories || []).length; i++) if (D.categories[i].category === r.category) stat = D.categories[i];
    drawer.innerHTML = '';
    var top = el('div', 'dr-top');
    top.appendChild(el('h2', null, r.name));
    var close = el('button', 'ghost', '×');
    close.addEventListener('click', hide);
    top.appendChild(close);
    drawer.appendChild(top);
    drawer.appendChild(el('p', 'dr-rank', 'Peringkat ' + r.rank + ' dari ' + D.board_size + ' · ' + (r.category || 'tanpa kategori') + ' · ' + (r.chains.join(' · ') || '—')));

    var head2 = el('div', 'dr-imp');
    head2.appendChild(el('span', 'lab', 'Nilai token tersirat'));
    head2.appendChild(el('strong', null, usd(r.implied_value_usd)));
    drawer.appendChild(head2);
    if (chk.implied !== r.implied_value_usd) drawer.appendChild(el('p', 'bad', 'Hitungan ulang di halaman memberi ' + usd(chk.implied) + ', board.json mencatat ' + usd(r.implied_value_usd) + '.'));

    drawer.appendChild(el('h3', null, 'Aritmetika terbuka'));
    var steps = [
      ['TVL tercatat', usd(r.tvl_usd), '—'],
      ['Dasar: TVL dipangkatkan ' + M.tvl_exponent, usd(Math.round(chk.tvlTerm)), 'menahan ekor panjang distribusi TVL'],
      ['Dorongan ukuran (log terhadap lantai ' + usd(D.floor_usd) + ')', mult(chk.sizeMult), 'TVL besar naik pelan, protokol di bawah lantai tidak dihukum'],
      ['Laju 7 hari dijepit ' + M.growth_floor + '%..' + M.growth_cap + '% lalu dijinakkan akar', mult(chk.growthMult), 'laju tercatat ' + pct(r.change_7d) + ', dijepit ' + g + '%'],
      ['Kurva umur, puncak ' + M.age_peak_days + ' hari', mult(chk.maturityMult), 'umur ' + days(r.age_days) + ', lantai ' + M.age_floor],
      ['Kelipatan kategori terukur', mult(r.category_multiplier), stat ? ('median mcap/TVL ' + stat.median + ' dari ' + stat.samples + ' protokol bertoken sekategori' + (stat.samples < 3 ? ' (sedikit sampel, dijepit)' : '')) : 'kategori tanpa pembanding, memakai prior 0,35'],
      ['Dorongan rantai utama', mult(r.chain_multiplier), r.chains.join(' · ') || '—'],
      ['Nilai tersirat', usd(r.implied_value_usd), '1 × 2 × 3 × 4 × 5 × 6 × 7, dibulatkan']
    ];
    var tb = el('table', 'calc');
    steps.forEach(function (s) { var tr = el('tr'); tr.appendChild(el('th', null, s[0])); tr.appendChild(el('td', 'num', s[1])); tr.appendChild(el('td', 'note', s[2])); tb.appendChild(tr); });
    drawer.appendChild(tb);

    drawer.appendChild(el('h3', null, 'Rencana farm'));
    var ol = el('ol', 'farm');
    (r.farm_steps || []).forEach(function (s) { ol.appendChild(el('li', null, s)); });
    drawer.appendChild(ol);

    drawer.appendChild(el('h3', null, 'Catatan snapshot'));
    var dl = el('dl', 'meta');
    [['slug', r.slug], ['TVL', r.tvl_usd.toLocaleString('en-US') + ' USD'], ['Laju 7 hari', pct(r.change_7d)], ['Dicatat DefiLlama sejak', r.listed_at || 'tidak dicatat'], ['Token tercatat', r.symbol || 'tidak ada di catatan']].forEach(function (p) {
      dl.appendChild(el('dt', null, p[0])); dl.appendChild(el('dd', null, p[1]));
    });
    drawer.appendChild(dl);
    drawer.hidden = false; scrim.hidden = false;
  }

  function hide() { drawer.hidden = true; scrim.hidden = true; }

  function model() {
    var wrap = el('div', 'prose');
    wrap.appendChild(el('h2', null, 'Model ' + D.model_version));
    wrap.appendChild(el('p', null, 'Model menilai berapa nilai token sebuah protokol bila rekam jejaknya hari ini dibekukan. Semua masukan berasal dari snapshot; tidak ada nama protokol yang di-hardcode.'));
    var t = el('table', 'calc');
    [['Pangkat TVL', M.tvl_exponent], ['Bobot ukuran', M.size_weight], ['Bobot kategori', M.category_weight], ['Batas kelipatan kategori', M.category_floor + '..' + M.category_cap], ['Jepit laju', M.growth_floor + '%..' + M.growth_cap + '%'], ['Bobot laju', M.growth_weight], ['Puncak umur', M.age_peak_days + ' hari'], ['Lebar kurva', M.age_half_width], ['Lantai umur', M.age_floor], ['Umur tak dicatat', M.unknown_age_days], ['Dorongan rantai', M.chain_weight]].forEach(function (p) {
      var tr = el('tr'); tr.appendChild(el('th', null, p[0])); tr.appendChild(el('td', 'num', String(p[1]))); t.appendChild(tr);
    });
    wrap.appendChild(t);
    wrap.appendChild(el('h3', null, 'Kelipatan pasar terukur per kategori'));
    wrap.appendChild(el('p', null, 'Median mcap/TVL protokol bertoken yang sekategori di snapshot. Kategori tanpa pembanding memakai prior 0,35 dan dicatat sebagai prior.'));
    var t2 = el('table', 'calc');
    (D.categories || []).forEach(function (c) {
      var tr = el('tr');
      tr.appendChild(el('th', null, c.category));
      tr.appendChild(el('td', 'num', c.median.toFixed(3)));
      tr.appendChild(el('td', 'note', c.samples + ' sampel'));
      t2.appendChild(tr);
    });
    wrap.appendChild(t2);
    view.innerHTML = '';
    view.appendChild(wrap);
  }

  function live() {
    var wrap = el('div', 'prose');
    wrap.appendChild(el('h2', null, 'Protokol yang tokennya sudah tercatat'));
    wrap.appendChild(el('p', null, 'Dibandingkan sebagai kalibrasi: papan hanya memuat protokol pra-token, panel ini menunjukkan kelas yang tokennya sudah ada.'));
    var t = el('table');
    var hr = el('tr');
    ['Protokol', 'Kategori', 'TVL', 'Mcap tercatat', 'Laju 7h'].forEach(function (h) { hr.appendChild(el('th', null, h)); });
    t.appendChild(hr);
    (D.live || []).forEach(function (r) {
      var tr = el('tr');
      tr.appendChild(el('td', null, r.name));
      tr.appendChild(el('td', 'cat', r.category || '—'));
      tr.appendChild(el('td', 'num', usd(r.tvl_usd)));
      tr.appendChild(el('td', 'num', usd(r.mcap_usd)));
      tr.appendChild(el('td', 'num ' + (r.change_7d == null ? '' : r.change_7d >= 0 ? 'up' : 'down'), pct(r.change_7d)));
      t.appendChild(tr);
    });
    wrap.appendChild(t);
    view.innerHTML = '';
    view.appendChild(wrap);
  }

  function render() {
    if (st.tab === 'model') { model(); document.getElementById('ctl').hidden = true; return; }
    if (st.tab === 'live') { live(); document.getElementById('ctl').hidden = true; return; }
    document.getElementById('ctl').hidden = false;
    board();
  }

  document.getElementById('foot').textContent = 'Sumber ' + D.source + ' · ' + D.board_size + ' baris dinilai · model ' + D.model_version;

  document.querySelectorAll('.tab').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('.tab').forEach(function (x) { x.className = 'tab'; });
      b.className = 'tab on';
      st.tab = b.getAttribute('data-tab');
      render();
    });
  });
  document.getElementById('q').addEventListener('input', function (e) { st.q = e.target.value; render(); });
  document.getElementById('cat').addEventListener('change', function (e) { st.cat = e.target.value; render(); });
  document.getElementById('sort').addEventListener('change', function (e) { st.sort = e.target.value; render(); });
  document.getElementById('dir').addEventListener('click', function () { st.dir = -st.dir; render(); });
  scrim.addEventListener('click', hide);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') hide(); });

  D.watchlist_index = {};
  (D.watchlist || []).forEach(function (s) { D.watchlist_index[s] = 1; });
  head();
  render();
})();
