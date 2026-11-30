import { categorize, CATS } from '../src/model/categories.js';
import { aggregate, topAt } from '../src/model/aggregate.js';
import { layoutModel } from '../src/model/layout.js';
import { generateSample, SAMPLE_END, DENYLIST } from '../src/model/sample.js';
import { Heightfield } from '../src/terrain/heightfield.js';

const out = document.getElementById('out');
let fails = 0;
function t(name, fn) {
  try { fn(); out.insertAdjacentHTML('beforeend', `<div class="ok">PASS ${name}</div>`); }
  catch (e) { fails++; const d = document.createElement('div'); d.className = 'bad'; d.textContent = `FAIL ${name}: ${e.message}`; out.append(d); }
}
const eq = (a, b, m = '') => { if (a !== b) throw new Error(`${m} expected ${b}, got ${a}`); };
const N = self.ChronoNormalize;

t('normalize', () => {
  eq(N.normalizeUrl('https://www.google.co.uk/search'), 'google.com');
  eq(N.normalizeUrl('https://news.bbc.co.uk/x'), 'bbc.co.uk');
  eq(N.normalizeUrl('http://localhost:3000/'), null);
  eq(N.normalizeUrl('https://youtu.be/x'), 'youtube.com');
});
t('categorize', () => { eq(CATS.length, 9); eq(CATS[categorize('github.com')].id, 'dev'); });
const v = generateSample();
const m = aggregate(v, { nowSec: SAMPLE_END, keepDays: 400 });
t('sample', () => {
  eq(m.weeks, 26);
  if (v.domains.some((d) => DENYLIST.test(d))) throw new Error('denylist');
  const nasa = m.slots.findIndex((s) => s.name === 'nasa.gov');
  if (!(m.slots[nasa].E[15] < 0.25 * Math.max(...m.slots[nasa].E))) throw new Error('astronomy should erode by week 16');
  eq(topAt(m, 25, 8).length, 8);
});
t('layout deterministic', () => { const a = layoutModel(m), b = layoutModel(m); eq(a.seed, b.seed); eq(a.x[3], b.x[3]); });
t('heightfield', () => { const hf = new Heightfield(m, layoutModel(m), 128); hf.setTime(20); hf.advance(0, true); eq(Math.max(...hf.cur) <= 180, true); });
out.insertAdjacentHTML('beforeend', `<h3 id="summary">${fails ? fails + ' failed' : 'All passed'}</h3>`);
