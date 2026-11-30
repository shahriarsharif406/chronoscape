// The 3D world: renderer, scene, terrain, water, vegetation, labels, camera rigs and the render loop.
import * as THREE from '../vendor/three/three.module.js';
import { Heightfield, TERRAIN } from './terrain/heightfield.js';
import { TerrainMesh } from './terrain/terrainMesh.js';
import { Water } from './terrain/water.js';
import { Vegetation } from './terrain/vegetation.js';
import { Labels } from './terrain/labels.js';
import { setupSky, makeEnv } from './terrain/sky.js';
import { OrbitRig } from './camera/orbit.js';
import { WalkRig } from './camera/walk.js';
import { topAt } from './model/aggregate.js';
import { TIERS, FpsWatchdog, detectTier } from './util/perf.js';
import { clamp } from './util/rng.js';

export class World {
  constructor(canvas, { reduced = false, onSlow } = {}) {
    this.canvas = canvas;
    this.reduced = reduced;
    // throws when WebGL is unavailable; main.js turns that into the fallback panel
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    const gl = this.renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    this.glName = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    this.tierName = detectTier(this.glName);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.55;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this._applyPixelRatio();

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, 1, 2, 40000);
    this.skyParts = setupSky(this.scene, this.renderer);
    this.water = new Water();
    this.scene.add(this.water.group);
    this.rig = new OrbitRig(this.camera, canvas);
    this.walk = null;
    this.raycaster = new THREE.Raycaster();
    this.clock = new THREE.Clock();
    this.t = 0;
    this._tick = 0;
    this.idle = true;
    this.listeners = { top: [] };
    this.noWatchdog = /nowatchdog/.test(location.search);
    this.watchdog = new FpsWatchdog((fps) => {
      if (this.tierName === 'high') { this.setTier('low'); onSlow && onSlow(fps); }
      else if (this.renderer.getPixelRatio() > 0.9) { this.renderer.setPixelRatio(0.85); this._resize(); onSlow && onSlow(fps); }
    });
    this._resize = this._resize.bind(this);
    window.addEventListener('resize', this._resize);
    this._resize();
    this.renderer.setAnimationLoop(() => this._frame());
  }

  get tier() { return TIERS[this.tierName]; }

  _applyPixelRatio() {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, TIERS[this.tierName].pixelRatio));
  }

  _resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  /** Build terrain for a model+layout (disposes any previous one). */
  setModel(model, layout, u) {
    this.model = model; this.layout = layout;
    this._buildTerrain(u);
  }

  _buildTerrain(u) {
    this._disposeTerrain();
    const { model, layout } = this;
    this.hf = new Heightfield(model, layout, this.tier.grid);
    this.terrain = new TerrainMesh(this.hf);
    this.scene.add(this.terrain.mesh);
    this.veg = new Vegetation(this.hf, this.tier);
    this.scene.add(this.veg.group);
    this.labels = new Labels(this.scene, this.hf, 8);
    if (this.walk) this.walk.hf = this.hf;
    else this.walk = new WalkRig(this.camera, this.canvas, this.hf, (saved) => this._onWalkExit(saved));
    this.setWeek(u, true);
  }

  _disposeTerrain() {
    if (this.terrain) { this.scene.remove(this.terrain.mesh); this.terrain.dispose(); }
    if (this.veg) { this.scene.remove(this.veg.group); this.veg.dispose(); }
    if (this.labels) this.labels.dispose();
  }

  setTier(name) {
    if (name === this.tierName) return;
    this.tierName = name;
    this._applyPixelRatio(); this._resize();
    if (this.model) this._buildTerrain(this.u ?? 0);
    this.listeners.tier && this.listeners.tier.forEach((f) => f(name));
  }

  on(evt, fn) { (this.listeners[evt] ||= []).push(fn); }

  setWeek(u, instant = false) {
    this.u = u;
    const { hf, model } = this;
    hf.setTime(u);
    this._instant = instant || this.reduced;
    if (instant || this.reduced) {
      hf.advance(0, true);
      this.terrain.refreshPositions(); this.terrain.refreshShading(); this.veg.refresh();
    }
    const top = topAt(model, u, 8);
    this.labels.setTop(model, top.map((x) => x[0]));
    this.labels.update(this.layout, this.camera);
    this.listeners.top.forEach((f) => f(top, u));
  }

  /** World-space ray march against the heightfield. Returns {x,y,z,slot} or null. */
  pick(clientX, clientY) {
    if (!this.hf) return null;
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const o = this.raycaster.ray.origin, d = this.raycaster.ray.direction, hf = this.hf;
    const at = (t) => {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
      return { x, y, z, h: Math.abs(x) > 500 || Math.abs(z) > 500 ? -50 : hf.heightAt(x, z) };
    };
    let prev = 0;
    for (let t = 4; t < 4200; t += clamp(t * 0.012, 3, 16)) {
      const p = at(t);
      if (p.y < TERRAIN.water && p.y >= p.h) return null; // ray hit water first
      if (p.y < p.h) {
        let lo = prev, hi = t;
        for (let i = 0; i < 8; i++) { const m = (lo + hi) / 2; const q = at(m); if (q.y < q.h) hi = m; else lo = m; }
        const q = at(hi);
        if (q.h < TERRAIN.water + 0.5) return null;
        return { x: q.x, y: q.y, z: q.z, slot: hf.domainAt(q.x, q.z) };
      }
      prev = t;
    }
    return null;
  }

  peakPoint(slot) {
    const x = this.layout.x[slot], z = this.layout.z[slot];
    return { x, z, y: this.hf.heightAt(x, z) };
  }

  /** Client-pixel position of a peak's summit (used by tests and keyboard focus). */
  projectPeak(slot) {
    const p = this.peakPoint(slot);
    const v = new THREE.Vector3(p.x, p.y, p.z).project(this.camera);
    return { x: ((v.x + 1) / 2) * window.innerWidth, y: ((1 - v.y) / 2) * window.innerHeight, visible: v.z < 1 };
  }

  focusPeak(slot) {
    const p = this.peakPoint(slot);
    this.rig.focusOn(p.x, Math.max(p.y, 30), p.z, 300, this.reduced);
  }

  async enterWalk() {
    if (!this.walk || !WalkRig.supported()) return false;
    this.rig.controls.enabled = false;
    const ok = await this.walk.enter(this.camera, this.rig.controls.target);
    if (!ok) this.rig.controls.enabled = true;
    return ok;
  }
  exitWalk() { this.walk && this.walk.exit(); }
  _onWalkExit(saved) {
    this.rig.controls.enabled = true;
    if (saved) { this.camera.position.copy(saved.pos); this.camera.quaternion.copy(saved.quat); }
    this.rig.controls.update();
    this.listeners.walkExit && this.listeners.walkExit.forEach((f) => f());
  }

  _frame() {
    const dt = Math.min(0.1, this.clock.getDelta());
    this.t += dt;
    if (!this.noWatchdog) this.watchdog.tick(dt);
    if (this.walk && this.walk.active) this.walk.update(dt);
    else this.rig.update(dt, { idle: this.idle, reduced: this.reduced });
    const hf = this.hf;
    if (hf && hf.moving) {
      const still = hf.advance(dt, this.reduced);
      this._tick++;
      this.terrain.refreshPositions();
      if (!still || this._tick % 3 === 0) this.terrain.refreshShading();
      if (!still || this._tick % 4 === 0) this.veg.refresh();
    }
    if (hf) this.labels.update(this.layout, this.camera);
    this.water.update(this.t, this.reduced);
    this.renderer.render(this.scene, this.camera);
  }

  /** After a WebGL context restore: re-render the sky environment map and rebuild GPU-side terrain buffers. */
  restoreContext() {
    if (this.skyParts.envTarget) this.skyParts.envTarget.dispose();
    this.skyParts.envTarget = makeEnv(this.scene, this.renderer, this.skyParts.sky.material.uniforms);
    if (this.model) this._buildTerrain(this.u ?? this.model.weeks - 1);
  }

  stats() {
    const i = this.renderer.info;
    return {
      drawCalls: i.render.calls, triangles: i.render.triangles, tier: this.tierName, grid: this.hf ? this.hf.N : 0,
      trees: this.veg ? this.veg.treesPlaced : 0, rocks: this.veg ? this.veg.rocksPlaced : 0, glRenderer: this.glName,
    };
  }

  dispose() {
    this.renderer.setAnimationLoop(null);
    window.removeEventListener('resize', this._resize);
    this._disposeTerrain(); this.water.dispose(); this.rig.dispose(); this.renderer.dispose();
  }
}
