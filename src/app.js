/* World Risk Sentinel — fetching and rendering. Requires Leaflet (L) and core.js (RiskCore). */
{
  const C = window.RiskCore;
  const $ = (s) => document.querySelector(s);
  const esc = C.esc;
  const REFRESH_MS = 5 * 60 * 1000, GDELT_MS = 15 * 60 * 1000, GDELT_GAP = 6000;

  const DOMAINS = [
    { key: 'disaster', name: '自然災害', color: 'var(--c-disaster)' },
    { key: 'conflict', name: '戦争・紛争', color: 'var(--c-conflict)' },
    { key: 'food', name: '食糧危機', color: 'var(--c-food)' },
    { key: 'economy', name: '経済・市場', color: 'var(--c-economy)' },
    { key: 'space', name: '宇宙天気', color: 'var(--c-space)' },
    { key: 'humanitarian', name: '人道・感染症', color: 'var(--c-humanitarian)' },
  ];
  const CATS = [
    { key: 'disaster', name: '災害', color: '#f08a24' },
    { key: 'conflict', name: '紛争', color: '#ff3b4e' },
    { key: 'food', name: '食糧', color: '#e6c229' },
    { key: 'humanitarian', name: '人道・感染症', color: '#a970ff' },
  ];
  const catColor = (k) => (CATS.find((c) => c.key === k) || CATS[0]).color;
  const LEVEL_VAR = ['var(--l0)', 'var(--l1)', 'var(--l2)', 'var(--l3)', 'var(--l4)'];
  const levelOf = (s) => (s == null ? null : s < 20 ? 0 : s < 40 ? 1 : s < 60 ? 2 : s < 80 ? 3 : 4);

  const SOURCES = [
    { key: 'usgs', name: 'USGS', desc: '地震 M4.5以上（24時間）', url: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson' },
    { key: 'gdacs', name: 'GDACS', desc: '国連・EU 災害警報（台風・洪水・干ばつ等）', url: 'https://www.gdacs.org/gdacsapi/api/events/geteventlist/MAP' },
    { key: 'eonet', name: 'NASA EONET', desc: '山火事・火山・暴風雨（14日）', url: 'https://eonet.gsfc.nasa.gov/api/v3/events?status=open&days=14&limit=400' },
    { key: 'rw', name: 'ReliefWeb', desc: '人道危機・疫病（国連OCHA）' },
    { key: 'kp', name: 'NOAA SWPC', desc: '地磁気 Kp 指数', url: 'https://services.swpc.noaa.gov/json/planetary_k_index_1m.json' },
    { key: 'fx', name: 'Frankfurter', desc: '為替（欧州中銀 参照レート）' },
    { key: 'cg', name: 'CoinGecko', desc: '暗号資産価格', url: 'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum&vs_currencies=usd,jpy&include_24hr_change=true' },
    { key: 'g-conflict', name: 'GDELT', desc: '紛争ニュース（24時間）' },
    { key: 'g-trend', name: 'GDELT', desc: '報道量の推移（紛争・食糧・経済・感染症）' },
  ];
  const GQ = {
    conflict: '(airstrike OR missile OR shelling OR "drone strike" OR "armed clashes" OR invasion OR "military offensive")',
    food: '(famine OR "food crisis" OR "food shortage" OR "food insecurity" OR "food prices")',
    economy: '(recession OR "market crash" OR "bank run" OR "debt crisis" OR "stock sell-off" OR default)',
    health: '(outbreak OR epidemic OR pandemic OR cholera OR "bird flu" OR mpox OR ebola)',
  };
  const TRENDS = [
    { key: 'conflict', name: '紛争', color: '#ff3b4e' }, { key: 'food', name: '食糧危機', color: '#e6c229' },
    { key: 'economy', name: '経済危機', color: '#4fd1a5' }, { key: 'health', name: '感染症', color: '#a970ff' },
  ];
  const TV = [
    ['FOREXCOM:SPXUSD', 'S&P500'], ['TVC:VIX', 'VIX（恐怖指数）'], ['TVC:NI225', '日経平均'], ['TVC:USOIL', 'WTI原油'],
    ['TVC:GOLD', '金'], ['TVC:US10Y', '米10年債利回り'], ['FX_IDC:USDJPY', 'ドル円'], ['BITSTAMP:BTCUSD', 'ビットコイン'],
  ];

  const S = { evs: {}, kp: null, kpSeries: [], ratios: {}, series: {}, markets: {}, fx: null, cg: null,
    status: {}, prevLevel: null, cats: new Set(CATS.map((c) => c.key)), lastGdelt: 0 };
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } } };

  /* ---------- fetching ---------- */
  async function getJSON(url, ms = 25000) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
    try {
      const r = await fetch(url, { signal: ac.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } finally { clearTimeout(t); }
  }
  function setStatus(key, state, count, msg) {
    S.status[key] = { state, count, msg: msg || '', at: state === 'wait' ? (S.status[key] || {}).at : Date.now() };
    schedule();
  }
  async function run(key, fn) {
    setStatus(key, 'wait', (S.status[key] || {}).count);
    try { const n = await fn(); setStatus(key, 'ok', n); }
    catch (e) { setStatus(key, 'err', null, e.name === 'AbortError' ? 'タイムアウト' : (e.message || '取得失敗')); }
  }
  const src = (k) => SOURCES.find((s) => s.key === k);

  const loaders = {
    usgs: async () => (S.evs.usgs = C.parseUSGS(await getJSON(src('usgs').url))).length,
    gdacs: async () => (S.evs.gdacs = C.parseGDACS(await getJSON(src('gdacs').url))).length,
    eonet: async () => (S.evs.eonet = C.parseEONET(await getJSON(src('eonet').url))).length,
    rw: async () => {
      const app = encodeURIComponent(store.get('rw-appname') || 'global-risk-monitor');
      const f = ['name', 'status', 'primary_type', 'primary_country', 'date', 'url'].map((x) => 'fields[include][]=' + x).join('&');
      const q = `appname=${app}&preset=latest&limit=60&${f}&filter[field]=status&filter[value][]=alert&filter[value][]=ongoing&filter[operator]=OR`;
      let j;
      try { j = await getJSON('https://api.reliefweb.int/v2/disasters?' + q); }
      catch (e) { j = await getJSON('https://api.reliefweb.int/v1/disasters?' + q); }
      return (S.evs.rw = C.parseReliefWeb(j)).length;
    },
    kp: async () => { const r = C.parseKp(await getJSON(src('kp').url)); S.kp = r.kp; S.kpSeries = r.series.slice(-180); return r.series.length; },
    fx: async () => {
      const d = new Date(Date.now() - 40 * 864e5), from = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const path = `/${from}..?base=USD&symbols=JPY,EUR,CNY`;
      let j;
      try { j = await getJSON('https://api.frankfurter.dev/v1' + path); }
      catch (e) { j = await getJSON('https://api.frankfurter.app' + path); }
      const days = Object.keys(j.rates || {}).sort();
      const jpy = days.map((k) => j.rates[k].JPY).filter((v) => typeof v === 'number');
      const eur = days.map((k) => j.rates[k].EUR).filter((v) => typeof v === 'number');
      const chg = (a) => (a.length > 1 ? ((a[a.length - 1] / a[a.length - 2]) - 1) * 100 : null);
      S.fx = { jpy, eur, date: days[days.length - 1] };
      S.markets.jpyChg = chg(jpy);
      return days.length;
    },
    cg: async () => {
      const j = await getJSON(src('cg').url);
      S.cg = j; S.markets.btcChg = j.bitcoin ? j.bitcoin.usd_24h_change : null;
      return Object.keys(j).length;
    },
  };

  const gdeltURL = (q, mode, span, extra = '') =>
    `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(q + ' sourcelang:english')}&mode=${mode}&timespan=${span}&format=json${extra}`;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let gdeltBusy = false;
  async function loadGdelt() {
    if (gdeltBusy) return;
    gdeltBusy = true; S.lastGdelt = Date.now();
    await run('g-conflict', async () => {
      S.evs.gdelt = C.parseGDELTArticles(await getJSON(gdeltURL(GQ.conflict, 'artlist', '24h', '&maxrecords=150&sort=datedesc')), 'conflict');
      return S.evs.gdelt.length;
    });
    let ok = 0, fails = [];
    setStatus('g-trend', 'wait', null);
    for (const t of TRENDS) {
      await sleep(GDELT_GAP);
      try {
        const r = C.parseGDELTTimeline(await getJSON(gdeltURL(GQ[t.key], 'timelinevolraw', '7d')));
        S.ratios[t.key] = r.ratio; S.series[t.key] = r.series; ok++;
      } catch (e) { fails.push(t.name); }
      schedule();
    }
    setStatus('g-trend', ok ? 'ok' : 'err', ok, fails.length ? '失敗: ' + fails.join('・') : '');
    gdeltBusy = false;
  }

  async function refreshAll(force) {
    $('#last-upd').textContent = '更新中…';
    const jobs = Object.keys(loaders).map((k) => run(k, loaders[k]));
    if (force ? Date.now() - S.lastGdelt > 120000 : Date.now() - S.lastGdelt >= GDELT_MS - 1000) loadGdelt();
    await Promise.all(jobs);
    $('#last-upd').textContent = fmtTime(Date.now());
  }

  /* ---------- formatting ---------- */
  const fmtTime = (t) => new Date(t).toLocaleTimeString('ja-JP', { timeZone: 'Asia/Tokyo', hour12: false });
  const fmtFull = (t) => new Date(t).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', hour12: false });
  function ago(t) {
    if (!t) return '';
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return 'たった今'; if (m < 60) return m + '分前';
    const h = Math.round(m / 60); if (h < 48) return h + '時間前';
    return Math.round(h / 24) + '日前';
  }
  const nearJapan = (e) => e.lat != null && e.lat > 20 && e.lat < 46 && e.lon > 122 && e.lon < 154;
  const fmtPct = (v) => (v == null ? '—' : (v >= 0 ? '+' : '') + v.toFixed(2) + '%');
  const fmtNum = (v, d = 2) => (v == null ? '—' : v.toLocaleString('ja-JP', { maximumFractionDigits: d, minimumFractionDigits: d }));
  const ratioTxt = (r) => (r == null ? '—' : '×' + r.toFixed(2));

  /* ---------- render ---------- */
  let pending = false;
  function schedule() { if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; render(); }); } }
  const allEvents = () => Object.values(S.evs).flat();

  function render() {
    const events = allEvents();
    const scores = C.scoreDomains({ events, kp: S.kp, ratios: S.ratios, markets: S.markets });
    const comp = C.composite(scores);
    S.comp = comp;
    drawGauge(comp);
    renderDomains(scores, events);
    renderMap(events);
    renderFeed(events);
    renderTiles();
    renderTrends();
    renderStatus();
    if (comp.score != null) {
      if (S.prevLevel != null && comp.level > S.prevLevel) { const t = $('#top'); t.classList.remove('alarm'); void t.offsetWidth; t.classList.add('alarm'); }
      S.prevLevel = comp.level;
      document.title = `［${comp.label} ${comp.score}］World Risk Sentinel`;
    }
  }

  const gaugeSvg = $('#gauge');
  function drawGauge(comp) {
    const W = gaugeSvg.clientWidth, H = gaugeSvg.clientHeight;
    if (!W || !H) return;
    const cx = W / 2, cy = H * 0.78, r = Math.max(40, Math.min((W / 2 - (W > 300 ? 42 : 16)) / 1.08, H * 0.7)), sw = Math.max(14, r * 0.16);
    const pt = (deg, rr) => [cx + rr * Math.cos((deg * Math.PI) / 180), cy - rr * Math.sin((deg * Math.PI) / 180)];
    let segs = '';
    for (let i = 0; i < 5; i++) {
      const a0 = 180 - i * 36 - 1, a1 = 180 - (i + 1) * 36 + 1;
      const [x0, y0] = pt(a0, r), [x1, y1] = pt(a1, r);
      const on = comp.score != null && i <= comp.level;
      segs += `<path d="M${x0} ${y0} A${r} ${r} 0 0 1 ${x1} ${y1}" stroke="${LEVEL_VAR[i]}" stroke-width="${sw}" fill="none" opacity="${on ? 1 : 0.22}"/>`;
      const [lx, ly] = pt(180 - i * 36 - 18, r + sw * 0.5 + 12);
      if (W > 300) segs += `<text x="${lx}" y="${ly}" fill="var(--mute)" font-size="12" text-anchor="middle">${C.LEVELS[i]}</text>`;
    }
    let needle = '', label = '';
    if (comp.score != null) {
      // pointer: a short marker crossing the arc, so it never covers the score in the middle
      const a = 180 - comp.score * 1.8, [x0, y0] = pt(a, r - sw * 1.3), [x1, y1] = pt(a, r + sw * 0.75);
      needle = `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" stroke="var(--ink)" stroke-width="5" stroke-linecap="round"/>`;
      label = `<text x="${cx}" y="${cy - r * 0.12}" text-anchor="middle" fill="${LEVEL_VAR[comp.level]}" font-family="Chakra Petch" font-weight="700" font-size="${Math.round(r * 0.5)}">${comp.score}</text>`;
    }
    const lvl = comp.score == null ? '取得中' : comp.label;
    gaugeSvg.innerHTML = segs + label + needle +
      `<text x="${cx}" y="${Math.min(H - 6, cy + 30)}" text-anchor="middle" fill="var(--ink)" font-weight="700" font-size="18">総合リスク：${esc(lvl)}</text>`;
  }
  new ResizeObserver(() => drawGauge(S.comp || { score: null })).observe(gaugeSvg);

  function renderDomains(sc, events) {
    const cnt = (f) => events.filter(f).length;
    const why = {
      disaster: `赤警報 ${cnt((e) => e.src === 'GDACS' && e.sev >= 0.9)}件・M6以上 ${cnt((e) => e.src === 'USGS' && e.sev >= 0.57)}件・総数 ${cnt((e) => e.cat === 'disaster')}件`,
      conflict: `位置特定ニュース ${cnt((e) => e.cat === 'conflict' && e.lat != null)}件・報道量 ${ratioTxt(S.ratios.conflict)}`,
      food: `干ばつ等 ${cnt((e) => e.cat === 'food')}件・報道量 ${ratioTxt(S.ratios.food)}`,
      economy: `BTC ${fmtPct(S.markets.btcChg)}・ドル円 ${fmtPct(S.markets.jpyChg)}・報道量 ${ratioTxt(S.ratios.economy)}`,
      space: S.kp == null ? 'Kp 指数 取得中' : `Kp ${S.kp.toFixed(1)}${S.kp >= 5 ? '（磁気嵐）' : S.kp >= 4 ? '（やや活発）' : '（静穏）'}`,
      humanitarian: `疫病・複合危機 ${cnt((e) => e.cat === 'humanitarian')}件・報道量 ${ratioTxt(S.ratios.health)}`,
    };
    $('#domains').innerHTML = DOMAINS.map((d) => {
      const v = sc[d.key], l = levelOf(v);
      return `<div class="domain"><div class="hd"><span class="name">${d.name}</span><span class="lvl" style="color:${l == null ? 'var(--mute)' : LEVEL_VAR[l]}">${l == null ? '—' : C.LEVELS[l]}</span></div>
        <div class="val" style="color:${l == null ? 'var(--mute)' : LEVEL_VAR[l]}">${v == null ? '—' : v}</div>
        <div class="bar"><i style="width:${v || 0}%;background:${d.color}"></i></div><p class="why">${esc(why[d.key])}</p></div>`;
    }).join('');
    const top = DOMAINS.filter((d) => sc[d.key] != null).sort((a, b) => sc[b.key] - sc[a.key])[0];
    if (top) $('#gauge-note').textContent = `最も高い分野：${top.name}（${sc[top.key]}）。${why[top.key]}`;
  }

  /* map */
  const map = L.map('map', { worldCopyJump: true, minZoom: 2, zoomControl: true }).setView([20, 20], 2);
  L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
    attribution: '&copy; OpenStreetMap contributors &copy; CARTO', subdomains: 'abcd', maxZoom: 10 }).addTo(map);
  const layer = L.layerGroup().addTo(map);
  const markers = new Map();
  let mapSig = '';
  function popupHtml(e) {
    return `<b>${esc(e.title)}</b><br><span class="muted">${esc(e.src)}・${esc(e.kind)}${e.place ? '・' + esc(e.placeJp || e.place) : ''}</span><br>${esc(fmtFull(e.time))}` +
      (e.url ? `<br><a href="${esc(e.url)}" target="_blank" rel="noopener">詳細を見る</a>` : '');
  }
  function renderMap(events) {
    const vis = events.filter((e) => e.lat != null && e.lon != null && S.cats.has(e.cat));
    const sig = vis.length + ':' + vis.map((e) => e.id).join('|').length + [...S.cats].join();
    if (sig === mapSig) return;
    mapSig = sig; layer.clearLayers(); markers.clear();
    vis.sort((a, b) => a.sev - b.sev);
    for (const e of vis) {
      const col = catColor(e.cat);
      const m = L.circleMarker([e.lat, e.lon], { radius: 3 + e.sev * 11, color: col, weight: 1, fillColor: col, fillOpacity: 0.35 + e.sev * 0.45 })
        .bindPopup(popupHtml(e));
      m.addTo(layer); markers.set(e.id, m);
      if (e.sev >= 0.7) {
        const sz = Math.round(18 + e.sev * 30);
        L.marker([e.lat, e.lon], { interactive: false, keyboard: false,
          icon: L.divIcon({ className: '', iconSize: [sz, sz], html: `<div class="pulse-ring" style="width:${sz}px;height:${sz}px;color:${col}"></div>` }) }).addTo(layer);
      }
    }
  }
  $('#layer-chips').innerHTML = CATS.map((c) => `<button type="button" class="chip" data-cat="${c.key}" aria-pressed="true"><span class="dot" style="background:${c.color}"></span>${c.name}</button>`).join('');
  $('#layer-chips').addEventListener('click', (ev) => {
    const b = ev.target.closest('.chip'); if (!b) return;
    const k = b.dataset.cat;
    if (S.cats.has(k)) S.cats.delete(k); else S.cats.add(k);
    b.setAttribute('aria-pressed', S.cats.has(k)); schedule();
  });
  $('#legend').innerHTML = '<span>円の大きさ・濃さ＝深刻度</span><span>波紋＝重大（深刻度0.7以上）</span><span>紛争ニュースは見出しの国名から推定した概略位置</span>';

  /* feed */
  function renderFeed(events) {
    const q = $('#feed-q').value.trim().toLowerCase(), jp = $('#jp-only').checked;
    const list = events.filter((e) => S.cats.has(e.cat) && (!jp || nearJapan(e) || /japan|日本/i.test(e.place + e.title)) &&
      (!q || (e.title + ' ' + e.place + ' ' + (e.placeJp || '') + ' ' + e.kind).toLowerCase().includes(q)))
      .sort((a, b) => b.time - a.time).slice(0, 250);
    $('#feed-count').textContent = `${list.length}件`;
    $('#feed').innerHTML = list.length ? list.map((e) => `<li tabindex="0" data-id="${esc(e.id)}"><span class="dot" style="background:${catColor(e.cat)}"></span><div>
      <div class="t">${e.sev >= 0.7 ? '<span class="badge">重大</span> ' : ''}${nearJapan(e) ? '<span class="badge jp">日本周辺</span> ' : ''}${esc(e.title)}</div>
      <div class="m"><span>${esc(ago(e.time))}</span><span>${esc(e.src)}</span>${e.place ? `<span>${esc(e.placeJp || e.place)}</span>` : ''}${e.url ? `<a href="${esc(e.url)}" target="_blank" rel="noopener">出典</a>` : ''}${e.lat == null ? '<span>位置不明</span>' : ''}</div></div></li>`).join('')
      : '<li class="empty">該当するイベントはまだありません。データ取得中か、絞り込み条件に一致するものがありません。</li>';
  }
  function focusEvent(id) {
    const m = markers.get(id); if (!m) return;
    map.flyTo(m.getLatLng(), Math.max(map.getZoom(), 5), { duration: 0.8 }); m.openPopup();
    if (window.innerWidth < 900) $('#map').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  $('#feed').addEventListener('click', (ev) => { if (ev.target.closest('a')) return; const li = ev.target.closest('li[data-id]'); if (li) focusEvent(li.dataset.id); });
  $('#feed').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { const li = ev.target.closest('li[data-id]'); if (li) focusEvent(li.dataset.id); } });
  $('#feed-q').addEventListener('input', schedule);
  $('#jp-only').addEventListener('change', schedule);

  /* tiles & trends */
  function spark(series, color, h = 36) {
    if (!series || series.length < 2) return '<div class="spark muted small">—</div>';
    const w = 200, min = Math.min(...series), max = Math.max(...series), span = max - min || 1;
    const pts = series.map((v, i) => `${((i / (series.length - 1)) * w).toFixed(1)},${(h - 2 - ((v - min) / span) * (h - 4)).toFixed(1)}`).join(' ');
    return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" width="100%" height="${h}"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
  }
  function tile(lab, v, ch, series, color) {
    const cls = ch == null ? '' : ch >= 0 ? 'up' : 'dn';
    return `<div class="tile"><div class="lab">${lab}</div><div class="v">${v}</div><div class="ch ${cls}">${ch == null ? '&nbsp;' : esc(fmtPct(ch))}</div>${spark(series, color)}</div>`;
  }
  function renderTiles() {
    const fx = S.fx, cg = S.cg || {};
    const last = (a) => (a && a.length ? a[a.length - 1] : null);
    $('#tiles').innerHTML =
      tile('ドル円（ECB参照）', fmtNum(last(fx && fx.jpy)), S.markets.jpyChg, fx && fx.jpy.slice(-30), '#3fb8ff') +
      tile('ユーロ/ドル', fx && last(fx.eur) ? fmtNum(1 / last(fx.eur), 4) : '—', fx && fx.eur.length > 1 ? ((fx.eur[fx.eur.length - 2] / last(fx.eur)) - 1) * 100 : null, fx && fx.eur.slice(-30).map((v) => 1 / v), '#4fd1a5') +
      tile('ビットコイン（円）', cg.bitcoin ? '¥' + fmtNum(cg.bitcoin.jpy, 0) : '—', cg.bitcoin ? cg.bitcoin.usd_24h_change : null, null, '#f08a24') +
      tile('地磁気 Kp 指数', S.kp == null ? '—' : S.kp.toFixed(2), null, S.kpSeries, '#3fb8ff');
  }
  function renderTrends() {
    $('#trend-grid').innerHTML = TRENDS.map((t) => {
      const r = S.ratios[t.key], s = S.series[t.key];
      const note = r == null ? '取得中' : r >= 1.5 ? '急増' : r >= 1.15 ? '増加' : r <= 0.85 ? '減少' : '横ばい';
      return `<div class="trend"><div class="hd" style="display:flex;justify-content:space-between;gap:8px"><b>${t.name}</b><span class="num" style="color:${r != null && r >= 1.15 ? 'var(--l3)' : 'var(--mute)'}">${esc(ratioTxt(r))} ${note}</span></div>
        <div class="fig">${spark(s, t.color, 90)}</div></div>`;
    }).join('');
  }
  function renderStatus() {
    $('#status-table tbody').innerHTML = SOURCES.map((s) => {
      const st = S.status[s.key] || { state: 'wait' };
      const lab = st.state === 'ok' ? '<span class="st-ok">正常</span>' : st.state === 'err' ? `<span class="st-err">エラー</span> <span class="muted small">${esc(st.msg)}</span>` : '<span class="st-wait">取得中…</span>';
      return `<tr><td>${esc(s.name)}</td><td>${esc(s.desc)}</td><td>${lab}</td><td class="num">${st.count == null ? '—' : st.count}</td><td>${st.at ? esc(fmtTime(st.at)) : '—'}</td></tr>`;
    }).join('');
  }

  /* TradingView widgets */
  $('#tv-grid').innerHTML = TV.map(([sym, name]) => `<div class="tv" data-sym="${sym}" aria-label="${name}"></div>`).join('');
  document.querySelectorAll('.tv').forEach((box) => {
    const c = document.createElement('div'); c.className = 'tradingview-widget-container'; c.style.height = '100%';
    const w = document.createElement('div'); w.className = 'tradingview-widget-container__widget'; c.appendChild(w);
    const s = document.createElement('script');
    s.src = 'https://s3.tradingview.com/external-embedding/embed-widget-mini-symbol-overview.js'; s.async = true;
    s.textContent = JSON.stringify({ symbol: box.dataset.sym, width: '100%', height: '100%', locale: 'ja', dateRange: '1M',
      colorTheme: document.documentElement.dataset.theme === 'light' ? 'light' : 'dark', isTransparent: true, autosize: true, largeChartUrl: '' });
    c.appendChild(s); box.appendChild(c);
  });

  /* settings, clocks, loop */
  const rwIn = $('#rw-appname');
  rwIn.value = store.get('rw-appname') || '';
  rwIn.addEventListener('change', () => { store.set('rw-appname', rwIn.value.trim()); run('rw', loaders.rw); });
  function tick() {
    const n = new Date();
    $('#clk-jst').textContent = n.toLocaleTimeString('ja-JP', { timeZone: 'Asia/Tokyo', hour12: false });
    $('#clk-utc').textContent = n.toLocaleTimeString('ja-JP', { timeZone: 'UTC', hour12: false });
  }
  tick(); setInterval(tick, 1000);
  $('#btn-refresh').addEventListener('click', () => refreshAll(true));
  render();
  refreshAll(true);
  setInterval(() => refreshAll(false), REFRESH_MS);
}
