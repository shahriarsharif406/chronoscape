// Instanced pines + rocks. Candidate points are fixed (seeded); each refresh keeps the first N that pass biome rules.
import * as THREE from '../../vendor/three/three.module.js';
import { mulberry32 } from '../util/rng.js';
import { TERRAIN } from './heightfield.js';

function merge(parts) {
  let nv = 0, ni = 0;
  for (const g of parts) { nv += g.attributes.position.count; ni += g.index.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  let vo = 0, io = 0;
  for (const g of parts) {
    pos.set(g.attributes.position.array, vo * 3); nor.set(g.attributes.normal.array, vo * 3); col.set(g.attributes.color.array, vo * 3);
    for (let i = 0; i < g.index.count; i++) idx[io + i] = g.index.array[i] + vo;
    vo += g.attributes.position.count; io += g.index.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}
function paint(g, hex) {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

function pineGeometry() {
  // Slim spruce silhouette (open-ended parts: the caps are never seen and cost ~40% of the triangles).
  const trunk = new THREE.CylinderGeometry(0.35, 0.55, 4, 5, 1, true); trunk.translate(0, 2, 0);
  const c1 = new THREE.ConeGeometry(3.3, 9, 7, 1, true); c1.translate(0, 7.5, 0);
  const c2 = new THREE.ConeGeometry(2.6, 8, 7, 1, true); c2.translate(0, 12, 0);
  const c3 = new THREE.ConeGeometry(1.7, 7, 7, 1, true); c3.translate(0, 16.5, 0);
  return merge([paint(trunk, '#4a3324'), paint(c1, '#24502c'), paint(c2, '#2c5d31'), paint(c3, '#386b37')]);
}

function rockGeometry(seed) {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const rnd = mulberry32(seed), p = g.attributes.position;
  const cache = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!cache.has(key)) cache.set(key, 0.8 + rnd() * 0.32);
    const f = cache.get(key);
    p.setXYZ(i, p.getX(i) * f * 1.2, Math.max(-0.35, p.getY(i)) * f * 0.62, p.getZ(i) * f * 0.95);
  }
  g.computeVertexNormals();
  return g;
}

export class Vegetation {
  constructor(hf, tier) {
    this.hf = hf;
    this.treeCap = tier.trees;
    this.rockCap = tier.rocks;
    const rnd = mulberry32(hf.layout.seed ^ 0x9e3779b9);
    this.treeCand = this._cands(rnd, this.treeCap * 5, 420);
    this.rockCand = this._cands(rnd, this.rockCap * 8, 440);

    this.treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true, envMapIntensity: 0.4 });
    this.trees = new THREE.InstancedMesh(pineGeometry(), this.treeMat, this.treeCap);
    this.trees.frustumCulled = false; this.trees.name = 'trees';
    this.rockMat = new THREE.MeshStandardMaterial({ color: 0x8e8983, roughness: 0.95, flatShading: true, envMapIntensity: 0.35 });
    this.rocks = new THREE.InstancedMesh(rockGeometry(11), this.rockMat, this.rockCap);
    this.rocks.frustumCulled = false; this.rocks.name = 'rocks';
    this.group = new THREE.Group();
    this.group.add(this.trees, this.rocks);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3(); this._p = new THREE.Vector3();
    this._c = new THREE.Color();
    this.treesPlaced = 0; this.rocksPlaced = 0;
  }

  _cands(rnd, n, radius) {
    const a = new Float32Array(n * 5); // x, z, scale, rot, tone
    for (let i = 0; i < n; i++) {
      const ang = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * radius;
      a[i * 5] = Math.cos(ang) * r; a[i * 5 + 1] = Math.sin(ang) * r;
      a[i * 5 + 2] = 0.75 + rnd() * 0.65; a[i * 5 + 3] = rnd() * Math.PI * 2; a[i * 5 + 4] = rnd();
    }
    return a;
  }

  /** Re-snap instances to the current heightfield; hide those failing biome rules. */
  refresh() {
    const { hf } = this, wl = TERRAIN.water;
    let n = 0;
    const T = this.treeCand;
    for (let i = 0; i < T.length / 5 && n < this.treeCap; i++) {
      const x = T[i * 5], z = T[i * 5 + 1];
      const y = hf.heightAt(x, z);
      if (y < wl + 3 || y > 100) continue;
      if (hf.forestMask(x, z) < 0.52) continue;
      if (hf.slopeAt(x, z) < 0.9) continue;
      const s = 0.72 * T[i * 5 + 2] * (1 - 0.35 * Math.max(0, (y - 55) / 50));
      this._p.set(x, y - 0.4, z);
      this._q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, T[i * 5 + 3]);
      this._s.set(s, s * (0.9 + T[i * 5 + 4] * 0.35), s);
      this._m.compose(this._p, this._q, this._s);
      this.trees.setMatrixAt(n, this._m);
      this._c.setHSL(0.25 + (T[i * 5 + 4] - 0.5) * 0.08, 0.3 + T[i * 5 + 4] * 0.2, 0.55 + (T[i * 5 + 4] - 0.5) * 0.3);
      this.trees.setColorAt(n, this._c);
      n++;
    }
    this.trees.count = n; this.treesPlaced = n;
    this.trees.instanceMatrix.needsUpdate = true;
    if (this.trees.instanceColor) this.trees.instanceColor.needsUpdate = true;

    let m = 0;
    const R = this.rockCand;
    for (let i = 0; i < R.length / 5 && m < this.rockCap; i++) {
      const x = R[i * 5], z = R[i * 5 + 1];
      const y = hf.heightAt(x, z);
      if (y < wl + 1.5 || y > 150) continue;
      const sl = hf.slopeAt(x, z);
      if (sl > 0.86 && y < 80) continue; // boulders only on steep or high ground, never strewn over meadows
      const s = 1.3 + R[i * 5 + 2] * 2.4;
      this._p.set(x, y - s * 0.12, z);
      this._q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, R[i * 5 + 3]);
      this._s.set(s, s, s);
      this._m.compose(this._p, this._q, this._s);
      this.rocks.setMatrixAt(m++, this._m);
    }
    this.rocks.count = m; this.rocksPlaced = m;
    this.rocks.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.trees.geometry.dispose(); this.rocks.geometry.dispose(); this.treeMat.dispose(); this.rockMat.dispose();
    this.trees.dispose(); this.rocks.dispose();
  }
}
