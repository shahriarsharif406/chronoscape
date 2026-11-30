// Tiny observable store shared by UI modules.
const listeners = new Set();

export const state = {
  phase: 'landing', // landing | intro | explore
  source: 'sample', // sample | file
  u: 0, // fractional week index shown by the slider
  playing: false,
  hideNames: false,
  walk: false,
  selected: null, // slot index
  hover: null,
  tier: 'high',
  reduced: false,
  loading: false,
};

export function set(patch) {
  let changed = false;
  for (const k of Object.keys(patch)) if (state[k] !== patch[k]) { state[k] = patch[k]; changed = true; }
  if (changed) for (const fn of listeners) fn(state, patch);
}

export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
