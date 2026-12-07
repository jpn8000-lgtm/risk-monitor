const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/core.js');

test('parseUSGS maps magnitude to severity and keeps coords', () => {
  const ev = C.parseUSGS({ features: [
    { id: 'a', properties: { mag: 7.1, place: '10 km S of X', time: 1000, url: 'u', tsunami: 1 }, geometry: { coordinates: [140, 35, 10] } },
    { id: 'b', properties: { mag: 4.6, place: 'Y', time: 2000, url: 'u2' }, geometry: { coordinates: [10, 20, 5] } },
  ] });
  assert.equal(ev.length, 2);
  assert.equal(ev[0].lat, 35); assert.equal(ev[0].lon, 140);
  assert.equal(ev[0].cat, 'disaster');
  assert.ok(ev[0].sev > 0.85, 'M7.1 + tsunami is severe');
  assert.ok(ev[1].sev < 0.3);
  assert.match(ev[0].title, /M7\.1/);
});

test('parseGDACS uses alert level, skips non-point', () => {
  const ev = C.parseGDACS({ features: [
    { properties: { eventid: 1, eventtype: 'TC', alertlevel: 'Red', name: 'Storm A', fromdate: '2026-12-01T00:00:00', url: { report: 'r' }, country: 'Japan' }, geometry: { type: 'Point', coordinates: [139, 36] } },
    { properties: { eventid: 2, eventtype: 'DR', alertlevel: 'Orange', name: 'Drought B', fromdate: '2026-11-01T00:00:00', country: 'Kenya' }, geometry: { type: 'Point', coordinates: [37, 0] } },
    { properties: { eventid: 3, eventtype: 'FL', alertlevel: 'Green' }, geometry: { type: 'Polygon', coordinates: [] } },
  ] });
  assert.equal(ev.length, 2);
  assert.equal(ev[0].sev, 0.9);
  assert.equal(ev[1].cat, 'food', 'droughts count as food risk');
  assert.equal(ev[1].sev, 0.6);
});

test('parseEONET takes last geometry point', () => {
  const ev = C.parseEONET({ events: [{ id: 'E1', title: 'Fire', link: 'l', categories: [{ id: 'wildfires' }],
    geometry: [{ date: '2026-12-01T00:00:00Z', type: 'Point', coordinates: [1, 2] }, { date: '2026-12-02T00:00:00Z', type: 'Point', coordinates: [3, 4] }] }] });
  assert.equal(ev[0].lon, 3); assert.equal(ev[0].lat, 4);
  assert.equal(ev[0].time, Date.parse('2026-12-02T00:00:00Z'));
});

test('parseReliefWeb reads v1/v2 shapes, epidemic -> humanitarian', () => {
  const ev = C.parseReliefWeb({ data: [{ id: 9, fields: { name: 'Cholera Outbreak', status: 'alert', url: 'x',
    primary_type: { name: 'Epidemic' }, primary_country: { name: 'Sudan', location: { lat: 15, lon: 30 } }, date: { created: '2026-12-01T00:00:00+00:00' } } }] });
  assert.equal(ev[0].cat, 'humanitarian');
  assert.equal(ev[0].lat, 15);
  assert.ok(ev[0].sev >= 0.6);
});

test('geocodeTitle finds country, else null', () => {
  assert.equal(C.geocodeTitle('Missile strike hits Kyiv suburbs in Ukraine').name, 'Ukraine');
  assert.equal(C.geocodeTitle('Weather is nice'), null);
});

test('parseGDELTArticles geocodes and dedupes by url', () => {
  const ev = C.parseGDELTArticles({ articles: [
    { url: 'a', title: 'Airstrike in Sudan kills dozens', seendate: '20261201T120000Z', domain: 'd' },
    { url: 'a', title: 'Airstrike in Sudan kills dozens', seendate: '20261201T120000Z', domain: 'd' },
    { url: 'b', title: 'Generic war analysis', seendate: '20261201T130000Z', domain: 'd' },
  ] }, 'conflict');
  assert.equal(ev.length, 2);
  assert.equal(ev[0].place, 'Sudan');
  assert.equal(ev[1].lat, null);
  assert.equal(ev[0].time, Date.UTC(2026, 11, 1, 12));
});

test('parseGDELTTimeline returns recent/overall ratio', () => {
  const data = [];
  for (let i = 0; i < 40; i++) data.push({ value: i < 30 ? 10 : 30, norm: 1000 });
  const r = C.parseGDELTTimeline({ timeline: [{ data }] });
  assert.ok(r.ratio > 1.5 && r.ratio < 3);
  assert.equal(r.series.length, 40);
  assert.equal(C.parseGDELTTimeline({}).ratio, null);
});

test('parseKp handles object and array formats', () => {
  assert.equal(C.parseKp([{ time_tag: 't', kp_index: 3 }, { time_tag: 't2', kp_index: 6, estimated_kp: 6.33 }]).kp, 6.33);
  assert.equal(C.parseKp([['time_tag', 'Kp'], ['t', '2.33'], ['t2', '4.00']]).kp, 4);
});

test('scoreDomains and composite levels', () => {
  const s = C.scoreDomains({ events: [], kp: 9, ratios: {}, markets: {} });
  assert.equal(s.space, 100);
  assert.equal(s.disaster, 0);
  const calm = C.composite({ disaster: 0, conflict: 0, food: 0, economy: 0, space: 0, humanitarian: 0 });
  assert.equal(calm.level, 0);
  const hot = C.composite({ disaster: 95, conflict: 90, food: 90, economy: 90, space: 90, humanitarian: 90 });
  assert.equal(hot.level, 4);
  const many = Array.from({ length: 30 }, (_, i) => ({ cat: 'disaster', sev: 0.9, id: i }));
  assert.ok(C.scoreDomains({ events: many, ratios: {}, markets: {} }).disaster > 80);
});

test('esc escapes markup', () => {
  assert.equal(C.esc('<b a="1">&\''), '&lt;b a=&quot;1&quot;&gt;&amp;&#39;');
});

test('many low-severity events do not saturate disaster score', () => {
  const fires = Array.from({ length: 300 }, (_, i) => ({ cat: 'disaster', sev: 0.3, id: i }));
  const d = C.scoreDomains({ events: fires, ratios: {}, markets: {} }).disaster;
  assert.ok(d < 45, 'got ' + d);
});
