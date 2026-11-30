// Orbit camera rig: OrbitControls + idle orbit, 5 s intro flyover, focus-on-peak tween.
import * as THREE from '../../vendor/three/three.module.js';
import { OrbitControls } from '../../vendor/three/addons/OrbitControls.js';

const HOME_AZ = THREE.MathUtils.degToRad(285);
const ease = (t) => t * t * (3 - 2 * t);

export class OrbitRig {
  constructor(camera, dom) {
    this.camera = camera;
    this.controls = new OrbitControls(camera, dom);
    const c = this.controls;
    c.enableDamping = true; c.dampingFactor = 0.07;
    c.minDistance = 120; c.maxDistance = 1300; c.maxPolarAngle = 1.38;
    c.zoomSpeed = 0.7; c.rotateSpeed = 0.55; c.panSpeed = 0.6;
    c.autoRotateSpeed = 0.35;
    this.intro = null;
    this.focus = null;
    this.home();
  }

  /** Home framing: closer on wide screens so the island fills the view, further back on portrait phones. */
  homeView() {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    const R = aspect >= 1.2 ? 700 : aspect >= 0.8 ? 780 : 900;
    return { R, h: R * 0.39 };
  }

  home() {
    const { R, h } = this.homeView();
    this.camera.position.set(Math.sin(HOME_AZ) * R, h, Math.cos(HOME_AZ) * R);
    this.controls.target.set(0, 28, 0);
    this.controls.update();
  }

  get introActive() { return !!this.intro; }

  startIntro(onDone) {
    this.controls.enabled = false;
    this.intro = { t: 0, dur: 5, onDone };
  }

  skipIntro() {
    if (!this.intro) return;
    const cb = this.intro.onDone;
    this.intro = null;
    this.home();
    this.controls.enabled = true;
    cb && cb();
  }

  /** fly the camera to look at a peak */
  focusOn(x, y, z, distance = 280, instant = false) {
    const c = this.controls;
    const dir = this.camera.position.clone().sub(c.target).setY(0).normalize();
    if (!isFinite(dir.x) || dir.lengthSq() < 0.1) dir.set(0, 0, 1);
    const toPos = new THREE.Vector3(x + dir.x * distance, y + distance * 0.55, z + dir.z * distance);
    const toTarget = new THREE.Vector3(x, y * 0.7, z);
    if (instant) { this.camera.position.copy(toPos); c.target.copy(toTarget); c.update(); return; }
    this.focus = { t: 0, dur: 1.1, fromPos: this.camera.position.clone(), fromTarget: c.target.clone(), toPos, toTarget };
  }

  update(dt, { idle = false, reduced = false } = {}) {
    const c = this.controls;
    if (this.intro) {
      const it = this.intro; it.t += dt;
      const k = Math.min(1, it.t / it.dur), e = ease(k);
      const hv = this.homeView();
      const az = HOME_AZ - 1.1 * (1 - e);
      const R = hv.R * 1.28 - hv.R * 0.28 * e;
      const h = 70 + (hv.h - 70) * e;
      this.camera.position.set(Math.sin(az) * R, h, Math.cos(az) * R);
      c.target.set(0, 12 + 16 * e, 0);
      this.camera.lookAt(c.target);
      if (k >= 1) this.skipIntro();
      return;
    }
    if (this.focus) {
      const f = this.focus; f.t += dt;
      const e = ease(Math.min(1, f.t / f.dur));
      this.camera.position.lerpVectors(f.fromPos, f.toPos, e);
      c.target.lerpVectors(f.fromTarget, f.toTarget, e);
      if (f.t >= f.dur) this.focus = null;
    }
    c.autoRotate = idle && !reduced;
    c.update();
  }

  dispose() { this.controls.dispose(); }
}
