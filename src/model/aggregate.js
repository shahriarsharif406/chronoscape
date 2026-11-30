// Visits -> weekly, decayed "elevation energy" per domain, plus rabbit-hole detection.
import { categorize, CATS } from './categories.js';

export const WEEK = 604800;
export const TAU_DAYS = 21;
export const RABBIT_WEIGHT = 1.6;
export const SESSION_GAP = 20 * 60;
const RABBIT_MIN_VISITS = 12;
const RABBIT_MIN_SPAN = 25 * 60;

/** Monday 00:00 UTC on or before unix time t. */
export function weekStartOf(t) {
  const d = Math.floor(t / 86400);
  const dow = (((d + 3) % 7) + 7) % 7; // epoch day 0 was a Thursday; 0 = Monday
  return (d - dow) * 86400;
}

function lowerBound(t, x) {
  let lo = 0, hi = t.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (t[m] < x) lo = m + 1; else hi = m; }
  return lo;
}

/**
 * visits: {t: Float64Array(sorted asc), di: Uint16Array, dur: Float32Array, domains: string[]}
 * opts: {nowSec, keepDays=365, minVisits=3, maxDomains=120, tauDays=21}
 */
export function aggregate(visits, opts = {}) {
  const { t, di, dur, domains: names } = visits;
  const nAll = t.length;
  const keepDays = opts.keepDays ?? 365;
  const minVisits = opts.minVisits ?? 3;
  const maxDomains = opts.maxDomains ?? 120;
  const tauDays = opts.tauDays ?? TAU_DAYS;
  const nowSec = opts.nowSec ?? Date.now() / 1000;

  let lo = lowerBound(t, nowSec - keepDays * 86400);
  let hi = nAll;
  // visits dated in the future are clock errors; ignore anything past now + 1 day
  const futureCut = lowerBound(t, nowSec + 86400);
  if (futureCut < hi) hi = futureCut;
  let fellBack = false;
  if (lo >= hi) { lo = 0; hi = nAll; fellBack = true; }
  if (hi <= lo) throw new Error('No visits to aggregate');

  const D = names.length;
  const vCount = new Float64Array(D);
  const vMin = new Float64Array(D);
  for (let i = lo; i < hi; i++) { vCount[di[i]]++; vMin[di[i]] += dur[i] / 60; }

  // choose real domains
  const cand = [];
  for (let d = 0; d < D; d++) if (vCount[d] >= minVisits) cand.push(d);
  cand.sort((a, b) => vMin[b] - vMin[a] || (names[a] < names[b] ? -1 : 1));
  const chosen = cand.slice(0, maxDomains);

  const slotOf = new Int32Array(D).fill(-1);
  const slots = [];
  chosen.forEach((d, k) => {
    slotOf[d] = k;
    slots.push({ name: names[d], cat: categorize(names[d]), isTail: false, visits: vCount[d], minutes: vMin[d] });
  });
  const catOf = new Int8Array(D);
  const tailSlot = new Int32Array(CATS.length).fill(-1);
  for (let d = 0; d < D; d++) {
    if (slotOf[d] >= 0 || vCount[d] === 0) continue;
    const c = categorize(names[d]);
    catOf[d] = c;
    if (tailSlot[c] < 0) {
      tailSlot[c] = slots.length;
      slots.push({ name: '', cat: c, isTail: true, visits: 0, minutes: 0, folded: 0 });
    }
    slotOf[d] = tailSlot[c];
    const s = slots[tailSlot[c]];
    s.visits += vCount[d]; s.minutes += vMin[d]; s.folded++;
  }
  for (const s of slots) if (s.isTail) s.name = `${s.folded} other ${CATS[s.cat].label.toLowerCase()} sites`;

  // weekly buckets
  const weekStart = weekStartOf(t[lo]);
  const weeks = Math.floor((t[hi - 1] - weekStart) / WEEK) + 1;
  const S = slots.length;
  const M = new Float32Array(S * weeks);

  // sessions + rabbit holes
  const holes = [];
  const rabbitScore = new Float64Array(S);
  const rabbitCount = new Uint16Array(S);
  const cnt = new Uint32Array(D), first = new Float64Array(D), last = new Float64Array(D);
  const catCnt = new Uint32Array(CATS.length), catFirst = new Float64Array(CATS.length), catLast = new Float64Array(CATS.length);
  const catOfDom = new Int8Array(D);
  for (let d = 0; d < D; d++) catOfDom[d] = vCount[d] ? (slotOf[d] >= 0 && !slots[slotOf[d]].isTail ? slots[slotOf[d]].cat : categorize(names[d])) : 0;

  let i = lo;
  while (i < hi) {
    let j = i + 1;
    while (j < hi && t[j] - t[j - 1] <= SESSION_GAP) j++;
    // session = [i, j)
    const touched = [];
    const touchedCats = [];
    for (let k = i; k < j; k++) {
      const d = di[k];
      if (cnt[d] === 0) { touched.push(d); first[d] = t[k]; }
      cnt[d]++; last[d] = t[k];
      const c = catOfDom[d];
      if (catCnt[c] === 0) { touchedCats.push(c); catFirst[c] = t[k]; }
      catCnt[c]++; catLast[c] = t[k];
    }
    let domHits = null, catHits = null;
    if (j - i >= RABBIT_MIN_VISITS) {
      for (const d of touched) {
        if (cnt[d] >= RABBIT_MIN_VISITS && last[d] - first[d] >= RABBIT_MIN_SPAN) {
          (domHits ||= new Set()).add(d);
          const spanMin = (last[d] - first[d]) / 60;
          const score = cnt[d] * Math.log2(1 + spanMin);
          const sl = slotOf[d];
          rabbitScore[sl] += score; rabbitCount[sl]++;
          holes.push({ slot: sl, kind: 'domain', name: names[d], startT: first[d], endT: last[d], visits: cnt[d], spanMin, score });
        }
      }
      for (const c of touchedCats) {
        if (catCnt[c] >= RABBIT_MIN_VISITS && catLast[c] - catFirst[c] >= RABBIT_MIN_SPAN) {
          (catHits ||= new Set()).add(c);
          const spanMin = (catLast[c] - catFirst[c]) / 60;
          holes.push({ slot: -1, cat: c, kind: 'category', name: CATS[c].label, startT: catFirst[c], endT: catLast[c], visits: catCnt[c], spanMin, score: catCnt[c] * Math.log2(1 + spanMin) });
        }
      }
    }
    for (let k = i; k < j; k++) {
      const d = di[k];
      let w = 1;
      if (domHits && domHits.has(d)) w = RABBIT_WEIGHT;
      else if (catHits && catHits.has(catOfDom[d])) w = RABBIT_WEIGHT;
      const wk = Math.floor((t[k] - weekStart) / WEEK);
      M[slotOf[d] * weeks + wk] += (dur[k] / 60) * w;
    }
    for (const d of touched) cnt[d] = 0;
    for (const c of touchedCats) catCnt[c] = 0;
    i = j;
  }

  // exponential decay (tau days) per weekly step
  const decay = Math.exp(-7 / tauDays);
  const E = new Float32Array(S * weeks);
  let maxE = 0;
  const totalE = new Float32Array(weeks);
  for (let s = 0; s < S; s++) {
    let prev = 0;
    for (let w = 0; w < weeks; w++) {
      const v = Math.fround(prev * decay + M[s * weeks + w]);
      E[s * weeks + w] = v; prev = v;
      if (v > maxE) maxE = v;
      totalE[w] += v;
    }
  }
  if (maxE <= 0) maxE = 1;

  let sharpRef = 0;
  for (const s of rabbitScore) if (s > sharpRef) sharpRef = s;
  const outSlots = slots.map((s, k) => ({
    ...s,
    E: E.subarray(k * weeks, (k + 1) * weeks),
    M: M.subarray(k * weeks, (k + 1) * weeks),
    rabbit: { count: rabbitCount[k], score: rabbitScore[k], sharp: rabbitScore[k] > 0 ? rabbitScore[k] / (rabbitScore[k] + 500) : 0 },
  }));

  const catMinutes = new Float64Array(CATS.length);
  for (const s of outSlots) catMinutes[s.cat] += s.minutes;
  holes.sort((a, b) => a.startT - b.startT);

  return {
    slots: outSlots, weeks, weekStart, maxE, totalE, holes, catMinutes,
    range: { start: t[lo], end: t[hi - 1] }, totalVisits: hi - lo, fellBack,
    tauDays,
  };
}

/** Decayed energy of slot at fractional week index u (linear interpolation of neighbouring weeks). */
export function energyAt(model, slot, u) {
  const E = model.slots[slot].E;
  const w = model.weeks;
  if (u <= 0) return E[0];
  if (u >= w - 1) return E[w - 1];
  const a = Math.floor(u), f = u - a;
  return E[a] * (1 - f) + E[a + 1] * f;
}

/** Slot indices sorted by energy at u, highest first (real domains only). */
export function topAt(model, u, k = 8) {
  const out = [];
  for (let s = 0; s < model.slots.length; s++) {
    if (model.slots[s].isTail) continue;
    out.push([s, energyAt(model, s, u)]);
  }
  out.sort((a, b) => b[1] - a[1]);
  return out.slice(0, k);
}

/** Unix time at fractional week index u (end of that week, so the slider shows when the energy was measured). */
export function timeAt(model, u) {
  return model.weekStart + (u + 1) * WEEK - 1;
}
