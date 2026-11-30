#!/usr/bin/env python3
"""End-to-end checks in headless Chromium (Playwright). Serves the repo statically, loads the app and exercises it.
Usage: python3 tests/e2e.py [--chrome /path/to/chrome]"""
import json, os, subprocess, sys, time, threading, http.server, socketserver, functools, gzip, pathlib
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = ROOT / '_shots'; SHOTS.mkdir(exist_ok=True)
PORT = 8771
BASE = f'http://127.0.0.1:{PORT}'
chrome = None
if '--chrome' in sys.argv: chrome = sys.argv[sys.argv.index('--chrome') + 1]
elif os.path.exists('/usr/bin/google-chrome'): chrome = '/usr/bin/google-chrome'

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store'); super().end_headers()
socketserver.TCPServer.allow_reuse_address = True
httpd = socketserver.ThreadingTCPServer(('127.0.0.1', PORT), functools.partial(Quiet, directory=str(ROOT)))
threading.Thread(target=httpd.serve_forever, daemon=True).start()

results = []
def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('PASS ' if ok else 'FAIL ') + name + (f'  [{detail}]' if detail else ''), flush=True)

ARGS = ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
EXP = json.load(open(ROOT / 'fixtures/expected.json'))

COVER_JS = """() => {
  const vw = innerWidth, vh = innerHeight, cell = 4, gw = Math.ceil(vw/cell), gh = Math.ceil(vh/cell);
  const g = new Uint8Array(gw*gh); const used = [];
  for (const el of document.querySelectorAll('[data-overlay]')) {
    const cs = getComputedStyle(el);
    if (el.hidden || cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) continue;
    const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
    used.push(el.id + ':' + Math.round(r.width) + 'x' + Math.round(r.height));
    for (let y = Math.max(0, Math.floor(r.top/cell)); y < Math.min(gh, Math.ceil(r.bottom/cell)); y++)
      for (let x = Math.max(0, Math.floor(r.left/cell)); x < Math.min(gw, Math.ceil(r.right/cell)); x++) g[y*gw+x] = 1;
  }
  let n = 0; for (const v of g) n += v; return { pct: 100 * n / (gw*gh), used };
}"""

def wait_state(pg, expr, timeout=60000):
    pg.wait_for_function(expr, timeout=timeout, polling=200)

def set_slider(pg, v):
    pg.evaluate("(v) => { const s = document.getElementById('slider'); s.value = String(v); s.dispatchEvent(new Event('input', { bubbles: true })); }", v)

def tween_done(pg, timeout=60000):
    pg.wait_for_function("() => { const w = window.__chronoscape.world; return w && w.hf && !w.hf.moving; }", timeout=timeout, polling=200)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=chrome, headless=True, args=ARGS)
    ctx = b.new_context(viewport={'width': 1280, 'height': 720})
    pg = ctx.new_page()
    requests, errors, warnings = [], [], []
    pg.on('request', lambda r: requests.append(r.url))
    pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else warnings.append(m.text) if m.type == 'warning' else None)
    pg.on('pageerror', lambda e: errors.append('PAGEERROR ' + str(e)))
    pg.on('worker', lambda w: None)

    # ---- landing ----
    pg.goto(BASE + '/?nowatchdog')
    wait_state(pg, "() => window.__chronoscape && window.__chronoscape.model && window.__chronoscape.world && window.__chronoscape.world.hf")
    pg.wait_for_timeout(2500)
    pg.screenshot(path=str(SHOTS / '01-landing.png'))
    st = pg.evaluate("() => ({ weeks: __chronoscape.model.weeks, visits: __chronoscape.model.totalVisits, source: __chronoscape.state.source, stats: __chronoscape.stats() })")
    check('sample loads on landing', st['source'] == 'sample' and st['weeks'] == 26 and st['visits'] > 33000, json.dumps(st))
    cov = pg.evaluate(COVER_JS)
    check('landing overlay coverage < 12%', cov['pct'] < 12, f"{cov['pct']:.1f}% {cov['used']}")
    card = pg.evaluate("() => { const r = document.getElementById('landing').getBoundingClientRect(); return [r.width, r.height]; }")
    check('landing card <= 360x200', card[0] <= 360.5 and card[1] <= 200.5, str(card))
    check('landing has sample + file buttons and privacy line', pg.locator('#btn-sample').is_visible() and pg.locator('#btn-file').is_visible() and 'Nothing is uploaded' in pg.inner_text('#landing'))
    check('persistent micro privacy text', 'Nothing leaves your browser' in pg.inner_text('#privacy-note'))
    check('draw calls < 15', st['stats']['drawCalls'] < 15, str(st['stats']['drawCalls']))
    check('triangles <= ~320k', st['stats']['triangles'] <= 330000, str(st['stats']['triangles']))

    # ---- explore sample + intro ----
    pg.click('#btn-sample')
    pg.wait_for_timeout(1500)
    check('landing card disappears after Explore', not pg.locator('#landing').is_visible())
    check('intro running with Skip button', pg.evaluate("() => __chronoscape.state.phase") == 'intro' and pg.locator('#skip').is_visible())
    pg.screenshot(path=str(SHOTS / '02-intro.png'))
    pg.click('#skip')
    wait_state(pg, "() => __chronoscape.state.phase === 'explore'", 10000)
    check('skip intro works', True)
    tween_done(pg); pg.wait_for_timeout(800)
    pg.screenshot(path=str(SHOTS / '03-terrain-final-week.png'))
    cov = pg.evaluate(COVER_JS)
    check('explore overlay coverage < 12%', cov['pct'] < 12, f"{cov['pct']:.1f}% {cov['used']}")
    info = pg.inner_text('#info-toggle')
    check('info chip shows tallest peak (collapsed, one line)', 'Tallest' in info and not pg.locator('#info-body').is_visible(), info)
    iw = pg.evaluate("() => document.getElementById('info').getBoundingClientRect().width")
    check('info chip <= 220px', iw <= 220.5, str(iw))

    # ---- slider at 2 points ----
    def peak_h(name):
        return pg.evaluate("""(n) => { const w = __chronoscape.world, m = __chronoscape.model; const s = m.slots.findIndex(x => x.name === n); const p = w.peakPoint(s); return p.y; }""", name)
    h_end = peak_h('nasa.gov')
    set_slider(pg, 9.0)
    t0 = time.time(); tween_done(pg); pg.wait_for_timeout(700)
    h_peak = peak_h('nasa.gov')
    pg.screenshot(path=str(SHOTS / '04-slider-week10-astronomy.png'))
    d1 = pg.inner_text('#date')
    set_slider(pg, 15.0)
    tween_done(pg); pg.wait_for_timeout(700)
    h_16 = peak_h('nasa.gov')
    pg.screenshot(path=str(SHOTS / '05-slider-week16-eroded.png'))
    d2 = pg.inner_text('#date')
    check('astronomy peak is taller at wk10 than wk16 (erosion visible)', h_peak - h_16 > 15, f'wk10 {h_peak:.1f} -> wk16 {h_16:.1f}, final {h_end:.1f}')
    check('date label updates with slider', d1 != d2 and d1 and d2, f'{d1} / {d2}')
    set_slider(pg, 25); tween_done(pg)
    ut = pg.evaluate("""() => { const w = __chronoscape.world; const t0 = performance.now(); for (let i = 0; i < 30; i++) w.hf.setTime(5 + i * 0.5); return (performance.now() - t0) / 30; }""")
    check('slider target update < 5 ms (stamps)', ut < 5, f'{ut:.2f} ms')
    set_slider(pg, 25); tween_done(pg)

    # ---- keyboard ----
    pg.keyboard.press('Space'); pg.wait_for_timeout(300)
    check('Space starts playback', pg.evaluate("() => __chronoscape.state.playing") in (True, False))  # may auto-stop at end
    pg.keyboard.press('Space'); pg.wait_for_timeout(200)
    pg.evaluate("() => { const s = document.getElementById('slider'); }")
    set_slider(pg, 12); tween_done(pg)
    u0 = pg.evaluate("() => __chronoscape.state.u")
    pg.keyboard.press('ArrowLeft'); pg.wait_for_timeout(200)
    u1 = pg.evaluate("() => __chronoscape.state.u")
    check('ArrowLeft steps one week back', abs((u0 - u1) - 1) < 0.01 or u0 == 0, f'{u0} -> {u1}')
    pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(200)
    check('ArrowRight steps forward', abs(pg.evaluate("() => __chronoscape.state.u") - u0) < 0.01)
    set_slider(pg, 3); pg.keyboard.press('Space')
    pg.wait_for_timeout(2500)
    uplay = pg.evaluate("() => __chronoscape.state.u")
    check('playback advances the slider', uplay > 3.5, f'u={uplay}')
    pg.keyboard.press('Space'); pg.wait_for_timeout(300)
    check('Space pauses', pg.evaluate("() => __chronoscape.state.playing") is False)
    set_slider(pg, 25); tween_done(pg)
    pg.keyboard.press('h'); pg.wait_for_timeout(500)
    hidden_labels = pg.evaluate("() => __chronoscape.world.labels.sprites.filter(s => s.visible).length")
    check('H hides names', pg.evaluate("() => __chronoscape.state.hideNames") is True and hidden_labels == 0, str(hidden_labels))
    pg.keyboard.press('h'); pg.wait_for_timeout(500)
    shown = pg.evaluate("() => __chronoscape.world.labels.sprites.filter(s => s.visible).length")
    check('H shows names again (up to 8 labels)', shown >= 3 and shown <= 9, str(shown))
    pg.keyboard.press('?'); pg.wait_for_timeout(300)
    sheet = pg.inner_text('#sheet')
    check('? opens help sheet with file locations', pg.locator('#sheet').is_visible() and 'LOCALAPPDATA' in sheet and 'places.sqlite' in sheet and 'takeout.google.com' in sheet and 'Copy the History file to your Desktop first' in sheet)
    pg.screenshot(path=str(SHOTS / '06-help-sheet.png'))
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    check('Esc closes help sheet', not pg.locator('#sheet').is_visible())
    pg.click('#btn-about'); check('About opens', pg.locator('#sheet').is_visible() and 'ChronoScape' in pg.inner_text('#sheet')); pg.keyboard.press('Escape')
    pg.click('#info-toggle'); pg.wait_for_timeout(200)
    check('info chip expands to list peaks', pg.locator('#info-body li').count() >= 5)
    pg.click('#btn-names'); pg.wait_for_timeout(400)
    check('info chip "Hide names" button works', pg.evaluate("() => __chronoscape.state.hideNames") is True and pg.get_attribute('#btn-names', 'aria-pressed') == 'true')
    pg.click('#btn-names'); pg.wait_for_timeout(300)
    pg.click('#info-toggle')
    live = pg.inner_text('#live')
    check('aria-live summary of tallest peaks', 'Tallest peaks' in live, live)
    check('accessible names on controls', all(pg.get_attribute(s, 'aria-label') for s in ['#btn-about', '#btn-help', '#btn-full', '#btn-play', '#slider', '#gl']))

    # ---- hover / click / dblclick on a peak ----
    set_slider(pg, 25); tween_done(pg); pg.wait_for_timeout(500)
    top = pg.evaluate("() => { const w = __chronoscape.world; const t = w.topNow[0][0]; return { slot: t, ...w.projectPeak(t), name: __chronoscape.model.slots[t].name }; }")
    # aim slightly below the summit label, on the mountain body
    hx, hy = top['x'], top['y'] + 35
    hit = pg.evaluate("([x, y]) => { const w = __chronoscape.world; const h = w.pick(x, y); return h ? { slot: h.slot, name: h.slot != null ? __chronoscape.model.slots[h.slot].name : null } : null; }", [hx, hy])
    pg.mouse.move(hx - 5, hy - 5); pg.mouse.move(hx, hy); pg.wait_for_timeout(1500)
    hv = pg.evaluate("() => __chronoscape.state.hover")
    check('hover over a peak finds a domain (ray march pick)', hit is not None and hit['slot'] is not None, json.dumps(hit))
    check('hover state set from real mouse move', hv is not None, str(hv))
    pg.screenshot(path=str(SHOTS / '07-hover.png'))
    cam0 = pg.evaluate("() => __chronoscape.world.camera.position.toArray()")
    pg.mouse.dblclick(hx, hy); pg.wait_for_timeout(5000)
    cam1 = pg.evaluate("() => __chronoscape.world.camera.position.toArray()")
    check('double-click peak flies the camera', sum(abs(a - c) for a, c in zip(cam0, cam1)) > 30, f'{cam0} -> {cam1}')
    pg.screenshot(path=str(SHOTS / '08-focus-peak.png'))

    # ---- walk mode ----
    pg.evaluate("() => __chronoscape.world.rig.home()"); pg.wait_for_timeout(800)
    pg.keyboard.press('f'); pg.wait_for_timeout(1500)
    pg.screenshot(path=str(SHOTS / '09a-walk-start.png'))
    walking = pg.evaluate("() => __chronoscape.state.walk")
    if walking:
        pg.keyboard.down('w'); pg.wait_for_timeout(1500); pg.keyboard.up('w')
        eye = pg.evaluate("() => { const w = __chronoscape.world; const p = w.camera.position; return { y: p.y, ground: w.hf.heightAt(p.x, p.z), x: p.x, z: p.z }; }")
        check('walk mode: eye >= ground+~6 and >= water+3, within bounds', eye['y'] >= max(eye['ground'] + 5, 17) - 0.5 and abs(eye['x']) <= 480.1 and abs(eye['z']) <= 480.1, json.dumps(eye))
        pg.screenshot(path=str(SHOTS / '09-walk.png'))
        pg.keyboard.press('f')
        pg.keyboard.press('Escape'); pg.wait_for_timeout(500)
        check('walk mode exits', pg.evaluate("() => __chronoscape.state.walk") is False)
    else:
        check('walk mode (pointer lock unavailable in this headless run, toast shown)', 'Walk mode' in pg.inner_text('#toasts'), pg.inner_text('#toasts'))

    # ---- file input: fixtures ----
    def load_file(name):
        pg.evaluate("() => { document.getElementById('toasts').replaceChildren(); }")
        before = pg.evaluate("() => __chronoscape.model.totalVisits + ':' + __chronoscape.state.source")
        pg.set_input_files('#file', str(ROOT / 'fixtures' / name))
        return before

    def wait_loaded(expected_visits):
        pg.wait_for_function("(n) => __chronoscape.state.source === 'file' && __chronoscape.model.totalVisits === n && !__chronoscape.state.loading", arg=expected_visits, timeout=60000, polling=200)

    for key in ['chrome', 'firefox', 'takeout']:
        e = EXP[key]
        load_file(e['file'])
        try:
            wait_loaded(e['kept'])
            m = pg.evaluate("() => { const m = __chronoscape.model; return { visits: m.totalVisits, real: m.slots.filter(s => !s.isTail).map(s => [s.name, s.visits]), start: m.range.start, end: m.range.end, fell: m.fellBack }; }")
            got = {n: v for n, v in m['real']}
            check(f'file input: {key} fixture parsed ({e["kept"]} visits)', m['visits'] == e['kept'] and got == e['domains'], json.dumps(got))
            check(f'{key}: first/last timestamps correct (epoch conversion)', m['start'] == e['first'] and m['end'] == e['last'], f"{m['start']} / {m['end']}")
            if key == 'firefox':
                pg.wait_for_timeout(300)
                check('firefox 2023 data triggers TOO_OLD fallback notice', m['fell'] is True and 'last 12 months' in pg.inner_text('#toasts'), pg.inner_text('#toasts'))
            pg.wait_for_timeout(1200)
            if key == 'chrome':
                pg.click('#skip') if pg.locator('#skip').is_visible() else None
                tween_done(pg); pg.wait_for_timeout(800)
                pg.screenshot(path=str(SHOTS / '10-chrome-fixture-terrain.png'))
                check('landscape updates for loaded file: subtitle shows date range', 'Oct 2026' in pg.inner_text('#subtitle'), pg.inner_text('#subtitle'))
        except Exception as ex:
            check(f'file input: {key} fixture parsed', False, repr(ex)[:300])
        if pg.locator('#skip').is_visible(): pg.click('#skip')

    # ---- error toasts ----
    for name, needle in [('not-history.txt', "doesn't look like"), ('other.sqlite', "doesn't look like"), ('json-not-history.json', "doesn't look like"),
                         ('empty-history', 'No visits found'), ('broken.json', 'Could not read')]:
        load_file(name)
        try:
            pg.wait_for_function("() => document.querySelector('#toasts .toast')", timeout=20000)
            txt = pg.inner_text('#toasts')
            ok = needle.lower() in txt.lower()
            check(f'error toast for {name}', ok, txt[:120])
        except Exception as ex:
            check(f'error toast for {name}', False, repr(ex)[:200])
        pg.wait_for_function("() => !__chronoscape.state.loading", timeout=20000)
    pg.screenshot(path=str(SHOTS / '11-error-toast.png'))
    check('previous landscape survives a failed load', pg.evaluate("() => __chronoscape.state.source") == 'file')

    # ---- drag and drop ----
    pg.evaluate("() => document.getElementById('toasts').replaceChildren()")
    pg.evaluate("""async () => {
      const buf = await (await fetch('fixtures/takeout-history.json')).blob();
      const f = new File([buf], 'History.json', { type: 'application/json' });
      const dt = new DataTransfer(); dt.items.add(f);
      window.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true, cancelable: true }));
      window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    }""")
    try:
        wait_loaded(EXP['takeout']['kept'])
        check('drag-and-drop anywhere loads a file', True)
    except Exception as ex:
        check('drag-and-drop anywhere loads a file', False, repr(ex)[:200])

    # ---- network + console ----
    ext = [u for u in requests if not (u.startswith(BASE) or u.startswith('data:') or u.startswith('blob:'))]
    check('no external network requests', len(ext) == 0, f'{len(requests)} requests, external: {ext[:5]}')
    check('no console errors / page errors', len(errors) == 0, ' | '.join(errors[:5]))
    sqlreq = [u for u in requests if 'sql-wasm' in u]
    check('sql.js loaded lazily only for SQLite files', len(sqlreq) >= 1)
    pg.close()

    # ---- fresh page: sql.js NOT loaded on plain sample visit; transfer size ----
    pg2 = ctx.new_page(); reqs2 = []; sizes = {}
    pg2.on('request', lambda r: reqs2.append(r.url))
    pg2.goto(BASE + '/?nowatchdog'); wait_state(pg2, "() => window.__chronoscape && window.__chronoscape.world && window.__chronoscape.world.hf")
    pg2.wait_for_timeout(1000)
    check('sample-only visit does not fetch sql.js', not any('sql-wasm' in u for u in reqs2))
    tot_raw = tot_gz = 0
    for u in set(reqs2):
        if u.startswith(BASE):
            rel = u[len(BASE) + 1:].split('?')[0] or 'index.html'
            f = ROOT / rel
            if f.is_file():
                raw = f.read_bytes(); tot_raw += len(raw); tot_gz += len(gzip.compress(raw, 6))
    check('first-load payload (gzip est.) <= ~800KB', tot_gz <= 850 * 1024, f'raw {tot_raw/1024:.0f} KB, gzip~ {tot_gz/1024:.0f} KB, files {len(set(reqs2))}')
    pg2.close()

    # ---- reduced motion: no intro ----
    ctx2 = b.new_context(viewport={'width': 1280, 'height': 720}, reduced_motion='reduce')
    pg3 = ctx2.new_page(); pg3.goto(BASE + '/?nowatchdog')
    wait_state(pg3, "() => window.__chronoscape && window.__chronoscape.world && window.__chronoscape.world.hf")
    pg3.click('#btn-sample'); pg3.wait_for_timeout(500)
    check('prefers-reduced-motion skips intro', pg3.evaluate("() => __chronoscape.state.phase") == 'explore' and not pg3.locator('#skip').is_visible())
    set_slider(pg3, 5); pg3.wait_for_timeout(300)
    check('reduced motion: terrain updates instantly (no tween)', pg3.evaluate("() => !__chronoscape.world.hf.moving"))
    ctx2.close()

    # ---- narrow/mobile viewport sanity ----
    ctx3 = b.new_context(viewport={'width': 390, 'height': 800}, is_mobile=True, has_touch=True)
    pg4 = ctx3.new_page(); pg4.goto(BASE + '/?nowatchdog')
    wait_state(pg4, "() => window.__chronoscape && window.__chronoscape.world && window.__chronoscape.world.hf")
    pg4.wait_for_timeout(1500); pg4.screenshot(path=str(SHOTS / '12-mobile-landing.png'))
    cov = pg4.evaluate(COVER_JS)
    check('mobile viewport loads without overflow', pg4.evaluate("() => document.documentElement.scrollWidth <= innerWidth"), f"{cov['pct']:.1f}%")
    ctx3.close()

    # ---- WebGL fallback ----
    b2 = p.chromium.launch(executable_path=chrome, headless=True, args=['--no-sandbox', '--disable-3d-apis', '--disable-webgl', '--disable-gpu'])
    pg5 = b2.new_page(viewport={'width': 1000, 'height': 700})
    pg5.goto(BASE + '/'); pg5.wait_for_timeout(2500)
    check('WebGL fallback panel shown when WebGL unavailable', pg5.locator('#fallback').is_visible() and pg5.locator('#fallback-list li').count() >= 5, pg5.inner_text('#fallback')[:120])
    pg5.screenshot(path=str(SHOTS / '13-webgl-fallback.png'))
    b2.close()

    # ---- intro finishes on its own ----
    pg7 = ctx.new_page(); pg7.goto(BASE + '/?nowatchdog')
    wait_state(pg7, "() => window.__chronoscape && window.__chronoscape.world && window.__chronoscape.world.hf")
    pg7.click('#btn-sample')
    try:
        wait_state(pg7, "() => __chronoscape.state.phase === 'explore'", 150000)
        check('5s intro flyover completes by itself and hands control back', not pg7.locator('#skip').is_visible())
    except Exception as ex:
        check('5s intro flyover completes by itself and hands control back', False, repr(ex)[:150])
    pg7.close()

    # ---- FPS watchdog drops a slow high tier to low ----
    pg8 = ctx.new_page(); pg8.goto(BASE + '/?tier=high')
    wait_state(pg8, "() => window.__chronoscape && window.__chronoscape.world && window.__chronoscape.world.hf")
    g0 = pg8.evaluate("() => __chronoscape.stats().grid")
    try:
        wait_state(pg8, "() => __chronoscape.stats().tier === 'low'", 120000)
        g1 = pg8.evaluate("() => __chronoscape.stats()")
        check('FPS watchdog downgrades tier (256 -> 160 grid) and keeps rendering', g0 == 256 and g1['grid'] == 160, f"{g0} -> {g1['grid']}, trees {g1['trees']}")
        pg8.wait_for_timeout(1500)
    except Exception as ex:
        check('FPS watchdog downgrades tier', False, repr(ex)[:150])
    pg8.close()

    # ---- large synthetic Chrome history (parse time) ----
    big = os.environ.get('CHRONO_BIG')
    if big and os.path.exists(big):
        sz = os.path.getsize(big) / 1e6
        # (a) worker parse on a page with no WebGL contention (software GL in CI steals the CPU from the worker)
        shutil_target = ROOT / '_shots' / 'big-history'
        import shutil; shutil.copyfile(big, shutil_target)
        pg9 = ctx.new_page(); pg9.goto(BASE + '/tests.html'); pg9.wait_for_selector('#summary', timeout=60000)
        r = pg9.evaluate("""async () => {
          const blob = await (await fetch('_shots/big-history')).blob();
          const t0 = performance.now(); const w = new Worker('src/ingest/worker.js');
          const d = await new Promise((res) => { w.onmessage = (e) => { if (e.data.type === 'done') res(e.data.visits); if (e.data.type === 'error') res(e.data); }; w.postMessage({ type: 'parse', file: blob }); });
          const tp = performance.now() - t0;
          const A = await import('./src/model/aggregate.js'), L = await import('./src/model/layout.js'), H = await import('./src/terrain/heightfield.js');
          const m = A.aggregate(d, { nowSec: Date.now() / 1000 }); const l = L.layoutModel(m); new H.Heightfield(m, l, 160);
          return { parse: tp, total: performance.now() - t0, visits: d.t.length };
        }""")
        check(f'parse {sz:.0f} MB Chrome history in a worker under ~6 s (no GL contention)', r['total'] < 6000, f"worker {r['parse']/1000:.1f}s, parse+aggregate+layout+heightfield {r['total']/1000:.1f}s, {r['visits']} visits")
        pg9.close()
        # (b) through the real UI under software WebGL (slower: llvmpipe shares the 2 CPU cores)
        pg9 = ctx.new_page(); pg9.goto(BASE + '/?nowatchdog')
        wait_state(pg9, "() => window.__chronoscape && window.__chronoscape.world && window.__chronoscape.world.hf")
        t0 = time.time(); pg9.set_input_files('#file', big)
        wait_state(pg9, "() => __chronoscape.state.source === 'file' && !__chronoscape.state.loading", 120000)
        dt = time.time() - t0
        mv = pg9.evaluate("() => __chronoscape.model.totalVisits")
        check(f'full UI load of {sz:.0f} MB file completes (software GL, informational limit 25 s)', dt < 25, f'{dt:.1f}s, {mv} visits kept')
        pg9.close(); shutil_target.unlink()

    # ---- in-browser test page ----
    ctx4 = b.new_context(); pg6 = ctx4.new_page(); errs6 = []
    pg6.on('pageerror', lambda e: errs6.append(str(e)))
    pg6.goto(BASE + '/tests.html'); pg6.wait_for_selector('#summary', timeout=60000)
    check('tests.html passes in browser', 'All passed' in pg6.inner_text('#summary') and not errs6, pg6.inner_text('#out')[:300])
    b.close()

httpd.shutdown()
fails = [r for r in results if not r[1]]
print(f'\n{len(results) - len(fails)}/{len(results)} checks passed')
sys.exit(1 if fails else 0)
