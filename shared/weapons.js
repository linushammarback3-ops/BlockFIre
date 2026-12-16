// Weapon definitions + rarity scaling + deterministic spread/recoil helpers.
// Isomorphic: imported by server (validation) and client (prediction, HUD, animation).
// All angles in DEGREES here unless a name says otherwise.

export const RARITY = {
  common:    { name: 'Common',    color: '#ffffff', dmg: 1.0,  rate: 1.0,  recoil: 1.0, mag: 1.0 },
  rare:      { name: 'Rare',      color: '#3b82f6', dmg: 1.07, rate: 1.10, recoil: 0.9, mag: 1.0 },
  epic:      { name: 'Epic',      color: '#a855f7', dmg: 1.14, rate: 1.15, recoil: 0.8, mag: 1.25 },
  legendary: { name: 'Legendary', color: '#eab308', dmg: 1.22, rate: 1.20, recoil: 0.7, mag: 1.4 },
};
export const RARITY_ORDER = ['common', 'rare', 'epic', 'legendary'];

// TTK pass: rarity damage is compressed (1.0 / 1.07 / 1.14 / 1.22) and base damage lowered so time-to-kill vs 100 HP + 50 shield (150 EHP) is ~40 % longer.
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

// LMG: steady, mostly vertical climb that keeps rising for the whole 70-round belt (tiny sideways drift).
const lmgPattern = Array.from({ length: 40 }, (_, i) => [+(0.75 + 0.045 * Math.min(i, 14)).toFixed(3), +(0.12 * Math.sin(i * 0.8)).toFixed(3)]);

// Drum gun: medium kick with a wider wandering yaw than the AR (hybrid SMG / AR feel).
const drumPattern = Array.from({ length: 45 }, (_, i) => {
  const ramp = Math.min(i, 7) / 7;
  return [+(0.42 + 0.04 * Math.min(i, 9)).toFixed(3), +(0.5 * Math.sin(i * 0.6) * ramp).toFixed(3)];
});

export const WEAPONS = {
  pistol: {
    id: 'pistol', papName: 'Mustang', name: 'Sidearm', auto: false, pellets: 1,
    damage: 19, headMult: 2.0, cooldown: 0.21, mag: 12, reserve: 60, reload: 1.0, draw: 0.2,
    spread: { base: 0.12, move: 0.9, air: 1.6, perShot: 0.25, burstMax: 0.9 },
    falloff: { start: 25, end: 70, min: 0.6 }, range: 220,
    recoil: { pattern: [[1.0, 0.25], [1.0, -0.25]], decay: 10 },
    burstReset: 0.35, tracer: '#fff2b0', adsFov: 62,
  },
  ar: {
    id: 'ar', papName: 'Skullpiercer', name: 'Assault Rifle', auto: true, pellets: 1,
    damage: 14, headMult: 1.8, cooldown: 0.125, mag: 30, reserve: 120, reload: 2.0, draw: 0.4,
    spread: { base: 0.85, move: 2.8, air: 4.5, perShot: 0.32, burstMax: 3.8 },
    falloff: { start: 30, end: 90, min: 0.65 }, range: 260,
    recoil: { pattern: arPattern, decay: 6 },
    burstReset: 0.3, tracer: '#ffc766', adsFov: 54,
  },
  shotgun: {
    id: 'shotgun', papName: 'Gut Renovator', name: 'Pump Shotgun', auto: false, pellets: 8,
    damage: 9, headMult: 1.5, cooldown: 0.85, mag: 6, reserve: 30, reload: 0.45, reloadPerShell: 0.38, draw: 0.5,
    spread: { base: 3.2, move: 1.0, air: 2.0, perShot: 0, burstMax: 0 },
    falloff: { start: 8, end: 30, min: 0.25 }, range: 80,
    recoil: { pattern: [[5.5, 0.5], [5.5, -0.5]], decay: 5 },
    burstReset: 0.5, tracer: '#ffe9a8', pump: true, adsFov: 66,
  },
  // Phase 4 -------------------------------------------------------------------------------------------------
  // SMG: ~1000 RPM, quick reload, best close-range DPS in the game (11 dmg / 0.06 s = 183 DPS vs AR 112). Balance pass: wider spread
  //      and damage that falls off from ~10 m (floor 22 % at 36 m) so it owns close range but cannot beam at mid/long range.
  smg: {
    id: 'smg', papName: "Hell's Chatter", name: 'Submachine Gun', auto: true, pellets: 1,
    damage: 11, headMult: 1.4, cooldown: 0.06, mag: 30, reserve: 120, reload: 1.35, draw: 0.3,
    spread: { base: 0.75, move: 1.4, air: 2.2, perShot: 0.25, burstMax: 2.8 },
    falloff: { start: 10, end: 36, min: 0.22 }, range: 160,
    recoil: { pattern: smgPattern, decay: 8 },
    burstReset: 0.25, tracer: '#9be7ff', adsFov: 62,
  },
  // Marksman / sniper rifle: body shot = 56.5 (3 to kill), Common headshot = 56.5 x 2.5 = 141 (just short of 150 EHP), but Rare+ headshots are 151+ -> upgraded snipers one-tap headshots.
  //  Slow bolt cycle, almost no damage falloff, deep scope zoom on RMB (scope: 'sniper' -> client shows the full scope overlay
  //  and moves the camera to the eye). Hipfire / moving shots are very inaccurate, scoped + still is near pin-point.
  sniper: {
    id: 'sniper', papName: 'Longshot Lamentation', name: 'Marksman Rifle', auto: false, pellets: 1, scope: 'sniper',
    damage: 56.5, headMult: 2.5, cooldown: 1.3, mag: 5, reserve: 20, reload: 2.6, draw: 0.7,
    spread: { base: 0.25, move: 3.5, air: 5.0, perShot: 0, burstMax: 0 },
    falloff: { start: 80, end: 220, min: 0.85 }, range: 400,
    recoil: { pattern: [[2.2, 0.25], [2.2, -0.25]], decay: 4 },
    burstReset: 1.0, tracer: '#a8f0ff', pump: true, adsFov: 22,
  },
  // Balance pass 2 ------------------------------------------------------------------------------------------
  // Heavy Rifle: slow (~250 RPM) full-auto precision rifle, 34 dmg, tight first shots, strong range. Holographic sight (scope: 'holo' -> open red-ring frame overlay, camera at the eye, 46 deg ADS).
  heavy_ar: {
    id: 'heavy_ar', papName: 'Titan Breaker', name: 'Heavy Rifle', auto: true, pellets: 1,
    damage: 26, headMult: 2.0, cooldown: 0.26, mag: 20, reserve: 80, reload: 2.2, draw: 0.45,
    spread: { base: 0.25, move: 2.2, air: 3.5, perShot: 0.28, burstMax: 2.5 },
    falloff: { start: 45, end: 130, min: 0.75 }, range: 320,
    recoil: { pattern: heavyPattern, decay: 5 },
    burstReset: 0.4, tracer: '#ffd9a0', adsFov: 46, scope: 'holo',
  },
  // Flint-Knock Pistol (gimmick): one huge shot, then you are launched backwards by `selfKnockback` m/s along -aim (rocket-jump tech).
  flintlock: {
    id: 'flintlock', papName: 'Powder Keg', name: 'Flint-Knock Pistol', auto: false, pellets: 1,
    damage: 48, headMult: 2.0, cooldown: 0.4, mag: 1, reserve: 24, reload: 1.6, draw: 0.25,
    spread: { base: 0.4, move: 1.2, air: 1.8, perShot: 0, burstMax: 0 },
    falloff: { start: 15, end: 45, min: 0.4 }, range: 140,
    recoil: { pattern: [[4.5, 0.6], [4.5, -0.6]], decay: 5 },
    burstReset: 0.5, tracer: '#ffb347', adsFov: 65, selfKnockback: 18,
  },
  // Impulse Railgun (gimmick): pin-point energy slug. Hit enemies are shoved `targetKnockback` m/s along the shot direction (+7 m/s lift) by the server.
  railgun: {
    id: 'railgun', papName: 'Event Horizon', name: 'Impulse Railgun', auto: false, pellets: 1,
    damage: 42, headMult: 1.8, cooldown: 1.1, mag: 3, reserve: 15, reload: 2.0, draw: 0.5,
    spread: { base: 0.05, move: 0.8, air: 1.2, perShot: 0, burstMax: 0 },
    falloff: { start: 60, end: 180, min: 0.8 }, range: 350,
    recoil: { pattern: [[3.0, 0.2], [3.0, -0.2]], decay: 4 },
    burstReset: 1.0, tracer: '#38bdf8', adsFov: 50, targetKnockback: 22,
  },
  // TTK pass 2: eight new archetypes ----------------------------------------------------------------------------
  // Burst Rifle: true 3-round burst. One trigger pull fires `burstCount` shots `burstDelay` s apart (client queues the follow-ups, server
  //  validates them); `cooldown` is the time from the START of one volley to the start of the next (rate-scaled by rarity, burstDelay is fixed).
  //  15 dmg: volley = 45 body / 85.5 all-headshot, so it needs 4 body volleys (3 volleys = 135 < 150 EHP).
  burst_ar: {
    id: 'burst_ar', papName: 'Triple Threat', name: 'Burst Rifle', auto: false, pellets: 1,
    damage: 15, headMult: 1.9, cooldown: 0.42, mag: 24, reserve: 96, reload: 1.9, draw: 0.4,
    burstCount: 3, burstDelay: 0.06,
    spread: { base: 0.22, move: 2.0, air: 3.2, perShot: 0.3, burstMax: 2.0 },
    falloff: { start: 35, end: 100, min: 0.7 }, range: 280,
    recoil: { pattern: [[0.9, 0.2], [1.0, -0.2], [1.1, 0.25]], decay: 8 },
    burstReset: 0.3, tracer: '#c4f542', adsFov: 50,
  },
  // Tactical Shotgun: full-auto close-quarters shotgun, 8 pellets, box magazine (single reload time, no per-shell loading).
  auto_shotgun: {
    id: 'auto_shotgun', papName: 'Riot Breaker', name: 'Tactical Shotgun', auto: true, pellets: 8,
    damage: 5.5, headMult: 1.4, cooldown: 0.32, mag: 8, reserve: 40, reload: 2.4, draw: 0.5,
    spread: { base: 4.2, move: 1.0, air: 2.0, perShot: 0.15, burstMax: 0.8 },
    falloff: { start: 6, end: 24, min: 0.2 }, range: 70,
    recoil: { pattern: [[2.6, 0.5], [2.8, -0.5]], decay: 7 },
    burstReset: 0.4, tracer: '#ffcf8a', adsFov: 66,
  },
  // Double-Barrel: break-action close-range cannon. Two shots, 10 heavy pellets, wide cone, very steep falloff, big self-knockback.
  double_barrel: {
    id: 'double_barrel', papName: 'Twin Terror', name: 'Double-Barrel', auto: false, pellets: 10,
    damage: 9, headMult: 1.5, cooldown: 0.25, mag: 2, reserve: 20, reload: 2.3, draw: 0.55,
    spread: { base: 5.2, move: 1.2, air: 2.2, perShot: 0, burstMax: 0 },
    falloff: { start: 6, end: 18, min: 0.15 }, range: 60,
    recoil: { pattern: [[7.0, 0.8], [7.0, -0.8]], decay: 4 },
    burstReset: 0.5, tracer: '#ffd9a0', adsFov: 68, selfKnockback: 6,
  },
  // Light Machine Gun: 70-round suppression belt. Heavy movement spread, slow draw + reload, steady vertical climb.
  lmg: {
    id: 'lmg', papName: 'Suppressor Prime', name: 'Light Machine Gun', auto: true, pellets: 1,
    damage: 13, headMult: 1.5, cooldown: 0.1, mag: 70, reserve: 140, reload: 3.4, draw: 0.65,
    spread: { base: 0.9, move: 4.0, air: 5.0, perShot: 0.28, burstMax: 3.5 },
    falloff: { start: 28, end: 95, min: 0.6 }, range: 280,
    recoil: { pattern: lmgPattern, decay: 4 },
    burstReset: 0.35, tracer: '#ffa34d', adsFov: 56,
  },
  // Hand Cannon: heavy semi-auto revolver, 6 rounds, pin-point when standing still, sharp kick, strong headshots (38 x 2.2 = 83).
  revolver: {
    id: 'revolver', papName: 'Peacemaker Mk II', name: 'Hand Cannon', auto: false, pellets: 1,
    damage: 38, headMult: 2.2, cooldown: 0.48, mag: 6, reserve: 36, reload: 2.2, draw: 0.35,
    spread: { base: 0.08, move: 1.6, air: 2.4, perShot: 0.9, burstMax: 2.5 },
    falloff: { start: 30, end: 80, min: 0.65 }, range: 240,
    recoil: { pattern: [[3.6, 0.5], [3.6, -0.5]], decay: 7 },
    burstReset: 0.5, tracer: '#ffe27a', adsFov: 60,
  },
  // Drum Gun: hybrid SMG / AR with a 45-round drum, fast fire, heavy bloom on sustained fire.
  drum_gun: {
    id: 'drum_gun', papName: 'Drumline', name: 'Drum Gun', auto: true, pellets: 1,
    damage: 11, headMult: 1.35, cooldown: 0.09, mag: 45, reserve: 135, reload: 2.7, draw: 0.4,
    spread: { base: 1.0, move: 2.2, air: 3.4, perShot: 0.4, burstMax: 4.5 },
    falloff: { start: 18, end: 60, min: 0.45 }, range: 200,
    recoil: { pattern: drumPattern, decay: 6 },
    burstReset: 0.3, tracer: '#ff9ff3', adsFov: 58,
  },
  // Scout DMR: semi-auto marksman rifle (scope: 'dmr' -> 4x marksman scope overlay, 38 deg ADS zoom). Strong long-range damage (38, 4 body shots / 2 headshots),
  //  but hipfire blooms fast and is inaccurate: shoot it aimed.
  dmr: {
    id: 'dmr', papName: 'Eagle Eye', name: 'Scout DMR', auto: false, pellets: 1, scope: 'dmr',
    damage: 38, headMult: 2.0, cooldown: 0.34, mag: 10, reserve: 40, reload: 2.2, draw: 0.5,
    spread: { base: 0.3, move: 4.2, air: 5.5, perShot: 1.1, burstMax: 3.0 },
    falloff: { start: 70, end: 200, min: 0.9 }, range: 380,
    recoil: { pattern: [[1.8, 0.3], [1.8, -0.3]], decay: 5 },
    burstReset: 0.5, tracer: '#9be7a8', adsFov: 38,
  },
  // Shockwave Launcher (mobility / disruption): two-shot energy launcher. Moderate direct damage; hit enemies are shoved `targetKnockback`
  //  m/s along the shot (server), and you are launched `selfKnockback` m/s backwards (client, like the flintlock).
  shock_cannon: {
    id: 'shock_cannon', papName: 'Tremor Maker', name: 'Shockwave Launcher', auto: false, pellets: 1,
    damage: 30, headMult: 1.3, cooldown: 0.9, mag: 2, reserve: 12, reload: 2.4, draw: 0.5,
    spread: { base: 0.3, move: 1.0, air: 1.6, perShot: 0, burstMax: 0 },
    falloff: { start: 25, end: 90, min: 0.6 }, range: 180,
    recoil: { pattern: [[4.0, 0.4], [4.0, -0.4]], decay: 5 },
    burstReset: 0.6, tracer: '#7dd3fc', adsFov: 58, targetKnockback: 28, selfKnockback: 14,
  },
  // Explosives pass -----------------------------------------------------------------------------------------
  // Minigun: heavy rotary cannon. 150-round belt at ~1333 RPM, big movement spread, slow draw + reload, light per-bullet damage.
  minigun: {
    id: 'minigun', papName: 'Meat Grinder', name: 'Minigun', auto: true, pellets: 1,
    damage: 10, headMult: 1.4, cooldown: 0.045, mag: 150, reserve: 150, reload: 3.8, draw: 0.85,
    spread: { base: 1.2, move: 4.5, air: 5.5, perShot: 0.15, burstMax: 3.5 },
    falloff: { start: 25, end: 85, min: 0.5 }, range: 240,
    recoil: { pattern: [[0.55, 0.25], [0.6, -0.25]], decay: 5 },
    burstReset: 0.35, tracer: '#ffae42', adsFov: 60,
    revUp: 0.65,   // barrel wind-up (s): trigger must be held this long before the first round; resets on release / switch / reload
  },
  // RPG-7: single-shot rocket launcher. `projectile: 'rocket'` -> the server spawns a physical rocket (42 m/s, no gravity) instead of a hitscan
  //  trace; it explodes on impact / max range: linear splash falloff over `splashRadius`, shoves everything in range (the shooter too) `knockback` m/s.
  rpg: {
    id: 'rpg', papName: 'Hellfire Rocket', name: 'RPG-7', auto: false, pellets: 1, projectile: 'rocket',
    damage: 115, headMult: 1.0, cooldown: 1.2, mag: 1, reserve: 6, reload: 2.6, draw: 0.7, splashRadius: 5.5, knockback: 24,
    spread: { base: 0.2, move: 1.5, air: 2.5, perShot: 0, burstMax: 0 },
    falloff: { start: 200, end: 200, min: 1.0 }, range: 300,
    recoil: { pattern: [[5.0, 0.3], [5.0, -0.3]], decay: 4 },
    burstReset: 0.5, tracer: '#ff6b35', adsFov: 56,
  },
  // Phase 9D: Zombies arsenal ---------------------------------------------------------------------------------
  // Ray Gun (wonder weapon, Mystery Box only): fast plasma bolt (`projectile: 'rocket'` path, `projSpeed` m/s) that splashes on impact. Small knockback,
  //  `selfDamageMul` keeps point-blank shots survivable. `zombiesOnly` keeps it out of PvP crate loot.
  raygun: {
    id: 'raygun', papName: "Porter's X2 Ray Gun", name: 'Ray Gun', zombiesOnly: true, auto: false, pellets: 1, projectile: 'rocket', projSpeed: 85,
    damage: 140, headMult: 1.0, cooldown: 0.32, mag: 20, reserve: 160, reload: 2.4, draw: 0.45, splashRadius: 2.8, knockback: 4, selfDamageMul: 0.15,
    spread: { base: 0.15, move: 1.2, air: 2.0, perShot: 0.3, burstMax: 1.2 },
    falloff: { start: 300, end: 300, min: 1.0 }, range: 260,
    recoil: { pattern: [[1.6, 0.3], [1.6, -0.3]], decay: 8 },
    burstReset: 0.35, tracer: '#39ff14', adsFov: 58,
  },
  // Wunderwaffe DG-2 (wonder weapon, Mystery Box only): 350 dmg lightning bolt; the server arcs full damage to up to `chainCount - 1` further targets,
  //  each within `chainRadius` m of the previous link (line of sight required) and broadcasts the arc segments.
  wunderwaffe: {
    id: 'wunderwaffe', papName: 'Wunderwaffe DG-3 JZ', name: 'Wunderwaffe DG-2', zombiesOnly: true, auto: false, pellets: 1,
    damage: 350, headMult: 1.0, cooldown: 0.9, mag: 3, reserve: 15, reload: 3.2, draw: 0.7, chainCount: 5, chainRadius: 6.0,
    spread: { base: 0.1, move: 1.0, air: 1.6, perShot: 0, burstMax: 0 },
    falloff: { start: 120, end: 220, min: 0.85 }, range: 220,
    recoil: { pattern: [[3.0, 0.3], [3.0, -0.3]], decay: 5 },
    burstReset: 0.8, tracer: '#00f5ff', adsFov: 56,
  },
  // M1A1 Thompson: heavy-ish SMG, big drum, steady kick.
  thompson: {
    id: 'thompson', papName: 'Gibs-O-Matic', name: 'M1A1 Thompson', auto: true, pellets: 1,
    damage: 14, headMult: 1.6, cooldown: 0.08, mag: 40, reserve: 200, reload: 1.8, draw: 0.35,
    spread: { base: 0.7, move: 1.5, air: 2.4, perShot: 0.22, burstMax: 2.6 },
    falloff: { start: 12, end: 45, min: 0.3 }, range: 180,
    recoil: { pattern: smgPattern, decay: 8 },
    burstReset: 0.25, tracer: '#ffd166', adsFov: 60,
  },
  // Galil: accurate full-auto battle rifle.
  galil: {
    id: 'galil', papName: 'Lamentation', name: 'Galil', auto: true, pellets: 1,
    damage: 18, headMult: 1.9, cooldown: 0.11, mag: 35, reserve: 175, reload: 2.1, draw: 0.4,
    spread: { base: 0.6, move: 2.4, air: 3.8, perShot: 0.26, burstMax: 3.2 },
    falloff: { start: 25, end: 80, min: 0.6 }, range: 260,
    recoil: { pattern: arPattern, decay: 6 },
    burstReset: 0.3, tracer: '#a8ff78', adsFov: 52,
  },
  // PPSh-41: ~1200 RPM, 71-round drum, wide bloom.
  ppsh: {
    id: 'ppsh', papName: 'The Reaper', name: 'PPSh-41', auto: true, pellets: 1,
    damage: 12, headMult: 1.5, cooldown: 0.05, mag: 71, reserve: 284, reload: 2.4, draw: 0.35,
    spread: { base: 0.9, move: 1.6, air: 2.6, perShot: 0.2, burstMax: 3.2 },
    falloff: { start: 10, end: 34, min: 0.25 }, range: 150,
    recoil: { pattern: smgPattern, decay: 8 },
    burstReset: 0.25, tracer: '#ff9f1c', adsFov: 62,
  },
  // HK21: belt-fed LMG, 125-round belt, slow reload.
  hk21: {
    id: 'hk21', papName: 'H115 Oscillator', name: 'HK21', auto: true, pellets: 1,
    damage: 17, headMult: 1.6, cooldown: 0.095, mag: 125, reserve: 375, reload: 3.6, draw: 0.7,
    spread: { base: 1.0, move: 4.2, air: 5.2, perShot: 0.24, burstMax: 3.6 },
    falloff: { start: 28, end: 95, min: 0.6 }, range: 280,
    recoil: { pattern: lmgPattern, decay: 4 },
    burstReset: 0.35, tracer: '#ff6b6b', adsFov: 56,
  },
};
// Aim-down-sights (right mouse): tighter spread, softer recoil, per-weapon zoom FOV (hip FOV is 75).
export const ADS = { spread: 0.5, recoil: 0.75 };
export const WEAPON_IDS = Object.keys(WEAPONS);

// Phase 9D: Pack-a-Punch (Zombies). Upgrades the held weapon: x2 damage, x1.5 mag + reserve, +15 % fire rate, magenta tracer, new name (`papName`).
//  `cost` upgrades a base weapon, `ammoCost` refills an already upgraded one. The machine lives in shared/map.js (`outpost.papMachine`).
export const PAP = { cost: 5000, ammoCost: 2500, dmgMul: 2.0, magMul: 1.5, reserveMul: 1.5, rateMul: 1.15, tracer: '#ff3df7' };
export const PAP_REACH = 3.5;       // metres (server check + client prompt)

// Final per-instance stats after rarity scaling (and Pack-a-Punch when `pap`). `reserve` is the full reserve a refill / new instance gets.
export function getStats(id, rarity = 'common', pap = false) {
  const w = WEAPONS[id], r = RARITY[rarity] || RARITY.common, P = pap === true;
  return {
    ...w, rarity, pap: P,
    name: P ? w.papName : w.name, baseName: w.name,
    damage: w.damage * r.dmg * (P ? PAP.dmgMul : 1),
    cooldown: w.cooldown / r.rate / (P ? PAP.rateMul : 1),
    mag: Math.round(w.mag * r.mag * (P ? PAP.magMul : 1)),
    reserve: Math.round(w.reserve * (P ? PAP.reserveMul : 1)),
    tracer: P ? PAP.tracer : w.tracer,
    recoilMul: r.recoil,
    rarityColor: r.color,
  };
}

// Reload duration in seconds given how many rounds are currently loaded.
export function reloadTime(st, mag) {
  if (st.reloadPerShell) return st.reload + st.reloadPerShell * Math.max(0, st.mag - mag);
  return st.reload;
}

export function newWeaponInstance(id, rarity = 'common', pap = false) {
  const st = getStats(id, rarity, pap);
  return pap === true ? { id, rarity, mag: st.mag, reserve: st.reserve, pap: true } : { id, rarity, mag: st.mag, reserve: st.reserve };
}

// Spawn loadout (Phase 3): a Common pistol in slot 1, slots 2-3 empty (null). Everything else comes from loot.
export function startingLoadout() {
  return [newWeaponInstance('pistol'), null, null];
}

// ---------------- loot tables (server rolls, client only displays) ----------------
// Rarity weights [common, rare, epic, legendary] by crate tier (tier 1 = "hot" crates: rooftops, corner platforms, sky bridge).
export const LOOT = {
  rarityWeights: [[55, 28, 13, 4], [25, 38, 26, 11]],
  // Phase 4: SMG and sniper join the pool; balance pass 2 adds heavy_ar / flintlock / railgun; TTK pass 2 adds 8 more; the explosives pass adds minigun + rpg
  //  (18 weapons, sum = 100). Minigun and RPG are the rarest drops and never roll Common (openCrate in server/index.js upgrades them to Rare).
  //  Phase 9D: thompson / galil / ppsh / hk21 join at weight 2 each (existing common guns trimmed to keep sum = 100). raygun + wunderwaffe are `zombiesOnly`
  //  (Mystery Box only) and are deliberately NOT in this table.
  weaponWeights: { pistol: 6, ar: 8, shotgun: 6, smg: 7, sniper: 4, heavy_ar: 5, flintlock: 4, railgun: 3,
    burst_ar: 7, auto_shotgun: 6, double_barrel: 5, lmg: 6, revolver: 6, drum_gun: 6, dmr: 5, shock_cannon: 4,
    minigun: 2, rpg: 2, thompson: 2, galil: 2, ppsh: 2, hk21: 2 },   // 22 PvP weapons, sum = 100
  consumableWeights: { shield25: 25, shield50: 12, medkit: 25, grenade: 18, ammo: 20 },   // sum = 100 (ammo last on purpose: a high forced roll still lands the Ammo Pack)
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
export const MODES = { ffa: { id: 'ffa', name: 'Free For All' }, tdm: { id: 'tdm', name: 'Team Deathmatch' }, gungame: { id: 'gungame', name: 'Gun Game' }, zombies: { id: 'zombies', name: 'Zombies' } };
export const MODE_ORDER = Object.keys(MODES);
export const MODE_LIST = MODE_ORDER.map((id) => ({ id, name: MODES[id].name }));
// Phase 9A: Zombies PvE. Points economy + passive healing + inventory size (no shields, no PvP damage, no crates / drops in this mode).
export const ZOMBIES = { startPoints: 500, hitPoints: 10, killPoints: 60, headKillPoints: 100, regenDelayMs: 4000, regenRate: 25, baseSlots: 2, muleKickSlots: 3 };
// Phase 9C: Zombies stations. Perks (bought at perk machines, lost on death / round start) and the Mystery Box (weapon gambling).
//  jugg: max HP 250 | speed: reload duration x0.5 | mule: 3 weapon slots. `movesAfterRolls` is reserved (the server relocates the box after
//  `box.maxRolls` claimed rolls, see server/index.js).
export const PERKS = {
  jugg: { id: 'jugg', name: 'Juggernog', cost: 2500, color: '#ef4444', maxHp: 250 },
  speed: { id: 'speed', name: 'Speed Cola', cost: 3000, color: '#22c55e', reloadMul: 0.5 },
  mule: { id: 'mule', name: 'Mule Kick', cost: 4000, color: '#eab308', slots: 3 },
};
export const MYSTERY_BOX = { cost: 950, rollMs: 3200, claimWindowMs: 8000, movesAfterRolls: [5, 9] };
export const STATION_REACH = 3.2;      // metres: wall buys, perk machines and the Mystery Box (server check + client prompt)
export const DEFAULT_MODE = 'ffa';
export const isModeId = (id) => typeof id === 'string' && Object.prototype.hasOwnProperty.call(MODES, id);
export const TEAMS = { red: { id: 'red', name: 'Red', color: '#b5533c' }, blue: { id: 'blue', name: 'Blue', color: '#3c6eb5' } };
export const TEAM_IDS = Object.keys(TEAMS);
// Gun Game: one kill advances you one rung; clearing the last rung wins the round. Heavy/strong -> weak, ends on the pistol.
export const GUNGAME_LADDER = ['lmg', 'heavy_ar', 'ar', 'burst_ar', 'drum_gun', 'smg', 'auto_shotgun', 'shotgun', 'double_barrel', 'dmr', 'sniper', 'revolver', 'railgun', 'shock_cannon', 'flintlock', 'pistol'];
export const modeKillLimit = (mode) => (mode === 'tdm' ? MATCH.tdmKillLimit : mode === 'gungame' ? GUNGAME_LADDER.length : mode === 'zombies' ? 0 : MATCH.killLimit);   // Zombies has no kill limit (0)
// Kill-streak announcer tiers (server decides, client styles by `tier`).
export const STREAK_LABELS = { double: 'Double Kill', triple: 'Triple Kill', rampage: 'Rampage', unstoppable: 'Unstoppable' };

export const CONSUMABLES = {
  shield25: { name: 'Shield Cell', color: '#38bdf8', shield: 25 },
  shield50: { name: 'Shield Battery', color: '#22d3ee', shield: 50 },
  medkit: { name: 'Medkit', color: '#4ade80', hp: 50 },
  ammo: { name: 'Ammo Pack', color: '#fbbf24', ammo: 0.5 },   // +50 % of base reserve per held weapon, capped at 2x base
  grenade: { name: 'Frag Grenade', color: '#a3e635', grenade: true },   // throwable stack (max 3), picked up with E, thrown with G; handled by the server's grenade inventory, not tryConsume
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
export const tracerColor = (st) => (st.rarity === 'legendary' && !st.pap ? '#ffd24a' : st.tracer);   // Pack-a-Punch keeps its magenta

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
