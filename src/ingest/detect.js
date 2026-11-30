/* Format detection + error codes + size limits. UMD (worker / Node). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ChronoDetect = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SQLITE_MAGIC = 'SQLite format 3\u0000';
  const LIMITS = { SQLITE_MAX: 600 * 1024 * 1024, JSON_MAX: 200 * 1024 * 1024 };

  const MESSAGES = {
    NOT_HISTORY: "That doesn't look like a browser history file.",
    LOCKED_OR_EMPTY: 'No visits found. Copy the History file first (Chrome locks it) and close the browser.',
    TOO_OLD: 'No visits in the last 12 months. Showing all dates instead.',
    PARSE_FAILED: "Couldn't read that file. It may be damaged.",
    TOO_BIG: 'That file is too large for the browser to open.',
  };

  class ChronoError extends Error {
    constructor(code, message) {
      super(message || MESSAGES[code] || code);
      this.code = code;
    }
  }

  /** head: Uint8Array of the first bytes. Returns 'sqlite' | 'json' | null. */
  function detectFormat(head) {
    if (!head || !head.length) return null;
    let magic = true;
    for (let i = 0; i < SQLITE_MAGIC.length; i++) {
      if (head[i] !== SQLITE_MAGIC.charCodeAt(i)) { magic = false; break; }
    }
    if (magic) return 'sqlite';
    let i = 0;
    if (head[0] === 0xef && head[1] === 0xbb && head[2] === 0xbf) i = 3; // BOM
    while (i < head.length && (head[i] === 32 || head[i] === 9 || head[i] === 10 || head[i] === 13)) i++;
    if (head[i] === 0x7b || head[i] === 0x5b) return 'json'; // { or [
    return null;
  }

  return { detectFormat, ChronoError, MESSAGES, LIMITS };
});
