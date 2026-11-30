// ChronoScape entry point: wires data -> model -> world -> UI. Everything runs locally in this tab.
import { state, set } from './state.js';
import { World } from './world.js';
import { generateSample, SAMPLE_END } from './model/sample.js';
import { aggregate, timeAt } from './model/aggregate.js';
import { layoutModel } from './model/layout.js';
import { toast, showProgress, InfoChip, ERROR_TEXT, showFallback } from './ui/overlay.js';
import { Timeline } from './ui/timeline.js';
import { openSheet, closeSheet, sheetOpen, initSheet } from './ui/help.js';
import { fmtDate, fmtInt } from './util/format.js';

const $ = (id) => document.getElementById(id);
const canvas = $('gl');
const reducedMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
set({ reduced: reducedMQ.matches });

let world = null;
let current = null; // { model, layout }
let worker = null;
const info = new InfoChip();
initSheet();

// ---------- world ----------
async function boot() {
  try {
    world = new World(canvas, {
      reduced: state.reduced,
      onSlow: () => toast('Switched to lighter graphics to keep things smooth.', 'info', 4500),
    });
    set({ tier: world.tierName });
    wireWorldEvents();
    canvas.addEventListener('webglcontextlost', () => toast('Graphics were reset by the browser. Restoring…', 'info', 4000));
    canvas.addEventListener('webglcontextrestored', () => { if (world) setTimeout(() => world.restoreContext(), 0); });
    if (!matchMedia('(pointer: fine)').matches || !document.body.requestPointerLock) $('btn-walk').hidden = true;
  } catch (e) {
    world = null;
    console.warn('WebGL unavailable:', e && e.message);
  }
  reducedMQ.addEventListener('change', () => { set({ reduced: reducedMQ.matches }); if (world) world.reduced = reducedMQ.matches; });
  try { await Promise.race([document.fonts.load('600 15px Inter'), new Promise((r) => setTimeout(r, 1500))]); } catch { /* font is optional */ }

  const sample = generateSample();
  loadVisits(sample, 'sample');
  document.body.classList.add('landing');
  if (world) world.idle = true;
  if (!world) { $('landing').hidden = true; showFallback(true, topNames(current.model)); }
}

function topNames(model) {
  return model.slots.filter((s) => !s.isTail).sort((a, b) => b.minutes - a.minutes).slice(0, 10).map((s) => `${s.name} (${Math.round(s.minutes / 60)} h)`);
}

function loadVisits(visits, source) {
  const model = aggregate(visits, { nowSec: source === 'sample' ? SAMPLE_END : Date.now() / 1000, keepDays: source === 'sample' ? 400 : 365 });
  const layout = layoutModel(model);
  current = { model, layout };
  const u = model.weeks - 1;
  if (world) world.setModel(model, layout, u);
  timeline.setModel(model, u);
  info.setModel(model);
  set({ source, u, selected: null, hover: null });
  $('subtitle').textContent = source === 'sample' ? 'Sample: Rin, a student learning to code' : `${fmtDate(model.range.start)} to ${fmtDate(model.range.end)}`;
  if (world) refreshInfo();
  if (model.fellBack) toast(ERROR_TEXT.TOO_OLD, 'info');
  return model;
}

// ---------- timeline + info ----------
let pendingU = 0, weekRaf = 0;
const timeline = new Timeline({
  // coalesce slider input to one terrain update per frame
  onChange: (u) => {
    set({ u });
    if (!world) return;
    pendingU = u;
    if (!weekRaf) weekRaf = requestAnimationFrame(() => { weekRaf = 0; world.setWeek(pendingU); });
  },
  onPlayState: (p) => set({ playing: p }),
});

function refreshInfo() {
  const top = world ? world.topNow || [] : [];
  info.update(top, state.selected, state.hover);
}

let liveTimer = 0;
function wireWorldEvents() {
  if (!world) return;
  world.on('top', (top, u) => {
    world.topNow = top;
    info.update(top, state.selected, state.hover);
    clearTimeout(liveTimer);
    liveTimer = setTimeout(() => {
      const m = current.model;
      $('live').textContent = `${fmtDate(timeAt(m, u))}. Tallest peaks: ${top.slice(0, 3).map(([k]) => m.slots[k].name).join(', ')}.`;
    }, 700);
  });
  world.on('walkExit', () => { set({ walk: false }); $('walk-hint').hidden = true; });
  world.on('tier', (t) => set({ tier: t }));
}

// ---------- phases ----------
function enterExplore(withIntro) {
  document.body.classList.remove('landing');
  $('landing').hidden = true;
  timeline.show(true); info.show(true);
  if (world) {
    world.idle = false;
    refreshInfo();
    if (withIntro && !state.reduced) {
      set({ phase: 'intro' });
      $('skip').hidden = false;
      world.rig.startIntro(() => { set({ phase: 'explore' }); $('skip').hidden = true; });
      return;
    }
  }
  set({ phase: 'explore' });
}

function skipIntro() { if (world && world.rig.introActive) world.rig.skipIntro(); }

// ---------- file loading (Web Worker) ----------
function openFile(file) {
  if (!file || state.loading) return;
  if (worker) { worker.terminate(); worker = null; }
  set({ loading: true });
  showProgress('Reading your file…');
  try { worker = new Worker('src/ingest/worker.js'); }
  catch (e) { fail('PARSE_FAILED'); return; }
  const w = worker;
  w.onmessage = (ev) => {
    const m = ev.data;
    if (m.type === 'progress') {
      showProgress(m.rows ? `Reading your file… ${fmtInt(m.rows)} rows` : 'Reading your file…');
    } else if (m.type === 'done') {
      w.terminate(); if (worker === w) worker = null;
      showProgress('Building your landscape…');
      setTimeout(() => {
        try {
          setPlaying(false);
          loadVisits(m.visits, 'file');
          enterExplore(true);
          toast(`${fmtInt(current.model.totalVisits)} visits, ${current.model.slots.filter((s) => !s.isTail).length} sites`, 'info', 4000);
          if (!world) showFallback(true, topNames(current.model));
        } catch (e) {
          console.error(e); toast(ERROR_TEXT.PARSE_FAILED);
        }
        showProgress(''); set({ loading: false });
      }, 30);
    } else if (m.type === 'error') {
      w.terminate(); if (worker === w) worker = null;
      fail(m.code, m.message);
    }
  };
  w.onerror = (e) => { console.error(e); w.terminate(); fail('PARSE_FAILED'); };
  w.postMessage({ type: 'parse', file });
}

function fail(code, message) {
  showProgress(''); set({ loading: false });
  toast(ERROR_TEXT[code] || message || ERROR_TEXT.PARSE_FAILED);
}

function setPlaying(p) { timeline.setPlaying(p); }

// ---------- pointer interaction on the landscape ----------
let hoverRaf = 0, lastPtr = null, downAt = null;
canvas.addEventListener('pointermove', (e) => {
  lastPtr = e;
  if (hoverRaf || !world || e.buttons || state.phase === 'intro' || world.walk.active) return;
  hoverRaf = requestAnimationFrame(() => {
    hoverRaf = 0;
    const hit = world.pick(lastPtr.clientX, lastPtr.clientY);
    const slot = hit && hit.slot != null ? hit.slot : null;
    if (slot !== state.hover) {
      world.labels.setHover(current.model, slot);
      set({ hover: slot });
      info.update(world.topNow || [], state.selected, slot);
      canvas.style.cursor = slot != null ? 'pointer' : '';
    }
  });
});
canvas.addEventListener('pointerleave', () => { if (state.hover != null && world) { world.labels.setHover(current.model, null); set({ hover: null }); info.update(world.topNow || [], state.selected, null); } });
canvas.addEventListener('pointerdown', (e) => { downAt = { x: e.clientX, y: e.clientY }; skipIntro(); });
canvas.addEventListener('pointerup', (e) => {
  if (!world || !downAt || state.phase === 'landing') return;
  const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
  downAt = null;
  if (moved > 5) return;
  const hit = world.pick(e.clientX, e.clientY);
  const slot = hit && hit.slot != null ? hit.slot : null;
  set({ selected: slot === state.selected ? null : slot });
  info.update(world.topNow || [], state.selected, state.hover);
  if (slot != null) info.setOpen(true);
});
canvas.addEventListener('dblclick', (e) => {
  if (!world || state.phase === 'landing') return;
  const hit = world.pick(e.clientX, e.clientY);
  if (hit && hit.slot != null) { set({ selected: hit.slot }); world.focusPeak(hit.slot); info.update(world.topNow || [], hit.slot, state.hover); }
});

// ---------- buttons ----------
$('btn-names').addEventListener('click', toggleNames);
$('btn-walk').addEventListener('click', () => toggleWalk());
$('btn-sample').addEventListener('click', () => { enterExplore(true); });
$('btn-file').addEventListener('click', () => $('file').click());
$('link-where').addEventListener('click', (e) => { e.preventDefault(); openSheet('help'); });
$('btn-about').addEventListener('click', () => openSheet('about'));
$('btn-help').addEventListener('click', () => openSheet('help'));
$('skip').addEventListener('click', skipIntro);
$('btn-full').addEventListener('click', () => {
  if (!document.fullscreenEnabled) { toast('Fullscreen is not available in this browser.', 'info'); return; }
  if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {});
});
$('file').addEventListener('change', (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) openFile(f); });

// ---------- drag and drop anywhere ----------
let dragDepth = 0;
const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
window.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth++; $('drop').hidden = false; });
window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
window.addEventListener('dragleave', (e) => { if (!hasFiles(e)) return; dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $('drop').hidden = true; });
window.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault(); dragDepth = 0; $('drop').hidden = true;
  const f = e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) openFile(f);
});

// ---------- keyboard ----------
function toggleNames() {
  if (!world) return;
  const v = !state.hideNames;
  set({ hideNames: v });
  world.labels.setHidden(v);
  $('btn-names').setAttribute('aria-pressed', String(v));
  toast(v ? 'Names hidden (H)' : 'Names shown (H)', 'info', 1500);
}
async function toggleWalk() {
  if (!world || state.phase !== 'explore') return;
  if (state.walk) { world.exitWalk(); return; }
  const ok = await world.enterWalk();
  if (ok) { set({ walk: true }); $('walk-hint').hidden = false; }
  else toast('Walk mode needs a desktop browser with mouse lock.', 'info');
}
window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (state.phase === 'intro') { skipIntro(); if (e.key === 'Escape') return; }
  const tag = e.target && e.target.tagName;
  const onButton = tag === 'BUTTON' || tag === 'A';
  const k = e.key;
  if (k === 'Escape') {
    if (closeSheet()) return;
    if (state.walk) { world.exitWalk(); return; }
    if (info && !$('info-body').hidden) { info.setOpen(false); return; }
    if (state.selected != null) { set({ selected: null }); info.update(world.topNow || [], null, state.hover); }
    return;
  }
  if (k === '?' || (k === '/' && e.shiftKey)) { e.preventDefault(); sheetOpen() ? closeSheet() : openSheet('help'); return; }
  if (sheetOpen() || state.phase === 'landing') return;
  if (k === ' ' && (!onButton || e.target === $('slider'))) { e.preventDefault(); setPlaying(!state.playing); return; }
  if (state.walk) return;
  if (k === 'ArrowLeft' || k === 'ArrowRight') {
    if (tag === 'INPUT' && e.target.type !== 'range') return;
    e.preventDefault(); timeline.step(k === 'ArrowRight' ? 1 : -1); return;
  }
  if (k === 'h' || k === 'H') { toggleNames(); return; }
  if (k === 'f' || k === 'F') { toggleWalk(); return; }
});

// ---------- frame hook for playback ----------
let lastT = performance.now();
function loop(now) {
  const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  if (state.playing) timeline.advance(dt);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// ---------- debug/read-only handle for tests ----------
Object.defineProperty(window, '__chronoscape', {
  value: { state, get model() { return current && current.model; }, get world() { return world; }, stats: () => (world ? world.stats() : null) },
});

boot().catch((e) => { console.error(e); toast('Something went wrong while starting.'); });
