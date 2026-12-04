// Player settings (Phase 5): FOV, sensitivity, aim / scroll-wheel options and fully rebindable controls.
// Pure logic, no DOM: persisted in localStorage (guarded: private mode / blocked storage just means "not saved this session").
//
// Input codes are KeyboardEvent.code strings ('KeyW', 'Space', 'Digit1' ...) or 'Mouse0'..'Mouse4' for mouse buttons.
// Every action has TWO bind slots (primary + secondary). Left / right Shift, Ctrl and Alt count as the same key.

export const STORAGE_KEY = 'blockfire.settings.v1';
export const FOV = { min: 60, max: 110, def: 75 };
export const SENS = { min: 0.1, max: 4, def: 1 };

// group order = order in the settings screen. def = default [primary, secondary].
export const ACTIONS = [
  { id: 'forward', label: 'Move forward', group: 'Movement', def: ['KeyW'] },
  { id: 'back', label: 'Move backward', group: 'Movement', def: ['KeyS'] },
  { id: 'left', label: 'Move left', group: 'Movement', def: ['KeyA'] },
  { id: 'right', label: 'Move right', group: 'Movement', def: ['KeyD'] },
  { id: 'jump', label: 'Jump', group: 'Movement', def: ['Space'] },
  { id: 'crouch', label: 'Crouch', group: 'Movement', def: ['ShiftLeft', 'KeyC'] },
  { id: 'sprint', label: 'Tactical sprint', group: 'Movement', def: ['KeyF', 'AltLeft'] },
  { id: 'shoot', label: 'Fire', group: 'Combat', def: ['Mouse0'] },
  { id: 'aim', label: 'Aim down sights / scope', group: 'Combat', def: ['Mouse2'] },
  { id: 'reload', label: 'Reload', group: 'Combat', def: ['KeyR'] },
  { id: 'grenade', label: 'Throw grenade', group: 'Combat', def: ['KeyG'] },
  { id: 'slot1', label: 'Weapon slot 1', group: 'Inventory', def: ['Digit1'] },
  { id: 'slot2', label: 'Weapon slot 2', group: 'Inventory', def: ['Digit2'] },
  { id: 'slot3', label: 'Weapon slot 3', group: 'Inventory', def: ['Digit3'] },
  { id: 'heal', label: 'Use healing item', group: 'Inventory', def: ['Digit4', 'KeyQ'] },
  { id: 'interact', label: 'Open crate / pick up', group: 'Inventory', def: ['KeyE'] },
  { id: 'drop', label: 'Drop weapon', group: 'Inventory', def: ['KeyX'] },
  { id: 'scoreboard', label: 'Scoreboard (hold)', group: 'Other', def: ['Tab'] },
  { id: 'unstuck', label: 'Unstuck', group: 'Other', def: ['KeyK', 'Backspace'] },
];
export const ACTION_IDS = ACTIONS.map((a) => a.id);
export const actionLabel = (id) => (ACTIONS.find((a) => a.id === id) || { label: id }).label;

export const DEFAULTS = Object.freeze({ fov: FOV.def, sens: SENS.def, aimToggle: false, wheel: true });

const SAME_KEY = { ShiftRight: 'ShiftLeft', ControlRight: 'ControlLeft', AltRight: 'AltLeft', MetaRight: 'MetaLeft' };
export const normCode = (c) => SAME_KEY[c] || c;
const validCode = (c) => typeof c === 'string' && /^[A-Za-z0-9]{1,24}$/.test(c);

const KEY_NAMES = {
  Space: 'Space', ShiftLeft: 'Shift', ControlLeft: 'Ctrl', AltLeft: 'Alt', MetaLeft: 'Meta', Tab: 'Tab', Backspace: 'Backspace', Enter: 'Enter',
  CapsLock: 'Caps', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Insert: 'Ins', Delete: 'Del', Home: 'Home', End: 'End',
  PageUp: 'PgUp', PageDown: 'PgDn', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\',
  Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', NumpadAdd: 'Num +', NumpadSubtract: 'Num -', NumpadMultiply: 'Num *',
  NumpadDivide: 'Num /', NumpadEnter: 'Num Enter', NumpadDecimal: 'Num .',
};
const MOUSE_NAMES = ['Left Mouse', 'Middle Mouse', 'Right Mouse', 'Mouse 4', 'Mouse 5'];
// Optional physical-key -> printed-character map (navigator.keyboard.getLayoutMap, Chromium only) so AZERTY etc. show the right letters.
let layout = null;
export function setKeyboardLayout(map) { layout = map; }
export function keyLabel(code) {
  if (!code) return 'Unbound';
  if (/^Mouse\d+$/.test(code)) return MOUSE_NAMES[+code.slice(5)] || `Mouse ${+code.slice(5) + 1}`;
  const printed = layout && layout.get && layout.get(code);
  if (typeof printed === 'string' && /^[\x21-\x7e]$/.test(printed)) return printed.toUpperCase();
  if (KEY_NAMES[code]) return KEY_NAMES[code];
  let m;
  if ((m = /^Key([A-Z])$/.exec(code))) return m[1];
  if ((m = /^Digit(\d)$/.exec(code))) return m[1];
  if ((m = /^Numpad(\d)$/.exec(code))) return `Num ${m[1]}`;
  return code;
}

const clamp = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const defaultBinds = () => Object.fromEntries(ACTIONS.map((a) => [a.id, [a.def[0] || null, a.def[1] || null]]));

// Turns whatever came out of storage into a complete, valid settings object (never throws).
export function sanitize(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const out = {
    fov: Math.round(clamp(r.fov, FOV.min, FOV.max, DEFAULTS.fov)),
    sens: Math.round(clamp(r.sens, SENS.min, SENS.max, DEFAULTS.sens) * 100) / 100,
    aimToggle: typeof r.aimToggle === 'boolean' ? r.aimToggle : DEFAULTS.aimToggle,
    wheel: typeof r.wheel === 'boolean' ? r.wheel : DEFAULTS.wheel,
    binds: defaultBinds(),
  };
  const rb = r.binds && typeof r.binds === 'object' ? r.binds : {};
  const seen = new Set();
  for (const a of ACTIONS) {                                       // unknown actions are dropped; missing ones keep their default
    const v = rb[a.id];
    if (!Array.isArray(v)) continue;
    out.binds[a.id] = [0, 1].map((i) => (validCode(v[i]) ? normCode(v[i]) : null));
  }
  for (const a of ACTIONS) {                                       // a code can only belong to one action (corrupt data: first one wins)
    out.binds[a.id] = out.binds[a.id].map((c) => { if (!c) return null; if (seen.has(c)) return null; seen.add(c); return c; });
  }
  return out;
}

export class Settings {
  // storage: anything with getItem/setItem (localStorage, or a stub in tests); null = in-memory only
  constructor(storage = null) {
    this.storage = storage; this.persistOk = !!storage; this.listeners = new Set();
    let raw = null;
    try { raw = storage ? JSON.parse(storage.getItem(STORAGE_KEY)) : null; } catch { raw = null; }
    this.v = sanitize(raw);
    this._index();
  }
  get values() { return this.v; }
  get fov() { return this.v.fov; }
  get sens() { return this.v.sens; }
  get aimToggle() { return this.v.aimToggle; }
  get wheel() { return this.v.wheel; }
  binds(action) { return this.v.binds[action] || []; }
  actionsFor(code) { return this.byCode.get(code) || []; }        // actions currently triggered by this input code
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  _index() {
    this.byCode = new Map();
    for (const a of ACTIONS) for (const c of this.v.binds[a.id]) if (c) { const l = this.byCode.get(c) || []; l.push(a.id); this.byCode.set(c, l); }
  }
  _commit() {
    this._index();
    try { if (this.storage) { this.storage.setItem(STORAGE_KEY, JSON.stringify(this.v)); this.persistOk = true; } }
    catch { this.persistOk = false; }
    for (const fn of this.listeners) fn(this);
  }

  // patch: any of { fov, sens, aimToggle, wheel }
  set(patch) {
    const n = sanitize({ ...this.v, ...patch, binds: this.v.binds });
    this.v = { ...n, binds: this.v.binds };
    this._commit();
  }
  // Binds `code` to slot 0/1 of `action`. If the code was used by another action it is taken away from it.
  // Returns { displaced: [action labels] }.
  bind(action, slot, code) {
    code = normCode(code);
    if (!ACTION_IDS.includes(action) || (slot !== 0 && slot !== 1) || !validCode(code)) return { displaced: [] };
    const displaced = [];
    const binds = {};
    for (const id of ACTION_IDS) {
      binds[id] = this.v.binds[id].map((c, i) => {
        if (c === code && !(id === action && i === slot)) { if (id !== action) displaced.push(actionLabel(id)); return null; }
        return c;
      });
    }
    binds[action][slot] = code;
    this.v = { ...this.v, binds };
    this._commit();
    return { displaced };
  }
  unbind(action, slot) {
    if (!ACTION_IDS.includes(action) || (slot !== 0 && slot !== 1)) return;
    const binds = { ...this.v.binds, [action]: this.v.binds[action].map((c, i) => (i === slot ? null : c)) };
    this.v = { ...this.v, binds };
    this._commit();
  }
  resetControls() { this.v = { ...this.v, binds: defaultBinds() }; this._commit(); }
  resetAll() { this.v = sanitize(null); this._commit(); }
}

function safeStorage() {
  try { const s = globalThis.localStorage; if (!s) return null; s.getItem(STORAGE_KEY); return s; } catch { return null; }
}
export const settings = new Settings(safeStorage());
