// Weapon definitions + rarity scaling + deterministic spread/recoil helpers.
// Isomorphic: imported by server (validation) and client (prediction, HUD, animation).
// All angles in DEGREES here unless a name says otherwise.

export const RARITY = {
  common:    { name: 'Common',    color: '#ffffff', dmg: 1.0,  rate: 1.0,  recoil: 1.0, mag: 1.0 },
  rare:      { name: 'Rare',      color: '#3b82f6', dmg: 1.15, rate: 1.10, recoil: 0.9, mag: 1.0 },
  epic:      { name: 'Epic',      color: '#a855f7', dmg: 1.30, rate: 1.15, recoil: 0.8, mag: 1.25 },
  legendary: { name: 'Legendary', color: '#eab308', dmg: 1.50, rate: 1.20, recoil: 0.7, mag: 1.4 },
};
export const RARITY_ORDER = ['common', 'rare', 'epic', 'legendary'];

// Base (Common) stats.
//  cooldown = seconds between shots. spread = cone half-angle in degrees:
//  base + move*(speed/8, capped at 1.5) + air (if airborne) + perShot*burstIndex (capped at burstMax); crouch*0.65.
//  falloff: full damage until `start` metres, linearly down to `min` x damage at `end` metres.
//  recoil.pattern: [pitchUpDeg, yawDeg] per consecutive shot (repeats the last entry); decay = view recovery rate (1/s).
const arPattern = Array.from({ length: 30 }, (_, i) => {
  const ramp = Math.min(i, 8) / 8;
  return [+(0.5 + 0.07 * Math.min(i, 10)).toFixed(3), +(0.72 * Math.sin(i * 0.75) * ramp).toFixed(3)];
});

// SMG: small, tight, slightly wandering kick so it stays controllable while strafing / b-hopping.
const smgPattern = Array.from({ length: 32 }, (_, i) => {
  const ramp = Math.min(i, 6) / 6;
  return [+(0.28 + 0.03 * Math.min(i, 8)).toFixed(3), +(0.3 * Math.sin(i * 0.9) * ramp).toFixed(3)];
});

// Heavy rifle: slow, heavy, mostly vertical kick that settles into a steady climb.
const heavyPattern = Array.from({ length: 20 }, (_, i) => [+(1.3 + 0.08 * Math.min(i, 6)).toFixed(3), +(0.3 * Math.sin(i * 1.1) * Math.min(i, 3) / 3).toFixed(3)]);

export const WEAPONS = {
  pistol: {
    id: 'pistol', name: 'Sidearm', auto: false, pellets: 1,
    damage: 24, headMult: 2.0, cooldown: 0.16, mag: 12, reserve: 60, reload: 1.0, draw: 0.2,
    spread: { base: 0.12, move: 0.9, air: 1.6, perShot: 0.25, burstMax: 0.9 },
    falloff: { start: 25, end: 70, min: 0.6 }, range: 220,
    recoil: { pattern: [[1.0, 0.25], [1.0, -0.25]], decay: 10 },
    burstReset: 0.35, tracer: '#fff2b0', adsFov: 62,
  },
  ar: {
    id: 'ar', name: 'Assault Rifle', auto: true, pellets: 1,
    damage: 19, headMult: 1.8, cooldown: 0.125, mag: 30, reserve: 120, reload: 2.0, draw: 0.4,
    spread: { base: 0.85, move: 2.8, air: 4.5, perShot: 0.32, burstMax: 3.8 },
    falloff: { start: 30, end: 90, min: 0.65 }, range: 260,
    recoil: { pattern: arPattern, decay: 6 },
    burstReset: 0.3, tracer: '#ffc766', adsFov: 54,
  },
  shotgun: {
    id: 'shotgun', name: 'Pump Shotgun', auto: false, pellets: 8,
    damage: 11, headMult: 1.5, cooldown: 0.85, mag: 6, reserve: 30, reload: 0.45, reloadPerShell: 0.38, draw: 0.5,
    spread: { base: 3.2, move: 1.0, air: 2.0, perShot: 0, burstMax: 0 },
    falloff: { start: 8, end: 30, min: 0.25 }, range: 80,
    recoil: { pattern: [[5.5, 0.5], [5.5, -0.5]], decay: 5 },
    burstReset: 0.5, tracer: '#ffe9a8', pump: true, adsFov: 66,
  },
  // Phase 4 -------------------------------------------------------------------------------------------------
  // SMG: ~1000 RPM, quick reload, best close-range DPS in the game (15 dmg / 0.06 s = 250 DPS vs AR 206). Balance pass: wider spread
  //      and damage that falls off from ~10 m (floor 22 % at 36 m) so it owns close range but cannot beam at mid/long range.
  smg: {
    id: 'smg', name: 'Submachine Gun', auto: true, pellets: 1,
    damage: 15, headMult: 1.4, cooldown: 0.06, mag: 30, reserve: 120, reload: 1.35, draw: 0.3,
    spread: { base: 0.75, move: 1.4, air: 2.2, perShot: 0.25, burstMax: 2.8 },
    falloff: { start: 10, end: 36, min: 0.22 }, range: 160,
    recoil: { pattern: smgPattern, decay: 8 },
    burstReset: 0.25, tracer: '#9be7ff', adsFov: 62,
  },
  // Marksman / sniper rifle: one body shot = 72, headshot = 72 x 2.5 = 180 (kills through a full 100 HP + 50 shield on any rarity).
  //  Slow bolt cycle, almost no damage falloff, deep scope zoom on RMB (scope: true -> client shows the scope reticle overlay
  //  and moves the camera to the eye). Hipfire / moving shots are very inaccurate, scoped + still is near pin-point.
  sniper: {
    id: 'sniper', name: 'Marksman Rifle', auto: false, pellets: 1, scope: true,
    damage: 72, headMult: 2.5, cooldown: 1.3, mag: 5, reserve: 20, reload: 2.6, draw: 0.7,
    spread: { base: 0.25, move: 3.5, air: 5.0, perShot: 0, burstMax: 0 },
    falloff: { start: 80, end: 220, min: 0.85 }, range: 400,
    recoil: { pattern: [[2.2, 0.25], [2.2, -0.25]], decay: 4 },
    burstReset: 1.0, tracer: '#a8f0ff', pump: true, adsFov: 22,
  },
  // Balance pass 2 ------------------------------------------------------------------------------------------
  // Heavy Rifle: slow (~250 RPM) full-auto precision rifle, 34 dmg, tight first shots, strong range. Uses the red-dot / standard ADS zoom (no scope overlay).
  heavy_ar: {
    id: 'heavy_ar', name: 'Heavy Rifle', auto: true, pellets: 1,
    damage: 34, headMult: 2.0, cooldown: 0.24, mag: 20, reserve: 80, reload: 2.2, draw: 0.45,
    spread: { base: 0.25, move: 2.2, air: 3.5, perShot: 0.28, burstMax: 2.5 },
    falloff: { start: 45, end: 130, min: 0.75 }, range: 320,
    recoil: { pattern: heavyPattern, decay: 5 },
    burstReset: 0.4, tracer: '#ffd9a0', adsFov: 46,
  },
  // Flint-Knock Pistol (gimmick): one huge shot, then you are launched backwards by `selfKnockback` m/s along -aim (rocket-jump tech).
  flintlock: {
    id: 'flintlock', name: 'Flint-Knock Pistol', auto: false, pellets: 1,
    damage: 65, headMult: 2.0, cooldown: 0.4, mag: 1, reserve: 24, reload: 1.6, draw: 0.25,
    spread: { base: 0.4, move: 1.2, air: 1.8, perShot: 0, burstMax: 0 },
    falloff: { start: 15, end: 45, min: 0.4 }, range: 140,
    recoil: { pattern: [[4.5, 0.6], [4.5, -0.6]], decay: 5 },
    burstReset: 0.5, tracer: '#ffb347', adsFov: 65, selfKnockback: 18,
  },
  // Impulse Railgun (gimmick): pin-point energy slug. Hit enemies are shoved `targetKnockback` m/s along the shot direction (+7 m/s lift) by the server.
  railgun: {
    id: 'railgun', name: 'Impulse Railgun', auto: false, pellets: 1,
    damage: 55, headMult: 1.8, cooldown: 1.1, mag: 3, reserve: 15, reload: 2.0, draw: 0.5,
    spread: { base: 0.05, move: 0.8, air: 1.2, perShot: 0, burstMax: 0 },
    falloff: { start: 60, end: 180, min: 0.8 }, range: 350,
    recoil: { pattern: [[3.0, 0.2], [3.0, -0.2]], decay: 4 },
    burstReset: 1.0, tracer: '#38bdf8', adsFov: 50, targetKnockback: 22,
  },
};
// Aim-down-sights (right mouse): tighter spread, softer recoil, per-weapon zoom FOV (hip FOV is 75).
export const ADS = { spread: 0.5, recoil: 0.75 };
export const WEAPON_IDS = Object.keys(WEAPONS);

// Final per-instance stats after rarity scaling.
export function getStats(id, rarity = 'common') {
  const w = WEAPONS[id], r = RARITY[rarity] || RARITY.common;
  return {
    ...w, rarity,
    damage: w.damage * r.dmg,
    cooldown: w.cooldown / r.rate,
    mag: Math.round(w.mag * r.mag),
    recoilMul: r.recoil,
    rarityColor: r.color,
  };
}

// Reload duration in seconds given how many rounds are currently loaded.
export function reloadTime(st, mag) {
  if (st.reloadPerShell) return st.reload + st.reloadPerShell * Math.max(0, st.mag - mag);
  return st.reload;
}

export function newWeaponInstance(id, rarity = 'common') {
  const st = getStats(id, rarity);
  return { id, rarity, mag: st.mag, reserve: WEAPONS[id].reserve };
}

// Spawn loadout (Phase 3): a Common pistol in slot 1, slots 2-3 empty (null). Everything else comes from loot.
export function startingLoadout() {
  return [newWeaponInstance('pistol'), null, null];
}

// ---------------- loot tables (server rolls, client only displays) ----------------
// Rarity weights [common, rare, epic, legendary] by crate tier (tier 1 = "hot" crates: rooftops, corner platforms, sky bridge).
export const LOOT = {
  rarityWeights: [[55, 28, 13, 4], [25, 38, 26, 11]],
  // Phase 4: SMG and sniper join the pool; balance pass 2 adds heavy_ar / flintlock / railgun (sum = 100). Railgun is the rarest.
  weaponWeights: { pistol: 16, ar: 22, shotgun: 16, smg: 14, sniper: 8, heavy_ar: 10, flintlock: 8, railgun: 6 },
  consumableWeights: { shield25: 30, shield50: 15, medkit: 30, ammo: 25 },
  crateRespawnMs: [30000, 45000],
};
// Phase 4 match flow. Server is authoritative; client only reads these for HUD text before the first `round` event.
export const MATCH = {
  roundMs: 5 * 60 * 1000,       // time limit per round
  killLimit: 15,                // first player to this many kills wins the round immediately
  intermissionMs: 8000,         // winner / podium overlay duration before the automatic reset
  multiWindowMs: 4000,          // kills closer together than this chain into Double / Triple Kill
  tdmKillLimit: 30,             // Phase 8: first TEAM to this many team kills wins a Team Deathmatch round (time limit is shared with FFA)
};
// Phase 8: game modes + teams. Mode is per round (voted on the podium, like the map). Team colours are the fixed Red / Blue tints the
// client paints on characters + nameplates in TDM; `team` on shared/map.js spawns uses these ids.
export const MODES = { ffa: { id: 'ffa', name: 'Free For All' }, tdm: { id: 'tdm', name: 'Team Deathmatch' } };
export const MODE_ORDER = Object.keys(MODES);
export const MODE_LIST = MODE_ORDER.map((id) => ({ id, name: MODES[id].name }));
export const DEFAULT_MODE = 'ffa';
export const isModeId = (id) => typeof id === 'string' && Object.prototype.hasOwnProperty.call(MODES, id);
export const TEAMS = { red: { id: 'red', name: 'Red', color: '#b5533c' }, blue: { id: 'blue', name: 'Blue', color: '#3c6eb5' } };
export const TEAM_IDS = Object.keys(TEAMS);
export const modeKillLimit = (mode) => (mode === 'tdm' ? MATCH.tdmKillLimit : MATCH.killLimit);
// Kill-streak announcer tiers (server decides, client styles by `tier`).
export const STREAK_LABELS = { double: 'Double Kill', triple: 'Triple Kill', rampage: 'Rampage', unstoppable: 'Unstoppable' };

export const CONSUMABLES = {
  shield25: { name: 'Shield Cell', color: '#38bdf8', shield: 25 },
  shield50: { name: 'Shield Battery', color: '#22d3ee', shield: 50 },
  medkit: { name: 'Medkit', color: '#4ade80', hp: 50 },
  ammo: { name: 'Ammo Pack', color: '#fbbf24', ammo: 0.5 },   // +50 % of base reserve per held weapon, capped at 2x base
};
function weighted(table, rnd) {
  const keys = Object.keys(table); let r = rnd() * keys.reduce((a, k) => a + table[k], 0);
  for (const k of keys) { if ((r -= table[k]) < 0) return k; }
  return keys[keys.length - 1];
}
export function rollRarity(tier = 0, rnd = Math.random) {
  const w = LOOT.rarityWeights[Math.min(1, tier)]; let r = rnd() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < w.length; i++) { if ((r -= w[i]) < 0) return RARITY_ORDER[i]; }
  return 'common';
}
export const rollWeaponId = (rnd = Math.random) => weighted(LOOT.weaponWeights, rnd);
export const rollConsumable = (rnd = Math.random) => weighted(LOOT.consumableWeights, rnd);
// Legendary shots get a gold tracer; everything else uses the weapon's own colour.
export const tracerColor = (st) => (st.rarity === 'legendary' ? '#ffd24a' : st.tracer);

export function spreadDeg(st, { speed = 0, grounded = true, crouch = false, burst = 0, ads = false } = {}) {
  const s = st.spread;
  let d = s.base + s.move * Math.min(speed / 8, 1.5) + (grounded ? 0 : s.air) + Math.min(s.burstMax, s.perShot * burst);
  if (crouch && grounded) d *= 0.65;
  if (ads) d *= ADS.spread;
  return d;
}

export function damageAtRange(st, dist) {
  const f = st.falloff;
  if (dist <= f.start) return st.damage;
  if (dist >= f.end) return st.damage * f.min;
  return st.damage * (1 - (1 - f.min) * ((dist - f.start) / (f.end - f.start)));
}

// Recoil kick for the n-th consecutive shot -> [pitchUpRad, yawRad]
export function recoilKick(st, n) {
  const p = st.recoil.pattern, e = p[Math.min(n, p.length - 1)];
  const k = st.recoilMul * Math.PI / 180;
  return [e[0] * k, e[1] * k];
}

// ---- deterministic spread (same seed -> same pellets on client and server) ----
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// d: unit aim vector [x,y,z]. Returns a new unit vector inside a cone of `deg` degrees.
export function spreadDir(d, deg, seed, pellet = 0) {
  if (deg <= 0) return d;
  const rnd = mulberry32((seed ^ Math.imul(pellet + 1, 0x9E3779B1)) >>> 0);
  const ang = rnd() * Math.PI * 2;
  const rad = Math.sqrt(rnd()) * Math.tan(deg * Math.PI / 180);
  // orthonormal basis around d
  const up = Math.abs(d[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0];
  let ux = d[1] * up[2] - d[2] * up[1], uy = d[2] * up[0] - d[0] * up[2], uz = d[0] * up[1] - d[1] * up[0];
  const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
  const vx = d[1] * uz - d[2] * uy, vy = d[2] * ux - d[0] * uz, vz = d[0] * uy - d[1] * ux;
  const a = Math.cos(ang) * rad, b = Math.sin(ang) * rad;
  const x = d[0] + ux * a + vx * b, y = d[1] + uy * a + vy * b, z = d[2] + uz * a + vz * b;
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}
