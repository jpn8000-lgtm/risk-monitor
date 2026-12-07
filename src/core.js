/* Global Risk Monitor — pure parsers and scoring (no DOM, no network). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RiskCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const clamp = (x, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, x));
  const sat = (s, k) => 100 * (1 - Math.exp(-s / k));
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : (v != null && v !== '' && isFinite(+v) ? +v : null));

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // [english name, japanese name, lat, lon, ...extra aliases]
  const COUNTRIES = [
    ['Ukraine', 'ウクライナ', 49, 32, 'Kyiv', 'Kiev', 'Kharkiv', 'Odesa', 'Donbas', 'Zaporizhzhia'],
    ['Russia', 'ロシア', 56, 38, 'Moscow', 'Kremlin', 'Kursk', 'Belgorod'],
    ['Israel', 'イスラエル', 31.5, 34.9, 'Tel Aviv', 'Jerusalem', 'IDF'],
    ['Palestine', 'パレスチナ', 31.4, 34.4, 'Gaza', 'West Bank', 'Hamas', 'Rafah'],
    ['Lebanon', 'レバノン', 33.9, 35.7, 'Beirut', 'Hezbollah'],
    ['Syria', 'シリア', 35, 38.5, 'Damascus', 'Aleppo'],
    ['Iran', 'イラン', 32.4, 53.7, 'Tehran'],
    ['Iraq', 'イラク', 33.2, 43.7, 'Baghdad'],
    ['Yemen', 'イエメン', 15.5, 48, 'Houthi', 'Houthis', 'Sanaa', 'Red Sea'],
    ['Saudi Arabia', 'サウジアラビア', 24, 45, 'Riyadh'],
    ['South Sudan', '南スーダン', 7.3, 30, 'Juba'],
    ['Sudan', 'スーダン', 15.5, 30.5, 'Khartoum', 'Darfur', 'El Fasher', 'RSF'],
    ['Myanmar', 'ミャンマー', 21, 96, 'Burma', 'Rakhine'],
    ['Afghanistan', 'アフガニスタン', 34, 66, 'Kabul', 'Taliban'],
    ['Pakistan', 'パキスタン', 30, 70, 'Islamabad', 'Karachi'],
    ['India', 'インド', 22, 79, 'New Delhi', 'Kashmir'],
    ['China', '中国', 35, 104, 'Beijing', 'PLA'],
    ['Taiwan', '台湾', 23.7, 121, 'Taipei', 'Taiwan Strait'],
    ['North Korea', '北朝鮮', 40, 127, 'Pyongyang'],
    ['South Korea', '韓国', 36.5, 128, 'Seoul'],
    ['Japan', '日本', 36, 138, 'Tokyo'],
    ['Philippines', 'フィリピン', 12.8, 122, 'Manila', 'South China Sea'],
    ['Venezuela', 'ベネズエラ', 7, -66, 'Caracas'],
    ['Colombia', 'コロンビア', 4.6, -74, 'Bogota'],
    ['Mexico', 'メキシコ', 23.6, -102, 'cartel'],
    ['Haiti', 'ハイチ', 19, -72.3, 'Port-au-Prince'],
    ['DR Congo', 'コンゴ民主共和国', -2.9, 23.6, 'Congo', 'Goma', 'Kinshasa', 'M23'],
    ['Somalia', 'ソマリア', 5, 46, 'Mogadishu', 'al-Shabaab', 'Al Shabaab'],
    ['Ethiopia', 'エチオピア', 9, 39.5, 'Tigray', 'Amhara', 'Addis Ababa'],
    ['Libya', 'リビア', 27, 17, 'Tripoli', 'Benghazi'],
    ['Mali', 'マリ', 17.5, -4, 'Bamako'],
    ['Burkina Faso', 'ブルキナファソ', 12.3, -1.6, 'Ouagadougou'],
    ['Niger', 'ニジェール', 17.6, 8, 'Niamey'],
    ['Nigeria', 'ナイジェリア', 9, 8, 'Abuja', 'Boko Haram', 'Lagos'],
    ['Chad', 'チャド', 15.4, 18.7, "N'Djamena"],
    ['Cameroon', 'カメルーン', 6, 12.3],
    ['Mozambique', 'モザンビーク', -18, 35, 'Cabo Delgado'],
    ['Central African Republic', '中央アフリカ', 6.6, 20.9, 'Bangui'],
    ['Egypt', 'エジプト', 26.8, 30.8, 'Cairo', 'Suez'],
    ['Turkey', 'トルコ', 39, 35, 'Ankara', 'Istanbul', 'Turkiye'],
    ['Armenia', 'アルメニア', 40, 45, 'Yerevan'],
    ['Azerbaijan', 'アゼルバイジャン', 40.3, 47.6, 'Baku'],
    ['Serbia', 'セルビア', 44, 20.9, 'Belgrade'],
    ['Kosovo', 'コソボ', 42.6, 20.9],
    ['Poland', 'ポーランド', 52, 19, 'Warsaw'],
    ['Belarus', 'ベラルーシ', 53.7, 28, 'Minsk'],
    ['Moldova', 'モルドバ', 47.2, 28.5, 'Transnistria'],
    ['Baltics', 'バルト三国', 56.8, 24.5, 'Lithuania', 'Latvia', 'Estonia'],
    ['United States', '米国', 39, -98, 'Pentagon', 'Washington', 'U.S.', 'US military'],
    ['United Kingdom', '英国', 54, -2, 'London', 'Britain', 'UK'],
    ['France', 'フランス', 46.5, 2.5, 'Paris'],
    ['Germany', 'ドイツ', 51, 10, 'Berlin'],
    ['Bangladesh', 'バングラデシュ', 23.7, 90.3, 'Dhaka'],
    ['Thailand', 'タイ', 15, 101, 'Bangkok'],
    ['Cambodia', 'カンボジア', 12.5, 105, 'Phnom Penh'],
    ['Indonesia', 'インドネシア', -2.5, 118, 'Jakarta', 'Papua'],
    ['Ecuador', 'エクアドル', -1.5, -78, 'Quito'],
    ['Cuba', 'キューバ', 21.5, -79.5, 'Havana'],
    ['Kenya', 'ケニア', 0.2, 37.9, 'Nairobi'],
    ['Uganda', 'ウガンダ', 1.4, 32.3, 'Kampala'],
    ['Rwanda', 'ルワンダ', -2, 29.9, 'Kigali'],
    ['Burundi', 'ブルンジ', -3.4, 29.9],
    ['Algeria', 'アルジェリア', 28, 2.6, 'Algiers'],
    ['Jordan', 'ヨルダン', 31.2, 36.5, 'Amman'],
    ['Qatar', 'カタール', 25.3, 51.2, 'Doha'],
    ['Greenland', 'グリーンランド', 72, -40],
    ['Panama', 'パナマ', 8.5, -80, 'Panama Canal'],
    ['Guyana', 'ガイアナ', 5, -59, 'Essequibo'],
  ];
  const ALIASES = [];
  for (const c of COUNTRIES) {
    const [name, jp, lat, lon, ...extra] = c;
    for (const a of [name, ...extra]) {
      const s = a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      ALIASES.push({ re: new RegExp('(^|[^A-Za-z])' + s + '(?![A-Za-z])', /^[A-Z.]+$/.test(a) ? '' : 'i'), len: a.length, c: { name, jp, lat, lon } });
    }
  }
  ALIASES.sort((a, b) => b.len - a.len);

  function geocodeTitle(title) {
    if (!title) return null;
    for (const a of ALIASES) if (a.re.test(title)) return a.c;
    return null;
  }

  const ev = (o) => Object.assign({ id: '', src: '', cat: 'disaster', title: '', lat: null, lon: null, time: 0, sev: 0.2, url: '', place: '', kind: '' }, o);

  function parseUSGS(j) {
    return ((j && j.features) || []).map((f) => {
      const p = f.properties || {}, g = (f.geometry && f.geometry.coordinates) || [];
      const mag = num(p.mag) || 0;
      const sev = clamp((mag - 4) / 3.5 + (p.tsunami ? 0.1 : 0), 0, 1);
      return ev({ id: 'usgs:' + f.id, src: 'USGS', cat: 'disaster', kind: '地震', title: `M${mag.toFixed(1)} 地震 — ${p.place || ''}`,
        lat: num(g[1]), lon: num(g[0]), time: num(p.time) || 0, sev, url: p.url || '', place: p.place || '' });
    });
  }

  const GDACS_KIND = { EQ: '地震', TC: '熱帯低気圧', FL: '洪水', VO: '火山', DR: '干ばつ', WF: '山火事', TS: '津波' };
  const ALERT_SEV = { red: 0.9, orange: 0.6, green: 0.25 };
  function parseGDACS(j) {
    const out = [];
    for (const f of (j && j.features) || []) {
      if (!f.geometry || f.geometry.type !== 'Point') continue;
      const p = f.properties || {}, g = f.geometry.coordinates || [];
      const t = p.eventtype || '';
      out.push(ev({ id: 'gdacs:' + t + p.eventid, src: 'GDACS', cat: t === 'DR' ? 'food' : 'disaster', kind: GDACS_KIND[t] || t,
        title: `${GDACS_KIND[t] || t}［${p.alertlevel || '?'}］${p.name || p.eventname || ''}`,
        lat: num(g[1]), lon: num(g[0]), time: Date.parse(p.fromdate) || 0,
        sev: ALERT_SEV[String(p.alertlevel || '').toLowerCase()] || 0.25,
        url: (p.url && p.url.report) || '', place: p.country || '' }));
    }
    return out;
  }

  const EONET = { wildfires: ['山火事', 0.3], volcanoes: ['火山', 0.5], severeStorms: ['暴風雨', 0.5], floods: ['洪水', 0.45],
    earthquakes: ['地震', 0.4], landslides: ['地すべり', 0.4], drought: ['干ばつ', 0.5], dustHaze: ['砂塵', 0.15],
    seaLakeIce: ['海氷', 0.1], snow: ['大雪', 0.25], tempExtremes: ['異常気温', 0.35], manmade: ['人為災害', 0.4], waterColor: ['水質', 0.1] };
  function parseEONET(j) {
    const out = [];
    for (const e of (j && j.events) || []) {
      const cid = (e.categories && e.categories[0] && e.categories[0].id) || '';
      const [kind, sev] = EONET[cid] || ['自然現象', 0.2];
      const pts = (e.geometry || []).filter((g) => g.type === 'Point');
      const last = pts[pts.length - 1];
      out.push(ev({ id: 'eonet:' + e.id, src: 'NASA EONET', cat: cid === 'drought' ? 'food' : 'disaster', kind,
        title: `${kind} — ${e.title || ''}`, lat: last ? num(last.coordinates[1]) : null, lon: last ? num(last.coordinates[0]) : null,
        time: last ? Date.parse(last.date) || 0 : 0, sev, url: e.link || '' }));
    }
    return out;
  }

  function parseReliefWeb(j) {
    return ((j && j.data) || []).map((d) => {
      const f = d.fields || {};
      const type = (f.primary_type && f.primary_type.name) || (f.type && f.type[0] && f.type[0].name) || '';
      const pc = f.primary_country || (f.country && f.country[0]) || {};
      const loc = pc.location || {};
      const cat = /epidemic|complex/i.test(type) ? 'humanitarian' : /drought|insect|food/i.test(type) ? 'food' : 'disaster';
      let sev = f.status === 'alert' ? 0.7 : f.status === 'ongoing' ? 0.5 : 0.4;
      if (/epidemic/i.test(type)) sev = Math.max(sev, 0.6);
      return ev({ id: 'rw:' + d.id, src: 'ReliefWeb', cat, kind: type || '人道危機', title: f.name || '',
        lat: num(loc.lat), lon: num(loc.lon), time: Date.parse(f.date && (f.date.event || f.date.created)) || 0,
        sev, url: f.url || '', place: pc.name || '' });
    });
  }

  function parseGdeltDate(s) {
    const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(s || '');
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : 0;
  }

  function parseGDELTArticles(j, cat) {
    const seen = new Set(), out = [];
    for (const a of (j && j.articles) || []) {
      if (!a.url || seen.has(a.url)) continue;
      seen.add(a.url);
      const c = geocodeTitle(a.title);
      out.push(ev({ id: 'gdelt:' + a.url, src: 'GDELT', cat: cat || 'conflict', kind: 'ニュース', title: a.title || '',
        lat: c ? c.lat + (Math.random() - 0.5) * 1.5 : null, lon: c ? c.lon + (Math.random() - 0.5) * 1.5 : null,
        time: parseGdeltDate(a.seendate), sev: 0.45, url: a.url, place: c ? c.name : '', placeJp: c ? c.jp : '' }));
    }
    return out;
  }

  function parseGDELTTimeline(j) {
    const data = (j && j.timeline && j.timeline[0] && j.timeline[0].data) || [];
    const series = data.map((d) => (num(d.norm) ? num(d.value) / num(d.norm) : num(d.value) || 0));
    if (!series.length) return { ratio: null, series: [] };
    const avg = (a) => a.reduce((s, x) => s + x, 0) / (a.length || 1);
    const all = avg(series), recent = avg(series.slice(-Math.max(1, Math.floor(series.length / 4))));
    return { ratio: all > 0 ? recent / all : null, series };
  }

  function parseKp(j) {
    if (!Array.isArray(j) || !j.length) return { kp: null, series: [] };
    let series;
    if (Array.isArray(j[0])) series = j.slice(1).map((r) => num(r[1])).filter((v) => v != null);
    else series = j.map((r) => num(r.estimated_kp) != null ? num(r.estimated_kp) : num(r.kp_index != null ? r.kp_index : r.Kp)).filter((v) => v != null);
    return { kp: series.length ? series[series.length - 1] : null, series };
  }

  const volScore = (r) => (r == null ? null : clamp((r - 0.5) * 66));
  function mix(parts) {
    const v = parts.filter((x) => x != null);
    return v.length ? Math.round(v.reduce((s, x) => s + x, 0) / v.length) : null;
  }

  function scoreDomains(state) {
    const evs = state.events || [], r = state.ratios || {}, m = state.markets || {};
    // sum of squared severities of the N most severe events: many minor events cannot saturate a domain
    const sum = (cat, n) => evs.filter((e) => e.cat === cat).map((e) => (e.sev || 0) ** 2)
      .sort((a, b) => b - a).slice(0, n).reduce((s, x) => s + x, 0);
    const conflictGeo = evs.filter((e) => e.cat === 'conflict' && e.lat != null).length;
    const mk = [m.btcChg, m.jpyChg].some((x) => x != null) ? clamp(Math.abs(m.btcChg || 0) * 5 + Math.abs(m.jpyChg || 0) * 30) : null;
    return {
      disaster: Math.round(sat(sum('disaster', 25), 6)),
      conflict: mix([sat(conflictGeo, 25), volScore(r.conflict)]),
      food: mix([sat(sum('food', 10), 1.5), volScore(r.food)]),
      economy: mix([volScore(r.economy), mk]),
      space: state.kp == null ? null : Math.round(clamp(((state.kp - 2) / 7) * 100)),
      humanitarian: mix([sat(sum('humanitarian', 15), 2.5), volScore(r.health)]),
    };
  }

  const LEVELS = ['平常', '注意', '警戒', '危険', '危機'];
  function composite(scores) {
    const v = Object.values(scores).filter((x) => x != null);
    if (!v.length) return { score: null, level: 0, label: '—' };
    const mean = v.reduce((s, x) => s + x, 0) / v.length;
    const score = Math.round(0.6 * mean + 0.4 * Math.max(...v));
    const level = score < 20 ? 0 : score < 40 ? 1 : score < 60 ? 2 : score < 80 ? 3 : 4;
    return { score, level, label: LEVELS[level] };
  }

  return { esc, clamp, geocodeTitle, parseUSGS, parseGDACS, parseEONET, parseReliefWeb, parseGDELTArticles,
    parseGDELTTimeline, parseKp, scoreDomains, composite, volScore, LEVELS, COUNTRIES };
});
