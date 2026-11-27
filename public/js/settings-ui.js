// Settings screen + pause menu (Phase 5). Markup lives in index.html (#settings, #pause, #menuSettings); this module fills in the
// sliders, builds the keybind rows and handles "press a key to rebind". Works from the main menu and in-game (Esc -> pause menu).
//
// Rebinding: click a slot, then press a key or a mouse button (middle / right / side buttons). Esc cancels.
// Left mouse: click the SAME slot a second time while it is waiting. Any other left click just cancels.
import { settings as defaultSettings, ACTIONS, FOV, SENS, keyLabel, normCode, setKeyboardLayout } from './settings.js';

export function initSettingsUI({ settings = defaultSettings, doc = document, win = window, onResume = () => {}, onLabels = () => {} } = {}) {
  const $ = (id) => doc.getElementById(id);
  const h = (tag, props = {}, ...kids) => {
    const e = doc.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v);
    }
    e.append(...kids);
    return e;
  };

  const panel = $('settings'), pauseEl = $('pause'), keysEl = $('sKeys'), note = $('sNote'), hint = $('sHint');
  const fov = $('sFov'), fovOut = $('sFovV'), sens = $('sSens'), sensOut = $('sSensV'), aimT = $('sAimToggle'), wheel = $('sWheel');
  const closeBtn = $('sClose'), resumeBtn = $('pResume'), resetCtl = $('sResetCtl'), resetAll = $('sResetAll');
  let isOpen = false, isPaused = false, listening = null, returnFocus = null, swallowClick = false, confirmT = 0, msg = '';

  fov.min = FOV.min; fov.max = FOV.max; fov.step = 1;
  sens.min = SENS.min; sens.max = SENS.max; sens.step = 0.05;
  const HINT = 'Click a key slot, then press a key or mouse button. Esc cancels. × clears a slot. Assigning a key that is already used moves it.';

  function syncValues() {
    fov.value = settings.fov; fovOut.textContent = `${settings.fov}°`;
    sens.value = settings.sens; sensOut.textContent = `${settings.sens.toFixed(2)}×`;
    aimT.checked = settings.aimToggle; wheel.checked = settings.wheel;
  }
  function showNote() {
    note.textContent = msg || (settings.persistOk ? '' : 'Settings cannot be saved in this browser (storage blocked), they last for this session only.');
  }

  let focusKey = null;                                      // keeps keyboard focus on the slot that was just edited
  function renderKeys() {
    keysEl.textContent = '';
    let group = null;
    for (const a of ACTIONS) {
      if (a.group !== group) { group = a.group; keysEl.append(h('h4', { text: group })); }
      const row = h('div', { class: 'krow' }, h('span', { class: 'kname', text: a.label }));
      const slots = h('span', { class: 'kslots' });
      for (const i of [0, 1]) {
        const code = settings.binds(a.id)[i];
        const waiting = listening && listening.action === a.id && listening.slot === i;
        const btn = h('button', {
          class: 'kbtn' + (waiting ? ' listening' : '') + (code ? '' : ' unbound'), type: 'button',
          'aria-label': `${a.label}, ${i ? 'secondary' : 'primary'} key: ${code ? keyLabel(code) : 'unbound'}`,
          text: waiting ? 'Press a key…' : keyLabel(code),
        });
        btn.addEventListener('click', () => onSlotClick(a.id, i, btn));
        const clear = h('button', { class: 'kx', type: 'button', title: 'Clear', 'aria-label': `Clear ${a.label} slot ${i + 1}`, text: '×' });
        clear.addEventListener('click', () => { stopListening(false); focusKey = `${a.id}:${i}`; settings.unbind(a.id, i); });
        slots.append(h('span', { class: 'kslot' }, btn, ...(code ? [clear] : [])));
        if (focusKey === `${a.id}:${i}`) btn.focus();
        if (waiting) listening.btn = btn;
      }
      row.append(slots); keysEl.append(row);
    }
    focusKey = null;
    hint.textContent = listening ? 'Press a key or mouse button for this slot…  (Esc = cancel, click the slot again = Left Mouse)' : HINT;
  }

  function onSlotClick(action, slot, btn) {
    if (swallowClick) { swallowClick = false; return; }     // the click that completed a "Left Mouse" bind must not start a new one
    if (listening && listening.action === action && listening.slot === slot) { stopListening(); return; }
    listening = { action, slot, btn }; msg = ''; showNote(); renderKeys();
  }
  function stopListening(render = true) { if (!listening) return; listening = null; if (render) renderKeys(); }
  function finish(code) {
    const { action, slot } = listening;
    listening = null; focusKey = `${action}:${slot}`;
    const r = settings.bind(action, slot, code);            // -> onChange -> renderKeys
    msg = r.displaced.length ? `${keyLabel(code)} was moved from: ${r.displaced.join(', ')}` : '';
    showNote();
  }

  // Capture-phase listeners run before the game's own handlers; while a slot is waiting they swallow the event completely.
  win.addEventListener('keydown', (e) => {
    if (!listening) {
      if (isOpen && e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); }
      return;
    }
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.code === 'Escape') { stopListening(); return; }
    if (e.repeat || !e.code) return;
    finish(normCode(e.code));
  }, true);
  win.addEventListener('mousedown', (e) => {
    if (!listening) return;
    if (e.button === 0) {
      const same = listening.btn && e.target === listening.btn;
      if (!same) { stopListening(); return; }               // any other left click just cancels (and still works normally)
      e.preventDefault(); e.stopImmediatePropagation(); swallowClick = true; finish('Mouse0');
      return;
    }
    e.preventDefault(); e.stopImmediatePropagation(); finish('Mouse' + e.button);
  }, true);
  win.addEventListener('mouseup', () => { if (swallowClick) setTimeout(() => { swallowClick = false; }, 0); }, true);

  // ---- sliders / toggles ----
  fov.addEventListener('input', () => settings.set({ fov: +fov.value }));
  sens.addEventListener('input', () => settings.set({ sens: +sens.value }));
  aimT.addEventListener('change', () => settings.set({ aimToggle: !!aimT.checked }));
  wheel.addEventListener('change', () => settings.set({ wheel: !!wheel.checked }));

  // ---- reset buttons (reset-all asks for a second click) ----
  resetCtl.addEventListener('click', () => { stopListening(false); msg = 'Controls reset to defaults'; settings.resetControls(); showNote(); });
  resetAll.addEventListener('click', () => {
    if (!confirmT) {
      resetAll.textContent = 'Click again to confirm';
      confirmT = setTimeout(() => { confirmT = 0; resetAll.textContent = 'Reset everything'; }, 3000);
      return;
    }
    clearTimeout(confirmT); confirmT = 0; resetAll.textContent = 'Reset everything';
    stopListening(false); msg = 'All settings reset to defaults'; settings.resetAll(); showNote();
  });

  settings.onChange(() => { if (isOpen) { syncValues(); renderKeys(); showNote(); } });

  function open() {
    if (isOpen) return;
    isOpen = true; msg = ''; panel.style.display = 'grid';
    returnFocus = doc.activeElement || null;
    syncValues(); renderKeys(); showNote();
    closeBtn.focus();
  }
  function close() {
    if (!isOpen) return;
    stopListening(false); isOpen = false; panel.style.display = 'none';
    if (returnFocus && returnFocus.focus) returnFocus.focus();
  }
  function setPaused(v) {
    isPaused = !!v; pauseEl.style.display = isPaused ? 'grid' : 'none';
    if (isPaused && !isOpen) resumeBtn.focus();
  }

  closeBtn.addEventListener('click', close);
  const menuBtn = $('menuSettings'); if (menuBtn) menuBtn.addEventListener('click', open);
  $('pSettings').addEventListener('click', open);
  resumeBtn.addEventListener('click', () => onResume());
  pauseEl.addEventListener('click', (e) => { if (e.target === pauseEl) onResume(); });   // click the dark backdrop = resume

  try {                                                      // nicer key names on non-QWERTY layouts (Chromium only)
    const nav = win.navigator;
    if (nav && nav.keyboard && nav.keyboard.getLayoutMap) nav.keyboard.getLayoutMap().then((m) => { setKeyboardLayout(m); if (isOpen) renderKeys(); onLabels(); }).catch(() => {});
  } catch { /* ignore */ }

  syncValues();
  return { open, close, setPaused, isOpen: () => isOpen, isPaused: () => isPaused, menuOpen: () => isOpen || isPaused };
}
