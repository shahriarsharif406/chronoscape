// Performance tier detection + FPS watchdog.
export function detectTier(glRendererName = '') {
  const q = new URLSearchParams(location.search).get('tier');
  if (q === 'low' || q === 'high') return q;
  const nav = navigator;
  const software = /swiftshader|llvmpipe|software|basic render/i.test(glRendererName);
  const mobile = /android|iphone|ipad|mobile/i.test(nav.userAgent || '');
  const weak = (nav.hardwareConcurrency || 4) <= 4 || (nav.deviceMemory || 8) <= 4;
  return software || mobile || weak ? 'low' : 'high';
}

export const TIERS = {
  high: { grid: 256, trees: 2500, rocks: 400, pixelRatio: 1.5 },
  low: { grid: 160, trees: 1400, rocks: 400, pixelRatio: 1 }, // pines are ~31 triangles each
};

// Calls onSlow() once if the average frame time stays above ~42ms (below ~24fps) for `seconds`.
export class FpsWatchdog {
  constructor(onSlow, seconds = 4) {
    this.onSlow = onSlow;
    this.seconds = seconds;
    this.acc = 0;
    this.frames = 0;
    this.fired = false;
    this.fps = 60;
  }
  tick(dt) {
    if (this.fired) return;
    if (dt > 0.25) return; // ignore tab-switch hiccups
    this.acc += dt;
    this.frames++;
    if (this.acc >= this.seconds) {
      this.fps = this.frames / this.acc;
      if (this.fps < 24) {
        this.fired = true;
        this.onSlow(this.fps);
      }
      this.acc = 0;
      this.frames = 0;
    }
  }
}
