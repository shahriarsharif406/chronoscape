// First-person walk mode: pointer-lock mouse look + WASD. Eye = terrain + 6, never below water + 3.
import * as THREE from '../../vendor/three/three.module.js';
import { TERRAIN } from '../terrain/heightfield.js';

export class WalkRig {
  constructor(camera, dom, hf, onExit) {
    this.camera = camera; this.dom = dom; this.hf = hf; this.onExit = onExit;
    this.active = false;
    this.yaw = 0; this.pitch = 0;
    this.keys = new Set();
    this._onMove = (e) => {
      if (document.pointerLockElement !== this.dom) return;
      this.yaw -= e.movementX * 0.0022;
      this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch - e.movementY * 0.0022));
    };
    this._onKey = (e) => {
      if (!this.active) return;
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'q', 'e', 'shift'].includes(k)) { e.type === 'keydown' ? this.keys.add(k) : this.keys.delete(k); }
    };
    this._onLock = () => { if (this.active && document.pointerLockElement !== this.dom) this.exit(); };
    this._saved = null;
  }

  static supported() {
    return !!document.body.requestPointerLock && !window.matchMedia('(pointer: coarse)').matches;
  }

  /** Nearest gentle, dry, low spot to (x, z): spiral outward until slope and height look walkable. */
  findStart(x, z) {
    const hf = this.hf;
    for (let r = 0; r <= 420; r += 12) {
      const n = Math.max(1, Math.round((r * 2 * Math.PI) / 24));
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        const px = Math.max(-470, Math.min(470, x + Math.cos(a) * r)), pz = Math.max(-470, Math.min(470, z + Math.sin(a) * r));
        const h = hf.heightAt(px, pz);
        if (h > TERRAIN.water + 4 && h < 55 && hf.slopeAt(px, pz) > 0.94 && hf.forestMask(px, pz) < 0.48) return { x: px, z: pz }; // open meadow, not inside a forest
      }
    }
    return { x: 0, z: 0 };
  }

  async enter(fromCamera, lookAt) {
    if (this.active) return true;
    this._saved = { pos: this.camera.position.clone(), quat: this.camera.quaternion.clone() };
    const p = this.camera.position;
    const start = this.findStart(Math.max(-470, Math.min(470, p.x * 0.5)), Math.max(-470, Math.min(470, p.z * 0.5)));
    p.x = start.x; p.z = start.z; p.y = this.eye(p.x, p.z);
    // face the scene centre (or the orbit target) so mountains are in front of you
    const tx = lookAt ? lookAt.x : 0, tz = lookAt ? lookAt.z : 0;
    this.yaw = Math.atan2(-(tx - p.x), -(tz - p.z));
    this.pitch = 0.05;
    this.camera.rotation.order = 'YXZ';
    this.active = true;
    document.addEventListener('mousemove', this._onMove);
    document.addEventListener('keydown', this._onKey);
    document.addEventListener('keyup', this._onKey);
    document.addEventListener('pointerlockchange', this._onLock);
    try {
      const r = this.dom.requestPointerLock();
      if (r && r.then) await r;
    } catch (e) {
      this.exit();
      return false;
    }
    return true;
  }

  exit() {
    if (!this.active) return;
    this.active = false;
    this.keys.clear();
    document.removeEventListener('mousemove', this._onMove);
    document.removeEventListener('keydown', this._onKey);
    document.removeEventListener('keyup', this._onKey);
    document.removeEventListener('pointerlockchange', this._onLock);
    if (document.pointerLockElement === this.dom) document.exitPointerLock();
    this.camera.rotation.order = 'XYZ';
    this.onExit && this.onExit(this._saved);
  }

  eye(x, z) { return Math.max(this.hf.heightAt(x, z) + 6, TERRAIN.water + 3); }

  update(dt) {
    if (!this.active) return;
    const run = this.keys.has('shift') ? 2.4 : 1;
    const sp = 55 * run * dt;
    let f = 0, s = 0;
    if (this.keys.has('w')) f += 1; if (this.keys.has('s')) f -= 1;
    if (this.keys.has('d')) s += 1; if (this.keys.has('a')) s -= 1;
    if (this.keys.has('q')) this.yaw += 1.4 * dt; if (this.keys.has('e')) this.yaw -= 1.4 * dt;
    const p = this.camera.position;
    p.x += (-Math.sin(this.yaw) * f + Math.cos(this.yaw) * s) * sp;
    p.z += (-Math.cos(this.yaw) * f - Math.sin(this.yaw) * s) * sp;
    p.x = Math.max(-480, Math.min(480, p.x)); p.z = Math.max(-480, Math.min(480, p.z));
    const target = this.eye(p.x, p.z);
    p.y += (target - p.y) * Math.min(1, dt * 10);
    if (p.y < TERRAIN.water + 3) p.y = TERRAIN.water + 3;
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  dispose() { this.exit(); }
}
