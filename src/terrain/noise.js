// Seeded 2D gradient noise (Perlin-style), fbm and ridged variants. Output of noise2 is roughly [-1, 1].
import { mulberry32 } from '../util/rng.js';

export function createNoise(seed) {
  const rnd = mulberry32(seed);
  const perm = new Uint8Array(512);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = p[i]; p[i] = p[j]; p[j] = t; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const GX = new Float32Array(256), GY = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const a = rnd() * Math.PI * 2; GX[i] = Math.cos(a); GY[i] = Math.sin(a); }

  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

  function noise2(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const X = xi & 255, Y = yi & 255;
    const a = perm[perm[X] + Y], b = perm[perm[X + 1] + Y], c = perm[perm[X] + Y + 1], d = perm[perm[X + 1] + Y + 1];
    const u = fade(xf), v = fade(yf);
    const n00 = GX[a] * xf + GY[a] * yf;
    const n10 = GX[b] * (xf - 1) + GY[b] * yf;
    const n01 = GX[c] * xf + GY[c] * (yf - 1);
    const n11 = GX[d] * (xf - 1) + GY[d] * (yf - 1);
    const x1 = n00 + u * (n10 - n00), x2 = n01 + u * (n11 - n01);
    return (x1 + v * (x2 - x1)) * 1.4142;
  }

  /** fbm in [0,1]. */
  function fbm(x, y, oct = 5) {
    let amp = 0.5, f = 1, sum = 0, norm = 0;
    for (let i = 0; i < oct; i++) { sum += noise2(x * f, y * f) * amp; norm += amp; amp *= 0.5; f *= 2.03; }
    return sum / norm * 0.5 + 0.5;
  }

  /** ridged multifractal in [0,1]: sharp crests. */
  function ridged(x, y, oct = 4) {
    let amp = 0.5, f = 1, sum = 0, norm = 0, w = 1;
    for (let i = 0; i < oct; i++) {
      let n = 1 - Math.abs(noise2(x * f, y * f));
      n *= n; n *= w; w = Math.min(1, Math.max(0, n * 1.6));
      sum += n * amp; norm += amp; amp *= 0.5; f *= 2.1;
    }
    return sum / norm;
  }

  return { noise2, fbm, ridged };
}
