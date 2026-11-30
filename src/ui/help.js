// Help sheet (where to find your file) + About. Content is built with DOM APIs, never innerHTML.
const $ = (id) => document.getElementById(id);

function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (k === 'class') e.className = v; else e.setAttribute(k, v); }
  for (const k of kids) e.append(k);
  return e;
}
const code = (t) => el('code', {}, t);

const ROWS = [
  ['Chrome, Windows', '%LOCALAPPDATA%\\Google\\Chrome\\User Data\\Default\\History'],
  ['Edge, Windows', '%LOCALAPPDATA%\\Microsoft\\Edge\\User Data\\Default\\History'],
  ['Chrome, macOS', '~/Library/Application Support/Google/Chrome/Default/History'],
  ['Chrome, Linux', '~/.config/google-chrome/Default/History'],
  ['Firefox', 'Open about:profiles, then your profile folder, file places.sqlite (close Firefox first)'],
  ['Google Takeout', 'takeout.google.com, choose Chrome, download History.json'],
];

function helpContent() {
  const t = el('table');
  for (const [a, b] of ROWS) t.append(el('tr', {}, el('th', {}, a), el('td', {}, code(b))));
  return [
    el('h2', { id: 'sheet-title' }, 'Where is my history file?'),
    el('p', { class: 'hot' }, el('b', {}, 'Copy the History file to your Desktop first'), ' (Chrome locks it while open). Then drop the copy here.'),
    t,
    el('p', {}, 'Keys: ', el('kbd', {}, 'Space'), ' play, ', el('kbd', {}, '← →'), ' step a week, ',
      el('kbd', {}, 'H'), ' hide names, ', el('kbd', {}, 'F'), ' walk mode, ', el('kbd', {}, 'Esc'), ' exit, ', el('kbd', {}, '?'), ' this sheet.'),
    el('p', {}, 'Double-click a peak to fly to it. Your file is read in this tab and never uploaded.'),
  ];
}

function aboutContent() {
  return [
    el('h2', { id: 'sheet-title' }, 'ChronoScape'),
    el('p', { class: 'hot' }, 'What if your browsing history were a landscape you could walk through?'),
    el('p', {}, 'Sites become mountains. Rabbit holes become sharp peaks. The slider grows and erodes the land.'),
    el('p', {}, 'Runs fully offline in this tab. No upload, no account, no AI model. Built with three.js and sql.js.'),
  ];
}

let lastFocus = null;
export function openSheet(kind = 'help') {
  const body = $('sheet-body');
  body.replaceChildren(...(kind === 'about' ? aboutContent() : helpContent()));
  $('sheet-bg').hidden = false; $('sheet').hidden = false;
  lastFocus = document.activeElement;
  $('sheet').focus();
}
export function closeSheet() {
  if ($('sheet').hidden) return false;
  $('sheet-bg').hidden = true; $('sheet').hidden = true;
  if (lastFocus && lastFocus.focus) lastFocus.focus();
  return true;
}
export const sheetOpen = () => !$('sheet').hidden;

export function initSheet() {
  $('sheet-close').addEventListener('click', closeSheet);
  $('sheet-bg').addEventListener('click', closeSheet);
  $('sheet').addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const f = [...$('sheet').querySelectorAll('button, a[href]')];
    if (f.length <= 1) { e.preventDefault(); return; }
  });
}
