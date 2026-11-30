// Heightfield: static base island + sparse per-domain "stamps" blended by the time slider, tweened toward target.
import { clamp, smoothstep } from '../util/rng.js';
import { energyAt } from '../model/aggregate.js';
import { createNoise } from './noise.js';

export const TERRAIN = { size: 1000, maxHeight: 180, water: 14, peakAmp: 150 };

export class Heightfield {
  constructor(model, layout, N) {
    this.model = model;
    this.layout = layout;
    this.N = N;
    this.size = TERRAIN.size;
    this.step = TERRAIN.size / (N - 1);
    this.noise = createNoise(layout.seed);
    const n2 = N * N;
    this.base = new Float32Array(n2);
    this.cur = new Float32Array(n2);
    this.target = new Float32Array(n2);
    this._sum = new Float32Array(n2);
    this._max = new Float32Array(n2);
    this._buildBase();
    this._buildStamps();
    this.cur.set(this.base);
    this.target.set(this.base);
    this.moving = false;
  }

  /** world x/z of grid column/row */
  xAt(col) { return -this.size / 2 + col * this.step; }

  forestMask(x, z) { return this.noise.fbm(x * 0.006 + 40, z * 0.006 - 17, 3); }

  _buildBase() {
    const { N, noise } = this;
    const { rivers } = this.layout;
    for (let r = 0; r < N; r++) {
      const z = this.xAt(r);
      for (let c = 0; c < N; c++) {
        const x = this.xAt(c);
        // island mask with wobbly coastline
        const wob = 1 + 0.22 * (noise.fbm(x * 0.004, z * 0.004, 4) - 0.5) * 2;
        const rr = Math.hypot(x, z) / (this.size * 0.5) / wob;
        const island = 1 - smoothstep(0.62, 0.96, rr);
        const f = noise.fbm(x * 0.007 + 9, z * 0.007 + 3, 5);
        let h = -10 + 34 * island * (0.55 + 0.45 * f);
        // river valleys between neighbouring category centres
        let carve = 0;
        for (let k = 0; k < rivers.length; k++) {
          const rv = rivers[k];
          const wx = rv.bx - rv.ax, wz = rv.bz - rv.az;
          const t = clamp(((x - rv.ax) * wx + (z - rv.az) * wz) / (wx * wx + wz * wz), 0, 1);
          // meander
          const mx = rv.ax + wx * t + noise.noise2(t * 5 + k * 7, 1.3) * 22;
          const mz = rv.az + wz * t + noise.noise2(t * 5 + k * 7, 9.1) * 22;
          const d = Math.hypot(x - mx, z - mz);
          const w = 15;
          const v = Math.exp(-(d * d) / (w * w)) * 15 * smoothstep(0, 0.12, t);
          if (v > carve) carve = v;
        }
        h -= carve * island;
        this.base[r * N + c] = h;
      }
    }
  }

  _buildStamps() {
    const { N, noise, layout, model } = this;
    const S = model.slots.length;
    const offsets = new Uint32Array(S + 1);
    const idxParts = [], valParts = [];
    let total = 0;
    for (let s = 0; s < S; s++) {
      const slot = model.slots[s];
      const sharp = slot.rabbit.sharp;
      const sig = layout.sigma[s] * (slot.isTail ? 1.7 : 1 - 0.28 * sharp);
      const cx = layout.x[s], cz = layout.z[s];
      const rad = sig * 3;
      const c0 = Math.max(0, Math.floor((cx - rad + this.size / 2) / this.step));
      const c1 = Math.min(N - 1, Math.ceil((cx + rad + this.size / 2) / this.step));
      const r0 = Math.max(0, Math.floor((cz - rad + this.size / 2) / this.step));
      const r1 = Math.min(N - 1, Math.ceil((cz + rad + this.size / 2) / this.step));
      const idx = [], val = [];
      for (let r = r0; r <= r1; r++) {
        const z = this.xAt(r);
        for (let c = c0; c <= c1; c++) {
          const x = this.xAt(c);
          const d2 = (x - cx) * (x - cx) + (z - cz) * (z - cz);
          if (d2 > rad * rad) continue;
          const g = Math.exp(-d2 / (2 * sig * sig));
          let shape;
          if (slot.isTail) {
            shape = g * (0.7 + 0.5 * noise.fbm(x * 0.012, z * 0.012, 3));
          } else {
            const rid = noise.ridged(x * 0.013 + s * 3.1, z * 0.013 - s * 1.7, 4);
            const soft = noise.fbm(x * 0.02 + 5, z * 0.02 + 5, 3);
            // craggy ridges scale with rabbit-hole sharpness; plain mounds stay rounded
            // every mountain gets ridges and gullies; rabbit-hole sharpness makes them craggier
            const rough = 0.9 + (0.4 + 0.6 * sharp) * (rid * 1.3 - 0.45) + (soft - 0.5) * 0.2;
            shape = Math.pow(g, 1.3 + 0.5 * sharp) * Math.max(0, rough); // >1 exponent: tapered summits, not domes
          }
          if (shape > 0.004) { idx.push(r * N + c); val.push(shape); }
        }
      }
      idxParts.push(idx); valParts.push(val);
      offsets[s] = total; total += idx.length;
    }
    offsets[S] = total;
    this.stampOffsets = offsets;
    this.stampIdx = new Uint32Array(total);
    this.stampVal = new Float32Array(total);
    let o = 0;
    for (let s = 0; s < S; s++) {
      const idx = idxParts[s], val = valParts[s];
      for (let i = 0; i < idx.length; i++) { this.stampIdx[o] = idx[i]; this.stampVal[o] = val[i]; o++; }
    }
  }

  /** Compute target heights for fractional week index u. Typically < 5 ms. */
  setTime(u) {
    const { model, N } = this;
    const sum = this._sum, mx = this._max, tgt = this.target, base = this.base;
    sum.fill(0); mx.fill(0);
    const S = model.slots.length;
    this.amp = this.amp || new Float32Array(S);
    for (let s = 0; s < S; s++) {
      const e = energyAt(model, s, u);
      const ratio = Math.min(1, e / model.maxE);
      const a = TERRAIN.peakAmp * Math.pow(ratio, 0.6) * (model.slots[s].isTail ? 0.45 : 1);
      this.amp[s] = a;
      if (a < 0.05) continue;
      const a0 = this.stampOffsets[s], a1 = this.stampOffsets[s + 1];
      const I = this.stampIdx, V = this.stampVal;
      for (let k = a0; k < a1; k++) {
        const i = I[k], v = V[k] * a;
        sum[i] += v;
        if (v > mx[i]) mx[i] = v;
      }
    }
    const n2 = N * N;
    for (let i = 0; i < n2; i++) {
      const sm = sum[i];
      let h = base[i] + (sm - 0.35 * (sm - mx[i]));
      // soft ceiling: 150 is linear, everything above compresses smoothly toward maxHeight (180)
      if (h > 150) h = 150 + 30 * Math.tanh((h - 150) / 30);
      tgt[i] = h;
    }
    this.moving = true;
  }

  /** Advance displayed heights toward the target. Returns true while still moving. */
  advance(dt, instant = false) {
    if (!this.moving) return false;
    const cur = this.cur, tgt = this.target;
    const n2 = cur.length;
    if (instant) { cur.set(tgt); this.moving = false; return false; }
    const k = 1 - Math.exp(-dt / 0.13); // ~0.4 s to settle
    let maxd = 0;
    for (let i = 0; i < n2; i++) {
      const d = tgt[i] - cur[i];
      cur[i] += d * k;
      const ad = d < 0 ? -d : d;
      if (ad > maxd) maxd = ad;
    }
    if (maxd < 0.05) { cur.set(tgt); this.moving = false; return false; }
    return true;
  }

  heightAt(x, z) {
    const N = this.N, s = this.step;
    const fx = clamp((x + this.size / 2) / s, 0, N - 1.001), fz = clamp((z + this.size / 2) / s, 0, N - 1.001);
    const c = Math.floor(fx), r = Math.floor(fz);
    const tx = fx - c, tz = fz - r;
    const h = this.cur, i = r * N + c;
    return (h[i] * (1 - tx) + h[i + 1] * tx) * (1 - tz) + (h[i + N] * (1 - tx) + h[i + N + 1] * tx) * tz;
  }

  /** surface normal y component at x,z (1 = flat) */
  slopeAt(x, z) {
    const e = this.step * 1.5;
    const dx = this.heightAt(x + e, z) - this.heightAt(x - e, z);
    const dz = this.heightAt(x, z + e) - this.heightAt(x, z - e);
    const gx = dx / (2 * e), gz = dz / (2 * e);
    return 1 / Math.sqrt(1 + gx * gx + gz * gz);
  }

  /** Which real domain slot dominates at world x,z (null if none contributes). */
  domainAt(x, z) {
    const { model, layout } = this;
    let best = -1, bv = 0;
    for (let s = 0; s < model.slots.length; s++) {
      if (model.slots[s].isTail || !this.amp || this.amp[s] < 4) continue;
      const sig = layout.sigma[s];
      const d2 = (x - layout.x[s]) ** 2 + (z - layout.z[s]) ** 2;
      const v = this.amp[s] * Math.exp(-d2 / (2 * sig * sig * 1.2));
      if (v > bv) { bv = v; best = s; }
    }
    return bv > 3 ? best : null;
  }
}
