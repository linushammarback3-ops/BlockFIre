import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { C, createPlayerState, stepPlayer } from '/shared/movement.js';
import { traceShot, resolveOrigin } from '/shared/combat.js';
import { getStats, reloadTime, spreadDeg, spreadDir, recoilKick, RARITY, ADS, CONSUMABLES, tracerColor, MATCH, TEAMS, WEAPONS } from '/shared/weapons.js';
import { buildWorld } from './world.js';
import { setActiveMap, DEFAULT_MAP_ID } from '/shared/map.js';
import { createCharacter } from './character.js';
import { WeaponRig, FX } from './weapons.js';
import { SFX } from './audio.js';
import { Loot } from './loot.js';
import { settings } from './settings.js';
import { createInput } from './input.js';
import { initSettingsUI } from './settings-ui.js';
// ?nolock = automated-test mode: skips pointer lock (headless Chromium is unusably slow with it) and treats input as locked.
const TEST_MODE = new URLSearchParams(location.search).has('nolock');

// ---------- Renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 700);
const world = buildWorld(scene);                        // Phase 7: starts on the default map; applyMap() swaps arenas between rounds
const { colliders, update: updateWorld } = world;      // `colliders` is refilled in place by world.setMap, so this reference stays valid
// Soft environment reflections so the metallic weapon meshes read as metal (Lambert world/characters are unaffected).
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;
const fx = new FX(scene);
const loot = new Loot(scene, fx);
const raycaster = new THREE.Raycaster();

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);
const overlay = $('overlay'), hud = $('hud'), msg = $('msg');
let toastT = 0;
const toast = (t) => { msg.textContent = t; toastT = 2.5; };

// ---------- Local player ----------
const me = createPlayerState();
let prev = { x: 0, y: 0, z: 0 };
let yaw = 0, pitch = 0, epoch = 0, myId = null, joined = false;
let myChar = null;
const SENS = 0.0022;
const rc = { p: 0, y: 0 }, rcT = { p: 0, y: 0 };   // view recoil: displayed / target offsets (radians)
let hp = 100, shield = 50, dead = false, deathUntil = 0, deathAngle = 0, deathPos = { x: 0, y: 0, z: 0 };

// Inventory (server is authoritative; client predicts ammo/reload for responsiveness)
let inv = [null, null, null], slot = 0, healSlot = null;
let lastWheel = 0;
let nextFire = 0, reloadEnd = 0, burst = 0, lastShotAt = 0, shotIdx = 0, lastEmptyClick = 0;
let grenades = 0, lastThrowAt = 0;   // frag grenade stack (server-authoritative, mirrored from the `grenades` event) + client-side throw throttle
let revK = 0, revHeldMs = 0;   // minigun wind-up: 0..1 over `st.revUp` s while the trigger is held; `revHeldMs` is sent with each shot for the server check
let burstLeft = 0, burstNextAt = 0;   // true burst fire: follow-up shots still queued in the current volley + when the next one is due
const _ws = new Map();                                // memoised: stats are immutable and read every frame
const wstats = (w) => { const k = w.id + ':' + w.rarity; let st = _ws.get(k); if (!st) { st = getStats(w.id, w.rarity); _ws.set(k, st); } return st; };
// Phase 4 match state (server-authoritative; endsAt / intermissionEnds are SERVER clock ms -> compare with serverNow()).
let round = { n: 1, phase: 'live', endsAt: 0, intermissionEnds: 0, timeLimit: MATCH.roundMs, killLimit: MATCH.killLimit, result: null };
const roundLive = () => round.phase === 'live';
// ---- Phase 8 team helpers (tests/hud.test.mjs slices this region out of main.js and runs it, keep it self-contained) ----
const teamById = new Map();                           // socket id -> 'red' | 'blue' (null / absent in FFA); fed by init, playerJoined and every `scores` row
let teamScores = { red: 0, blue: 0 };                 // team kills this round (server-authoritative: roundInfo.teamScores + `teamScores` event)
const isTdm = () => round.mode === 'tdm';
const isGg = () => round.mode === 'gungame';
const myTeam = () => (isTdm() ? (teamById.get(myId) ?? null) : null);
const isTeammate = (id) => { const t = myTeam(); return !!t && teamById.get(id) === t; };   // friendly fire is off: teammates are never targets
// ---- end Phase 8 team helpers ----

// ---------- Input & Settings ----------
let jumpQueued = false, mouseHeld = false, fireQueuedAt = -1e9;
let adsHeld = false, adsK = 0, sprintK = 0, lastInp = { fwd: 0, sprint: false };
let scopeK = 0, scopeShown = false, scopeType = null;   // scopeType: 'sniper' | 'dmr' | 'holo' | null (equipped weapon's optic)
const locked = () => TEST_MODE || document.pointerLockElement === renderer.domElement;

const ui = initSettingsUI({
  onResume: () => { ui.setPaused(false); if (!TEST_MODE) renderer.domElement.requestPointerLock(); },
});

const input = createInput(settings, {
  press(a) {
    if (a === 'scoreboard') { if (joined) $('score').style.display = 'block'; return; }
    if (!joined || dead || ui.menuOpen()) return;
    if (a === 'jump') jumpQueued = true;
    else if (a === 'shoot') { mouseHeld = true; fireQueuedAt = performance.now(); }
    else if (a === 'aim') adsHeld = settings.aimToggle ? !adsHeld : true;
    else if (a === 'reload') startReload();
    else if (a === 'unstuck') socket.emit('unstuck');
    else if (a === 'slot1') { if (!mapVoteKey(0)) switchTo(0); }      // Phase 7: during the podium 1/2/.. vote for the next map
    else if (a === 'slot2') { if (!mapVoteKey(1)) switchTo(1); }
    else if (a === 'slot3') { if (!mapVoteKey(2)) switchTo(2); }
    else if (a === 'heal') { if (!mapVoteKey(3)) socket.emit('useHeal'); }      // Phase 8: on the podium, 3/4 vote for the next mode (after the maps)
    else if (a === 'interact') interact();
    else if (a === 'drop') socket.emit('dropWeapon');
    else if (a === 'grenade') throwGrenadeKey();
  },
  release(a) {
    if (a === 'scoreboard') $('score').style.display = 'none';
    else if (a === 'shoot') mouseHeld = false;
    else if (a === 'aim' && !settings.aimToggle) adsHeld = false;
  },
});

const cmdBox = $('cmdbox'), cmdInput = $('cmdinput');

cmdInput.addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.code === 'Enter') {
    const val = cmdInput.value.trim();
    if (val) socket.emit('adminCmd', { cmd: val });
    cmdInput.value = '';
    cmdBox.style.display = 'none';
    if (!TEST_MODE && roundLive()) renderer.domElement.requestPointerLock();
  } else if (e.code === 'Escape') {
    cmdInput.value = '';
    cmdBox.style.display = 'none';
    if (!TEST_MODE && roundLive()) renderer.domElement.requestPointerLock();
  }
});

addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || ui.isOpen()) return;
  if (e.code === 'KeyP' && joined) {
    e.preventDefault();
    cmdBox.style.display = 'block';
    cmdInput.value = '';
    cmdInput.focus();
    if (document.pointerLockElement) document.exitPointerLock();
    return;
  }
  if (e.code === 'Escape' && joined) { ui.setPaused(!ui.isPaused()); return; }
  input.keydown(e);
});
addEventListener('keyup', (e) => input.keyup(e));
addEventListener('blur', () => { input.clear(); mouseHeld = false; adsHeld = false; $('score').style.display = 'none'; });
addEventListener('mousemove', (e) => {
  if (!locked() || dead || ui.menuOpen()) return;
  const s = SENS * settings.sens * (camera.fov / settings.fov);
  yaw -= e.movementX * s;
  pitch = Math.max(-1.35, Math.min(1.35, pitch - e.movementY * s));
});
addEventListener('wheel', (e) => {
  if (!joined || !settings.wheel || ui.menuOpen()) return;
  e.preventDefault();
  if (e.deltaY > 0) jumpQueued = true;
  else if (e.deltaY < 0 && !dead && performance.now() - lastWheel > 160) { lastWheel = performance.now(); cycleWeapon(); }
}, { passive: false });
addEventListener('mousedown', (e) => {
  if (!joined || ui.menuOpen()) return;
  if (!locked()) { if (e.button === 0) renderer.domElement.requestPointerLock(); return; }
  input.mousedown(e);
});
addEventListener('mouseup', (e) => input.mouseup(e));
addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('pointerlockchange', () => {
  const typing = cmdBox.style.display === 'block';
  if (!locked()) { input.clear(); mouseHeld = false; adsHeld = false; if (joined && !dead && !ui.isOpen() && !typing) ui.setPaused(true); }
  else ui.setPaused(false);
  msg.textContent = joined && !locked() && !ui.menuOpen() && !typing ? 'Click to resume' : '';
});

function readInput() {
  const jump = jumpQueued; jumpQueued = false;
  return {
    fwd: (input.isDown('forward') ? 1 : 0) - (input.isDown('back') ? 1 : 0),
    right: (input.isDown('right') ? 1 : 0) - (input.isDown('left') ? 1 : 0),
    jump,
    crouch: input.isDown('crouch'),
    sprint: input.isDown('sprint') && !adsHeld && performance.now() >= nextFire && burstLeft === 0,
    yaw,
  };
}

// ---------- Networking ----------
const socket = io();
const remotes = new Map(); // id -> { char, cur, target, w, dead, name }
let scores = [];
let championId = null;      // Phase 6: socket id of the previous round's winner (server-authoritative), or null
let srvOffset = 0, rtt = 0;
const serverNow = () => Date.now() + srvOffset;
function timeSync() {
  const t0 = performance.now();
  socket.emit('timeSync', (st) => { rtt = performance.now() - t0; srvOffset = st + rtt / 2 - Date.now(); socket.emit('ping', rtt); });
}
setInterval(() => { if (joined) timeSync(); }, 2000);

// Phase 6: put the crown on the champion (me and/or a remote) and take it off everyone else. `undefined` = field absent, ignore.
// Phase 7: switch the arena. Shared prediction/raycasts follow setActiveMap; world.setMap disposes the old meshes and builds the new ones;
// the old crates + floor items belong to the old arena. Returns true when the map actually changed.
let mapId = DEFAULT_MAP_ID;
function applyMap(id) {
  if (!id || id === mapId) return false;
  mapId = id; setActiveMap(id); world.setMap(id); loot.reset();
  return true;
}
function applyChampion(id) {
  if (id === undefined) return;
  championId = id ?? null;
  if (myChar) myChar.setChampion(championId !== null && championId === myId);
  for (const [rid, r] of remotes) r.char.setChampion(championId !== null && rid === championId);
}

// Phase 8: paint every character with its team colour in TDM (and restore the player's own colour in FFA). Cheap + idempotent (setTeam no-ops).
function applyTeams() {
  const on = isTdm();
  if (myChar) myChar.setTeam(on ? (teamById.get(myId) ?? null) : null);
  for (const [id, r] of remotes) r.char.setTeam(on ? (teamById.get(id) ?? null) : null);
}
// The scoreboard rows are the roster: rebuild the team map from them, repaint only when something changed.
function syncTeams(rows) {
  let changed = false; const seen = new Set();
  for (const r of rows) { seen.add(r.id); const t = r.team ?? null; if (teamById.get(r.id) !== t) { teamById.set(r.id, t); changed = true; } }
  for (const id of [...teamById.keys()]) if (!seen.has(id)) { teamById.delete(id); changed = true; }
  if (changed) applyTeams();
}

function addRemote(p) {
  if (p.id === myId || remotes.has(p.id)) return;
  const char = createCharacter(p.color, p.name, fx);
  char.setWeapon(p.w, p.r || 'common', 0.01);
  char.setDead(!!p.dead);
  char.setChampion(!!p.champ);
  char.setTeam(isTdm() ? (teamById.get(p.id) ?? null) : null);
  scene.add(char.group);
  const rem = { char, cur: { ...p }, target: { ...p }, w: p.w, r: p.r || 'common', dead: !!p.dead, name: p.name, ads: !!p.ads };
  remotes.set(p.id, rem);
  syncGlint(rem);                                                    // late joiners see an already-scoped player's glint immediately
  $('count').textContent = remotes.size + 1;
}

$('play').addEventListener('click', () => {
  SFX.init();
  socket.emit('join', { name: $('name').value.trim(), color: $('color').value });
  if (!TEST_MODE) renderer.domElement.requestPointerLock(); // must happen inside the click handler
});

function applyLoadout(weapons, s) {
  inv = weapons; slot = s;
  reloadEnd = 0; nextFire = 0; burst = 0; shotIdx = 0; burstLeft = 0; burstNextAt = 0; revK = 0; revHeldMs = 0;
  const w = inv[slot];
  if (w) myChar.setWeapon(w.id, w.rarity, 0.01); else myChar.setWeapon(null);
  buildHotbar(); updateHud();
}

socket.on('init', ({ id, spawn, players, weapons, slot: s, hp: h, shield: sh, heal, grenades: g0, serverTime, crates, loot: lootList, round: rinfo, champion, mapId: mapId0 }) => {
  myId = id;
  healSlot = heal || null; grenades = g0 | 0;
  const mine = players.find((p) => p.id === id);
  myChar = createCharacter(mine.color, null, fx);
  scene.add(myChar.group);
  Object.assign(me, createPlayerState(spawn.x, spawn.y, spawn.z));
  prev = { x: me.x, y: me.y, z: me.z };
  applyMap(mapId0 ?? rinfo?.mapId);                                  // Phase 7: build the server's current arena before anything is placed in it
  teamById.clear(); players.forEach((p) => teamById.set(p.id, p.team ?? null));
  players.forEach(addRemote);
  applyChampion(champion ?? rinfo?.champion ?? null);
  hp = h; shield = sh;
  applyLoadout(weapons, s);
  crates.forEach((c) => loot.addCrate(c));
  lootList.forEach((l) => loot.addItem(l));
  srvOffset = serverTime - Date.now();
  timeSync();
  overlay.style.display = 'none';
  hud.style.display = 'block';
  joined = true;
  sizeCompass();
  if (rinfo) applyRound(rinfo);
  applyTeams();                                                     // Phase 8: needs round.mode, so after applyRound
});
socket.on('playerJoined', (p) => { teamById.set(p.id, p.team ?? null); addRemote(p); applyTeams(); });
socket.on('playerLeft', (id) => {
  const r = remotes.get(id);
  if (r) { scene.remove(r.char.group); remotes.delete(id); }
  teamById.delete(id);
  if (id === championId) championId = null;                       // the crown leaves with its owner
  $('count').textContent = remotes.size + 1;
});
socket.on('snapshot', ({ players, champion }) => {
  if (champion !== undefined && (champion ?? null) !== championId) applyChampion(champion);
  for (const p of players) {
    const r = remotes.get(p.id);
    if (!r) continue;
    r.target = p;
    if (p.w !== r.w || p.r !== r.r) { r.w = p.w; r.r = p.r; r.char.setWeapon(p.w, p.r || 'common', 0.3); }
    if (!!p.dead !== r.dead) { r.dead = !!p.dead; r.char.setDead(r.dead); if (!r.dead) Object.assign(r.cur, p); }
    r.ads = !!p.ads;
    syncGlint(r);
  }
});
// Enemy scope glint: while a living remote player is aiming down sights with any scoped weapon (sniper, dmr, heavy_ar...).
function syncGlint(r) { r.char.setGlint(!r.dead && !!WEAPONS[r.w]?.scope && !!r.ads); }
function teleportTo(x, y, z, e) {
  Object.assign(me, createPlayerState(x, y, z));
  prev = { x, y, z };
  epoch = e;
}
socket.on('correct', ({ x, y, z, epoch: e }) => teleportTo(x, y, z, e));
// Railgun impulse: the server shoves us along the shot direction. Additive so it stacks with current momentum.
socket.on('knockback', ({ vx, vy, vz }) => {
  if (![vx, vy, vz].every(Number.isFinite)) return;
  me.vx += vx; me.vy += vy; me.vz += vz;
  if (vy > 0) me.grounded = false;
  SFX.knock();
});
socket.on('toast', toast);
socket.on('disconnect', () => { msg.textContent = 'Disconnected from server'; });
socket.on('scores', (s) => { scores = s; syncTeams(s); updateLeader(); if ($('score').style.display === 'block') renderScores(); });

socket.on('ammo', (d) => {
  const w = inv[d.slot]; if (!w) return;
  w.mag = d.mag; w.reserve = d.reserve;
  if (d.reloaded && d.slot === slot) reloadEnd = 0;
  updateHud();
});

// --- combat events ---
socket.on('shot', ({ id, w, r: rar, o, ends }) => {   // another player fired
  const r = remotes.get(id); if (!r) return;
  const st = getStats(w, rar || 'common');
  const from = r.char.muzzleWorld(new THREE.Vector3());
  r.char.fire();
  for (const e of ends) {
    // If the muzzle is past the impact point (point-blank), start the tracer at the server's shot origin instead.
    const behind = (e[0] - o[0]) * (e[0] - from.x) + (e[1] - o[1]) * (e[1] - from.y) + (e[2] - o[2]) * (e[2] - from.z) < 0;
    drawShotEnd(behind ? _o.set(o[0], o[1], o[2]) : from, e, tracerColor(st), true);
  }
  const dist = from.distanceTo(camera.position), vol = Math.max(0.05, 1 - dist / 90);
  SFX.shot(w, vol);
  if (st.pump) cycleSfx(w, vol);
});
socket.on('reloadStart', ({ id }) => {
  const r = remotes.get(id); if (!r) return;
  r.char.reload(reloadTime(getStats(r.w || 'pistol'), 0));
});
socket.on('weapon', ({ id, w, r: rar }) => { const r = remotes.get(id); if (r && (r.w !== w || r.r !== rar)) { r.w = w; r.r = rar; r.char.setWeapon(w, rar || 'common', 0.3); syncGlint(r); } });

socket.on('hit', ({ id, dmg, head, kill }) => {
  const r = remotes.get(id);
  if (r) {
    spawnDmgNumber(r.cur.x, r.cur.y + (r.cur.crouch ? 1.7 : 2.1), r.cur.z, dmg, head, kill);
    _to.set(r.cur.x, r.cur.y + (head ? (r.cur.crouch ? 1.35 : 1.7) : (r.cur.crouch ? 0.8 : 1.2)), r.cur.z);
    fx.impact(_to, [0, 0.4, 0], 'player');   // blood only on SERVER-confirmed hits (never predicted)
  }
  const el = $('hitm');
  el.className = ''; void el.offsetWidth;
  el.className = 'show ' + (kill ? 'kill' : head ? 'head' : '');
  if (kill) SFX.kill(); else SFX.hit(head);
});
socket.on('hurt', ({ dmg, hp: h, shield: s, from }) => {
  hp = h; shield = s; updateHud();
  SFX.hurt();
  const vg = $('vignette'); vg.classList.add('on'); setTimeout(() => vg.classList.remove('on'), 120);
  const dx = from[0] - me.x, dz = from[1] - me.z;
  const fwd = dx * -Math.sin(yaw) + dz * -Math.cos(yaw), right = dx * Math.cos(yaw) + dz * -Math.sin(yaw);
  const a = document.createElement('div');
  const ang = Math.atan2(right, fwd);
  a.className = 'dmgarrow'; a.style.transform = `rotate(${ang}rad)`;
  a.innerHTML = `<span style="transform:rotate(${-ang}rad)">−${dmg}</span>`;   // number stays upright while the arrow rotates
  $('dmgring').appendChild(a); setTimeout(() => a.remove(), 1700);
});
function addKillFeed(kname, vname, w, head, assist, mine, kteam = null, vteam = null) {
  const feed = $('killfeed');
  if (!feed) return;
  const row = document.createElement('div');
  if (mine) row.className = 'me';
  const add = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = text; row.appendChild(e); return e; };
  const tint = (el, t) => { if (t && TEAMS[t]) el.style.color = TEAMS[t].color; };     // Phase 8: names in team colours
  tint(add('span', '', kname), kteam);
  add('span', 'w', w ? weaponName(w) : '');
  if (head) add('span', 'hs', 'HS');
  tint(add('span', '', vname), vteam);
  if (assist && assist.name) add('span', 'w', `+ ${assist.name}`);
  feed.appendChild(row);
  while (feed.children.length > 6) feed.firstChild.remove();
  setTimeout(() => row.remove(), 5500);
}
function killPop(text) {
  const pop = document.createElement('div');
  pop.className = 'kpop';
  pop.textContent = text;
  $('killpopup').appendChild(pop);
  setTimeout(() => pop.remove(), 2000);
}
socket.on('kill', ({ killer, victim, kname, vname, w, head, assist, assists, kteam, vteam }) => {
  addKillFeed(kname, vname, w, head, assist, killer === myId || victim === myId, kteam, vteam);
  if (killer === myId) killPop(`ELIMINATED ${vname}`);
  if (assist && assist.id === myId) killPop(`ASSIST COUNTS AS KILL (${assist.share}%)`);
  const mine = (assists || []).find((a) => a.id === myId);
  if (mine) killPop(`KILL ASSIST (+${mine.dmg})`);
});
// --- explosives: frag grenades + rockets (server-authoritative; the client only renders) ---
const weaponName = (id) => WEAPONS[id]?.name ?? CONSUMABLES[id]?.name ?? String(id);     // kill feed / death screen: 'grenade' is not a WEAPONS entry
socket.on('grenades', ({ n }) => { grenades = n | 0; buildHotbar(); });
socket.on('projSpawn', (d) => {
  fx.spawnProj(d);
  if (d.kind === 'grenade') { const dist = Math.hypot(d.x - camera.position.x, d.y - camera.position.y, d.z - camera.position.z); SFX.throw(Math.max(0.1, 1 - dist / 60)); }
});
socket.on('projPos', (list) => fx.projPos(list));
socket.on('projExplode', (d) => {
  fx.explodeProj(d);
  if (d.radius > 0) SFX.explode(Math.max(0.08, 1 - Math.hypot(d.x - camera.position.x, d.y - camera.position.y, d.z - camera.position.z) / 140));
});
// G: throw a frag grenade along the crosshair. The server validates the stack, the 800 ms cooldown and the round state, then spawns it.
function throwGrenadeKey() {
  const now = performance.now();
  if (!joined || dead || grenades <= 0 || !roundLive() || isGg() || now - lastThrowAt < 800) return;
  lastThrowAt = now;
  const vy = yaw + rc.y, vp = Math.max(-1.35, Math.min(1.35, pitch + rc.p)), cp = Math.cos(vp);
  socket.emit('throwGrenade', { d: [-Math.sin(vy) * cp, Math.sin(vp), -Math.cos(vy) * cp] });
}

// --- loot (server-synced) ---
socket.on('crateState', ({ id, open }) => {
  loot.setCrateOpen(id, open);
  const c = loot.crates.get(id);
  if (open && c) SFX.crate();
});
let lastChime = 0;
socket.on('lootSpawn', (d) => {
  loot.addItem(d);
  // Subtle chime when an Epic / Legendary weapon appears nearby (crate pop-out or another player's drop). Skip our own drops.
  if (!joined || dead || d.kind !== 'weapon' || (d.w.rarity !== 'epic' && d.w.rarity !== 'legendary')) return;
  const dist = Math.hypot(d.x - me.x, d.y - me.y, d.z - me.z), t = performance.now();
  if (dist > 45 || (!d.from && dist < 1.6) || t - lastChime < 400) return;
  lastChime = t; SFX.rare(d.w.rarity, Math.max(0.4, 1 - dist / 60));
});
socket.on('lootGone', ({ id }) => loot.removeItem(id));
socket.on('inv', ({ weapons, slot: s, keepState }) => {
  const prevSlot = slot;
  inv = weapons; slot = s;
  if (keepState) { buildHotbar(); updateHud(); return; }           // ammo-pack refill: nothing else changes
  reloadEnd = 0; burst = 0; shotIdx = 0; burstLeft = 0; burstNextAt = 0; revK = 0; revHeldMs = 0; myChar.cancelReload();
  const w = inv[slot];
  if (w) { myChar.setWeapon(w.id, w.rarity, wstats(w).draw); nextFire = Math.max(nextFire, performance.now() + wstats(w).draw * 1000); if (slot !== prevSlot) SFX.pickup(); }
  else myChar.setWeapon(null);
  buildHotbar(); updateHud();
});
socket.on('vitals', ({ hp: h, shield: s }) => { hp = h; shield = s; updateHud(); });
socket.on('heal', ({ heal }) => { healSlot = heal; buildHotbar(); });
socket.on('died', ({ byName, w, respawnIn, x, y, z }) => {
  dead = true; mouseHeld = false; adsHeld = false; burstLeft = 0; burstNextAt = 0;
  deathUntil = performance.now() + respawnIn; deathPos = { x, y, z }; deathAngle = yaw;
  me.x = x; me.y = y; me.z = z; me.vx = me.vy = me.vz = 0;
  reloadEnd = 0; myChar.cancelReload(); myChar.setDead(true); myChar.group.visible = true;
  $('dby').textContent = `by ${byName} — ${weaponName(w)}`;
  $('death').style.display = 'block'; $('reload').style.display = 'none'; $('prompt').style.display = 'none';
});
socket.on('respawn', ({ x, y, z, epoch: e, hp: h, shield: s, weapons, slot: sl, heal, grenades: g0 }) => {
  teleportTo(x, y, z, e);
  dead = false; hp = h; shield = s; healSlot = heal || null; grenades = g0 | 0; pitch = 0; rc.p = rc.y = rcT.p = rcT.y = 0;
  myChar.setDead(false);
  applyLoadout(weapons, sl);
  if (myChar.weaponRig) myChar.weaponRig.draw(0.4);
  $('death').style.display = 'none';
});

// --- Phase 4: rounds + streak banners ---
socket.on('roundEnd', (info) => { fx.clearProjs(); applyRound(info); applyChampion(info.champion); applyTeams(); SFX.roundEnd(); });
socket.on('roundStart', (info) => {
  fx.clearProjs(); grenades = 0; buildHotbar();                      // in-flight grenades / rockets and the grenade stack never carry over
  const switched = applyMap(info.mapId);                             // Phase 7: new arena? (sent before the respawn teleport)
  if (switched && info.crates) info.crates.forEach((c) => loot.addCrate(c));
  myMapVote = null; myModeVote = null;
  applyRound(info); applyChampion(info.champion); applyTeams();                 // Phase 8: the new round may be TDM (or FFA again)
  $('streak').textContent = '';
  toast(`Round ${info.n} — go!${switched ? ' · ' + (info.mapName || '') : ''}${isTdm() ? ' · Team Deathmatch' : ''}`); SFX.roundStart();
});
socket.on('streak', ({ id, name, tier, label, streak }) => {
  const box = $('streak'), mine = id === myId, d = document.createElement('div');
  d.className = (mine ? 'me ' : 'other ') + tier;
  if (mine) {
    d.textContent = label;
    if (tier === 'rampage' || tier === 'unstoppable') { const sub = document.createElement('span'); sub.className = 'sub'; sub.textContent = `${streak} kill streak`; d.appendChild(sub); }
    SFX.streak(tier);
  } else d.textContent = `${name} — ${label}`;
  box.appendChild(d);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => d.remove(), 2700);
});

function sendState() {
  socket.volatile.emit('state', {
    x: me.x, y: me.y, z: me.z, vx: me.vx, vy: me.vy, vz: me.vz,
    yaw: yaw + rc.y, pitch: Math.max(-1.35, Math.min(1.35, pitch + rc.p)), crouch: me.crouch, grounded: me.grounded, ads: adsK > 0.6, e: epoch,
  });
}

// ---------- Weapons: fire / reload / switch (client-predicted, server-validated) ----------
function startReload() {
  if (dead || reloadEnd) return;
  const w = inv[slot]; if (!w) return;
  const st = wstats(w);
  if (w.mag >= st.mag || w.reserve <= 0) return;
  const dur = reloadTime(st, w.mag);
  burstLeft = 0; burstNextAt = 0; revK = 0; revHeldMs = 0;
  reloadEnd = performance.now() + dur * 1000 + 60;   // small margin: server finishes ~half an RTT later than we do
  myChar.reload(dur);
  SFX.reload();
  socket.emit('reload');
}
function finishReloadLocal() {
  const w = inv[slot]; if (!w) { reloadEnd = 0; return; }
  const st = wstats(w);
  const take = Math.min(st.mag - w.mag, w.reserve);
  w.mag += take; w.reserve -= take; reloadEnd = 0; updateHud();
}
function cycleWeapon() {
  for (let i = 1; i <= 3; i++) { const n = (slot + i) % 3; if (inv[n]) { switchTo(n); return; } }
}
// Pump / bolt cycle sound a moment after the shot (shotgun pump, sniper bolt).
const cycleSfx = (id, vol) => setTimeout(() => (id === 'sniper' ? SFX.bolt(vol) : SFX.pump(vol)), id === 'sniper' ? 450 : 250);
let promptTarget = null;
function interact() { if (promptTarget) socket.emit('interact', { k: promptTarget.k, id: promptTarget.id }); }
function updatePrompt() {
  const el = $('prompt');
  promptTarget = (dead || !roundLive() || isGg()) ? null : loot.nearest(me.x, me.y, me.z);
  if (!promptTarget) { el.style.display = 'none'; return; }
  let html;
  if (promptTarget.k === 'crate') html = '<b>E</b> Open loot crate';
  else if (promptTarget.data.kind === 'item') {
    const c = CONSUMABLES[promptTarget.data.type];
    html = `<b>E</b> Pick up <span style="color:${c.color}">${c.name}</span>`;
  } else {
    const w = promptTarget.data.w, st = getStats(w.id, w.rarity), full = inv.every((x) => x);
    const cur = inv[slot];
    html = `<b>E</b> ${full && cur ? 'Swap ' + getStats(cur.id, cur.rarity).name + ' for' : 'Pick up'} <span style="color:${RARITY[w.rarity].color}">${RARITY[w.rarity].name} ${st.name}</span>`;
  }
  el.innerHTML = html; el.style.display = 'block';
}
function switchTo(n) {
  if (n === slot || !inv[n] || dead) return;
  slot = n; reloadEnd = 0; burst = 0; burstLeft = 0; burstNextAt = 0; revK = 0; revHeldMs = 0;
  const w = inv[n], st = wstats(w);
  nextFire = Math.max(nextFire, performance.now() + st.draw * 1000);
  myChar.setWeapon(w.id, w.rarity, st.draw);
  SFX.draw();
  socket.emit('switch', { slot: n });
  buildHotbar(); updateHud();
}

const _m = new THREE.Vector3(), _to = new THREE.Vector3(), _o = new THREE.Vector3();
// fromServer: only server-confirmed shots (other players') draw blood. Our own predicted shots never do:
// our blood comes from the server's `hit` event, so a miss can never show a hit effect.
function drawShotEnd(from, e, color, fromServer = false) {
  _to.set(e[0], e[1], e[2]);
  fx.tracer(from, _to, color);
  if (e[3] === 1) fx.impact(_to, [e[4], e[5], e[6]], 'world');
  else if (e[3] === 2 && fromServer) fx.impact(_to, [0, 0.4, 0], 'player');
}

// Minigun wind-up: while the trigger is held (and the gun is usable) revK climbs 0..1 over `revUp` s; anything else drops it back to 0.
function updateRev(dt) {
  const w = inv[slot], st = w && wstats(w);
  const on = !!(st && st.revUp && mouseHeld && !dead && !reloadEnd && w.mag > 0);
  revK = on ? Math.min(1, revK + dt / st.revUp) : 0;
  revHeldMs = on ? revHeldMs + dt * 1000 : 0;
  if (revK > 0) myChar.setRev(revK);
}

function tryFire(now) {
  const w = inv[slot]; if (!w) return;
  const st = wstats(w);
  const bursting = st.burstCount > 1;
  if (burstLeft > 0 && (!bursting || w.mag <= 0 || reloadEnd || now > burstNextAt + 400)) burstLeft = 0;   // volley cut short / stale
  const followUp = bursting && burstLeft > 0;
  if (followUp) {
    if (now < burstNextAt) return;                       // next shot of the volley is not due yet (no click needed when it is)
  } else {
    const wants = st.auto ? mouseHeld : (now - fireQueuedAt < 140);
    if (!wants || now < nextFire || reloadEnd) return;
    if (w.mag <= 0) {
      fireQueuedAt = -1e9;
      if (w.reserve > 0) startReload();
      else if (now - lastEmptyClick > 300) { SFX.empty(); lastEmptyClick = now; }
      return;
    }
    if (st.revUp && revK < 1) return;                    // minigun: still winding up
  }
  fireQueuedAt = -1e9;
  if (followUp) { burstLeft--; burstNextAt = now + st.burstDelay * 1000; }
  else if (bursting) { burstLeft = st.burstCount - 1; burstNextAt = now + st.burstDelay * 1000; nextFire = now + st.cooldown * 1000; }   // cooldown = start of this volley -> start of the next
  else nextFire = now + st.cooldown * 1000;
  if (now - lastShotAt > st.burstReset * 1000) { burst = 0; shotIdx = 0; }
  lastShotAt = now;
  w.mag--;
  if (w.mag <= 0) burstLeft = 0;

  // 1. Cast from camera through crosshair to find the 3D point you are aiming at
  const vy = yaw + rc.y, vp = Math.max(-1.35, Math.min(1.35, pitch + rc.p)), cp = Math.cos(vp);
  const camDir = [-Math.sin(vy) * cp, Math.sin(vp), -Math.cos(vy) * cp];
  const eye = [me.x, me.y + (me.crouch ? 1.05 : 1.55), me.z];
  const cpos = camera.position;
  const k = Math.max(0, (eye[0] - cpos.x) * camDir[0] + (eye[1] - cpos.y) * camDir[1] + (eye[2] - cpos.z) * camDir[2]);
  const camStart = [cpos.x + camDir[0] * k, cpos.y + camDir[1] * k, cpos.z + camDir[2] * k];

  const targets = [];
  for (const [id, r] of remotes) if (!r.dead && !isTeammate(id)) targets.push({ id, x: r.cur.x, y: r.cur.y, z: r.cur.z, crouch: r.cur.crouch });

  const aimHit = traceShot(camStart, camDir, st.range, targets);
  const aimPt = [
    camStart[0] + camDir[0] * aimHit.t,
    camStart[1] + camDir[1] * aimHit.t,
    camStart[2] + camDir[2] * aimHit.t,
  ];

  // 2. Bullet origin is the gun muzzle, EXCEPT at point-blank: if the aim point is not clearly ahead of the muzzle
  //    (target "kissing" us, muzzle poking through/behind it), shoot straight down the crosshair ray instead.
  //    This is the fix for "hit effects but no damage" at melee range. Both sides then validate with the
  //    shared resolveOrigin(), so client prediction and server authority use identical origins.
  myChar.muzzleWorld(_m);
  const from = _m.clone();
  const muzzleAhead = (from.x - camStart[0]) * camDir[0] + (from.y - camStart[1]) * camDir[1] + (from.z - camStart[2]) * camDir[2];
  const pointBlank = aimHit.t <= muzzleAhead + 0.25;
  let o, f;
  if (pointBlank) {
    o = camStart; f = camDir;
  } else {
    const chest = [me.x, me.y + (me.crouch ? 0.95 : 1.35), me.z];
    o = [from.x, from.y, from.z];
    const toMuzzle = [o[0] - chest[0], o[1] - chest[1], o[2] - chest[2]];
    const mDist = Math.hypot(toMuzzle[0], toMuzzle[1], toMuzzle[2]);
    if (mDist > 0.05) {     // barrel poking into a wall: clip back to chest
      const wallCheck = traceShot(chest, [toMuzzle[0] / mDist, toMuzzle[1] / mDist, toMuzzle[2] / mDist], mDist, []);
      if (wallCheck.kind === 'world' && wallCheck.t < mDist) o = chest;
    }
    f = [aimPt[0] - o[0], aimPt[1] - o[1], aimPt[2] - o[2]];
    const fl = Math.hypot(f[0], f[1], f[2]);
    f = fl > 0.05 ? [f[0] / fl, f[1] / fl, f[2] / fl] : camDir;
  }
  o = resolveOrigin(o, eye);                    // identical validation to the server
  const tFrom = pointBlank ? _o.set(o[0], o[1], o[2]).clone() : from;   // tracer starts at the origin when the muzzle is past the target

  const seed = (Math.random() * 4294967295) >>> 0;
  const ads = adsK > 0.6;
  const spread = spreadDeg(st, { speed: Math.hypot(me.vx, me.vz), grounded: me.grounded, crouch: me.crouch, burst, ads });
  burst++;

  for (let i = 0; i < (st.projectile ? 0 : st.pellets); i++) {         // RPG: no hitscan tracer, the server spawns a physical rocket (`projSpawn`)
    const d = spreadDir(f, spread, seed, i);
    const h = traceShot(o, d, st.range, targets);
    const e = [o[0] + d[0] * h.t, o[1] + d[1] * h.t, o[2] + d[2] * h.t];
    if (h.kind === 'world') drawShotEnd(tFrom, [...e, 1, ...h.n], tracerColor(st));
    else drawShotEnd(tFrom, [...e, 0], tracerColor(st));   // player hits: no predicted blood (server `hit` draws it)
  }
  // Self-knockback (Flint-Knock Pistol): launch the shooter backwards along -aim. Server only sanity-checks the resulting movement.
  if (st.selfKnockback) {
    me.vx -= camDir[0] * st.selfKnockback; me.vy -= camDir[1] * st.selfKnockback; me.vz -= camDir[2] * st.selfKnockback;
    if (-camDir[1] > 0) me.grounded = false;
  }
  myChar.fire();
  SFX.shot(w.id, 0.9);
  if (st.pump) cycleSfx(w.id, 0.7);

  const [kp, ky] = recoilKick(st, shotIdx++);
  const rm = ads ? ADS.recoil : 1;
  rcT.p = Math.min(0.7, rcT.p + kp * rm); rcT.y += ky * rm;
  recoilDecay = st.recoil.decay;

  socket.emit('fire', { o, d: f, seed, t: serverNow() - rtt / 2 - 90, ads, rv: Math.round(revHeldMs) });
  updateHud();
}


let recoilDecay = 8;

// ---------- Camera (over-the-shoulder, collision-safe) ----------
const SHOULDER = 0.7, CAM_DIST = 4.2, ADS_SHOULDER = 0.9, ADS_DIST = 2.7;
let camFrac = 1, eyeH = 1.55;
const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _pivot = new THREE.Vector3(),
  _dir = new THREE.Vector3(), _pos = new THREE.Vector3();

function updateCamera(px, py, pz, dt) {
  eyeH += ((me.crouch ? 1.05 : 1.55) - eyeH) * (1 - Math.exp(-12 * dt));
  const vy = yaw + rc.y, vp = Math.max(-1.35, Math.min(1.35, pitch + rc.p));
  const cp = Math.cos(vp);
  _f.set(-Math.sin(vy) * cp, Math.sin(vp), -Math.cos(vy) * cp);
  _r.set(Math.cos(vy), 0, -Math.sin(vy));
  _pivot.set(px, py + eyeH, pz);

  // Scope weapons: as scopeK -> 1 the camera slides to the player's eye (true scoped view, body hidden). Never exactly 0 distance.
  const sc = scopeK * 0.97;
  const sh = (SHOULDER + (ADS_SHOULDER - SHOULDER) * adsK) * (1 - sc), cd = (CAM_DIST + (ADS_DIST - CAM_DIST) * adsK) * (1 - sc);
  _dir.copy(_r).multiplyScalar(sh).addScaledVector(_f, -cd);
  _dir.y += 0.15 * (1 - sc);
  const len = _dir.length();
  _dir.divideScalar(len);

  raycaster.set(_pivot, _dir);
  raycaster.far = len;
  const hit = raycaster.intersectObjects(colliders, false)[0];
  const target = hit ? Math.max(0.04, (hit.distance - 0.3) / len) : 1;
  if (target < camFrac) camFrac = target;
  else camFrac += (target - camFrac) * (1 - Math.exp(-7 * dt));

  _pos.copy(_pivot).addScaledVector(_dir, camFrac * len);
  _pos.y = Math.max(_pos.y, 0.15);
  camera.position.copy(_pos);
  camera.lookAt(_pos.x + _f.x * 20, _pos.y + _f.y * 20, _pos.z + _f.z * 20);
  return camFrac * len;
}

function updateDeathCam(dt) {
  deathAngle += dt * 0.6;
  camera.position.set(deathPos.x + Math.sin(deathAngle) * 5, deathPos.y + 3.2, deathPos.z + Math.cos(deathAngle) * 5);
  camera.lookAt(deathPos.x, deathPos.y + 0.6, deathPos.z);
}

// ---------- Floating damage numbers (world-anchored, rise + fade) ----------
const dmgNums = [];
function spawnDmgNumber(x, y, z, dmg, head, kill) {
  const el = document.createElement('div');
  el.className = 'dnum' + (kill ? ' kill' : head ? ' head' : '');
  el.textContent = dmg;
  $('dmgnums').appendChild(el);
  dmgNums.push({ el, pos: new THREE.Vector3(x, y, z), t: 0, jx: (Math.random() - 0.5) * 50 });
  if (dmgNums.length > 24) dmgNums.shift().el.remove();
}
const _pj = new THREE.Vector3();
function updateDmgNumbers(dt) {
  camera.updateMatrixWorld();
  for (let i = dmgNums.length - 1; i >= 0; i--) {
    const d = dmgNums[i]; d.t += dt;
    if (d.t > 1.0) { d.el.remove(); dmgNums.splice(i, 1); continue; }
    _pj.copy(d.pos); _pj.y += d.t * 0.9;
    _pj.project(camera);
    if (_pj.z > 1) { d.el.style.display = 'none'; continue; }
    d.el.style.display = 'block';
    const pop = d.t < 0.12 ? 1 + (0.12 - d.t) * 6 : 1;
    d.el.style.transform = `translate(${(_pj.x * 0.5 + 0.5) * innerWidth + d.jx}px, ${(-_pj.y * 0.5 + 0.5) * innerHeight}px) translate(-50%, -50%) scale(${pop})`;
    d.el.style.opacity = Math.min(1, (1 - d.t) * 2);
  }
}

// ---------- HUD ----------
function buildHotbar() {
  const hb = $('hotbar'); hb.innerHTML = '';
  inv.forEach((w, i) => {
    const d = document.createElement('div');
    d.className = 'slot' + (i === slot ? ' on' : '') + (w ? '' : ' empty');
    if (w) { d.style.borderColor = RARITY[w.rarity].color; d.innerHTML = `<b>${i + 1}</b>${getStats(w.id).name}`; }
    else d.innerHTML = `<b>${i + 1}</b>empty`;
    hb.appendChild(d);
  });
  const hd = document.createElement('div');
  hd.className = 'slot' + (healSlot ? '' : ' empty');
  if (healSlot) { const c = CONSUMABLES[healSlot.type]; hd.style.borderColor = c.color; hd.innerHTML = `<b>4/Q</b>${c.name} ×${healSlot.n}`; }
  else hd.innerHTML = `<b>4/Q</b>heal`;
  hb.appendChild(hd);
  if (grenades > 0) {                                                   // frag stack: only shown while holding some
    const gd = document.createElement('div'); gd.className = 'slot'; gd.style.borderColor = CONSUMABLES.grenade.color;
    gd.innerHTML = `<b>G</b>Frag ×${grenades}`; hb.appendChild(gd);
  }
}

function updateHud() {
  $('hpbar').style.width = `${Math.max(0, hp)}%`; $('hptxt').textContent = Math.ceil(hp);
  $('shbar').style.width = `${(Math.max(0, shield) / 50) * 100}%`; $('shtxt').textContent = Math.ceil(shield);
  [...$('hotbar').children].forEach((el, i) => el.classList.toggle('on', i === slot));
  const w = inv[slot];
  if (!w) { $('wname').textContent = 'Unarmed'; $('wname').style.color = '#aaa'; $('ammonum').innerHTML = '— <small>find a weapon</small>'; $('ammonum').classList.remove('low'); return; }
  const st = wstats(w);
  $('wname').textContent = `${RARITY[w.rarity].name} ${st.name}`;
  $('wname').style.color = RARITY[w.rarity].color;
  const n = $('ammonum');
  n.innerHTML = `${w.mag} <small>/ ${w.reserve}</small>`;
  n.classList.toggle('low', w.mag <= Math.ceil(st.mag * 0.25));
}
// Phase 8: TDM groups the table by team (header row with the team score, then its players, each with a team badge); FFA is a flat list.
function scoreRow(s, cls = '') {
  const tr = document.createElement('tr'); tr.className = [s.id === myId ? 'me' : '', cls].filter(Boolean).join(' ');
  [s.name, s.kills, s.deaths, s.id === myId ? Math.round(rtt) : s.ping].forEach((v, i) => {
    const td = document.createElement('td'); td.textContent = v;
    if (i === 0 && s.team && TEAMS[s.team]) { const t = document.createElement('span'); t.className = 'tbadge ' + s.team; t.textContent = TEAMS[s.team].name.toUpperCase(); td.append(' ', t); }
    if (i === 0 && s.champ) { const b = document.createElement('span'); b.className = 'champ'; b.textContent = 'CHAMPION'; td.appendChild(b); }   // Phase 6 badge
    tr.appendChild(td);
  });
  return tr;
}
function renderScores() {
  const rows = [...scores].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
  const body = $('scorebody'); body.textContent = '';
  if (!isTdm()) { for (const s of rows) body.appendChild(scoreRow(s)); return; }
  for (const t of ['red', 'blue']) {
    const mem = rows.filter((s) => s.team === t);
    const hr = document.createElement('tr'), td = document.createElement('td');
    hr.className = `teamhead ${t}${myTeam() === t ? ' mine' : ''}`; td.colSpan = 4;
    td.textContent = `${TEAMS[t].name.toUpperCase()} TEAM · ${teamScores[t] || 0} kills · ${mem.length} player${mem.length === 1 ? '' : 's'}`;
    hr.appendChild(td); body.appendChild(hr);
    for (const s of mem) body.appendChild(scoreRow(s, 'team-' + t));
  }
  for (const s of rows) if (!s.team) body.appendChild(scoreRow(s));          // (nobody should be teamless, but never hide a player)
}
setInterval(() => { if ($('score').style.display === 'block') renderScores(); }, 500);
$('scorebody').style.userSelect = 'text';
$('scorebody').addEventListener('click', (e) => {
  const row = e.target.closest('tr');
  if (!row || row.classList.contains('teamhead') || row.classList.contains('me')) return;
  const nameCell = row.querySelector('td');
  if (!nameCell) return;
  const targetName = [...nameCell.childNodes]
    .filter((n) => n.nodeType === 3)
    .map((n) => n.textContent)
    .join('')
    .trim();
  if (!targetName) return;

  navigator.clipboard?.writeText(targetName).catch(() => {});
  $('score').style.display = 'none';
  cmdBox.style.display = 'block';
  cmdInput.value = `kick ${targetName}`;
  cmdInput.focus();
  if (document.pointerLockElement) document.exitPointerLock();
});

// ---------- Phase 4 HUD: round timer, leader, podium, scope overlay, compass ----------
let lastSec = -1;
function applyRound(info) {
  round = { ...round, ...info };
  if (info.teamScores) teamScores = info.teamScores;                   // Phase 8: every roundInfo carries the team scores
  $('rnum').textContent = `Round ${round.n}`;
  $('rmap').textContent = [round.mapName, isTdm() ? (round.modeName || 'Team Deathmatch') : isGg() ? (round.modeName || 'Gun Game') : ''].filter(Boolean).join(' · ');
  lastSec = -1;
  updateLeader();
  if (round.phase === 'ended' && round.result) showRoundEnd(round); else { $('roundend').style.display = 'none'; renderMapVote(round); }
}
const tmEl = (tag, text, color) => { const e = document.createElement(tag); e.textContent = text; if (color) e.style.color = color; return e; };
// Phase 8: TDM replaces the leader line with the Red vs Blue score strip (#rteams) + "You are RED · first to 30"; FFA keeps the old display.
function updateTeamHud() {
  const el = $('rlead'), mt = myTeam();
  $('rteams').style.display = 'flex';
  $('rredn').textContent = String(teamScores.red || 0); $('rbluen').textContent = String(teamScores.blue || 0);
  $('rredbox').classList.toggle('mine', mt === 'red'); $('rbluebox').classList.toggle('mine', mt === 'blue');
  if (mt) el.append('You are ', tmEl('b', TEAMS[mt].name.toUpperCase(), TEAMS[mt].color), ` · first to ${round.killLimit}`);
  else el.textContent = `First team to ${round.killLimit} kills`;
}
function updateLeader() {
  const rows = [...scores].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths), top = rows[0], el = $('rlead');
  el.textContent = '';
  if (isTdm()) { updateTeamHud(); return; }
  $('rteams').style.display = 'none';
  if (isGg()) {                                                    // Gun Game: show ladder progress (kills + 1, capped at the last rung)
    const tier = (s) => Math.min((s?.kills || 0) + 1, round.killLimit), mine = scores.find((s) => s.id === myId);
    const b = document.createElement('b'); b.textContent = top ? (top.id === myId ? 'You' : top.name) : 'You';
    el.append('★ ', b, ` Tier ${tier(top)}/${round.killLimit}`);
    if (mine && top && top.id !== myId) el.append(` · You Tier ${tier(mine)}/${round.killLimit}`);
    return;
  }
  if (!top || top.kills === 0) { el.textContent = `First to ${round.killLimit} kills`; return; }
  const b = document.createElement('b'); b.textContent = top.id === myId ? 'You' : top.name;
  el.append('★ ', b, ` ${top.kills} / ${round.killLimit}`);
  const mine = scores.find((s) => s.id === myId);
  if (mine && top.id !== myId) el.append(` · You ${mine.kills}`);
}
function updateRoundHud() {
  const sec = Math.ceil((roundLive() ? Math.max(0, round.endsAt - serverNow()) : 0) / 1000);
  if (sec !== lastSec) {
    lastSec = sec;
    const el = $('rtime'); el.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    el.classList.toggle('low', roundLive() && sec <= 30);
  }
  if (!roundLive()) $('rcount').textContent = Math.max(0, Math.ceil((round.intermissionEnds - serverNow()) / 1000));
}
function showRoundEnd(info) {
  const r = info.result, pod = $('podium'); pod.textContent = '';
  const team = r.mode === 'tdm';                                 // Phase 8: Team Deathmatch round (podium = the winning team's top players)
  mouseHeld = false; $('prompt').style.display = 'none';
  $('rtitle').textContent = `ROUND ${r.n} COMPLETE`;
  if (team) {
    const wt = r.winnerTeam && TEAMS[r.winnerTeam], ts = r.teamScores || { red: 0, blue: 0 };
    $('rwinner').textContent = wt ? `${wt.name} Team wins` : 'Draw';
    $('rwinner').style.color = wt ? wt.color : '';
    const sc = $('rscore'); sc.textContent = ''; sc.style.display = 'block';
    const mine = (t) => (isTdm() && myTeam() === t ? ' (you)' : '');
    sc.append(tmEl('span', `${TEAMS.red.name.toUpperCase()}${mine('red')} ${ts.red}`, TEAMS.red.color), ' – ', tmEl('span', `${ts.blue} ${TEAMS.blue.name.toUpperCase()}${mine('blue')}`, TEAMS.blue.color));
    $('rreason').textContent = r.draw ? 'Teams are tied' : r.reason === 'kills' ? `First team to ${info.killLimit} kills` : 'Time limit reached';
    $('rchamp').style.display = 'none';                          // the CHAMPION badge goes on the winning team's top player (podium below)
  } else {
    $('rwinner').textContent = r.draw ? 'No winner' : (r.winnerId === myId ? 'You win!' : `${r.podium[0].name} wins`);
    $('rwinner').style.color = ''; $('rscore').style.display = 'none';
    $('rchamp').style.display = r.draw ? 'none' : 'inline-block';                       // Phase 6: the winner is crowned champion
    $('rreason').textContent = r.draw ? 'Nobody scored this round' : r.reason === 'kills' ? `First to ${info.killLimit} kills` : 'Time limit reached';
  }
  for (const i of [1, 0, 2]) {                                   // classic podium order: 2nd, 1st, 3rd
    const e = r.podium[i]; if (!e) continue;
    const d = document.createElement('div'); d.className = `pod p${i + 1}${e.id === myId ? ' me' : ''}${team && e.team ? ' t-' + e.team : ''}`;
    const n = document.createElement('div'); n.className = 'pn'; n.textContent = e.name;
    if (!r.draw && e.id === r.winnerId) { const cb = document.createElement('span'); cb.className = 'champ'; cb.textContent = 'CHAMPION'; n.appendChild(cb); }
    const k = document.createElement('div'); k.className = 'pk'; k.textContent = `${e.kills} kills · ${e.deaths} deaths`;
    const b = document.createElement('div'); b.className = 'bar'; b.textContent = i + 1;
    d.append(n, k, b); pod.appendChild(d);
  }
  renderMapVote(info);
  $('roundend').style.display = 'grid';
}

// Phase 7: map vote on the podium. info = round state: { maps:[{id,name}], mapId, mapVotes:{id:n}, nextMapId, nextMapName }.
let myMapVote = null;
function renderMapVote(info) {
  const box = $('mapvote'); box.textContent = '';
  const maps = info.maps || [];
  if (info.phase !== 'ended' || !maps.length) { box.style.display = 'none'; return; }
  const votes = info.mapVotes || {};
  const label = document.createElement('div'); label.className = 'mvl'; label.textContent = 'Vote for the next map (press 1-' + maps.length + ' or click)';
  const row = document.createElement('div'); row.className = 'mvrow';
  maps.forEach((m, i) => {
    const b = document.createElement('button'); b.type = 'button';
    b.className = 'mvb' + (m.id === myMapVote ? ' sel' : '') + (m.id === info.nextMapId ? ' next' : '');
    const k = document.createElement('span'); k.className = 'mvk'; k.textContent = String(i + 1);
    const n = document.createElement('span'); n.className = 'mvn'; n.textContent = String(votes[m.id] || 0);
    b.append(k, ' ' + m.name + ' ', n);
    b.onclick = () => voteMap(m.id);
    row.appendChild(b);
  });
  const nx = document.createElement('div'); nx.className = 'mvnext'; nx.textContent = info.nextMapName ? `Next map: ${info.nextMapName}` : '';
  box.append(label, row, nx);
  // Phase 8: mode vote (FFA / TDM) under the map vote; keys continue after the maps (3, 4 ...). Only shown when the server offers a choice.
  const modes = info.modes || [];
  if (modes.length > 1) {
    const mv = info.modeVotes || {};
    const ml = document.createElement('div'); ml.className = 'mvl mvm'; ml.textContent = `Vote for the next mode (press ${maps.length + 1}-${maps.length + modes.length} or click)`;
    const mr = document.createElement('div'); mr.className = 'mvrow';
    modes.forEach((m, i) => {
      const b = document.createElement('button'); b.type = 'button';
      b.className = 'mvb' + (m.id === myModeVote ? ' sel' : '') + (m.id === info.nextModeId ? ' next' : '');
      const k = document.createElement('span'); k.className = 'mvk'; k.textContent = String(maps.length + i + 1);
      const n = document.createElement('span'); n.className = 'mvn'; n.textContent = String(mv[m.id] || 0);
      b.append(k, ' ' + m.name + ' ', n);
      b.onclick = () => voteMode(m.id);
      mr.appendChild(b);
    });
    const mn = document.createElement('div'); mn.className = 'mvnext'; mn.textContent = info.nextModeName ? `Next mode: ${info.nextModeName}` : '';
    box.append(ml, mr, mn);
  }
  box.style.display = 'block';
}
let myModeVote = null;
function voteMode(id) {
  if (round.phase !== 'ended') return;
  myModeVote = id; socket.emit('voteMode', { id }); renderMapVote(round);    // optimistic; the server echoes myModeVote
}
function voteMap(id) {
  if (round.phase !== 'ended') return;
  myMapVote = id; socket.emit('voteMap', { id }); renderMapVote(round);     // optimistic; the server echoes myMapVote
}
function mapVoteKey(i) {                                         // true = the key press was used as a vote (maps first, then modes)
  if (round.phase !== 'ended') return false;
  const maps = round.maps || [], modes = round.modes || [];
  if (i < maps.length) { voteMap(maps[i].id); return true; }
  const m = modes.length > 1 ? modes[i - maps.length] : null;
  if (!m) return false;
  voteMode(m.id); return true;
}
socket.on('teamScores', (t) => { if (t) { teamScores = t; if (isTdm()) updateLeader(); } });     // Phase 8: live team kills
socket.on('myModeVote', (id) => { myModeVote = id; if (round.phase === 'ended') renderMapVote(round); });
socket.on('mapVotes', ({ votes, next, nextName, modeVotes, nextMode, nextModeName }) => {
  round = { ...round, mapVotes: votes, nextMapId: next, nextMapName: nextName, ...(modeVotes ? { modeVotes, nextModeId: nextMode, nextModeName } : {}) };
  if (round.phase === 'ended') renderMapVote(round);
});
socket.on('myMapVote', (id) => { myMapVote = id; if (round.phase === 'ended') renderMapVote(round); });
function updateScopeOverlay(scopeType) {          // scopeType passed in by frame(): 'sniper' | 'dmr' | 'holo' | undefined
  const show = scopeK > 0.82 && !dead && roundLive();
  const el = $('scope');
  if (show) {
    el.className = scopeType || '';                      // 'sniper' | 'dmr' | 'holo' picks the overlay variant (CSS)
    el.style.opacity = Math.min(1, (scopeK - 0.82) / 0.12);
    if (!scopeShown) { el.style.display = 'block'; $('cross').style.visibility = 'hidden'; SFX.scope(); }
  } else if (scopeShown) { el.style.display = 'none'; $('cross').style.visibility = 'visible'; SFX.scope(); }
  scopeShown = show;
}

// Compass: heading = -yaw (clockwise from North; North = world -Z, East = +X). Visible window = +-90 deg.
const cmpCv = $('compass'), cmpG = cmpCv.getContext('2d');
let cmpW = 0, cmpH = 0;
function sizeCompass() {
  const w = cmpCv.clientWidth, h = cmpCv.clientHeight; if (!w || !h) return;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  cmpCv.width = Math.round(w * dpr); cmpCv.height = Math.round(h * dpr); cmpG.setTransform(dpr, 0, 0, dpr, 0, 0);
  cmpW = w; cmpH = h;
}
addEventListener('resize', sizeCompass);
const wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
function drawCompass() {
  if (!cmpW) { sizeCompass(); if (!cmpW) return; }
  const g = cmpG, w = cmpW, h = cmpH, half = 90, hw = w / 2 - 12, my = h - 9;
  const hd = (((-yaw * 180) / Math.PI) % 360 + 360) % 360, xOf = (rel) => w / 2 + (rel / half) * hw;
  g.clearRect(0, 0, w, h);
  g.fillStyle = 'rgba(18,22,28,.62)'; g.fillRect(0, 0, w, h);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let a = Math.ceil((hd - half) / 15) * 15; a <= hd + half; a += 15) {
    const rel = a - hd, x = xOf(rel), al = 1 - Math.pow(Math.abs(rel) / half, 2) * 0.85, b = ((a % 360) + 360) % 360;
    g.globalAlpha = al;
    if (b % 90 === 0) { g.font = 'bold 14px "Trebuchet MS", sans-serif'; g.fillStyle = b === 0 ? '#ff6b5a' : '#f3efe6'; g.fillText('NESW'[b / 90], x, 10); }
    else { g.strokeStyle = '#f3efe6'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, 6); g.lineTo(x, b % 45 === 0 ? 14 : 10); g.stroke(); }
  }
  // closed loot crates: cyan = normal, gold = tier-1 hot crate. Beyond +-90 deg the marker pins to the edge as a chevron.
  let near = null, nd = Infinity;
  for (const c of loot.crates.values()) {
    if (c.open) continue;
    const dx = c.data.x - me.x, dz = c.data.z - me.z, dist = Math.hypot(dx, dz);
    const rel = wrap180((Math.atan2(dx, -dz) * 180) / Math.PI - hd), edge = Math.abs(rel) > half, x = xOf(Math.max(-half, Math.min(half, rel)));
    const col = c.data.tier > 0 ? '#ffcc33' : '#35e0ff';
    g.globalAlpha = edge ? 0.55 : 1; g.fillStyle = col; g.beginPath();
    if (edge) { const s = rel > 0 ? 1 : -1; g.moveTo(x + s * 5, my); g.lineTo(x - s * 2, my - 4.5); g.lineTo(x - s * 2, my + 4.5); }
    else { g.moveTo(x, my - 5.5); g.lineTo(x + 4.5, my); g.lineTo(x, my + 5.5); g.lineTo(x - 4.5, my); }
    g.closePath(); g.fill();
    if (dist < nd) { nd = dist; near = { x, col, edge, dy: c.data.y - me.y }; }
  }
  if (near && !near.edge) {       // distance to the nearest closed crate (with a height hint)
    g.globalAlpha = 0.85; g.fillStyle = near.col; g.font = '10px "Trebuchet MS", sans-serif';
    const right = near.x < w - 56; g.textAlign = right ? 'left' : 'right';
    g.fillText(`${Math.round(nd)}m${near.dy > 2.5 ? ' ▲' : near.dy < -2.5 ? ' ▼' : ''}`, near.x + (right ? 8 : -8), my);
  }
  g.globalAlpha = 1; g.fillStyle = '#ffb703'; g.beginPath(); g.moveTo(w / 2 - 4, 0); g.lineTo(w / 2 + 4, 0); g.lineTo(w / 2, 5); g.closePath(); g.fill();   // centre notch
}

// ---------- Main loop ----------
const speedEl = $('speed'), crossEls = ['cl', 'cr', 'ct', 'cb'].map($);
let last = performance.now(), acc = 0, sendAcc = 0, clock = 0;
const angleLerp = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now; clock += dt;
  if (toastT > 0 && (toastT -= dt) <= 0 && locked()) msg.textContent = '';

  if (joined) {
    // Recoil dynamics: the target offset decays (view recovers); the displayed offset chases it for a snappy kick.
    const decay = Math.exp(-recoilDecay * dt);
    rcT.p *= decay; rcT.y *= decay;
    const kk = 1 - Math.exp(-40 * dt);
    rc.p += (rcT.p - rc.p) * kk; rc.y += (rcT.y - rc.y) * kk;

    adsK += (((adsHeld && !dead) ? 1 : 0) - adsK) * (1 - Math.exp(-14 * dt));
    const wsel = inv[slot];
    scopeType = (wsel && wstats(wsel).scope) || null;
    scopeK += (((scopeType ? adsK : 0)) - scopeK) * (1 - Math.exp(-20 * dt));
    const tacMoving = !dead && me.grounded && Math.hypot(me.vx, me.vz) > C.RUN_SPEED * 1.05 &&
      (me.sliding || (lastInp.sprint && lastInp.fwd > 0 && !me.crouch));
    sprintK += ((tacMoving ? 1 : 0) - sprintK) * (1 - Math.exp(-8 * dt));
    const baseFov = wsel ? settings.fov + (wstats(wsel).adsFov - settings.fov) * adsK : settings.fov;
    const targetFov = baseFov + 5 * sprintK * (1 - adsK);
    if (Math.abs(camera.fov - targetFov) > 0.01) { camera.fov = targetFov; camera.updateProjectionMatrix(); }

    if (!dead) {
      // Fixed 60 Hz simulation = same physics the server's sanity checks assume
      acc += dt;
      while (acc >= C.TICK) {
        prev = { x: me.x, y: me.y, z: me.z };
        lastInp = readInput();
        stepPlayer(me, lastInp, C.TICK);
        acc -= C.TICK;
        if (me.y < -30) socket.emit('unstuck');
      }
    } else { jumpQueued = false; }
    const a = acc / C.TICK;
    const rx = prev.x + (me.x - prev.x) * a, ry = prev.y + (me.y - prev.y) * a, rz = prev.z + (me.z - prev.z) * a;
    const speed = Math.hypot(me.vx, me.vz);

    myChar.update({
      x: dead ? me.x : rx, y: dead ? me.y : ry, z: dead ? me.z : rz,
      yaw: yaw + rc.y, pitch: Math.max(-1.35, Math.min(1.35, pitch + rc.p)), speed, grounded: me.grounded, crouch: me.crouch,
    }, dt);
    if (dead) {
      updateDeathCam(dt);
      myChar.group.visible = true;
      $('dtimer').textContent = Math.max(0, (deathUntil - now) / 1000).toFixed(1);
    } else {
      const camDist = updateCamera(rx, ry, rz, dt);
      myChar.group.visible = camDist > 1.1;
    }

    updateRev(dt);
    if (!dead && locked() && roundLive()) tryFire(now);          // no shooting during the round-end intermission
    if (reloadEnd && now >= reloadEnd) finishReloadLocal();

    sendAcc += dt;
    if (!dead && sendAcc >= 1 / 30) { sendAcc = 0; sendState(); }

    // HUD
    speedEl.textContent = speed.toFixed(1);
    $('sprint').textContent = Math.round(me.sprint * 100) + '%' + (me.sliding ? ' SLIDE' : '');
    $('hops').textContent = me.hops > 0 ? `BHOP ×${me.hops}` : '';
    const w = inv[slot];
    if (w) {
      const st = wstats(w);
      const sp = spreadDeg(st, { speed, grounded: me.grounded, crouch: me.crouch, burst, ads: adsK > 0.6 });
      const gap = 4 + Math.tan(sp * Math.PI / 180) * (innerHeight / 2) / Math.tan(camera.fov * Math.PI / 360);
      crossEls[0].style.left = `${-gap - 8}px`; crossEls[1].style.left = `${gap}px`;
      crossEls[2].style.top = `${-gap - 8}px`; crossEls[3].style.top = `${gap}px`;
      const rl = $('reload');
      if (reloadEnd && !dead) { rl.style.display = 'block'; const tot = reloadTime(st, 0) * 1000; $('reloadfill').style.width = `${Math.min(100, 100 - ((reloadEnd - now) / Math.max(tot, 1)) * 100)}%`; }
      else rl.style.display = 'none';
    }

    // Remote players: smooth toward latest snapshot
    const k = 1 - Math.exp(-16 * dt);
    for (const r of remotes.values()) {
      const c = r.cur, t = r.target;
      if (Math.hypot(t.x - c.x, t.z - c.z) > 8) { c.x = t.x; c.y = t.y; c.z = t.z; }
      c.x += (t.x - c.x) * k; c.y += (t.y - c.y) * k; c.z += (t.z - c.z) * k;
      c.yaw = angleLerp(c.yaw, t.yaw, k);
      c.pitch += (t.pitch - c.pitch) * k;
      c.crouch = t.crouch;
      r.char.update({ x: c.x, y: c.y, z: c.z, yaw: c.yaw, pitch: c.pitch, speed: Math.hypot(t.vx, t.vz), grounded: t.grounded, crouch: t.crouch }, dt, Math.hypot(c.x - camera.position.x, c.y - camera.position.y, c.z - camera.position.z));   // viewer distance keeps the scope glint visible at range
    }
    fx.update(dt, clock);
    updateWorld(clock); loot.update(dt, clock); updatePrompt();
    updateDmgNumbers(dt);
    updateRoundHud(); updateScopeOverlay(scopeType); drawCompass();
  }
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);

// Debug handle for automated tests / console poking.
window.__bf = { get round() { return round; }, get teamScores() { return teamScores; }, get team() { return myTeam(); }, teamById, get championId() { return championId; }, get scopeK() { return scopeK; }, setView(y, p) { yaw = y; pitch = p; }, fx, get adsK() { return adsK; }, me, remotes, get inv() { return inv; }, get hp() { return hp; }, get dead() { return dead; }, get slot() { return slot; }, socket, camera, scene, loot, get crates() { return loot.crates; } };
