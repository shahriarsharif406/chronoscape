/* ChronoScape URL normalisation. Classic-script/UMD so it runs in the Web Worker (importScripts),
   the page, and Node tests (require). No dependencies. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ChronoNormalize = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MULTI_SUFFIX = new Set([
    'co.uk', 'ac.uk', 'org.uk', 'gov.uk', 'me.uk',
    'com.au', 'net.au', 'org.au', 'edu.au', 'gov.au',
    'co.in', 'ac.in', 'org.in', 'gov.in',
    'com.bd', 'ac.bd', 'gov.bd', 'edu.bd', 'org.bd', 'net.bd',
    'co.jp', 'ac.jp', 'or.jp', 'ne.jp',
    'com.br', 'org.br', 'gov.br', 'edu.br',
    'co.nz', 'ac.nz', 'org.nz', 'govt.nz',
    'com.sg', 'edu.sg', 'gov.sg',
    'com.my', 'edu.my', 'gov.my',
    'co.za', 'ac.za', 'org.za', 'gov.za',
  ]);

  const BAD_TLDS = /\.(local|localhost|internal|lan|home|corp|test|invalid|example)$/;
  const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
  const STRIP_PREFIX = /^(www\d?|m|mobile|amp)\./;
  const VALID_HOST = /^[a-z0-9_-]+(\.[a-z0-9_-]+)+$/;

  /** Extract the lowercase host from an http(s) URL, or null. */
  function extractHost(url) {
    if (typeof url !== 'string' || url.length < 8) return null;
    const c0 = url.charCodeAt(0) | 32;
    if (c0 !== 104) return null; // 'h'
    let i;
    if (/^https?:\/\//i.test(url)) i = url.indexOf('://') + 3;
    else return null;
    let end = url.length;
    for (let j = i; j < url.length; j++) {
      const c = url.charCodeAt(j);
      if (c === 47 || c === 63 || c === 35) { end = j; break; } // / ? #
    }
    let host = url.slice(i, end);
    const at = host.lastIndexOf('@');
    if (at >= 0) host = host.slice(at + 1);
    if (host.charCodeAt(0) === 91) return null; // IPv6 literal
    const colon = host.indexOf(':');
    if (colon >= 0) host = host.slice(0, colon);
    host = host.toLowerCase();
    if (host.endsWith('.')) host = host.slice(0, -1);
    return host || null;
  }

  /** eTLD+1 using a small multi-part suffix list. */
  function registrableDomain(host) {
    const labels = host.split('.');
    if (labels.length <= 2) return host;
    const last2 = labels.slice(-2).join('.');
    if (MULTI_SUFFIX.has(last2) && labels.length >= 3) return labels.slice(-3).join('.');
    return last2;
  }

  function applyAliases(dom) {
    if (dom === 'youtu.be') return 'youtube.com';
    if (dom === 't.co' || dom === 'twitter.com') return 'x.com';
    const sld = dom.split('.')[0];
    if (sld === 'google' && dom !== 'google.com') return 'google.com';
    if (sld === 'amazon' && dom !== 'amazon.com') return 'amazon.com';
    return dom;
  }

  /** Full pipeline: URL -> registrable, aliased domain, or null when the visit must be dropped. */
  function normalizeUrl(url) {
    let host = extractHost(url);
    if (!host) return null;
    if (host.indexOf('.') < 0) return null; // localhost, intranet single-label hosts
    if (!VALID_HOST.test(host)) return null; // browsers store hosts as ASCII/punycode; anything else is junk
    if (IPV4.test(host) || BAD_TLDS.test(host)) return null;
    let prev;
    do {
      prev = host;
      const m = STRIP_PREFIX.exec(host);
      if (m && host.split('.').length > 2) host = host.slice(m[0].length);
    } while (host !== prev);
    return applyAliases(registrableDomain(host));
  }

  return { normalizeUrl, extractHost, registrableDomain, applyAliases, MULTI_SUFFIX };
});
