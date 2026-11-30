// Canvas-sprite labels: teal pill + category accent dot. Top 8 peaks plus one hover label.
import * as THREE from '../../vendor/three/three.module.js';
import { CATS } from '../model/categories.js';

const PILL_H = 0.036; // fraction of screen height (sizeAttenuation=false)

function pillTexture(text, color) {
  const dpr = 2, h = 38 * dpr, pad = 14 * dpr, dot = 7 * dpr;
  const cv = document.createElement('canvas');
  const g = cv.getContext('2d');
  g.font = `600 ${15 * dpr}px Inter, system-ui, sans-serif`;
  const tw = Math.ceil(g.measureText(text).width);
  cv.width = tw + pad * 2 + dot * 2 + 8 * dpr; cv.height = h;
  const g2 = cv.getContext('2d');
  g2.font = `600 ${15 * dpr}px Inter, system-ui, sans-serif`;
  g2.textBaseline = 'middle';
  const r = h / 2;
  g2.beginPath();
  g2.moveTo(r, 1); g2.arcTo(cv.width - 1, 1, cv.width - 1, h - 1, r - 1); g2.arcTo(cv.width - 1, h - 1, 1, h - 1, r - 1);
  g2.arcTo(1, h - 1, 1, 1, r - 1); g2.arcTo(1, 1, cv.width - 1, 1, r - 1); g2.closePath();
  g2.fillStyle = 'rgba(6,78,84,0.86)'; g2.fill();
  g2.lineWidth = 1.5 * dpr; g2.strokeStyle = 'rgba(255,194,51,0.55)'; g2.stroke();
  g2.fillStyle = color; g2.beginPath(); g2.arc(pad + dot * 0.2, h / 2, dot, 0, Math.PI * 2); g2.fill();
  g2.fillStyle = '#FFF6E6'; g2.fillText(text, pad + dot * 2 + 2 * dpr, h / 2 + dpr * 0.5);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 2;
  return { tex: t, ratio: cv.width / cv.height };
}

export class Labels {
  constructor(scene, hf, count = 8) {
    this.hf = hf;
    this.cache = new Map();
    this.hidden = false;
    this.sprites = [];
    this.slots = new Array(count).fill(null);
    for (let i = 0; i < count + 1; i++) {
      const m = new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false, fog: false });
      const sp = new THREE.Sprite(m);
      sp.visible = false; sp.renderOrder = 10 + i; sp.frustumCulled = false;
      scene.add(sp);
      this.sprites.push(sp);
    }
    this.hoverSprite = this.sprites[count];
    this.hoverSlot = null;
    this.scene = scene;
  }

  _tex(model, slot) {
    const s = model.slots[slot];
    const key = s.name + '|' + s.cat;
    let e = this.cache.get(key);
    if (!e) { e = pillTexture(s.name, CATS[s.cat].color); this.cache.set(key, e); }
    return e;
  }

  _apply(sp, model, slot) {
    const e = this._tex(model, slot);
    sp.material.map = e.tex; sp.material.needsUpdate = true;
    sp.scale.set(PILL_H * e.ratio, PILL_H, 1);
  }

  /** Assign the top peaks (array of slot indices). */
  setTop(model, slots) {
    for (let i = 0; i < this.slots.length; i++) {
      const s = slots[i] ?? null;
      this.slots[i] = s;
      if (s === null) { this.sprites[i].visible = false; continue; }
      this._apply(this.sprites[i], model, s);
    }
    this.model = model;
  }

  setHover(model, slot) {
    this.hoverSlot = slot;
    if (slot === null || this.slots.includes(slot)) { this.hoverSprite.visible = false; this.hoverSlot = null; return; }
    this._apply(this.hoverSprite, model, slot);
    this.model = model;
  }

  /** Reposition above current peak heights, then hide lower-ranked labels that would overlap on screen. */
  update(layout, camera) {
    const { hf } = this;
    const place = (sp, slot) => {
      const x = layout.x[slot], z = layout.z[slot];
      sp.position.set(x, hf.heightAt(x, z) + 20, z);
    };
    const order = [];
    if (this.hoverSlot !== null) { place(this.hoverSprite, this.hoverSlot); this.hoverSprite.visible = true; order.push(this.hoverSprite); }
    else this.hoverSprite.visible = false;
    this.slots.forEach((s, i) => {
      const sp = this.sprites[i];
      if (s === null || this.hidden) { sp.visible = false; return; }
      place(sp, s); sp.visible = true; order.push(sp);
    });
    if (!camera) return;
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    const kept = [];
    const v = this._v || (this._v = new THREE.Vector3());
    for (const sp of order) {
      v.copy(sp.position).project(camera);
      const w = sp.scale.x / (tan * camera.aspect), h = sp.scale.y / tan;
      if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) { sp.visible = false; continue; }
      let clash = false;
      for (const k of kept) {
        if (Math.abs(v.x - k.x) < (w + k.w) / 2 && Math.abs(v.y - k.y) < (h + k.h) / 2) { clash = true; break; }
      }
      if (clash) sp.visible = false; else kept.push({ x: v.x, y: v.y, w, h });
    }
  }

  setHidden(v) { this.hidden = v; }

  dispose() {
    for (const sp of this.sprites) { this.scene.remove(sp); sp.material.dispose(); }
    for (const e of this.cache.values()) e.tex.dispose();
    this.cache.clear();
  }
}
