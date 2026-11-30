// Pure-logic tests. Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const N = require('../src/ingest/normalize.js');
const D = require('../src/ingest/detect.js');
const P = require('../src/ingest/parsers.js');
const { categorize, CATS, CAT_INDEX, DICT_SIZE } = await import('../src/model/categories.js');
const { aggregate, energyAt, topAt, weekStartOf, WEEK } = await import('../src/model/aggregate.js');
const { layoutModel, sigmaFor } = await import('../src/model/layout.js');
const { generateSample, DENYLIST, SAMPLE_END, SAMPLE_START } = await import('../src/model/sample.js');
const { Heightfield, TERRAIN } = await import('../src/terrain/heightfield.js');
const { fnv1a } = await import('../src/util/rng.js');

// ---------------- normalize ----------------
test('normalizeUrl: schemes, hosts, prefixes, aliases', () => {
  const cases = [
    ['https://www.google.co.uk/search?q=x', 'google.com'],
    ['https://www.google.com.bd/', 'google.com'],
    ['https://m.youtube.com/watch?v=1', 'youtube.com'],
    ['https://youtu.be/abc', 'youtube.com'],
    ['https://t.co/xyz', 'x.com'],
    ['https://twitter.com/a/status/1', 'x.com'],
    ['https://www.amazon.de/dp/1', 'amazon.com'],
    ['https://news.bbc.co.uk/story', 'bbc.co.uk'],
    ['https://cs.ox.ac.uk/', 'ox.ac.uk'],
    ['https://sub.example.com.au/x', 'example.com.au'],
    ['https://mail.google.com/mail', 'google.com'],
    ['https://en.wikipedia.org/wiki/X', 'wikipedia.org'],
    ['https://amp.example.org/a', 'example.org'],
    ['https://mobile.example.org/a', 'example.org'],
    ['https://WWW.GitHub.COM:8443/a?b#c', 'github.com'],
    ['https://user:pw@www.example.net/', 'example.net'],
    ['https://www.buet.ac.bd/', 'buet.ac.bd'],
    ['https://www.mof.gov.bd/', 'mof.gov.bd'],
    ['https://xn--mgbh0fb.xn--kgbechtv/', 'xn--mgbh0fb.xn--kgbechtv'],
    ['https://my_site.blogspot.com/', 'blogspot.com'],
  ];
  for (const [u, want] of cases) assert.equal(N.normalizeUrl(u), want, u);
  const drops = ['http://localhost:3000/x', 'https://192.168.1.5/', 'http://127.0.0.1/', 'chrome-extension://abc/p.html',
    'file:///x.pdf', 'ftp://example.org/x', 'about:blank', 'chrome://settings', 'https://printer.local/', 'http://intranet/', 'https://[::1]/', '', null,
    'http://<img src=x onerror=alert(1)>.com/a', 'https://"><svg onload=1>.org/', 'https://a..b.com/', 'https://bad host.com/'];
  for (const u of drops) assert.equal(N.normalizeUrl(u), null, String(u));
});

test('registrableDomain handles multi-part suffixes', () => {
  assert.equal(N.registrableDomain('a.b.c.example.co.uk'), 'example.co.uk');
  assert.equal(N.registrableDomain('a.b.example.com'), 'example.com');
  assert.equal(N.registrableDomain('example.com'), 'example.com');
  for (const s of ['co.uk', 'ac.uk', 'com.au', 'co.in', 'com.bd', 'ac.bd', 'gov.bd', 'co.jp', 'com.br', 'co.nz', 'com.sg', 'com.my', 'co.za'])
    assert.ok(N.MULTI_SUFFIX.has(s), s);
});

// ---------------- categories ----------------
test('categorize: dictionary, tld and keyword rules, 9 categories', () => {
  assert.equal(CATS.length, 9);
  assert.ok(DICT_SIZE >= 150, 'dictionary ~150+ entries, got ' + DICT_SIZE);
  const id = (d) => CATS[categorize(d)].id;
  assert.equal(id('github.com'), 'dev');
  assert.equal(id('youtube.com'), 'video');
  assert.equal(id('reddit.com'), 'social');
  assert.equal(id('bbc.com'), 'news');
  assert.equal(id('amazon.com'), 'shop');
  assert.equal(id('notion.so'), 'work');
  assert.equal(id('openstreetmap.org'), 'maps');
  assert.equal(id('wikipedia.org'), 'learn');
  assert.equal(id('mit.edu'), 'learn');
  assert.equal(id('buet.ac.bd'), 'learn');
  assert.equal(id('dhaka.gov.bd'), 'news');
  assert.equal(id('somenewsportal.net'), 'news');
  assert.equal(id('qwertyzzz.io'), 'other');
});

// ---------------- aggregate ----------------
function mkVisits(list, domains) {
  list.sort((a, b) => a[0] - b[0]);
  return {
    t: Float64Array.from(list.map((x) => x[0])), di: Uint16Array.from(list.map((x) => x[1])),
    dur: Float32Array.from(list.map((x) => x[2])), domains,
  };
}
test('aggregate: weekly buckets + exponential decay (tau 21 d) + normalisation', () => {
  const mon = Date.UTC(2026, 0, 5) / 1000; // a Monday
  assert.equal(weekStartOf(mon + 3 * 86400 + 500), mon);
  const L = [];
  for (let i = 0; i < 4; i++) L.push([mon + i * 3600 * 5, 0, 60]); // 4 visits x 1 min in week 0 (spread, no rabbit)
  for (let w = 1; w < 6; w++) L.push([mon + w * WEEK + 100, 1, 60], [mon + w * WEEK + 5000, 1, 60], [mon + w * WEEK + 9000, 1, 60]);
  L.push([mon + 5 * WEEK + 200, 0, 60], [mon + 5 * WEEK + 8000, 0, 60]); // so domain 0 has >=3 visits
  const m = aggregate(mkVisits(L, ['a.com', 'b.com']), { nowSec: mon + 6 * WEEK, minVisits: 3 });
  assert.equal(m.weeks, 6);
  const a = m.slots.find((s) => s.name === 'a.com'), b = m.slots.find((s) => s.name === 'b.com');
  const decay = Math.exp(-7 / 21);
  assert.ok(Math.abs(a.M[0] - 4) < 1e-5);
  assert.ok(Math.abs(a.E[0] - 4) < 1e-5);
  assert.ok(Math.abs(a.E[1] - 4 * decay) < 1e-4, 'E[1] = E[0]*decay when no new minutes');
  assert.ok(Math.abs(a.E[4] - 4 * decay ** 4) < 1e-4);
  assert.ok(Math.abs(b.E[2] - (3 * decay + 3)) < 1e-4);
  // global normalisation: maxE is the true max over all slots/weeks
  const all = m.slots.flatMap((s) => [...s.E]);
  assert.equal(m.maxE, Math.max(...all));
  // slider lerp
  assert.ok(Math.abs(energyAt(m, m.slots.indexOf(b), 2.5) - (b.E[2] + b.E[3]) / 2) < 1e-4);
  assert.equal(energyAt(m, m.slots.indexOf(b), 99), b.E[5]);
});

test('aggregate: rabbit holes (>=12 visits, >=25 min, one session) weight minutes x1.6', () => {
  const t0 = Date.UTC(2026, 2, 2, 20) / 1000;
  const mk = (n, gap) => {
    const L = [];
    for (let i = 0; i < n; i++) L.push([t0 + i * gap, 0, 60]);
    // filler on a second domain far away in time (>20 min gap => separate session)
    for (let i = 0; i < 4; i++) L.push([t0 + 86400 + i * 100, 1, 60]);
    return aggregate(mkVisits(L, ['hole.com', 'other.com']), { nowSec: t0 + 3 * 86400 });
  };
  const yes = mk(15, 180); // 15 visits over 42 min
  const s = yes.slots.find((x) => x.name === 'hole.com');
  assert.equal(s.rabbit.count, 1);
  assert.ok(Math.abs(s.minutes - 15) < 1e-6);
  assert.ok(Math.abs(s.M.reduce((a, b) => a + b, 0) - 15 * 1.6) < 1e-4, 'weighted x1.6');
  assert.ok(Math.abs(s.rabbit.score - 15 * Math.log2(1 + 42)) < 1e-6);
  assert.equal(yes.holes.filter((h) => h.kind === 'domain').length, 1);
  const fewVisits = mk(11, 300); // 11 visits: too few
  assert.equal(fewVisits.slots.find((x) => x.name === 'hole.com').rabbit.count, 0);
  const tooShort = mk(14, 60); // 14 visits over 13 min: too short
  assert.equal(tooShort.slots.find((x) => x.name === 'hole.com').rabbit.count, 0);
  const gaps = mk(14, 25 * 60); // 25 min gaps split sessions
  assert.equal(gaps.slots.find((x) => x.name === 'hole.com').rabbit.count, 0);
});

test('aggregate: <3 visit domains fold into category long-tail; old data falls back to full range', () => {
  const base = Date.UTC(2019, 4, 6) / 1000;
  const L = [];
  for (let i = 0; i < 5; i++) L.push([base + i * 1000, 0, 30]);
  L.push([base + 9000, 1, 30]); // rare, github-like dev domain
  L.push([base + 9500, 2, 30]);
  const m = aggregate(mkVisits(L, ['big.com', 'tiny-code.dev', 'tinier.dev']), { nowSec: Date.UTC(2026, 10, 30) / 1000 });
  assert.equal(m.fellBack, true);
  assert.equal(m.slots.filter((s) => !s.isTail).length, 1);
  const tails = m.slots.filter((s) => s.isTail);
  assert.ok(tails.length >= 1);
  assert.equal(tails.reduce((a, s) => a + s.folded, 0), 2);
  const recent = aggregate(mkVisits(L, ['big.com', 'tiny-code.dev', 'tinier.dev']), { nowSec: base + 86400 });
  assert.equal(recent.fellBack, false);
});

// ---------------- sample ----------------
const sampleV = generateSample();
const sampleM = aggregate(sampleV, { nowSec: SAMPLE_END, keepDays: 400 });
const idx = (n) => sampleM.slots.findIndex((s) => s.name === n);
const argmax = (arr) => arr.reduce((bi, v, i, a) => (v > a[bi] ? i : bi), 0);

test('sample: size, denylist, domain count, determinism, date range', () => {
  assert.ok(sampleV.t.length > 33000 && sampleV.t.length < 42000, 'visits ~38k, got ' + sampleV.t.length);
  assert.ok(sampleV.domains.length >= 50 && sampleV.domains.length <= 60, 'domains ~55, got ' + sampleV.domains.length);
  for (const d of sampleV.domains) assert.ok(!DENYLIST.test(d), 'denylist matched ' + d);
  assert.equal(DENYLIST.source, '(bet|casino|wine|beer|vodka|whisk|brew|liquor|porn|xxx|dating)');
  assert.ok(sampleV.t[0] >= SAMPLE_START && sampleV.t[sampleV.t.length - 1] <= SAMPLE_END);
  assert.equal(new Date(SAMPLE_END * 1000).toISOString().slice(0, 10), '2026-11-29');
  assert.equal(sampleM.weeks, 26);
  const again = generateSample();
  assert.equal(again.t.length, sampleV.t.length);
  assert.equal(fnv1a(Array.from(again.t.slice(0, 5000)).join(',')), fnv1a(Array.from(sampleV.t.slice(0, 5000)).join(',')));
  assert.deepEqual(Array.from(again.di.slice(0, 2000)), Array.from(sampleV.di.slice(0, 2000)));
  for (const need of ['google.com', 'youtube.com', 'wikipedia.org', 'github.com', 'threejs.org', 'claude.ai', 'openstreetmap.org', 'devpost.com'])
    assert.ok(sampleV.domains.includes(need), need);
});

test('sample story arcs: astronomy peaks wk 9-10 and erodes by wk 16', () => {
  const E = sampleM.slots[idx('nasa.gov')].E;
  const peak = argmax([...E]);
  assert.ok(peak >= 8 && peak <= 9, 'nasa peak week index (0-based) ' + peak); // weeks 9-10, 1-based
  assert.ok(E[15] < 0.25 * E[peak], `eroded by wk16: ${E[15]} vs ${E[peak]}`);
  const esa = sampleM.slots[idx('esa.int')].E;
  assert.ok(esa[15] < 0.25 * esa[argmax([...esa])]);
  const rabbit = sampleM.holes.filter((h) => h.kind === 'domain' && h.name === 'nasa.gov' && h.spanMin >= 100);
  assert.ok(rabbit.length >= 2, 'two 2-3h astronomy sessions');
  assert.ok(sampleM.slots[idx('nasa.gov')].rabbit.sharp > 0.3, 'astronomy is a sharp peak');
});

test('sample story arcs: three.js learning, exam season, trip, hackathon crunch', () => {
  const three = sampleM.slots[idx('threejs.org')].E;
  const tp = argmax([...three]);
  assert.ok(tp >= 2 && tp <= 6, 'three.js peak ' + tp);
  assert.ok(sampleM.holes.filter((h) => h.name === 'threejs.org' && h.kind === 'domain').length >= 3, '3 night rabbit holes');
  const cour = sampleM.slots[idx('coursera.org')].E;
  assert.ok(argmax([...cour]) >= 12 && argmax([...cour]) <= 17);
  const reddit = sampleM.slots[idx('reddit.com')].E;
  assert.ok(reddit[15] < reddit[5] * 0.8, 'social drops during exams');
  const booking = sampleM.slots[idx('booking.com')].E;
  assert.ok(argmax([...booking]) >= 18 && argmax([...booking]) <= 20);
  const top = topAt(sampleM, 25, 8).map(([s]) => sampleM.slots[s].name);
  for (const d of ['devpost.com', 'vercel.com', 'claude.ai', 'github.com', 'chatgpt.com']) assert.ok(top.includes(d), `${d} in final top 8: ${top}`);
  const tallest = topAt(sampleM, 25, 1)[0][0];
  assert.ok(['github.com', 'claude.ai', 'devpost.com', 'chatgpt.com', 'youtube.com'].includes(sampleM.slots[tallest].name));
});

// ---------------- layout ----------------
test('layout: deterministic, seeded by sorted domains, largest category at centre, in bounds', () => {
  const a = layoutModel(sampleM), b = layoutModel(sampleM);
  assert.equal(a.seed, b.seed);
  assert.deepEqual(Array.from(a.x), Array.from(b.x));
  assert.deepEqual(Array.from(a.z), Array.from(b.z));
  const names = sampleM.slots.filter((s) => !s.isTail).map((s) => s.name).sort();
  assert.equal(a.seed, fnv1a(names.join('|')));
  assert.equal(a.cats[0].x, 0); assert.equal(a.cats[0].z, 0);
  const biggest = [...sampleM.catMinutes].indexOf(Math.max(...sampleM.catMinutes));
  assert.equal(a.cats[0].id, biggest);
  for (let i = 0; i < sampleM.slots.length; i++) {
    assert.ok(Math.hypot(a.x[i], a.z[i]) <= 420, 'in bounds ' + sampleM.slots[i].name);
    assert.ok(a.sigma[i] >= 18 && a.sigma[i] <= 70);
  }
  assert.equal(sigmaFor(0), 18); assert.equal(sigmaFor(1e9), 70);
  // different data => different layout
  const m2 = aggregate(generateSample(), { nowSec: SAMPLE_END, keepDays: 400, maxDomains: 30 });
  assert.notEqual(layoutModel(m2).seed, a.seed);
});

// ---------------- heightfield ----------------
test('heightfield: stamps blend, peak <= 180, erodes over time, deterministic, fast update', () => {
  const L = layoutModel(sampleM);
  const hf = new Heightfield(sampleM, L, 160);
  const nasa = idx('nasa.gov');
  hf.setTime(9); hf.advance(0, true);
  const hAt = (slot) => hf.heightAt(L.x[slot], L.z[slot]);
  const early = hAt(nasa);
  let mx = 0; for (const v of hf.cur) mx = Math.max(mx, v);
  assert.ok(mx <= TERRAIN.maxHeight, 'max height ' + mx);
  hf.setTime(sampleM.weeks - 1); hf.advance(0, true);
  const late = hAt(nasa);
  assert.ok(early - late > 20, `nasa peak erodes: ${early} -> ${late}`);
  const gh = idx('github.com');
  assert.ok(hAt(gh) > 60, 'github tall at the end');
  // water level exists: ocean around the island
  assert.ok(hf.heightAt(-495, -495) < TERRAIN.water);
  const t0 = performance.now();
  for (let i = 0; i < 20; i++) hf.setTime(10 + i * 0.3);
  const per = (performance.now() - t0) / 20;
  assert.ok(per < 15, 'setTime ms ' + per);
  const hf2 = new Heightfield(sampleM, L, 160);
  assert.deepEqual(Array.from(hf2.base.slice(0, 4000)), Array.from(hf.base.slice(0, 4000)));
  // tween moves toward target and converges
  hf.setTime(3); let steps = 0; while (hf.advance(1 / 60)) steps++;
  assert.ok(steps > 5 && steps < 120, 'tween steps ' + steps);
});

// ---------------- parsers + fixtures ----------------
const EXP = JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures/expected.json'), 'utf8'));
const initSqlJs = require('../vendor/sqljs/sql-wasm.js');
let SQLp;
const getSQL = () => (SQLp ||= initSqlJs({ locateFile: (f) => path.join(ROOT, 'vendor/sqljs', f) }));
const blobOf = (name) => new Blob([fs.readFileSync(path.join(ROOT, 'fixtures', name))]);
const countBy = (v) => {
  const c = {};
  for (let i = 0; i < v.t.length; i++) c[v.domains[v.di[i]]] = (c[v.domains[v.di[i]]] || 0) + 1;
  return c;
};

test('Chrome History: epoch conversion, domains, durations, filtering', async () => {
  const e = EXP.chrome;
  const r = await P.parseHistoryFile(blobOf(e.file), getSQL);
  assert.equal(r.meta.format, 'chrome');
  assert.equal(r.t.length, e.kept);
  assert.equal(r.t[0], e.first, 'first visit unix time (sub-second precision dropped by SQL, exact seconds)');
  assert.equal(r.t[r.t.length - 1], e.last);
  assert.equal(new Date(r.t[0] * 1000).toISOString(), '2026-10-05T10:00:00.000Z');
  assert.deepEqual(countBy(r), e.domains);
  assert.equal(r.domains[r.di[0]], e.firstDomain);
  assert.equal(r.dur[0], e.firstDur);
  assert.ok(r.dur.every((d) => d > 0 && d <= 1800), 'durations filled and capped');
  for (let i = 1; i < r.t.length; i++) assert.ok(r.t[i] >= r.t[i - 1], 'sorted');
  assert.ok(!r.domains.some((d) => /localhost|192\.168|ignored|extension/.test(d)));
});

test('Firefox places.sqlite: microsecond unix epoch, aliases', async () => {
  const e = EXP.firefox;
  const r = await P.parseHistoryFile(blobOf(e.file), getSQL);
  assert.equal(r.meta.format, 'firefox');
  assert.equal(r.t.length, e.kept);
  assert.equal(r.t[0], e.first);
  assert.equal(r.t[r.t.length - 1], e.last);
  assert.equal(new Date(r.t[0] * 1000).toISOString(), '2023-03-14T09:00:00.000Z');
  assert.deepEqual(countBy(r), e.domains);
});

test('Takeout JSON: Browser History wrapper, descending input sorted ascending', async () => {
  const e = EXP.takeout;
  const r = await P.parseHistoryFile(blobOf(e.file), getSQL);
  assert.equal(r.meta.format, 'takeout');
  assert.equal(r.t.length, e.kept);
  assert.equal(r.t[0], e.first);
  assert.equal(r.t[r.t.length - 1], e.last);
  assert.deepEqual(countBy(r), e.domains);
  for (let i = 1; i < r.t.length; i++) assert.ok(r.t[i] >= r.t[i - 1]);
  // top-level array form
  const arr = JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures', e.file), 'utf8'))['Browser History'];
  const r2 = await P.parseHistoryFile(new Blob([JSON.stringify(arr)]), getSQL);
  assert.equal(r2.t.length, e.kept);
});

test('error codes: NOT_HISTORY, LOCKED_OR_EMPTY, PARSE_FAILED, TOO_BIG', async () => {
  const code = async (blob) => { try { await P.parseHistoryFile(blob, getSQL); return 'OK'; } catch (e) { return e.code; } };
  assert.equal(await code(blobOf('not-history.txt')), 'NOT_HISTORY');
  assert.equal(await code(blobOf('other.sqlite')), 'NOT_HISTORY');
  assert.equal(await code(blobOf('json-not-history.json')), 'NOT_HISTORY');
  assert.equal(await code(blobOf('empty-history')), 'LOCKED_OR_EMPTY');
  assert.equal(await code(blobOf('broken.json')), 'PARSE_FAILED');
  assert.equal(await code(new Blob([])), 'NOT_HISTORY');
  // truncated SQLite (header only): looks locked/corrupt
  const head = fs.readFileSync(path.join(ROOT, 'fixtures/chrome-history-tiny')).subarray(0, 100);
  assert.equal(await code(new Blob([head])), 'LOCKED_OR_EMPTY');
  // size limits (fake blobs that only report a large size)
  const fakeBig = (size, header) => ({ size, slice: () => ({ arrayBuffer: async () => Uint8Array.from(header).buffer }), arrayBuffer: async () => { throw new Error('must not read'); }, text: async () => { throw new Error('must not read'); } });
  assert.equal(await code(fakeBig(601 * 1024 * 1024, Buffer.from('SQLite format 3\0'))), 'TOO_BIG');
  assert.equal(await code(fakeBig(201 * 1024 * 1024, Buffer.from('{"Browser History":[]}'))), 'TOO_BIG');
  assert.equal(D.detectFormat(Buffer.from('[{"a":1}]')), 'json');
  assert.equal(D.detectFormat(Buffer.from('hello')), null);
});

test('parse -> aggregate -> layout end to end on Chrome fixture', async () => {
  const r = await P.parseHistoryFile(blobOf(EXP.chrome.file), getSQL);
  const m = aggregate(r, { nowSec: EXP.chrome.last + 86400 * 20 });
  assert.equal(m.weeks, 1 + Math.floor((EXP.chrome.last - weekStartOf(EXP.chrome.first)) / WEEK));
  assert.equal(m.slots.filter((s) => !s.isTail).length, 6);
  const L = layoutModel(m);
  assert.equal(L.cats.length, new Set(m.slots.map((s) => s.cat)).size);
});
