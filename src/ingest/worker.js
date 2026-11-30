/* Classic Web Worker: parses a history file off the main thread. Nothing leaves the browser. */
importScripts('normalize.js', 'detect.js', 'parsers.js');

let sqlPromise = null;
function getSQL() {
  if (!sqlPromise) {
    importScripts('../../vendor/sqljs/sql-wasm.js'); // lazy: only for SQLite files
    sqlPromise = self.initSqlJs({ locateFile: (f) => '../../vendor/sqljs/' + f });
  }
  return sqlPromise;
}

self.onmessage = async (ev) => {
  const msg = ev.data;
  if (!msg || msg.type !== 'parse') return;
  try {
    self.postMessage({ type: 'progress', rows: 0, size: msg.file.size });
    const out = await self.ChronoParsers.parseHistoryFile(msg.file, getSQL, (rows) =>
      self.postMessage({ type: 'progress', rows, size: msg.file.size })
    );
    self.postMessage({ type: 'done', visits: { t: out.t, di: out.di, dur: out.dur, domains: out.domains }, meta: out.meta },
      [out.t.buffer, out.di.buffer, out.dur.buffer]);
  } catch (e) {
    self.postMessage({ type: 'error', code: e.code || 'PARSE_FAILED', message: e.message });
  }
};
