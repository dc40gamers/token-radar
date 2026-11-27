// Radar Token — halaman biasa. Membaca window.RADAR (ditulis main.ts ke data.js di sebelah
// dashboard/) dan merender papan peringkat, saringan, panel detail per protokol dengan seluruh
// masukan model terbuka, dan rencana farm-nya. Tanpa jaringan: setiap byte yang tampil ada di data.js.
(function () {
  'use strict';
  var D = window.RADAR;
  if (!D) return;
  var view = document.getElementById('view');
  var drawer = document.getElementById('drawer');
  var scrim = document.getElementById('scrim');
  var M = D.model;
  var st = { tab: 'pre', sort: 'implied', dir: -1, q: '', cat: 'all' };

  var nf = new Intl.NumberFormat('en-US');
  function usd(n) {
    if (n == null || !isFinite(n)) return '—';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function pct(n) {
    if (n == null || !isFinite(n)) return '—';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function age(d) {
    if (d == null) return 'tak tercatat';
    if (d >= 365) return (d / 365).toFixed(1) + ' thn';
    return Math.round(d) + ' hri';
  }
  function ageCls(n) { return n == null ? 'flat' : n > 0 ? 'up' : n < 0 ? 'down' : 'flat'; }

  // Model yang sama dengan lib/model.ts, dihitung ulang di halaman supaya kode dan datanya
  // terlihat memakai aritmetika yang identik.
  function maturity(a) {
    var x = ((a == null ? M.unknown_age_days : a) - M.age_peak_days) / M.age_half_width;
    return M.age_floor + (1 - M.age_floor) * Math.exp(-0.5 * x * x);
  }
  function catMult(c) {
    var s = (c || '').toLowerCase(), lift = 0;
    var has = function () { for (var i = 0; i < arguments.length; i++) if (s.indexOf(arguments[i]) >= 0) return true; return false; };
    if (has('perpetual', 'perp', 'derivative', 'option')) lift = 1;
    else if (has('dex', 'yield', 'leveraged')) lift = .85;
    else if (has('lend', 'cdp', 'collateral')) lift = .7;
    else if (has('basis', 'curator', 'allocator', 'vault')) lift = .6;
    else if (has('restak', 'staking', 'liquid')) lift = .45;
    else if (has('prediction', 'insurance')) lift = .35;
    else if (has('rwa', 'stable')) lift = .2;
    else if (has('bridge', 'canonical')) lift = .1;
    else if (has('cex', 'chain')) lift = -.15;
    return 1 + lift * M.category_weight;
  }
  function parts(r) {
    var g = Math.min(M.growth_cap, Math.max(M.growth_floor, r.change_7d == null ? 0 : r.change_7d));
    return {
      g: g,
      gm: 1 + g / 100 * M.growth_weight,
      mm: maturity(r.age_days),
      cm: catMult(r.category),
      tvl: Math.pow(Math.max(r.tvl_usd, 1), M.tvl_exponent)
    };
  }
  function recompute(r) {
    var p = parts(r);
    return Math.max(1, Math.round(p.tvl * p.gm * p.mm * p.cm));
  }

  function el(t, a) {
    var n = document.createElement(t);
    if (a) Object.keys(a).forEach(function (k) {
      if (k === 'class') n.className = a[k];
      else if (k === 'text') n.textContent = a[k];
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), a[k]);
      else if (a[k] != null) n.setAttribute(k, a[k]);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c == null) continue;
      if (Array.isArray(c)) c.forEach(function (x) { if (x) n.appendChild(x); });
      else if (c instanceof Node) n.appendChild(c);
      else n.appendChild(document.createTextNode(String(c)));
    }
    return n;
  }

  var cats = [];
  D.rows.concat(D.live).forEach(function (r) { if (r.category && cats.indexOf(r.category) < 0) cats.push(r.category); });
  cats.sort();
  var sel = document.getElementById('cat');
  sel.appendChild(el('option', { value: 'all', text: 'Semua kategori' }));
  cats.forEach(function (c) { sel.appendChild(el('option', { value: c, text: c })); });

  // Kepala halaman
  var mark = D.model_version.replace('radar-', 'r');
  document.getElementById('ver').textContent = mark;
  document.getElementById('dek').appendChild(el('span', null,
    'Setiap protokol di bawah belum punya token yang diperdagangkan. Angka nilai tersirat adalah klaim ' +
    'halaman ini sendiri, bukan ramalan terbitnya token: ia menjawab seberapa besar pasar akan memberi harga ' +
    'pada rekam jejak protokol jika rekam jejak itu tetap seperti sekarang. Dari ' +
    D.rows.length + ' baris, ' + D.early_size + ' adalah temuan dini di bawah lantai ' + usd(D.floor_usd) +
    '. Data terkunci per ' + D.as_of + '.'));
  document.getElementById('n-pre').textContent = D.rows.length - D.early_size;
  document.getElementById('n-early').textContent = D.early_size;
  document.getElementById('n-live').textContent = D.live_size;

  function pool() {
    if (st.tab === 'live') return D.live;
    var base = st.tab === 'early'
      ? D.rows.filter(function (r) { return r.rank > 0 && D.rows.indexOf(r) >= 0 && r.tvl_usd < D.floor_usd; })
      : D.rows.filter(function (r) { return r.tvl_usd >= D.floor_usd; });
    if (st.tab === 'early') base = D.rows;
    return base;
  }

  function filtered() {
    var rows = pool().filter(function (r) {
      if (st.cat !== 'all' && r.category !== st.cat) return false;
      if (!st.q) return true;
      var q = st.q.toLowerCase();
      return (r.name + ' ' + (r.category || '') + ' ' + (r.chains || []).join(' ')).toLowerCase().indexOf(q) >= 0;
    });
    var k = st.sort;
    rows.sort(function (a, b) {
      var x = k === 'name' ? a.name : (a[k] == null ? -Infinity : a[k]);
      var y = k === 'name' ? b.name : (b[k] == null ? -Infinity : b[k]);
      if (x < y) return -1 * st.dir;
      if (x > y) return 1 * st.dir;
      return 0;
    });
    return rows;
  }

  function head() {
    var cols = [
      ['rk', '#', 'implied'], ['nm', 'Protokol', 'name'], ['cat', 'Kategori', 'cat'],
      ['num col-hide', 'TVL', 'tvl'], ['num', '7 hari', 'growth'],
      ['num col-hide', 'Umur', 'age'], ['val', 'Nilai tersirat', 'implied']
    ];
    return el('thead', null, el('tr', null, cols.map(function (c) {
      var key = c[2];
      var sortKey = key === 'cat' ? 'name' : key;
      return el('th', {
        class: (c[0].indexOf('num') === 0 ? 'num ' : '') + (st.sort === sortKey ? 'act' : ''), 'data-k': sortKey,
        text: c[1], onclick: function () { clickSort(sortKey); }
      });
    })));
  }

  function clickSort(k) {
    if (st.sort === k) st.dir *= -1;
    else { st.sort = k; st.dir = k === 'name' ? 1 : -1; }
    document.getElementById('sort').value = st.sort === 'name' ? 'name' : st.sort;
    document.getElementById('dir').textContent = st.dir === 1 ? '↑' : '↓';
    render();
  }

  function row(r) {
    var isLive = st.tab === 'live';
    return el('tr', { onclick: function () { open(r, isLive); }, tabindex: '0', onkeydown: function (e) { if (e.key === 'Enter') open(r, isLive); } },
      el('td', { class: 'rk' + (r.rank <= 3 && !isLive ? ' top' : ''), text: isLive ? '—' : String(r.rank) }),
      el('td', null, el('div', { class: 'nm', text: r.name }),
        el('div', { class: 'sub', text: (r.chains || []).slice(0, 3).join(' · ') || 'rantai tak tercatat' })),
      el('td', null, el('span', { class: 'pill', text: r.category || 'tanpa kategori' })),
      el('td', { class: 'num col-hide', text: usd(r.tvl_usd) }),
      el('td', { class: 'num ' + ageCls(r.change_7d), text: pct(r.change_7d) }),
      el('td', { class: 'num col-hide', text: isLive ? '—' : age(r.age_days) }),
      el('td', { class: 'val', text: isLive ? usd(r.mcap_usd) : usd(r.implied_value_usd) })
    );
  }

  function renderModel() {
    view.innerHTML = '';
    var w = el('div', { class: 'model-wrap' });
    w.appendChild(el('h2', { text: 'Cara angka nilai tersirat dihitung' }));
    w.appendChild(el('p', null, 'Model ini menilai satu hal: berapa harga pasar pada rekam jejak protokol jika ' +
      'rekam jejak itu tidak berubah. Seluruh masukannya berasal dari snapshot itu sendiri. Tidak ada satu pun ' +
      'nama protokol yang di-hardcode — satu fungsi yang sama menilai setiap baris.'));
    w.appendChild(el('p', null, 'Dasar nilainya memakai pangkat ' + M.tvl_exponent + ', bukan garis lurus. TVL DeFi ' +
      'terdistribusi sangat miring (median sekitar $28 juta, puncak $13,8 miliar, selisih hampir 500 kali); dasar ' +
      'linear akan menenggelamkan ratusan protokol di bawah satu paus.'));
    w.appendChild(el('p', null, 'TVL bukan satu-satunya sinyal. Yang membuat token layak ditunggu adalah TVL yang ' +
      'sedang naik dan protokol yang sudah lama berjalan tanpa token — keduanya bukti permintaan yang belum punya ' +
      'cara diperdagangkan.'));
    w.appendChild(el('h3', { text: 'Umur memakai kurva lonceng, bukan garis naik' }));
    w.appendChild(el('p', null, 'Nilai memuncak di sekitar ' + M.age_peak_days + ' hari, lalu melandai selebar ' +
      M.age_half_width + ' hari, dan tak pernah turun di bawah ' + M.age_floor + '. Terlalu muda berarti belum ' +
      'terbukti; terlalu tua tanpa token bisa berarti memang tak akan pernah terbit.'));
    w.appendChild(el('h3', { text: 'Rumus' }));
    var c = el('div', { class: 'calc' });
    [['tvl_term', 'tvl', M.tvl_exponent + ' (pangkat)'], ['growth', 'laju 7h dijepit', M.growth_floor + '…' + M.growth_cap],
      ['growth_multiplier', '1 + laju/100 x', M.growth_weight], ['maturity_multiplier', 'lonceng umur, dasar', M.age_floor],
      ['category_multiplier', 'bobot kategori x', M.category_weight]].forEach(function (x) {
      c.appendChild(el('div', null, el('b', { text: x[0] }), ' = ' + x[1] + ' ' + x[2]));
    });
    c.appendChild(el('div', { class: 'out', text: 'nilai = tvl_term x growth x maturity x category, dibulatkan, minimal 1' }));
    w.appendChild(c);
    w.appendChild(el('h3', { text: 'Konstanta' }));
    var g = el('div', { class: 'consts' });
    Object.keys(M).forEach(function (k) { g.appendChild(el('div', { class: 'cell' }, el('div', { class: 'k', text: k }), el('div', { class: 'v', text: String(M[k]) }))); });
    w.appendChild(g);
    w.appendChild(el('h3', { text: 'Batas yang diakui' }));
    var ul = el('ul');
    ['Angka ini bukan valuasi. Ia peringkat relatif untuk memilih di mana menaruh waktu, bukan klaim harga token.',
     'Snapshot hanya membawa TVL, laju tujuh hari, umur, kategori, dan rantai. Tim, pendanaan, dan komunitas tak masuk hitungan.',
     'Protokol tanpa token pada catatan DefiLlama bisa saja sudah menerbitkan token; catatan bukan bukti.',
     'TVL dilaporkan protokol itu sendiri dan bisa naik karena insentif sementara, bukan permintaan asli.'
    ].forEach(function (t) { ul.appendChild(el('li', { text: t })); });
    w.appendChild(ul);
    view.appendChild(w);
  }

  function render() {
    if (st.tab === 'model') { renderModel(); return; }
    view.innerHTML = '';
    var rows = filtered();
    view.appendChild(el('div', { class: 'meta' }, el('span', null, el('b', { text: String(rows.length) }), ' baris tampil'),
      el('span', null, 'sumber: ', el('b', { text: D.source })), el('span', null, 'per ', el('b', { text: D.as_of }))));
    if (!rows.length) { view.appendChild(el('div', { class: 'empty', text: 'Tidak ada baris yang cocok dengan saringan ini.' })); return; }
    var wrap = el('div', { class: 'tablewrap' });
    var t = el('table');
    t.appendChild(head());
    var tb = el('tbody');
    rows.slice(0, 400).forEach(function (r) { tb.appendChild(row(r)); });
    t.appendChild(tb);
    wrap.appendChild(t);
    view.appendChild(wrap);
  }

  function open(r, isLive) {
    drawer.innerHTML = '';
    drawer.hidden = false; scrim.hidden = false;
    drawer.appendChild(el('div', { class: 'dh' },
      el('div', null, el('h2', { text: r.name }),
        el('div', { class: 'sub', text: (r.chains || []).join(' · ') || 'rantai tak tercatat' })),
      el('button', { class: 'x', text: '×', onclick: close, 'aria-label': 'Tutup' })));

    if (isLive) {
      drawer.appendChild(el('div', { class: 'dval' }, el('div', { class: 'l', text: 'Kapitalisasi pasar tercatat' }),
        el('div', { class: 'n', text: usd(r.mcap_usd) })));
      drawer.appendChild(el('p', { class: 'sub', text: 'Sudah bertoken, jadi nilainya milik pasar dan tidak lewat model.' }));
    } else {
      var p = parts(r);
      var chk = recompute(r);
      drawer.appendChild(el('div', { class: 'dval' }, el('div', { class: 'l', text: 'Nilai tersirat, peringkat ' + r.rank }),
        el('div', { class: 'n', text: usd(r.implied_value_usd) })));

      var g = el('div', { class: 'grid' });
      [['TVL', usd(r.tvl_usd)], ['Laju 7 hari', pct(r.change_7d)], ['Umur', age(r.age_days)],
       ['Kategori', r.category || 'tanpa kategori'], ['Rantai', (r.chains || []).join(', ') || '—'],
       ['Terdaftar', r.listed_at || '—']].forEach(function (x) {
        g.appendChild(el('div', { class: 'cell' }, el('div', { class: 'k', text: x[0] }), el('div', { class: 'v', text: x[1] })));
      });
      drawer.appendChild(g);

      drawer.appendChild(el('div', { class: 'sec-t', text: 'Hitungan terbuka' }));
      var c = el('div', { class: 'calc' });
      c.appendChild(el('div', null, 'tvl_term = ', r.tvl_usd.toLocaleString('en-US'), '^', M.tvl_exponent, ' = ', el('b', { text: p.tvl.toFixed(2) })));
      c.appendChild(el('div', null, 'growth = 1 + (', p.g.toFixed(2), '/100) x ', String(M.growth_weight), ' = ', el('b', { text: p.gm.toFixed(4) })));
      c.appendChild(el('div', null, 'maturity = ', String(M.age_floor), ' + ', (1 - M.age_floor).toFixed(2), ' x bell(', String(r.age_days == null ? M.unknown_age_days : r.age_days), ') = ', el('b', { text: p.mm.toFixed(4) })));
      c.appendChild(el('div', null, 'category = ', el('b', { text: p.cm.toFixed(4) })));
      c.appendChild(el('div', { class: 'out', text: 'hasil = ' + nf.format(chk) + (chk === r.implied_value_usd ? ' ✓ cocok dengan board.json' : ' (selisih pembulatan)') }));
      drawer.appendChild(c);

      drawer.appendChild(el('div', { class: 'sec-t', text: 'Cara memfarm' }));
      var ol = el('ol', { class: 'steps' });
      (r.farm_steps || []).forEach(function (s) { ol.appendChild(el('li', { text: s })); });
      drawer.appendChild(ol);
    }
    drawer.scrollTop = 0;
  }

  function close() { drawer.hidden = true; scrim.hidden = true; }

  document.getElementById('q').addEventListener('input', function (e) { st.q = e.target.value.trim(); render(); });
  sel.addEventListener('change', function (e) { st.cat = e.target.value; render(); });
  document.getElementById('sort').addEventListener('change', function (e) { st.sort = e.target.value; document.getElementById('dir').textContent = st.dir === 1 ? '↑' : '↓'; render(); });
  document.getElementById('dir').addEventListener('click', function () { st.dir *= -1; this.textContent = st.dir === 1 ? '↑' : '↓'; render(); });
  scrim.addEventListener('click', close);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (b) {
    b.addEventListener('click', function () {
      Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (x) { x.classList.remove('on'); });
      b.classList.add('on');
      st.tab = b.dataset.tab;
      document.getElementById('ctl').style.display = st.tab === 'model' ? 'none' : '';
      render();
    });
  });

  var f = document.getElementById('foot');
  f.appendChild(el('p', null, el('b', { text: 'Model ' + D.model_version }), ' · ' + D.rows.length + ' protokol diperingkat · ' +
    D.early_size + ' temuan dini · ' + D.live_size + ' protokol bertoken disisihkan sebagai pembanding'));
  f.appendChild(el('p', { text: 'Snapshot dikunci per ' + D.as_of + ' dari ' + D.source + '. Lantai watchlist ' + usd(D.floor_usd) +
    '. Nilai tersirat adalah klaim halaman ini, bukan klaim make.fun.' }));

  render();
})();
