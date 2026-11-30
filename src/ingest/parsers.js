/* Chrome/Edge, Firefox and Google Takeout history parsers. UMD so the Worker, tests and page can share it.
   All parsing is local; nothing is sent anywhere. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./normalize.js'), require('./detect.js'));
  } else root.ChronoParsers = factory(root.ChronoNormalize, root.ChronoDetect);
})(typeof self !== 'undefined' ? self : this, function (N, D) {
  'use strict';
  const { ChronoError, LIMITS } = D;

  // ---- Sink: collects (t, domain, dur) triples, sorts if needed, fills in missing durations ----
  class Sink {
    constructor() {
      this.cap = 1 << 16;
      this.t = new Float64Array(this.cap);
      this.d = new Uint32Array(this.cap);
      this.dur = new Float32Array(this.cap);
      this.n = 0;
      this.ids = new Map();
      this.names = [];
      this.counts = [];
      this.sorted = true;
      this.rows = 0;
    }
    _grow() {
      const c = this.cap * 2;
      const t = new Float64Array(c); t.set(this.t); this.t = t;
      const d = new Uint32Array(c); d.set(this.d); this.d = d;
      const u = new Float32Array(c); u.set(this.dur); this.dur = u;
      this.cap = c;
    }
    add(tSec, url, durSec) {
      this.rows++;
      if (!(tSec > 0) || !isFinite(tSec)) return;
      const dom = N.normalizeUrl(url);
      if (!dom) return;
      let id = this.ids.get(dom);
      if (id === undefined) { id = this.names.length; this.ids.set(dom, id); this.names.push(dom); this.counts.push(0); }
      this.counts[id]++;
      if (this.n === this.cap) this._grow();
      const i = this.n++;
      if (i > 0 && tSec < this.t[i - 1]) this.sorted = false;
      this.t[i] = tSec;
      this.d[i] = id;
      this.dur[i] = durSec > 0 && isFinite(durSec) ? Math.min(durSec, 1800) : -1;
    }
    finish() {
      const n = this.n;
      let t = this.t.subarray(0, n), d = this.d.subarray(0, n), u = this.dur.subarray(0, n);
      if (!this.sorted) {
        const order = new Uint32Array(n);
        for (let i = 0; i < n; i++) order[i] = i;
        order.sort((a, b) => t[a] - t[b]);
        const t2 = new Float64Array(n), d2 = new Uint32Array(n), u2 = new Float32Array(n);
        for (let i = 0; i < n; i++) { const k = order[i]; t2[i] = t[k]; d2[i] = d[k]; u2[i] = u[k]; }
        t = t2; d = d2; u = u2;
      } else { t = t.slice(); d = d.slice(); u = u.slice(); }
      // dur = visit_duration if present, else min(gap to next, 600); gap > 30 min => 60 s
      for (let i = 0; i < n; i++) {
        if (u[i] > 0) continue;
        if (i + 1 < n) {
          const gap = t[i + 1] - t[i];
          u[i] = gap > 1800 ? 60 : Math.min(Math.max(gap, 1), 600);
        } else u[i] = 60;
      }
      // Uint16 domain index: cap at 65535 domains, folding the rarest into "(other)"
      let names = this.names;
      let di = new Uint16Array(n);
      if (names.length > 65000) {
        const order = names.map((_, i) => i).sort((a, b) => this.counts[b] - this.counts[a]);
        const remap = new Uint32Array(names.length);
        const keep = order.slice(0, 64999);
        const nn = [];
        keep.forEach((old, k) => { remap[old] = k; nn.push(names[old]); });
        nn.push('(other)');
        for (let k = 64999; k < order.length; k++) remap[order[k]] = 64999;
        for (let i = 0; i < n; i++) di[i] = remap[d[i]];
        names = nn;
      } else for (let i = 0; i < n; i++) di[i] = d[i];
      return { t, di, dur: u, domains: names };
    }
  }

  const CHROME_SQL =
    'SELECT v.visit_time/1000000 - 11644473600 AS t, u.url, v.visit_duration/1000000.0 AS dur ' +
    'FROM visits v JOIN urls u ON u.id=v.url WHERE v.visit_time>0 ORDER BY v.visit_time';
  const FIREFOX_SQL =
    'SELECT hv.visit_date/1000000 AS t, p.url FROM moz_historyvisits hv ' +
    'JOIN moz_places p ON p.id=hv.place_id WHERE hv.visit_date>0 ORDER BY hv.visit_date';

  function runQuery(db, sql, sink, hasDur, onProgress) {
    let stmt;
    try { stmt = db.prepare(sql); } catch (e) { throw new ChronoError('LOCKED_OR_EMPTY'); }
    try {
      while (stmt.step()) {
        const r = stmt.get();
        sink.add(r[0], r[1], hasDur ? r[2] : 0); // titles are never read: less memory, and no page titles touched
        if (sink.rows % 20000 === 0 && onProgress) onProgress(sink.rows);
      }
    } catch (e) {
      throw new ChronoError('LOCKED_OR_EMPTY');
    } finally { stmt.free(); }
  }

  function tableNames(db) {
    const res = db.exec("SELECT name FROM sqlite_master WHERE type='table'");
    return new Set(res.length ? res[0].values.map((r) => String(r[0])) : []);
  }

  function parseSqlite(SQL, bytes, onProgress) {
    let db;
    try { db = new SQL.Database(bytes); } catch (e) { throw new ChronoError('LOCKED_OR_EMPTY'); }
    try {
      let tables;
      try { tables = tableNames(db); } catch (e) { throw new ChronoError('LOCKED_OR_EMPTY'); }
      const sink = new Sink();
      let browser;
      if (tables.has('visits') && tables.has('urls')) {
        browser = 'chrome';
        runQuery(db, CHROME_SQL, sink, true, onProgress);
      } else if (tables.has('moz_historyvisits') && tables.has('moz_places')) {
        browser = 'firefox';
        runQuery(db, FIREFOX_SQL, sink, false, onProgress);
      } else throw new ChronoError('NOT_HISTORY');
      if (sink.n === 0) throw new ChronoError('LOCKED_OR_EMPTY');
      return { ...sink.finish(), meta: { format: browser, rows: sink.rows } };
    } finally { db.close(); }
  }

  function parseTakeout(text, onProgress) {
    let obj;
    try { obj = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text); }
    catch (e) { throw new ChronoError('PARSE_FAILED'); }
    const arr = Array.isArray(obj) ? obj : obj && Array.isArray(obj['Browser History']) ? obj['Browser History'] : null;
    if (!arr) throw new ChronoError('NOT_HISTORY');
    const sink = new Sink();
    let looksRight = false;
    for (let i = 0; i < arr.length; i++) {
      const e = arr[i];
      if (e && typeof e.url === 'string' && e.time_usec != null) {
        looksRight = true;
        sink.add(Math.floor(Number(e.time_usec) / 1e6), e.url, 0);
      }
      if (i % 20000 === 19999 && onProgress) onProgress(i + 1);
    }
    if (!looksRight) throw new ChronoError(arr.length ? 'NOT_HISTORY' : 'LOCKED_OR_EMPTY');
    if (sink.n === 0) throw new ChronoError('LOCKED_OR_EMPTY');
    return { ...sink.finish(), meta: { format: 'takeout', rows: sink.rows } };
  }

  /** file: Blob/File. getSQL: async () => initialised sql.js module (only called for SQLite). */
  async function parseHistoryFile(file, getSQL, onProgress) {
    const head = new Uint8Array(await file.slice(0, 32).arrayBuffer());
    const fmt = D.detectFormat(head);
    if (!fmt) throw new ChronoError('NOT_HISTORY');
    if (fmt === 'sqlite') {
      if (file.size > LIMITS.SQLITE_MAX) throw new ChronoError('TOO_BIG');
      const SQL = await getSQL();
      const bytes = new Uint8Array(await file.arrayBuffer());
      return parseSqlite(SQL, bytes, onProgress);
    }
    if (file.size > LIMITS.JSON_MAX) throw new ChronoError('TOO_BIG', 'JSON files over 200 MB are too large to open here.');
    return parseTakeout(await file.text(), onProgress);
  }

  return { parseHistoryFile, parseSqlite, parseTakeout, Sink, CHROME_SQL, FIREFOX_SQL };
});
