// Deterministic spatial layout: categories on a golden-angle spiral (largest at the centre),
// domains on a sunflower spiral inside each category, then a short repulsion relaxation.
import { fnv1a, mulberry32, clamp } from '../util/rng.js';
import { CATS } from './categories.js';

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
export const TERRAIN_SIZE = 1000;
const LIMIT = 410;

export function sigmaFor(minutes) {
  return clamp(18 + 9 * Math.sqrt(minutes / 60), 18, 70);
}

export function layoutModel(model) {
  const names = model.slots.filter((s) => !s.isTail).map((s) => s.name).sort();
  const seed = fnv1a(names.join('|'));
  const rnd = mulberry32(seed);

  // category ranking
  const used = [];
  for (let c = 0; c < CATS.length; c++) if (model.catMinutes[c] > 0) used.push(c);
  used.sort((a, b) => model.catMinutes[b] - model.catMinutes[a] || a - b);
  const catPos = new Map();
  const cats = used.map((c, rank) => {
    let x = 0, z = 0;
    if (rank > 0) {
      const ang = rank * GOLDEN + (rnd() - 0.5) * 0.5;
      const r = 175 + 68 * Math.sqrt(rank - 1) + (rnd() - 0.5) * 40;
      x = Math.cos(ang) * r; z = Math.sin(ang) * r;
    }
    const o = { id: c, rank, x, z, color: CATS[c].color, phase: rnd() * Math.PI * 2 };
    catPos.set(c, o);
    return o;
  });

  const n = model.slots.length;
  const X = new Float32Array(n), Z = new Float32Array(n), SIG = new Float32Array(n);
  const members = new Map(); // cat -> slot ids (real, by minutes desc)
  model.slots.forEach((s, k) => {
    SIG[k] = s.isTail ? 70 : sigmaFor(s.minutes);
    if (!s.isTail) { if (!members.has(s.cat)) members.set(s.cat, []); members.get(s.cat).push(k); }
  });
  const real = [];
  for (const [c, list] of members) {
    list.sort((a, b) => model.slots[b].minutes - model.slots[a].minutes || a - b);
    const cp = catPos.get(c);
    list.forEach((k, i) => {
      const r = 50 * Math.sqrt(i);
      const a = i * GOLDEN + cp.phase;
      X[k] = cp.x + Math.cos(a) * r + (rnd() - 0.5) * 8;
      Z[k] = cp.z + Math.sin(a) * r + (rnd() - 0.5) * 8;
      real.push(k);
    });
  }
  model.slots.forEach((s, k) => {
    if (s.isTail) { const cp = catPos.get(s.cat); X[k] = cp.x; Z[k] = cp.z; }
  });

  // repulsion relaxation (40 iterations)
  for (let it = 0; it < 40; it++) {
    for (let a = 0; a < real.length; a++) {
      const i = real[a];
      for (let b = a + 1; b < real.length; b++) {
        const j = real[b];
        let dx = X[j] - X[i], dz = Z[j] - Z[i];
        let d = Math.hypot(dx, dz);
        const want = (SIG[i] + SIG[j]) * 0.95;
        if (d < want) {
          if (d < 1e-3) { dx = Math.cos(i + j); dz = Math.sin(i + j); d = 1; }
          const push = (want - d) * 0.35;
          const ux = dx / d, uz = dz / d;
          X[i] -= ux * push; Z[i] -= uz * push;
          X[j] += ux * push; Z[j] += uz * push;
        }
      }
    }
    // weak cohesion toward category centre, and containment
    for (const i of real) {
      const cp = catPos.get(model.slots[i].cat);
      X[i] += (cp.x - X[i]) * 0.012; Z[i] += (cp.z - Z[i]) * 0.012;
      const r = Math.hypot(X[i], Z[i]);
      if (r > LIMIT) { X[i] *= LIMIT / r; Z[i] *= LIMIT / r; }
    }
  }

  // rivers: each category links to its nearest higher-ranked category
  const rivers = [];
  for (let i = 1; i < cats.length; i++) {
    let best = 0, bd = Infinity;
    for (let j = 0; j < i; j++) {
      const d = Math.hypot(cats[i].x - cats[j].x, cats[i].z - cats[j].z);
      if (d < bd) { bd = d; best = j; }
    }
    rivers.push({ ax: cats[i].x, az: cats[i].z, bx: cats[best].x, bz: cats[best].z });
  }

  return { seed, x: X, z: Z, sigma: SIG, cats, rivers, size: TERRAIN_SIZE };
}
