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

  async enter(fromCamera) {
    if (this.active) return true;
    this._saved = { pos: this.camera.position.clone(), quat: this.camera.quaternion.clone() };
    const dir = new THREE.Vector3(); fromCamera.getWorldDirection(dir);
    this.yaw = Math.atan2(-dir.x, -dir.z);
    this.pitch = -0.12;
    const p = this.camera.position;
    p.x = Math.max(-480, Math.min(480, p.x * 0.6)); p.z = Math.max(-480, Math.min(480, p.z * 0.6));
    p.y = this.eye(p.x, p.z);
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
