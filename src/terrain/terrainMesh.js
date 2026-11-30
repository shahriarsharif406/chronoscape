// Terrain mesh: positions follow the (tweened) heightfield; normals + biome vertex colours are refreshed on demand.
import * as THREE from '../../vendor/three/three.module.js';
import { clamp, smoothstep } from '../util/rng.js';
import { TERRAIN } from './heightfield.js';
import { CATS } from '../model/categories.js';

const C = (hex) => new THREE.Color(hex);
const PAL = {
  seabed: C('#1F8F91'), wetSand: C('#B79A6E'), sand: C('#E3C68F'), foam: C('#FFF1D6',),
  grassLow: C('#5E8F35'), grass: C('#78A83A'), meadow: C('#B4B64F'), forest: C('#2F6B30'),
  rock: C('#8C857C'), rockDark: C('#5F5953'), snow: C('#F7F2EA'),
};

function makeDetailTexture() {
  const s = 128, cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const g = cv.getContext('2d'), img = g.createImageData(s, s);
  let seed = 7;
  const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < s * s; i++) {
    const v = 205 + Math.floor(r() * 50);
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}

export class TerrainMesh {
  constructor(hf) {
    this.hf = hf;
    const N = hf.N, n2 = N * N;
    const pos = new Float32Array(n2 * 3), uv = new Float32Array(n2 * 2);
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const i = r * N + c;
      pos[i * 3] = hf.xAt(c); pos[i * 3 + 1] = hf.cur[i]; pos[i * 3 + 2] = hf.xAt(r);
      uv[i * 2] = (c / (N - 1)) * 70; uv[i * 2 + 1] = (r / (N - 1)) * 70;
    }
    const idx = new Uint32Array((N - 1) * (N - 1) * 6);
    let k = 0;
    for (let r = 0; r < N - 1; r++) for (let c = 0; c < N - 1; c++) {
      const a = r * N + c, b = a + 1, d = a + N, e = d + 1;
      idx[k++] = a; idx[k++] = d; idx[k++] = b; idx[k++] = b; idx[k++] = d; idx[k++] = e;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.normals = new Float32Array(n2 * 3);
    g.setAttribute('normal', new THREE.BufferAttribute(this.normals, 3));
    this.colors = new Float32Array(n2 * 3);
    g.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 60, 0), 800);
    g.boundingBox = new THREE.Box3(new THREE.Vector3(-500, -20, -500), new THREE.Vector3(500, 200, 500));
    this.geometry = g;
    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.93, metalness: 0, map: makeDetailTexture(), envMapIntensity: 0.55,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'terrain';
    this._tint = this._buildTint();
    // static per-vertex noise (grain + forest mask) so recolouring during tweens stays cheap
    this._grain = new Float32Array(n2);
    this._forest = new Float32Array(n2);
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const x = hf.xAt(c), z = hf.xAt(r);
      this._grain[r * N + c] = hf.noise.fbm(x * 0.03 + 11, z * 0.03 + 5, 3);
      this._forest[r * N + c] = hf.forestMask(x, z);
    }
    this._tmp = new THREE.Color(); this._g = new THREE.Color();
    this.refreshPositions();
    this.refreshShading();
  }

  /** soft category tint per vertex (inverse-square weighting of category centres) */
  _buildTint() {
    const { hf } = this, N = hf.N;
    const cats = hf.layout.cats.map((c) => ({ x: c.x, z: c.z, col: C(CATS[c.id].color) }));
    const out = new Float32Array(N * N * 3);
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const x = hf.xAt(c), z = hf.xAt(r);
      let wsum = 0, R = 0, G = 0, B = 0;
      for (const ct of cats) {
        const d2 = (x - ct.x) ** 2 + (z - ct.z) ** 2 + 2500;
        const w = 1 / (d2 * d2);
        wsum += w; R += ct.col.r * w; G += ct.col.g * w; B += ct.col.b * w;
      }
      const i = (r * N + c) * 3;
      out[i] = R / wsum; out[i + 1] = G / wsum; out[i + 2] = B / wsum;
    }
    return out;
  }

  refreshPositions() {
    const p = this.geometry.attributes.position.array, h = this.hf.cur;
    for (let i = 0, n = h.length; i < n; i++) p[i * 3 + 1] = h[i];
    this.geometry.attributes.position.needsUpdate = true;
  }

  refreshNormals() {
    const { hf } = this, N = hf.N, h = hf.cur, nm = this.normals, s2 = 2 * hf.step;
    for (let r = 0; r < N; r++) {
      const r0 = r > 0 ? r - 1 : r, r1 = r < N - 1 ? r + 1 : r;
      for (let c = 0; c < N; c++) {
        const c0 = c > 0 ? c - 1 : c, c1 = c < N - 1 ? c + 1 : c;
        const dx = (h[r * N + c1] - h[r * N + c0]) / (s2 * ((c1 - c0) / 2 || 1));
        const dz = (h[r1 * N + c] - h[r0 * N + c]) / (s2 * ((r1 - r0) / 2 || 1));
        const inv = 1 / Math.sqrt(dx * dx + 1 + dz * dz);
        const i = (r * N + c) * 3;
        nm[i] = -dx * inv; nm[i + 1] = inv; nm[i + 2] = -dz * inv;
      }
    }
    this.geometry.attributes.normal.needsUpdate = true;
  }

  refreshColors() {
    const { hf } = this, N = hf.N, h = hf.cur, nm = this.normals, col = this.colors, tint = this._tint;
    const wl = TERRAIN.water;
    const tmp = this._tmp, gcol = this._g;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const i = r * N + c;
      const y = h[i];
      const ny = nm[i * 3 + 1];
      const slope = 1 - ny;
      const n1 = this._grain[i];
      const forest = this._forest[i];

      // base ramp by height
      tmp.copy(PAL.seabed);
      if (y > wl - 6) {
        // wet sand -> dry sand -> grass
        const toSand = smoothstep(wl - 4, wl + 0.3, y);
        tmp.copy(PAL.seabed).lerp(PAL.wetSand, toSand);
        const dry = smoothstep(wl + 0.5, wl + 3.5, y);
        tmp.lerp(PAL.sand, dry);
        const grassT = smoothstep(wl + 3, wl + 9, y);
        gcol.copy(PAL.grassLow).lerp(PAL.grass, smoothstep(wl + 6, wl + 40, y));
        tmp.lerp(gcol, grassT);
        // meadow at mid height, forest patches on gentle low/mid ground
        tmp.lerp(PAL.meadow, smoothstep(45, 85, y) * 0.8 * (0.6 + 0.4 * n1));
        const fMask = smoothstep(0.5, 0.62, forest) * (1 - smoothstep(60, 100, y)) * smoothstep(wl + 5, wl + 12, y) * (1 - smoothstep(0.1, 0.25, slope));
        tmp.lerp(PAL.forest, fMask * 0.85);
        // rock on steep ground and high up
        const rockT = Math.max(smoothstep(0.16, 0.34, slope), smoothstep(88, 118, y + (n1 - 0.5) * 24));
        tmp.lerp(slope > 0.3 ? PAL.rockDark : PAL.rock, rockT * 0.95);
        // noisy snowline
        const line = 120 + (n1 - 0.5) * 30;
        const snow = smoothstep(line, line + 12, y) * (1 - smoothstep(0.28, 0.5, slope) * 0.55);
        tmp.lerp(PAL.snow, snow);
      }
      // category tint on land (kept subtle so grass never looks dyed)
      if (y > wl) {
        const k = 0.08 * smoothstep(wl, wl + 6, y);
        tmp.r += (tint[i * 3] - tmp.r) * k; tmp.g += (tint[i * 3 + 1] - tmp.g) * k; tmp.b += (tint[i * 3 + 2] - tmp.b) * k;
      }
      // fake ambient occlusion from local concavity
      const iL = c > 3 ? i - 3 : i, iR = c < N - 4 ? i + 3 : i, iU = r > 3 ? i - 3 * N : i, iD = r < N - 4 ? i + 3 * N : i;
      const avg = (h[iL] + h[iR] + h[iU] + h[iD]) * 0.25;
      const ao = clamp(1 + (y - avg) * 0.045, 0.72, 1.06);
      // shoreline foam band
      const foamT = Math.exp(-((y - (wl + 0.5)) ** 2) / 1.1) * (0.55 + 0.45 * n1);
      tmp.lerp(PAL.foam, clamp(foamT * 0.75, 0, 0.75));
      col[i * 3] = tmp.r * ao; col[i * 3 + 1] = tmp.g * ao; col[i * 3 + 2] = tmp.b * ao;
    }
    this.geometry.attributes.color.needsUpdate = true;
  }

  refreshShading() { this.refreshNormals(); this.refreshColors(); }

  dispose() {
    this.geometry.dispose(); this.material.map.dispose(); this.material.dispose();
  }
}
