// Small overlays: toasts, progress chip, info chip, landing card, fallback panel.
import { CATS } from '../model/categories.js';
import { fmtHours, fmtInt, fmtDate } from '../util/format.js';

const $ = (id) => document.getElementById(id);

export const ERROR_TEXT = {
  NOT_HISTORY: "That doesn't look like a browser history file. Try the History file from Chrome or Edge, places.sqlite from Firefox, or History.json from Google Takeout.",
  LOCKED_OR_EMPTY: 'No visits found. If you copied Chrome’s History file while the browser was open, close the browser and copy it again.',
  TOO_OLD: 'Nothing in the last 12 months, so showing all dates.',
  PARSE_FAILED: 'Could not read that file. It may be damaged or only partly copied.',
  TOO_BIG: 'That file is too large to open in a browser tab.',
};

export function toast(text, kind = 'error', ms = 6000) {
  const el = document.createElement('div');
  el.className = 'toast' + (kind === 'info' ? ' info' : '');
  el.textContent = text;
  el.setAttribute('role', kind === 'info' ? 'status' : 'alert');
  $('toasts').appendChild(el);
  setTimeout(() => el.remove(), ms);
  return el;
}

export function showProgress(text) {
  const el = $('progress');
  if (text) { el.textContent = text; el.hidden = false; } else el.hidden = true;
}

export class InfoChip {
  constructor() {
    this.root = $('info'); this.toggle = $('info-toggle'); this.body = $('info-body');
    this.line = $('info-line'); this.dot = $('info-dot'); this.list = $('info-list');
    this.model = null; this.top = []; this.sel = null; this.hover = null;
    this.toggle.addEventListener('click', () => this.setOpen(this.body.hidden));
  }
  setOpen(open) {
    this.body.hidden = !open;
    this.toggle.setAttribute('aria-expanded', String(open));
  }
  show(v) { this.root.hidden = !v; }
  setModel(model) { this.model = model; this.sel = null; this.hover = null; }
  update(top, selected, hover) {
    this.top = top; this.sel = selected; this.hover = hover;
    const m = this.model;
    if (!m || !top.length) return;
    const lead = hover ?? selected ?? top[0][0];
    const s = m.slots[lead];
    this.line.textContent = (hover != null || selected != null ? '' : 'Tallest: ') + s.name;
    this.dot.style.background = CATS[s.cat].color;
    const hdr = document.createElement('div'); hdr.className = 'hdr';
    hdr.textContent = 'Tallest at this date · total time';
    const ul = document.createElement('ul');
    top.slice(0, 5).forEach(([k]) => {
      const sl = m.slots[k];
      const li = document.createElement('li');
      const d = document.createElement('span'); d.className = 'cdot'; d.style.background = CATS[sl.cat].color;
      const n = document.createElement('span'); n.className = 'nm'; n.textContent = sl.name;
      const h = document.createElement('span'); h.className = 'hr'; h.textContent = fmtHours(sl.minutes);
      li.append(d, n, h); ul.appendChild(li);
    });
    this.list.replaceChildren(hdr, ul);
    const pick = hover ?? selected;
    if (pick != null) {
      const sl = m.slots[pick];
      const div = document.createElement('div'); div.className = 'sel';
      const b = document.createElement('b'); b.textContent = sl.name;
      div.append(b, ` · ${CATS[sl.cat].label}`, document.createElement('br'),
        `${fmtHours(sl.minutes)} · ${fmtInt(sl.visits)} visits`);
      if (sl.rabbit.count) {
        const r = document.createElement('div'); r.className = 'rabbit';
        r.textContent = `${sl.rabbit.count} rabbit hole${sl.rabbit.count > 1 ? 's' : ''}`;
        div.appendChild(r);
      }
      this.list.appendChild(div);
    }
  }
  rangeText(model) { return `${fmtDate(model.range.start)} to ${fmtDate(model.range.end)}`; }
}

export function showFallback(on, topNames = []) {
  $('fallback').hidden = !on;
  const ol = $('fallback-list');
  ol.replaceChildren(...topNames.map((n) => { const li = document.createElement('li'); li.textContent = n; return li; }));
}
