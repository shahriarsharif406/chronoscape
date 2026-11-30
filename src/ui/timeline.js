// Bottom timeline: play/pause, slider (float week index), sparkline of total activity, date readout.
import { fmtDate } from '../util/format.js';
import { timeAt, WEEK } from '../model/aggregate.js';

const $ = (id) => document.getElementById(id);

export class Timeline {
  constructor({ onChange, onPlayState }) {
    this.root = $('timeline'); this.slider = $('slider'); this.date = $('date'); this.play = $('btn-play'); this.spark = $('spark');
    this.onChange = onChange; this.onPlayState = onPlayState;
    this.model = null; this.playing = false;
    this.slider.addEventListener('input', () => { this.setPlaying(false); this._emit(+this.slider.value); });
    this.play.addEventListener('click', () => this.setPlaying(!this.playing));
    window.addEventListener('resize', () => this.drawSpark());
  }
  setModel(model, u) {
    this.model = model;
    this.slider.max = String(Math.max(1, model.weeks - 1));
    this.slider.disabled = model.weeks < 2;
    this.setValue(u ?? model.weeks - 1, false);
    this.drawSpark();
  }
  show(v) { this.root.hidden = !v; if (v) this.drawSpark(); }
  get value() { return +this.slider.value; }
  setValue(u, emit = true) {
    u = Math.max(0, Math.min(this.model.weeks - 1, u));
    this.slider.value = String(u);
    this._label(u);
    if (emit) this.onChange(u);
  }
  _emit(u) { this._label(u); this.onChange(u); }
  _label(u) {
    const m = this.model;
    const t = timeAt(m, u);
    const wk = Math.min(m.weeks - 1, Math.max(0, Math.round(u)));
    const text = `Week of ${fmtDate(m.weekStart + wk * WEEK)}`;
    this.date.textContent = fmtDate(Math.min(t, m.range.end + 1));
    this.slider.setAttribute('aria-valuetext', text);
    this.drawMarker(u);
  }
  setPlaying(p) {
    if (p && this.model && this.value >= this.model.weeks - 1 - 0.01) this.setValue(0, true);
    this.playing = p;
    this.play.classList.toggle('on', p);
    this.play.setAttribute('aria-label', p ? 'Pause timeline (Space)' : 'Play timeline (Space)');
    this.onPlayState && this.onPlayState(p);
  }
  /** called every frame while playing */
  advance(dt) {
    if (!this.playing) return;
    const nu = this.value + dt * 1.6; // ~1.6 weeks per second
    if (nu >= this.model.weeks - 1) { this.setValue(this.model.weeks - 1, true); this.setPlaying(false); return; }
    this.setValue(nu, true);
  }
  step(dir) { this.setPlaying(false); this.setValue(Math.round(this.value) + dir, true); }

  drawSpark() {
    const m = this.model; if (!m || this.root.hidden) return;
    const cv = this.spark, r = cv.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.max(40, Math.round(r.width * dpr)); cv.height = Math.round(22 * dpr);
    this._geom = { w: cv.width, h: cv.height };
    this._pts = m.totalE; this._max = Math.max(...m.totalE) || 1;
    // scale between min and max so week-to-week change is visible (decayed totals vary only a little)
    this._min = Math.min(...m.totalE) * 0.85; if (this._max - this._min < 1e-6) this._min = 0;
    this.drawMarker(this.value);
  }
  drawMarker(u) {
    const m = this.model; if (!m || !this._geom || !this._pts) return;
    const { w, h } = this._geom, g = this.spark.getContext('2d');
    g.clearRect(0, 0, w, h);
    const n = m.weeks, pad = 8; // slider thumb inset
    const X = (i) => pad + (i / Math.max(1, n - 1)) * (w - pad * 2);
    const Y = (v) => h - 2 - ((v - this._min) / (this._max - this._min)) * (h - 5);
    g.beginPath(); g.moveTo(X(0), h);
    for (let i = 0; i < n; i++) g.lineTo(X(i), Y(this._pts[i]));
    g.lineTo(X(n - 1), h); g.closePath();
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(255,194,51,.85)'); grad.addColorStop(1, 'rgba(255,107,74,.2)');
    g.fillStyle = grad; g.fill();
    g.strokeStyle = 'rgba(255,246,230,.9)'; g.lineWidth = 1.2 * (w / 400 > 1 ? 1.5 : 1);
    g.beginPath();
    for (let i = 0; i < n; i++) (i ? g.lineTo(X(i), Y(this._pts[i])) : g.moveTo(X(i), Y(this._pts[i])));
    g.stroke();
    const x = X(u);
    g.fillStyle = '#FFF6E6'; g.fillRect(x - 1, 0, 2, h);
  }
}
