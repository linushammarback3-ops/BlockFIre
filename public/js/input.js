// Input router (Phase 5): turns raw keyboard / mouse events into the player's *actions* using the rebindable
// bindings from settings.js. Knows nothing about the game: main.js supplies press(action) / release(action).
//
//  - held-style actions (move, crouch, fire, aim) are polled with isDown(action)
//  - edge-style actions (jump, reload, slots ...) arrive through press(action), once per physical press (key repeat is ignored)
//  - one code can only be bound to one action (settings.bind enforces it), but this works with several anyway
import { normCode } from './settings.js';

export function createInput(settings, { press, release }) {
  const held = new Set();                                    // normalised codes currently down: 'KeyW', 'Space', 'Mouse0' ...
  const isDown = (action) => settings.binds(action).some((c) => c && held.has(c));

  function down(code, e) {
    const acts = settings.actionsFor(code);
    // Stop the browser acting on keys the game uses (Tab focus, Space scroll, Backspace ...) but leave Ctrl/Alt/Meta shortcuts alone.
    if (acts.length && e && e.preventDefault && !e.ctrlKey && !e.metaKey && !e.altKey) e.preventDefault();
    held.add(code);
    if (e && e.repeat) return;                               // held key auto-repeat never re-triggers an action (one press = one action)
    for (const a of acts) press(a);
  }
  function up(code) {
    held.delete(code);
    for (const a of settings.actionsFor(code)) if (!isDown(a)) release(a);   // released only when no other bound input is still down
  }

  return {
    held, isDown,
    keydown(e) { if (e.code) down(normCode(e.code), e); },
    keyup(e) { if (e.code) up(normCode(e.code)); },
    mousedown(e) { down('Mouse' + e.button, null); },
    mouseup(e) { up('Mouse' + e.button); },
    // Window lost focus / pointer lock lost / bindings changed: forget everything that is "down" so nothing gets stuck.
    clear() { held.clear(); },
  };
}
