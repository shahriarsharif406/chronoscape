// Deterministic sample history: "Rin, a student learning to code". Seed 20261130, 26 weeks ending 2026-11-29.
import { mulberry32 } from '../util/rng.js';

export const SAMPLE_SEED = 20261130;
export const SAMPLE_PERSONA = 'Rin, a student learning to code';
export const DENYLIST = /(bet|casino|wine|beer|vodka|whisk|brew|liquor|porn|xxx|dating)/;

const BASE = {
  'google.com': 10, 'youtube.com': 9, 'wikipedia.org': 6, 'github.com': 6, 'stackoverflow.com': 5, 'reddit.com': 4,
  'notion.so': 3, 'coursera.org': 3, 'developer.mozilla.org': 3, 'chatgpt.com': 3, 'claude.ai': 2, 'bbc.com': 2,
  'linkedin.com': 2, 'x.com': 2, 'amazon.com': 1.5, 'khanacademy.org': 1.5, 'reuters.com': 1, 'figma.com': 1,
  'ted.com': 1, 'arxiv.org': 0.8, 'openstreetmap.org': 0.5,
  'threejs.org': 0.15, 'discourse.threejs.org': 0.1,
};
const TAIL = ('python.org npmjs.com w3schools.com medium.com dev.to kaggle.com huggingface.co nasa.gov esa.int nationalgeographic.com ' +
  'duolingo.com spotify.com canva.com booking.com tripadvisor.com theguardian.com aljazeera.com britannica.com etsy.com aliexpress.com ' +
  'twitch.tv imdb.com goodreads.com chess.com strava.com weather.com timeanddate.com codepen.io vercel.com devpost.com').split(' ');
for (const d of TAIL) BASE[d] = 0.3;

// Story arcs: [firstWeek, lastWeek (1-based, inclusive), {domain: multiplier}]
const ARCS = [
  [3, 6, { 'threejs.org': 60, 'discourse.threejs.org': 40, 'github.com': 1.8, 'stackoverflow.com': 1.8, 'youtube.com': 1.3, 'developer.mozilla.org': 1.8 }],
  [9, 10, { 'nasa.gov': 25, 'esa.int': 25, 'wikipedia.org': 2.5, 'youtube.com': 1.5, 'nationalgeographic.com': 8, 'britannica.com': 8 }],
  [13, 17, { 'coursera.org': 3, 'khanacademy.org': 4, 'wikipedia.org': 2, 'reddit.com': 0.3, 'x.com': 0.3, 'linkedin.com': 0.4, 'youtube.com': 0.8, 'ted.com': 2 }],
  [19, 20, { 'openstreetmap.org': 12, 'booking.com': 25, 'tripadvisor.com': 25, 'weather.com': 15, 'timeanddate.com': 10 }],
  [23, 26, { 'devpost.com': 25, 'github.com': 2.5, 'vercel.com': 18, 'figma.com': 4, 'chatgpt.com': 4, 'claude.ai': 8, 'reddit.com': 0.5 }],
];

// Long rabbit-hole sessions: [week, dayInWeek(0=Mon), startHourUTC, visits, gapMin, gapMax, mix]
const THREE_MIX = { 'threejs.org': 0.35, 'discourse.threejs.org': 0.15, 'github.com': 0.15, 'stackoverflow.com': 0.2, 'youtube.com': 0.15 };
const ASTRO_MIX = { 'nasa.gov': 0.35, 'esa.int': 0.2, 'wikipedia.org': 0.2, 'youtube.com': 0.2, 'britannica.com': 0.05 };
const CRUNCH_MIX = { 'devpost.com': 0.2, 'github.com': 0.25, 'vercel.com': 0.15, 'figma.com': 0.1, 'chatgpt.com': 0.12, 'claude.ai': 0.18 };
const RABBITS = [
  [3, 1, 22.7, 70, 40, 110, THREE_MIX], [4, 4, 22.8, 75, 40, 110, THREE_MIX], [6, 2, 23.0, 70, 40, 110, THREE_MIX],
  [9, 2, 20.5, 110, 55, 105, ASTRO_MIX], [10, 1, 21.0, 100, 60, 110, ASTRO_MIX],
  [23, 0, 19.0, 90, 40, 100, CRUNCH_MIX], [23, 3, 19.5, 100, 40, 100, CRUNCH_MIX], [23, 5, 14.0, 110, 40, 100, CRUNCH_MIX],
  [24, 1, 19.0, 100, 40, 100, CRUNCH_MIX], [24, 3, 20.0, 110, 40, 100, CRUNCH_MIX], [24, 5, 13.0, 120, 40, 100, CRUNCH_MIX],
  [25, 0, 19.0, 110, 40, 100, CRUNCH_MIX], [25, 2, 19.5, 120, 40, 100, CRUNCH_MIX], [25, 4, 20.0, 110, 40, 100, CRUNCH_MIX], [25, 6, 12.0, 130, 40, 100, CRUNCH_MIX],
  [26, 0, 19.0, 120, 40, 100, CRUNCH_MIX], [26, 2, 19.0, 120, 40, 100, CRUNCH_MIX], [26, 4, 19.5, 120, 40, 100, CRUNCH_MIX], [26, 6, 11.0, 140, 40, 100, CRUNCH_MIX],
];

export const SAMPLE_START = Date.UTC(2026, 5, 1) / 1000; // Monday 1 Jun 2026
export const SAMPLE_END = Date.UTC(2026, 10, 30) / 1000 - 1; // end of Sun 29 Nov 2026

function weightedPick(rnd, keys, weights, total) {
  let r = rnd() * total;
  for (let i = 0; i < keys.length; i++) { r -= weights[i]; if (r <= 0) return i; }
  return keys.length - 1;
}

export function generateSample() {
  const rnd = mulberry32(SAMPLE_SEED);
  const domains = Object.keys(BASE);
  const idx = new Map(domains.map((d, i) => [d, i]));
  const recs = []; // [t, di]

  const weekWeights = [];
  for (let w = 1; w <= 26; w++) {
    const arr = domains.map((d) => {
      let m = BASE[d];
      for (const [a, b, mult] of ARCS) if (w >= a && w <= b && mult[d] !== undefined) m *= mult[d];
      return m;
    });
    weekWeights.push({ arr, total: arr.reduce((a, b) => a + b, 0) });
  }

  // Each day: sessions laid out one after another with 25-70 min breaks, so ordinary sessions stay separate.
  for (let day = 0; day < 182; day++) {
    const w = Math.floor(day / 7) + 1;
    const dow = day % 7;
    const dayFactor = (dow >= 5 ? 0.85 : 1.05) * (0.8 + 0.4 * rnd());
    const nSessions = Math.max(1, Math.round((200 * dayFactor) / 14));
    const ww = weekWeights[w - 1];
    let cursor = (7 + rnd() * 2.5) * 3600;
    for (let s = 0; s < nSessions; s++) {
      cursor += (25 + rnd() * 45) * 60;
      let t = SAMPLE_START + day * 86400 + cursor;
      const n = 6 + Math.floor(rnd() * 17);
      const dom = weightedPick(rnd, domains, ww.arr, ww.total);
      for (let k = 0; k < n; k++) {
        const di = rnd() < 0.4 ? dom : weightedPick(rnd, domains, ww.arr, ww.total);
        recs.push([t, di]);
        const gap = domains[di] === 'youtube.com' ? 50 + rnd() * 330 : 25 + rnd() * 130;
        t += gap;
        cursor += gap;
      }
    }
  }

  for (const [w, dow, hour, n, g0, g1, mix] of RABBITS) {
    const keys = Object.keys(mix).map((d) => idx.get(d));
    const wts = Object.values(mix);
    const tot = wts.reduce((a, b) => a + b, 0);
    let t = SAMPLE_START + ((w - 1) * 7 + dow) * 86400 + hour * 3600;
    for (let k = 0; k < n; k++) {
      recs.push([t, keys[weightedPick(rnd, keys, wts, tot)]]);
      t += g0 + rnd() * (g1 - g0);
    }
  }

  recs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const n = recs.length;
  const t = new Float64Array(n), di = new Uint16Array(n), dur = new Float32Array(n);
  for (let i = 0; i < n; i++) { t[i] = recs[i][0]; di[i] = recs[i][1]; }
  for (let i = 0; i < n; i++) {
    if (i + 1 < n) {
      const gap = t[i + 1] - t[i];
      dur[i] = gap > 1800 ? 60 : Math.min(Math.max(gap, 1), 600);
    } else dur[i] = 60;
  }
  return { t, di, dur, domains, meta: { format: 'sample', persona: SAMPLE_PERSONA, rows: n } };
}
