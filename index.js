import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import path from 'path';
import { fileURLToPath } from 'url';
import { MAP_ORDER, MAP_LIST, DEFAULT_MAP_ID, ZOMBIES_MAP_ID, getMap, setActiveMap, isMapId, setOpenDoors, doorDistance } from '../shared/map.js';
import { surfaceHeight } from '../shared/movement.js';
import { traceShot, resolveOrigin, rayWorld } from '../shared/combat.js';
import {
  getStats, reloadTime, spreadDeg, spreadDir, damageAtRange, startingLoadout, newWeaponInstance, WEAPONS,
  RARITY_ORDER, LOOT, CONSUMABLES, rollRarity, rollWeaponId, rollConsumable, MATCH, STREAK_LABELS,
  MODES, MODE_ORDER, MODE_LIST, DEFAULT_MODE, isModeId, modeKillLimit, TEAMS, TEAM_IDS, GUNGAME_LADDER, ZOMBIES, PERKS, MYSTERY_BOX, STATION_REACH, WEAPON_IDS, PAP, PAP_REACH,
} from '../shared/weapons.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const PORT = process.env.PORT || 3000;

const app = express();
const server = createServer(app);
const io = new Server(server);

app.use(express.static(path.join(root, 'public')));
app.use('/shared', express.static(path.join(root, 'shared')));
app.use('/vendor/three', express.static(path.join(root, 'node_modules/three')));
app.get('/health', (_req, res) => res.send('ok'));

// ---------------- tuning ----------------
const TICK_RATE = 20;             // snapshots per second
// Generous movement sanity limits. Impulses (flintlock self-knockback 18 m/s, railgun target knockback 22 m/s + 7 up) stay far below these,
// so they never trigger a `correct` rubberband.
const MAX_H_SPEED = 150;
const MAX_UP_SPEED = 45;       // headroom for fast ramp launches (shared/movement.js crest launch)
const MAX_HP = 100, MAX_SHIELD = 50;
const RESPAWN_MS = 3000;
const HISTORY_MS = 1000;          // position history kept for lag compensation
const MAX_REWIND_MS = 400;
const FIRE_SLACK_MS = 50;         // tolerance for network jitter on fire-rate checks
const REV_GAP_MS = 250;           // a gap this long between shots of a rev-up weapon (minigun) = fresh trigger pull -> wind-up required again
const COMBAT_LOCK_MS = 5000;      // 'unstuck' (K) is refused this long after taking/dealing damage

// Explosives (grenades + rockets). Server-authoritative: projectiles are simulated in the 20 Hz tick loop, clients only render them.
const GRENADE = { max: 3, cooldownMs: 800, speed: 22, lift: 4, gravity: 25, fuseMs: 2200, dmg: 105, radius: 6.0, kb: 22, bounce: 0.45, friction: 0.85, r: 0.12 };
const ROCKET_SPEED = 42;
const projectiles = [];                // { id, kind:'grenade'|'rocket', ownerId, team, w, x,y,z, vx,vy,vz, fuseAt, dmg, radius, kb, ... }
let projSeq = 1, projLast = Date.now();

const players = new Map();
const round = (n) => Math.round(n * 100) / 100;      // (number rounding helper; the match round state lives in `match` below)
const now = () => Date.now();
const eyeHeight = (c) => (c ? 1.05 : 1.55);

// Phase 8: team helpers. `p.team` is 'red' | 'blue' in TDM and null in FFA. Friendly fire is always off between teammates.
const tdm = () => match.mode === 'tdm';
// Gun Game: free-for-all where every kill swaps your gun for the next rung of GUNGAME_LADDER; no looting, crates or drops.
const gg = () => match.mode === 'gungame';
// Phase 9A: Zombies is co-op PvE. Every player is on the same side: no player-vs-player damage, hit markers or knockback (sameTeam is the one switch
// that handleFire's target list + victim loop already honour), no crates, no floor loot, no drops.
const zm = () => match.mode === 'zombies';
const sameTeam = (a, b) => zm() || (tdm() && !!a.team && a.team === b.team);
// Spawn candidates for a player: in TDM on a symmetric map (team-tagged spawns) their own base; otherwise (FFA, or `compound`) every spawn.
function spawnPool(p) {
  const all = curMap().spawns;
  if (tdm() && p.team && curMap().symmetric) { const mine = all.filter((s) => s.team === p.team); if (mine.length) return mine; }
  return all;
}
// Pick the spawn point whose nearest living ENEMY is farthest away (random among the best 3). In FFA everybody is an enemy; in TDM only the
// other team counts (so a team-tagged base is chosen from the own base, and `compound` falls back to farthest-from-enemies over all spawns).
// opts.exclude: Set of spawn objects already taken this round start; opts.enemies: explicit [{x,z}] (round-start placement).
function safeSpawn(self, opts = {}) {
  const foes = opts.enemies ?? [...players.values()].filter((p) => p !== self && !p.dead && !sameTeam(p, self)).map((e) => e.state);
  let pool = spawnPool(self);
  if (opts.exclude) { const free = pool.filter((s) => !opts.exclude.has(s)); if (free.length) pool = free; }
  const scored = pool.map((s) => ({
    s, d: foes.length ? Math.min(...foes.map((e) => Math.hypot(e.x - s.x, e.z - s.z))) : Math.random() * 100,
  })).sort((a, b) => b.d - a.d);
  return scored[Math.floor(Math.random() * Math.min(3, scored.length))].s;
}

// ---------------- match rounds (Phase 4) ----------------
// phase 'live'  : normal play until `endsAt` (5 min) or until someone reaches MATCH.killLimit kills.
// phase 'ended' : podium overlay for MATCH.intermissionMs; combat + looting are frozen, then startRound() resets everything.
// Phase 8: `mode` ('ffa' | 'tdm') is chosen per round like the map (voted on the podium; no votes / ties keep the current mode). BF_MODE picks the
// first round's mode (default ffa). `teamScore` = team kills this round (persists when players leave); reset by startRound().
const START_MODE = isModeId(process.env.BF_MODE) ? process.env.BF_MODE : DEFAULT_MODE;
const match = { n: 1, phase: 'live', endsAt: now() + MATCH.roundMs, intermissionEnds: 0, result: null, mapId: START_MODE === 'zombies' ? ZOMBIES_MAP_ID : DEFAULT_MAP_ID, mode: START_MODE, teamScore: { red: 0, blue: 0 }, wave: 1, openDoors: new Set() };
const isLive = () => match.phase === 'live';
// Phase 7: multi-map. `match.mapId` is the arena of the CURRENT round. startRound() switches to the next map: the one most voted for
// during the intermission (voteMap), otherwise simple rotation through MAP_ORDER. The server always passes the id explicitly to the
// shared physics functions; setActiveMap() only keeps shared defaults (and tests) in sync.
setActiveMap(match.mapId);
setOpenDoors(match.openDoors);                       // Phase 9B: every door starts closed
const curMap = () => getMap(match.mapId);
const mapName = (id) => getMap(id).name;
const mapVotes = () => { const t = Object.fromEntries(MAP_ORDER.map((id) => [id, 0])); for (const p of players.values()) if (p.mapVote && p.mapVote in t) t[p.mapVote]++; return t; };
function nextMapId() {
  if (nextModeId() === 'zombies') return ZOMBIES_MAP_ID;                  // Phase 9B: Zombies always plays on its own arena; map votes are ignored
  const t = mapVotes(), max = Math.max(...Object.values(t));
  const cur = MAP_ORDER.indexOf(match.mapId);
  const order = MAP_ORDER.map((_, i) => MAP_ORDER[(cur + 1 + i) % MAP_ORDER.length]);      // rotation order starting after the current map
  return (max > 0 ? order.find((id) => t[id] === max) : order[0]);                          // most votes; ties + no votes -> rotation order
}
// Phase 8: mode vote (same podium, same one-vote-per-player rules). Most votes wins; no votes or a tie that includes the current mode keeps it.
const modeVotes = () => { const t = Object.fromEntries(MODE_ORDER.map((id) => [id, 0])); for (const p of players.values()) if (p.modeVote && p.modeVote in t) t[p.modeVote]++; return t; };
function nextModeId() {
  const t = modeVotes(), max = Math.max(...Object.values(t));
  const cur = MODE_ORDER.indexOf(match.mode);
  const order = MODE_ORDER.map((_, i) => MODE_ORDER[(cur + i) % MODE_ORDER.length]);        // current mode first, then the others in order
  return max > 0 ? order.find((id) => t[id] === max) : match.mode;
}
const voteInfo = () => { const next = nextMapId(), nm = nextModeId(); return { votes: mapVotes(), next, nextName: mapName(next), modeVotes: modeVotes(), nextMode: nm, nextModeName: MODES[nm].name }; };
// Phase 6: round-winner cosmetics. The previous round's winner (socket id) wears the champion crown until another player wins a
// round, a round ends in a draw, or the champion leaves. Purely cosmetic: it never touches combat, loot or movement.
let currentChampionId = null;
const roundInfo = () => ({
  n: match.n, phase: match.phase, endsAt: zm() ? 0 : match.endsAt, intermissionEnds: match.intermissionEnds,       // Phase 9A: Zombies has no round clock (endsAt / timeLimit 0)
  timeLimit: zm() ? 0 : MATCH.roundMs, killLimit: modeKillLimit(match.mode), ...(zm() ? { wave: match.wave } : {}), result: match.phase === 'ended' ? match.result : null,
  mode: match.mode, modeName: MODES[match.mode].name, modes: MODE_LIST, teamScores: { ...match.teamScore },
  champion: currentChampionId,
  mapId: match.mapId, mapName: mapName(match.mapId), maps: MAP_LIST,
  ...(match.phase === 'ended' ? { mapVotes: mapVotes(), nextMapId: nextMapId(), nextMapName: mapName(nextMapId()), modeVotes: modeVotes(), nextModeId: nextModeId(), nextModeName: MODES[nextModeId()].name } : {}),
});
const ranked = () => [...players.values()].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);

const weaponInfo = (p) => p.weapons.map((w) => (w ? { ...w } : null));
const curW = (p) => p.weapons[p.slot] || null;
const publicInfo = (p) => ({ id: p.id, name: p.name, color: p.color, w: curW(p)?.id ?? null, r: curW(p)?.rarity ?? 'common', ...(curW(p)?.pap ? { pap: true } : {}), dead: p.dead, champ: p.id === currentChampionId, team: p.team, ...(zm() ? { points: p.points | 0 } : {}), ...p.state });

function scoreboard() {
  return [...players.values()].map((p) => ({ id: p.id, name: p.name, kills: p.kills, deaths: p.deaths, ping: p.ping, champ: p.id === currentChampionId, team: p.team, ...(zm() ? { points: p.points | 0 } : {}) }));
}

// ---- Phase 8: team assignment / balance ----
const teamCount = (t) => { let n = 0; for (const p of players.values()) if (p.team === t) n++; return n; };
// Smaller team gets the newcomer; equal sizes -> the team that is behind on score, then a coin flip.
function pickTeam() {
  const r = teamCount('red'), b = teamCount('blue');
  if (r !== b) return r < b ? 'red' : 'blue';
  if (match.teamScore.red !== match.teamScore.blue) return match.teamScore.red < match.teamScore.blue ? 'red' : 'blue';
  return Math.random() < 0.5 ? 'red' : 'blue';
}
// Keep |red - blue| <= 1: move players from the bigger team (a dead player first, else the most recent joiner). Returns the moved players.
function rebalanceTeams() {
  const moved = [];
  for (let guard = 0; guard < players.size; guard++) {
    const r = teamCount('red'), b = teamCount('blue');
    if (Math.abs(r - b) <= 1) break;
    const from = r > b ? 'red' : 'blue', to = from === 'red' ? 'blue' : 'red';
    const cand = [...players.values()].filter((p) => p.team === from);
    const mv = [...cand].reverse().find((p) => p.dead) || cand.at(-1);
    mv.team = to; moved.push(mv);
    io.to(mv.id).emit('toast', `Teams rebalanced: you are now ${TEAMS[to].name}`);
  }
  return moved;
}
// Round start: FFA clears teams. TDM keeps existing teams (continuity) and fixes imbalance; when teams do not exist yet (mode just switched
// from FFA) the players are snake-drafted R,B,B,R,R,B... by last round's ranking so the teams start evenly matched.
function setupTeams() {
  if (!tdm()) { for (const p of players.values()) p.team = null; return; }
  if ([...players.values()].some((p) => !p.team)) ranked().forEach((p, i) => { p.team = (i % 4 === 0 || i % 4 === 3) ? 'red' : 'blue'; });
  rebalanceTeams();
}

// Phase 9A: perks decide the inventory size (Mule Kick = 3 slots, otherwise 2). Perks are lost on every life reset / round start.
// Phase 9C: perk ids are the PERKS keys (jugg / speed / mule); 'mulekick' is the 9A spelling and still counts as Mule Kick.
function applyPerks(p) {
  p.maxSlots = (p.perks.has('mule') || p.perks.has('mulekick')) ? PERKS.mule.slots : ZOMBIES.baseSlots;
  p.maxHp = p.perks.has('jugg') ? PERKS.jugg.maxHp : MAX_HP;
}
function resetLife(p) {
  p.perks = new Set(); p.maxHp = MAX_HP; applyPerks(p);
  p.hp = p.maxHp; p.shield = zm() ? 0 : MAX_SHIELD; p.dead = false; p.lastHurtAt = 0;                 // Zombies: no shields, HP regenerates passively
  p.weapons = zm() ? Array.from({ length: p.maxSlots }, (_, i) => (i === 0 ? newWeaponInstance('pistol') : null))
    : gg() ? [newWeaponInstance(GUNGAME_LADDER[Math.min(p.ggTier || 0, GUNGAME_LADDER.length - 1)], 'common'), null, null] : startingLoadout();
  p.slot = 0; p.heal = null; p.dmgLog = [];
  p.reloadEnd = 0; p.nextFire = 0; p.burst = 0; p.lastShot = 0; p.nextHeal = 0; p.burstLeft = 0; p.volleyEnd = 0;
  p.grenades = 0; p.nextThrow = 0;                                       // frag grenades are lost on death / round reset (and never exist in Gun Game)
  if (p.state) p.state.ads = false;                                     // no scope glint carried over from the previous life
}
// True burst fire: abandoning a volley (switch / reload / pickup / drop) must not skip the volley cooldown.
function cancelBurst(p) {
  if (p.burstLeft > 0) p.nextFire = Math.max(p.nextFire, p.volleyEnd || 0);
  p.burstLeft = 0;
}

function placePlayer(p, s) {
  p.epoch++; p.lastT = now(); p.history.length = 0;
  p.state = { ...p.state, x: s.x, y: s.y, z: s.z, vx: 0, vy: 0, vz: 0 };
}
function sendRespawn(p) {
  io.to(p.id).emit('respawn', { x: p.state.x, y: p.state.y, z: p.state.z, epoch: p.epoch, hp: p.hp, shield: p.shield, weapons: weaponInfo(p), slot: p.slot, heal: p.heal, grenades: gg() ? 0 : (p.grenades | 0), ...(zm() ? { points: p.points | 0, maxHp: p.maxHp, maxSlots: p.maxSlots } : {}) });
}
function respawnPlayer(p, s) { placePlayer(p, s); sendRespawn(p); }

// Phase 9A: points economy. `points` { id, points } is broadcast to everybody (co-op: the HUD / scoreboard may show every player's points).
const sendPoints = (p) => io.emit('points', { id: p.id, points: p.points | 0 });
function addPoints(p, n) {                                            // n may be negative (spending, Phase 9B); never below 0; only exists in Zombies
  if (!zm() || !n) return;
  p.points = Math.max(0, (p.points | 0) + Math.round(n));
  sendPoints(p);
}

// Phase 9B: purchasable doors (Zombies). The first buyer opens the door for everybody until the next round start.
const DOOR_REACH = 3.5;
function buyDoor(p, d) {
  if (!zm() || p.dead || !isLive() || !d) return;
  const door = curMap().doors.find((q) => q.id === d.id);
  if (!door || match.openDoors.has(door.id)) return;
  if (doorDistance(door, p.state.x, p.state.z) >= DOOR_REACH || p.state.y >= door.y1) return;
  if (p.points < door.cost) { io.to(p.id).emit('toast', 'Not enough points'); return; }
  addPoints(p, -door.cost);                                              // also broadcasts `points`
  match.openDoors.add(door.id);
  setOpenDoors(match.openDoors);
  io.emit('doorOpened', { id: door.id, by: p.id });
  io.emit('scores', scoreboard());
}

// ---------------- Phase 9C: wall buys, perk machines, Mystery Box (Zombies) ----------------
const sendPerks = (p) => io.to(p.id).emit('perks', { perks: [...p.perks], maxHp: p.maxHp, maxSlots: p.maxSlots });
const stationNear = (p, st) => dist2(p, st) < STATION_REACH && Math.abs(p.state.y - (st.y || 0)) < 3;
const canUseStation = (p) => zm() && !p.dead && isLive();
// Put a Common weapon into the first empty slot, else over the weapon in hand. Switches to it (like a pickup) and tells everybody.
function giveWeapon(p, weaponId) {
  let i = p.weapons.findIndex((w) => !w);
  if (i < 0) i = p.slot;
  cancelBurst(p);
  p.weapons[i] = newWeaponInstance(weaponId, 'common');
  p.slot = i; p.reloadEnd = 0; p.burst = 0; p.revFrom = now();
  p.nextFire = Math.max(p.nextFire, now() + getStats(weaponId, 'common').draw * 1000);
  sendInventory(p);
}
// Wall buy: the weapon costs `cost`; owning it already turns the plaque into an ammo refill for `ammoCost` (mag + reserve back to full).
function buyWall(p, d) {
  if (!canUseStation(p) || !d) return;
  const wb = (curMap().wallBuys || []).find((q) => q.id === d.id);
  if (!wb || !stationNear(p, wb)) return;
  const slot = p.weapons.findIndex((w) => w && w.id === wb.weaponId);
  if (slot >= 0) {
    const w = p.weapons[slot], fs = getStats(w.id, w.rarity, w.pap === true), full = fs.mag;
    if (w.mag >= full && w.reserve >= fs.reserve) { io.to(p.id).emit('toast', 'Ammo already full'); return; }
    if (p.points < wb.ammoCost) { io.to(p.id).emit('toast', 'Not enough points'); return; }
    addPoints(p, -wb.ammoCost);
    w.mag = full; w.reserve = fs.reserve;
    if (p.reloadEnd && p.reloadSlot === slot) p.reloadEnd = 0;            // an unfinished reload of that gun is moot
    io.to(p.id).emit('inv', { weapons: weaponInfo(p), slot: p.slot, keepState: true });
    io.to(p.id).emit('toast', `${fs.name} ammo refilled (-$${wb.ammoCost})`);
  } else {
    if (p.points < wb.cost) { io.to(p.id).emit('toast', 'Not enough points'); return; }
    addPoints(p, -wb.cost);
    giveWeapon(p, wb.weaponId);
    io.to(p.id).emit('toast', `Bought ${getStats(wb.weaponId).name} (-$${wb.cost})`);
  }
  io.emit('scores', scoreboard());
}
// Perk machine: one of each per life. Everything is lost again on death (eliminate) and at every round start (resetLife).
function buyPerk(p, d) {
  if (!canUseStation(p) || !d) return;
  const pm = (curMap().perkMachines || []).find((q) => q.id === d.id), perk = pm && PERKS[pm.perkId];
  if (!perk || !stationNear(p, pm)) return;
  if (p.perks.has(perk.id)) { io.to(p.id).emit('toast', `${perk.name} already owned`); return; }
  if (p.points < perk.cost) { io.to(p.id).emit('toast', 'Not enough points'); return; }
  addPoints(p, -perk.cost);
  p.perks.add(perk.id);
  applyPerks(p);                                                          // maxSlots / maxHp from the perk set
  if (perk.id === 'jugg') p.hp = p.maxHp;                                 // Juggernog also fills the bigger health bar
  if (perk.id === 'mule') while (p.weapons.length < p.maxSlots) p.weapons.push(null);
  sendPerks(p);
  sendInventory(p);
  io.to(p.id).emit('vitals', { hp: Math.floor(p.hp), shield: p.shield });
  io.to(p.id).emit('toast', `${perk.name} (-$${perk.cost})`);
  io.emit('scores', scoreboard());
}
// Perks (and the Mule Kick slot) are lost when a player goes down.
function clearPerks(p) {
  p.perks = new Set(); applyPerks(p);
  if (p.hp > p.maxHp) p.hp = p.maxHp;
  if (p.weapons.length > p.maxSlots) { p.weapons.length = p.maxSlots; if (p.slot >= p.maxSlots) p.slot = 0; }
  if (p.reloadEnd && p.reloadSlot >= p.maxSlots) p.reloadEnd = 0;
  sendPerks(p); sendInventory(p);
}

// ---------------- Phase 9D: Pack-a-Punch ----------------
// One machine (map.papMachine). Upgrades the HELD weapon for PAP.cost (x2 dmg, x1.5 mag / reserve, +15 % fire rate, magenta tracer, papName) and refills it;
// holding an already upgraded weapon turns the same machine into a PAP.ammoCost refill. Upgrades are per weapon instance (`W.pap = true`) and die with it
// (perks / weapons reset every life, so they never survive a down or a round start).
function buyPap(p) {
  if (!canUseStation(p)) return;
  const pm = curMap().papMachine;
  if (!pm || dist2(p, pm) >= PAP_REACH || Math.abs(p.state.y - (pm.y || 0)) >= 3) return;
  const W = curW(p);
  if (!W) return;
  const upgraded = W.pap === true, cost = upgraded ? PAP.ammoCost : PAP.cost;
  if (p.points < cost) { io.to(p.id).emit('toast', 'Not enough points'); return; }
  addPoints(p, -cost);                                                    // also broadcasts `points`
  const st = getStats(W.id, W.rarity, true);
  W.pap = true; W.mag = st.mag; W.reserve = st.reserve;
  if (p.reloadEnd && p.reloadSlot === p.slot) p.reloadEnd = 0;            // an unfinished reload of that gun is moot (mag is full)
  p.burst = 0;
  io.to(p.id).emit('inv', { weapons: weaponInfo(p), slot: p.slot, keepState: true });
  io.emit('weapon', { id: p.id, w: W.id, r: W.rarity, pap: true });
  io.to(p.id).emit('toast', upgraded ? `${st.name} ammo refilled (-$${cost})` : `${st.baseName} -> ${st.name}! (-$${cost})`);
  io.emit('scores', scoreboard());
}

// Mystery Box. One chest, active at boxSpots[box.spotId]. idle -> rolling (rollMs, paid) -> ready (claimWindowMs, only the buyer) -> idle.
// The weapon is only revealed once it is `ready` (a rolling box broadcasts weaponId: null). After `maxRolls` claimed rolls it hops to another spot.
const newBoxState = () => ({ spotId: 0, state: 'idle', ownerId: null, weaponId: null, readyAt: 0, expiresAt: 0, rolls: 0, maxRolls: 6 });
const box = newBoxState();                                                // mutated in place (the test hook holds this reference)
const boxSpot = () => (curMap().boxSpots || [])[box.spotId] || null;
const boxInfo = () => ({ spotId: box.spotId, state: box.state, ownerId: box.ownerId, weaponId: box.state === 'ready' ? box.weaponId : null, readyAt: box.readyAt, expiresAt: box.expiresAt, rolls: box.rolls });
const sendBox = () => io.emit('boxState', boxInfo());
function resetBox() { Object.assign(box, newBoxState()); }
function useBox(p) {
  if (!canUseStation(p) || box.state !== 'idle') return;
  const spot = boxSpot();
  if (!spot || !stationNear(p, spot)) return;
  if (p.points < MYSTERY_BOX.cost) { io.to(p.id).emit('toast', 'Not enough points'); return; }
  addPoints(p, -MYSTERY_BOX.cost);
  const pool = WEAPON_IDS.filter((id) => id !== 'pistol');
  box.state = 'rolling'; box.ownerId = p.id; box.readyAt = now() + MYSTERY_BOX.rollMs; box.expiresAt = 0;
  box.weaponId = pool[Math.floor(Math.random() * pool.length)];
  sendBox();
  io.emit('scores', scoreboard());
}
function claimBox(p) {
  if (!canUseStation(p) || box.state !== 'ready' || box.ownerId !== p.id) return;
  const spot = boxSpot();
  if (!spot || !stationNear(p, spot)) return;
  const wid = box.weaponId;
  giveWeapon(p, wid);
  io.to(p.id).emit('toast', `Took ${getStats(wid).name}`);
  box.rolls++;
  if (box.rolls >= box.maxRolls) {                                        // the chest hops to a different spot
    const others = (curMap().boxSpots || []).map((_, i) => i).filter((i) => i !== box.spotId);
    if (others.length) box.spotId = others[Math.floor(Math.random() * others.length)];
    box.rolls = 0;
    io.emit('toast', 'Mystery Box moved!');
  }
  box.state = 'idle'; box.ownerId = null; box.weaponId = null; box.readyAt = box.expiresAt = 0;
  sendBox();
}
function boxTick(t) {
  if (box.state === 'idle') return;
  const ownerGone = !players.has(box.ownerId);
  if (box.state === 'rolling' && ownerGone) { box.state = 'idle'; box.ownerId = null; box.weaponId = null; box.readyAt = 0; sendBox(); return; }
  if (box.state === 'rolling' && t >= box.readyAt) { box.state = 'ready'; box.expiresAt = t + MYSTERY_BOX.claimWindowMs; sendBox(); return; }
  if (box.state === 'ready' && (t >= box.expiresAt || ownerGone || players.get(box.ownerId).dead)) {   // unclaimed: the box closes, no refund
    box.state = 'idle'; box.ownerId = null; box.weaponId = null; box.readyAt = box.expiresAt = 0; sendBox();
  }
}

function teleport(p, s, socket) {
  p.epoch++;
  p.lastT = now();
  p.history.length = 0;
  p.state = { ...p.state, x: s.x, y: s.y, z: s.z, vx: 0, vy: 0, vz: 0 };
  socket.emit('correct', { x: s.x, y: s.y, z: s.z, epoch: p.epoch });
}

// ---------------- loot (Phase 3) ----------------
const REACH_CRATE = 3.0, REACH_WEAPON = 2.6, WALK_OPEN = 1.7, AUTO_ITEM = 1.4;
const MAX_LOOT = 35;
const CRATE_TTL_MS = 35000;
const DROP_TTL_MS = 25000;
const makeCrates = (mapId) => getMap(mapId).lootCrates.map((c) => ({ ...c, open: false, respawnAt: 0 }));
let crates = makeCrates(match.mapId);                // rebuilt from the new map's lootCrates whenever the map changes (startRound)
const crateList = () => (zm() ? [] : crates).map((c) => ({ id: c.id, x: c.x, y: c.y, z: c.z, tier: c.tier, open: c.open }));
const loot = new Map();                 // id -> { id, kind:'weapon'|'item', w?, type?, x, y, z, expires }
let lootSeq = 1;
const rnd = (a, b) => a + Math.random() * (b - a);
const dist2 = (p, o) => Math.hypot(p.state.x - o.x, p.state.z - o.z);
const lootInfo = (l) => ({ id: l.id, kind: l.kind, w: l.w, type: l.type, x: l.x, y: l.y, z: l.z });

function spawnLoot(l, x, y, z, ttlMs, from) {
  if (loot.size >= MAX_LOOT) {                       // evict the oldest
    const oldest = [...loot.values()].sort((a, b) => a.expires - b.expires).at(0);
    removeLoot(oldest);
  }
  const item = { ...l, id: lootSeq++, x: round(x), z: round(z), y: round(surfaceHeight(x, z, y + 0.6, match.mapId)), expires: now() + ttlMs };
  loot.set(item.id, item);
  io.emit('lootSpawn', { ...lootInfo(item), from });
  return item;
}
function removeLoot(l) { loot.delete(l.id); io.emit('lootGone', { id: l.id }); }

function openCrate(c, p) {
  c.open = true;
  c.respawnAt = now() + rnd(...LOOT.crateRespawnMs);
  io.emit('crateState', { id: c.id, open: true });
  const items = [];
  const wid = rollWeaponId();
  let rar = rollRarity(c.tier);
  if ((wid === 'minigun' || wid === 'rpg') && rar === 'common') rar = 'rare';       // heavy ordnance never drops Common
  items.push({ kind: 'weapon', w: newWeaponInstance(wid, rar) });
  if (c.tier > 0 || Math.random() < 0.45) items.push({ kind: 'item', type: rollConsumable() });
  const a0 = Math.random() * Math.PI * 2;
  items.forEach((it, i) => {
    const a = a0 + (i / items.length) * Math.PI * 2;
    spawnLoot(it, c.x + Math.cos(a) * 1.1, c.y, c.z + Math.sin(a) * 1.1, 180000, [c.x, c.y + 0.6, c.z]);
  });
  if (p) p.lastCombat = p.lastCombat || 0;
}


function sendInventory(p) {
  io.to(p.id).emit('inv', { weapons: weaponInfo(p), slot: p.slot });
  io.emit('weapon', { id: p.id, w: curW(p)?.id ?? null, r: curW(p)?.rarity ?? 'common', pap: curW(p)?.pap === true });
}

// A consumable is only picked up if it would actually help.
function tryConsume(p, type) {
  const c = CONSUMABLES[type];
  if (c.shield) { if (p.shield >= MAX_SHIELD) return false; p.shield = Math.min(MAX_SHIELD, p.shield + c.shield); }
  else if (c.hp) { if (p.hp >= MAX_HP) return false; p.hp = Math.min(MAX_HP, p.hp + c.hp); }
  else if (c.ammo) {
    let any = false;
    for (const w of p.weapons) {
      if (!w) continue;
      const base = getStats(w.id, 'common', w.pap === true).reserve, cap = base * 2;
      if (w.reserve < cap) { w.reserve = Math.min(cap, w.reserve + Math.ceil(base * c.ammo)); any = true; }
    }
    if (!any) return false;
    io.to(p.id).emit('inv', { weapons: weaponInfo(p), slot: p.slot, keepState: true });
    io.to(p.id).emit('toast', `+ ${c.name}`);
    return true;
  }
  io.to(p.id).emit('vitals', { hp: p.hp, shield: p.shield, heal: true });
  io.to(p.id).emit('toast', `+ ${c.name}`);
  return true;
}

function dropItem(p, l, ttl = DROP_TTL_MS) {
  const a = Math.random() * Math.PI * 2;
  spawnLoot(l, p.state.x + Math.cos(a) * 0.7, p.state.y, p.state.z + Math.sin(a) * 0.7, ttl, null);
}
const dropAt = (p, w, ttl = DROP_TTL_MS) => dropItem(p, { kind: 'weapon', w }, ttl);

function pickupHeal(p, l) {
  if (p.dead || !loot.has(l.id) || l.kind !== 'item' || l.type === 'ammo' || l.type === 'grenade') return;
  if (p.heal && p.heal.type === l.type) {
    if (p.heal.n >= 3) { io.to(p.id).emit('toast', 'Heal stack is full'); return; }
    removeLoot(l);
    p.heal.n++;
  } else {
    const old = p.heal;
    removeLoot(l);
    if (old) for (let i = 0; i < old.n; i++) dropItem(p, { kind: 'item', type: old.type }, DROP_TTL_MS);
    p.heal = { type: l.type, n: 1 };
  }
  io.to(p.id).emit('heal', { heal: p.heal });
  io.to(p.id).emit('toast', `Picked up ${CONSUMABLES[l.type].name}`);
}

// Frag grenades are their own stack (max 3), separate from the single heal slot.
function pickupGrenade(p, l) {
  if (gg() || p.dead || !loot.has(l.id) || l.kind !== 'item' || l.type !== 'grenade') return;
  if ((p.grenades | 0) >= GRENADE.max) { io.to(p.id).emit('toast', 'Grenades are full'); return; }
  removeLoot(l);
  p.grenades = (p.grenades | 0) + 1;
  io.to(p.id).emit('grenades', { n: p.grenades });
  io.to(p.id).emit('toast', `Picked up ${CONSUMABLES.grenade.name}`);
}

function useHeal(p) {
  if (gg() || p.dead || !p.heal || !isLive()) return;
  const t = now();
  if (t < (p.nextHeal || 0)) return;
  if (!tryConsume(p, p.heal.type)) { io.to(p.id).emit('toast', 'already full'); return; }
  p.nextHeal = t + 700;
  if (--p.heal.n <= 0) p.heal = null;
  io.to(p.id).emit('heal', { heal: p.heal });
}

function pickupWeapon(p, l) {
  if (p.dead || !loot.has(l.id) || l.kind !== 'weapon') return;
  let slot = p.weapons.findIndex((w) => !w);
  if (slot < 0) {
    slot = p.slot;
    const old = p.weapons[slot];
    removeLoot(l);
    dropAt(p, old, DROP_TTL_MS);
  } else removeLoot(l);
  p.weapons[slot] = { ...l.w };
  cancelBurst(p);
  p.slot = slot; p.reloadEnd = 0; p.burst = 0;
  const st = getStats(l.w.id, l.w.rarity, l.w.pap === true);
  p.nextFire = Math.max(p.nextFire, now() + st.draw * 1000);
  sendInventory(p);
  io.to(p.id).emit('toast', `Picked up ${st.name}`);
}

function dropCurrent(p) {
  const w = curW(p);
  if (gg() || zm() || p.dead || !w || !isLive()) return;           // Gun Game / Zombies: weapons cannot be dropped
  cancelBurst(p);
  p.weapons[p.slot] = null; p.reloadEnd = 0; p.burst = 0;
  const next = p.weapons.findIndex((x) => x);
  if (next >= 0) p.slot = next;
  dropAt(p, w, DROP_TTL_MS);
  sendInventory(p);
}

function interact(p, d) {
  if (gg() || p.dead || !d || !isLive()) return;
  const s = p.state;
  if (d.k === 'crate') {
    if (zm()) return;                                                   // no crates in Zombies
    const c = crates[d.id | 0];
    if (c && !c.open && dist2(p, c) < REACH_CRATE + 0.8 && Math.abs(s.y - c.y) < 3) openCrate(c, p);
  } else if (d.k === 'loot') {
    const l = loot.get(d.id | 0);
    if (!l || dist2(p, l) >= REACH_WEAPON + 1.5 || Math.abs(s.y - l.y) >= 3) return;
    if (l.kind === 'weapon') pickupWeapon(p, l);
    else if (l.kind === 'item' && l.type === 'grenade') pickupGrenade(p, l);
    else if (l.kind === 'item' && l.type !== 'ammo') pickupHeal(p, l);
  }
}

function lootTick(t) {
  for (const c of crates) if (c.open && t >= c.respawnAt) { c.open = false; io.emit('crateState', { id: c.id, open: false }); }
  for (const l of [...loot.values()]) if (t >= l.expires) removeLoot(l);
  if (!isLive() || gg() || zm()) return;                                  // Gun Game / Zombies: no crates / pickups
  for (const p of players.values()) {
    if (p.dead) continue;
    for (const c of crates) if (!c.open && dist2(p, c) < WALK_OPEN && Math.abs(p.state.y - c.y) < 2.2) openCrate(c, p);
    for (const l of [...loot.values()]) {
      if (l.kind === 'item' && l.type === 'ammo' && dist2(p, l) < AUTO_ITEM && Math.abs(p.state.y - l.y) < 2 && tryConsume(p, l.type)) removeLoot(l);
    }
  }
}
// ---------------- round flow (Phase 4) ----------------
function shuffled(a) { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; }

function endRound(reason) {
  if (!isLive()) return;
  // Phase 8: TDM winner = higher team score (reaching the kill limit first means being ahead); equal scores = draw. The podium then lists the
  // WINNING team's top 3 and the champion crown goes to that team's top player. FFA is unchanged.
  const isTdm = tdm(), ts = { ...match.teamScore };
  const winnerTeam = isTdm && ts.red !== ts.blue ? (ts.red > ts.blue ? 'red' : 'blue') : null;
  const isZm = zm();                                                      // Phase 9A: PvE. Nobody "wins"; the podium lists the best 3 by points (no champion, draw = true)
  const rows = isZm ? [...players.values()].sort((a, b) => (b.points | 0) - (a.points | 0)) : isTdm && winnerTeam ? ranked().filter((p) => p.team === winnerTeam) : ranked();
  const podium = rows.slice(0, 3).map((p) => ({ id: p.id, name: p.name, color: p.color, kills: p.kills, deaths: p.deaths, team: p.team, ...(isZm ? { points: p.points | 0 } : {}) }));
  const draw = isZm ? true : isTdm ? !winnerTeam : (!podium.length || podium[0].kills === 0);       // FFA: nobody scored = "no winner"
  match.phase = 'ended';
  match.intermissionEnds = now() + MATCH.intermissionMs;
  match.result = { n: match.n, reason, draw, winnerId: draw || !podium.length ? null : podium[0].id, podium, mode: match.mode, winnerTeam, teamScores: isTdm ? ts : null, ...(isZm ? { wave: match.wave } : {}) };
  currentChampionId = match.result.winnerId;                              // Phase 6: new winner takes the crown; a draw (no winner) clears it
  io.emit('roundEnd', roundInfo());
  io.emit('scores', scoreboard());
  console.log(`# round ${match.n} over (${reason}) ${isZm ? `Zombies wave ${match.wave}` : isTdm ? `TDM red ${ts.red} - ${ts.blue} blue, winner: ${winnerTeam || '-'}` : `winner: ${draw ? '-' : podium[0].name}`}`);
}

function startRound() {
  const lastMode = match.mode;
  const nextId = nextMapId();                                            // Phase 7: voted map, else rotation
  const switched = nextId !== match.mapId;
  match.mapId = nextId; setActiveMap(nextId);
  match.mode = nextModeId();                                             // Phase 8: voted mode (read BEFORE the votes are cleared below)
  if (switched) crates = makeCrates(nextId);                             // new arena = new crate list (ids/positions differ)
  const modeChanged = match.mode !== lastMode;
  match.teamScore = { red: 0, blue: 0 }; match.wave = 1;
  match.openDoors.clear(); setOpenDoors(match.openDoors);                // Phase 9B: every door relocks
  resetBox();                                                            // Phase 9C: the Mystery Box is back at spot 0, idle
  match.n++; match.phase = 'live'; match.endsAt = now() + MATCH.roundMs; match.intermissionEnds = 0; match.result = null;
  for (const l of [...loot.values()]) removeLoot(l);                     // clear old floor loot (each client gets lootGone)
  projectiles.length = 0;                                                // in-flight grenades / rockets never carry over (clients drop theirs on roundStart)
  for (const c of crates) { if (c.open) io.emit('crateState', { id: c.id, open: false }); c.open = false; c.respawnAt = 0; }   // every crate closed + full again
  setupTeams();                                                          // Phase 8 (needs last round's kills for the snake draft: before the reset below)
  for (const p of players.values()) {
    p.kills = 0; p.ggTier = 0; p.deaths = 0; p.streak = 0; p.multi = 0; p.lastKillAt = 0; p.lastCombat = 0; p.mapVote = null; p.modeVote = null;
    p.points = zm() ? ZOMBIES.startPoints : 0;                           // Phase 9A: everybody starts the round with the same points
    resetLife(p);                                                        // starter loadout, full HP/shield, dead = false
  }
  if (!tdm()) {
    const spawns = shuffled(curMap().spawns); let i = 0;
    for (const p of players.values()) placePlayer(p, spawns[i++ % spawns.length]);   // distinct spawn points, round-robin
  } else {                                                               // TDM: teams alternate; each picks a free spawn farthest from the enemies already placed
    const red = [...players.values()].filter((p) => p.team === 'red'), blue = [...players.values()].filter((p) => p.team === 'blue');
    const order = []; for (let k = 0; k < Math.max(red.length, blue.length); k++) { if (red[k]) order.push(red[k]); if (blue[k]) order.push(blue[k]); }
    const used = new Set(), placed = [];
    for (const p of order) {
      const s = safeSpawn(p, { exclude: used, enemies: placed.filter((q) => q.team !== p.team).map((q) => q.state) });
      used.add(s); placePlayer(p, s); placed.push(p);
    }
  }
  // roundStart (with mapId + the new crate list) goes out BEFORE the per-player respawns, so a client has already switched to the new
  // arena when it is teleported onto the new map's spawn point.
  io.emit('roundStart', { ...roundInfo(), crates: crateList(), openDoors: [...match.openDoors], ...(zm() ? { box: boxInfo() } : {}) });
  for (const p of players.values()) sendRespawn(p);
  if (zm()) for (const p of players.values()) { sendPoints(p); sendPerks(p); }       // resetLife already cleared the perks; tell the clients (HUD badges)
  io.emit('scores', scoreboard());
  io.emit('teamScores', { ...match.teamScore });
  console.log(`# round ${match.n} started on ${match.mapId}${switched ? ' (map changed)' : ''} mode ${match.mode}${modeChanged ? ' (mode changed)' : ''} (${players.size} players)`);
}

// Kill-streak announcer tier for the killer's current state, or null. Streak banners win over multi-kill banners.
function streakTier(k) {
  if (k.streak >= 8 && (k.streak - 8) % 3 === 0) return 'unstoppable';  // 8, 11, 14
  if (k.streak === 5) return 'rampage';
  if (k.multi === 3) return 'triple';
  if (k.multi === 2) return 'double';
  return null;
}

// ---------------- lag compensation ----------------
function posAt(p, t) {
  const h = p.history;
  if (!h.length || t >= h[h.length - 1].t) return { x: p.state.x, y: p.state.y, z: p.state.z, crouch: p.state.crouch };
  if (t <= h[0].t) return h[0];
  for (let i = h.length - 1; i > 0; i--) {
    if (h[i - 1].t <= t) {
      const a = h[i - 1], b = h[i], k = (t - a.t) / Math.max(1, b.t - a.t);
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, crouch: b.crouch };
    }
  }
  return h[0];
}

// ---------------- combat ----------------
function applyDamage(victim, dmg, attacker) {
  const before = victim.hp + victim.shield;
  const s = Math.min(victim.shield, dmg);
  victim.shield -= s;
  victim.hp -= dmg - s;
  const dealt = Math.max(0, before - Math.max(0, victim.hp) - victim.shield);
  if (dmg > 0) victim.lastHurtAt = now();                              // Phase 9A: restarts the passive-regen delay
  if (attacker && attacker !== victim && dealt > 0) {
    victim.dmgLog.push({ id: attacker.id, name: attacker.name, dmg: dealt, t: now() });
  }
}

function eliminate(killer, victim, weaponId, head) {
  const tk = now();
  victim.dead = true;
  victim.deaths++;
  if (zm()) clearPerks(victim);                                          // Phase 9C: perks are lost when you go down

  let assist = null;
  const totals = new Map();
  for (const entry of victim.dmgLog || []) {
    if (tk - entry.t <= 30000 && entry.id !== killer.id) {
      const cur = totals.get(entry.id) || { id: entry.id, name: entry.name, dmg: 0 };
      cur.dmg += entry.dmg;
      totals.set(entry.id, cur);
    }
  }
  for (const a of totals.values()) {
    const share = Math.round((a.dmg / (MAX_HP + MAX_SHIELD)) * 100);
    if (share >= 75 && (!assist || share > assist.share)) {
      assist = { id: a.id, name: a.name, share };
    }
  }
  if (assist) {
    const ap = players.get(assist.id);
    if (ap && !gg()) { ap.kills++; if (tdm() && ap.team && ap.team !== victim.team) match.teamScore[ap.team]++; }
  }
  const assists = [...totals.values()]
    .filter((a) => a.dmg > 0 && !(assist && a.id === assist.id))
    .map((a) => ({ id: a.id, name: a.name, dmg: Math.round(a.dmg) }));

  if (killer !== victim) {
    killer.kills++;
    killer.streak = (killer.streak || 0) + 1;
    killer.multi = tk - (killer.lastKillAt || 0) <= MATCH.multiWindowMs ? (killer.multi || 0) + 1 : 1;
    killer.lastKillAt = tk;
    if (tdm() && killer.team && killer.team !== victim.team) match.teamScore[killer.team]++;     // Phase 8: team score = sum of team kills
    if (gg()) {                                                                                  // Gun Game: one kill = one rung up the ladder
      killer.ggTier = (killer.ggTier || 0) + 1;
      if (killer.ggTier < GUNGAME_LADDER.length && !killer.dead) {
        killer.weapons = [newWeaponInstance(GUNGAME_LADDER[killer.ggTier], 'common'), null, null];
        killer.slot = 0; killer.reloadEnd = 0; killer.burst = 0; cancelBurst(killer);
        sendInventory(killer);
        io.to(killer.id).emit('toast', `Tier ${killer.ggTier + 1}/${GUNGAME_LADDER.length}: ${WEAPONS[GUNGAME_LADDER[killer.ggTier]].name}`);
      }
    }
  } else if (gg()) {                                                                             // suicide / fall: drop a rung (kills mirrors tier so the HUD + ranking stay in sync)
    victim.ggTier = Math.max(0, (victim.ggTier || 0) - 1);
    victim.kills = victim.ggTier;
  }
  victim.streak = 0; victim.multi = 0;
  victim.respawnAt = now() + RESPAWN_MS;
  victim.reloadEnd = 0;
  const st = victim.state;
  st.y = surfaceHeight(st.x, st.z, st.y + 0.5, match.mapId);
  st.vx = st.vy = st.vz = 0;
  if (!gg() && !zm()) victim.weapons.forEach((w) => { if (w && !(w.id === 'pistol' && w.rarity === 'common')) dropAt(victim, w, DROP_TTL_MS); });
  if (victim.heal && !gg() && !zm()) {
    for (let i = 0; i < victim.heal.n; i++) dropItem(victim, { kind: 'item', type: victim.heal.type }, DROP_TTL_MS);
    victim.heal = null;
  }
  if (!gg() && !zm()) for (let i = 0; i < (victim.grenades | 0); i++) dropItem(victim, { kind: 'item', type: 'grenade' }, DROP_TTL_MS);
  victim.grenades = 0; io.to(victim.id).emit('grenades', { n: 0 });
  if (!gg() && !zm() && Math.random() < 0.35) spawnLoot({ kind: 'item', type: Math.random() < 0.5 ? 'shield25' : 'medkit' }, st.x, st.y, st.z, DROP_TTL_MS, null);
  victim.weapons = victim.weapons.map(() => null);
  io.emit('kill', { killer: killer.id, victim: victim.id, kname: killer.name, vname: victim.name, w: weaponId, head, assist, assists, kteam: killer.team, vteam: victim.team });
  io.to(victim.id).emit('died', { by: killer.id, byName: killer.name, w: weaponId, respawnIn: zm() ? 0 : RESPAWN_MS, x: st.x, y: st.y, z: st.z });
  io.emit('scores', scoreboard());
  if (tdm()) io.emit('teamScores', { ...match.teamScore });
  if (killer !== victim) {
    const tier = streakTier(killer);
    if (tier) io.emit('streak', { id: killer.id, name: killer.name, tier, label: STREAK_LABELS[tier], streak: killer.streak, multi: killer.multi });
    if (zm()) return;                                                                            // Zombies: rounds end only when the whole team is down
    if (tdm() ? TEAM_IDS.some((t) => match.teamScore[t] >= MATCH.tdmKillLimit) : gg() ? killer.ggTier >= GUNGAME_LADDER.length : killer.kills >= MATCH.killLimit) endRound('kills');
  }
}


// Greedy chain: from `firstId`, hop to the nearest not-yet-hit target within `radius` m of the CURRENT link (line of sight required) up to `max` times.
// Targets are { id, x, y, z, crouch } (feet position); links are aimed at the body centre. Returns the arc segments [x0,y0,z0,x1,y1,z1] and the extra victims.
function chainArcs(firstId, pool, max, radius) {
  const mid = (q) => [q.x, q.y + (q.crouch ? 0.6 : 0.95), q.z];
  const hit = new Set([firstId]), arcs = [], hits = [];
  let cur = pool.find((q) => q.id === firstId);
  while (cur && hits.length < max) {
    const a = mid(cur); let best = null, bd = Infinity, bb = null;
    for (const q of pool) {
      if (hit.has(q.id)) continue;
      const b = mid(q), dd = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      if (dd > radius || dd >= bd || dd < 1e-3) continue;
      const w = rayWorld(a, [(b[0] - a[0]) / dd, (b[1] - a[1]) / dd, (b[2] - a[2]) / dd], dd, match.mapId);
      if (w && w.t < dd - 0.1) continue;                                  // a wall blocks the arc
      best = q; bd = dd; bb = b;
    }
    if (!best) break;
    hit.add(best.id); arcs.push([...a, ...bb]);
    hits.push({ id: best.id, dir: [(bb[0] - a[0]) / bd, (bb[1] - a[1]) / bd, (bb[2] - a[2]) / bd] });
    cur = best;
  }
  return { arcs, hits };
}

function handleFire(socket, p, d) {
  if (p.dead || !isLive() || !d || !Array.isArray(d.o) || !Array.isArray(d.d)) return;
  const vals = [...d.o, ...d.d, d.seed, d.t];
  if (d.o.length !== 3 || d.d.length !== 3 || !vals.every(Number.isFinite)) return;
  const t = now();
  const W = curW(p);
  if (!W) return;
  const st = getStats(W.id, W.rarity, W.pap === true);

  const sync = () => socket.emit('ammo', { slot: p.slot, mag: W.mag, reserve: W.reserve });
  if (p.reloadEnd) return sync();                        // can't fire mid-reload
  if (W.mag <= 0) return sync();
  if (p.burstLeft > 0 && !(st.burstCount > 1)) p.burstLeft = 0;
  if (p.burstLeft > 0 && t > p.nextFire + 400) { p.burstLeft = 0; p.nextFire = Math.max(p.nextFire, p.volleyEnd || 0); }   // abandoned volley: fresh trigger pull, full cooldown
  if (t + FIRE_SLACK_MS < p.nextFire) return;            // fire-rate cap (semi/auto/pump cooldown; mid-volley = burstDelay)
  if (st.revUp && t - p.lastShot > REV_GAP_MS) {         // fresh trigger pull: barrels must have spun up (client reports how long it held the trigger)
    const since = t - Math.max(p.lastShot, p.revFrom || 0);   // the pull cannot have started before the last shot / switch / reload end
    const held = Math.min(Number.isFinite(d.rv) ? d.rv : 0, since + FIRE_SLACK_MS);
    if (held + FIRE_SLACK_MS < st.revUp * 1000) return;
  }
  const base = Math.max(p.nextFire, t - FIRE_SLACK_MS);
  if (st.burstCount > 1) {
    const bd = st.burstDelay * 1000;
    if (p.burstLeft > 0) {                               // follow-up shot of a volley
      p.burstLeft--;
      if (W.mag <= 1) p.burstLeft = 0;                   // this shot empties the mag: volley ends
      p.nextFire = p.burstLeft > 0 ? base + bd : Math.max(base, p.volleyEnd || 0);
    } else {                                             // shot 1: the full volley cooldown was enforced above (nextFire = volleyEnd)
      p.volleyEnd = base + st.cooldown * 1000;           // next volley may start this long after the START of this one
      p.burstLeft = W.mag > 1 ? st.burstCount - 1 : 0;
      p.nextFire = p.burstLeft > 0 ? base + bd : p.volleyEnd;
    }
  } else p.nextFire = base + st.cooldown * 1000;
  W.mag--;

  if (t - p.lastShot > st.burstReset * 1000) p.burst = 0;
  const burstIdx = p.burst++;
  p.lastShot = t;
  p.lastCombat = t;

  const s = p.state;
  const speed = Math.hypot(s.vx, s.vz);
  const spread = spreadDeg(st, { speed, grounded: s.grounded, crouch: s.crouch, burst: burstIdx, ads: d.ads === true });

  // Normalise aim and validate the origin (camera ray projected to the player's depth) against the player's real eye.
  const l = Math.hypot(...d.d); if (l < 0.5) return;
  const aim = d.d.map((v) => v / l);
  const eye = [s.x, s.y + eyeHeight(s.crouch), s.z];
  const o = resolveOrigin(d.o, eye, match.mapId);                     // same function the client uses (shared/combat.js)

  // RPG: no hitscan. A physical rocket leaves the muzzle along the (spread-perturbed) aim and is simulated in the tick loop.
  if (st.projectile === 'rocket') {
    const dir = spreadDir(aim, spread, d.seed, 0), rs = st.projSpeed || ROCKET_SPEED;     // Ray Gun: faster plasma bolt
    const pr = { id: projSeq++, kind: 'rocket', ownerId: p.id, team: p.team, w: W.id, x: o[0], y: o[1], z: o[2],
      vx: dir[0] * rs, vy: dir[1] * rs, vz: dir[2] * rs, speed: rs, g: 0,
      dmg: st.damage, radius: st.splashRadius, kb: st.knockback, selfMul: st.selfDamageMul || 1, traveled: 0, maxDist: st.range };
    projectiles.push(pr);
    socket.broadcast.emit('shot', { id: p.id, w: W.id, r: W.rarity, ...(W.pap ? { pap: true } : {}), o: o.map(round), ends: [] });
    emitProjSpawn(pr);
    return;
  }

  // Rewind enemies to what the shooter was looking at.
  const rewindT = Math.min(t, Math.max(t - MAX_REWIND_MS, d.t));
  const targets = [];
  for (const q of players.values()) {
    if (q === p || q.dead || sameTeam(p, q)) continue;                // Phase 8: teammates are not targets (shots pass through them)
    const pos = posAt(q, rewindT);
    targets.push({ id: q.id, x: pos.x, y: pos.y, z: pos.z, crouch: pos.crouch });
  }

  const ends = [];
  const perVictim = new Map();                           // id -> { dmg, head, dir }
  for (let i = 0; i < st.pellets; i++) {
    const dir = spreadDir(aim, spread, d.seed, i);
    const hit = traceShot(o, dir, st.range, targets, match.mapId);
    const e = [round(o[0] + dir[0] * hit.t), round(o[1] + dir[1] * hit.t), round(o[2] + dir[2] * hit.t)];
    if (hit.kind === 'player') {
      let dmg = damageAtRange(st, hit.t);
      if (hit.head) dmg *= st.headMult;
      const a = perVictim.get(hit.id) || { dmg: 0, head: false, dir };
      a.dmg += dmg; a.head = a.head || hit.head;
      perVictim.set(hit.id, a);
      ends.push([...e, 2]);
    } else if (hit.kind === 'world') ends.push([...e, 1, round(hit.n[0]), round(hit.n[1]), round(hit.n[2])]);
    else ends.push([...e, 0]);
  }

  // Phase 9D: chain lightning (Wunderwaffe). Arcs from the first thing hit to up to chainCount - 1 more targets. `targets` is the single list of valid
  // (rewound) enemies, so Zombies targets (Phase 9E) only have to be added there to be chained as well.
  let arcs = [];
  if (st.chainCount > 1 && perVictim.size) {
    const first = perVictim.keys().next().value, ch = chainArcs(first, targets, st.chainCount - 1, st.chainRadius);
    arcs = ch.arcs.map((a) => a.map(round));
    for (const c of ch.hits) perVictim.set(c.id, { dmg: st.damage, head: false, dir: c.dir });
  }
  socket.broadcast.emit('shot', { id: p.id, w: W.id, r: W.rarity, ...(W.pap ? { pap: true } : {}), o: o.map(round), ends, ...(arcs.length ? { chain: arcs } : {}) });
  if (arcs.length) socket.emit('chain', { id: p.id, w: W.id, segs: arcs });        // the shooter predicted the bolt, but only the server knows the arcs

  for (const [vid, a] of perVictim) {
    const v = players.get(vid);
    if (!v || v.dead || sameTeam(p, v)) continue;                      // Phase 8: defence in depth, no friendly damage / hit marker / knockback
    const dmg = Math.max(1, Math.round(a.dmg));
    applyDamage(v, dmg, p);
    v.lastCombat = t;
    const killed = v.hp <= 0;
    socket.emit('hit', { id: vid, dmg, head: a.head, kill: killed });
    io.to(vid).emit('hurt', { dmg, hp: Math.max(0, v.hp), shield: v.shield, from: [round(s.x), round(s.z)] });
    if (killed) eliminate(p, v, W.id, a.head);
    else if (st.targetKnockback) {                       // Impulse Railgun: shove the survivor along the shot direction + lift
      const kb = st.targetKnockback, dh = Math.hypot(a.dir[0], a.dir[2]) || 1;
      io.to(vid).emit('knockback', { vx: round(a.dir[0] / dh * kb), vy: 7, vz: round(a.dir[2] / dh * kb) });
    }
  }
}

// ---------------- projectiles: grenades + rockets ----------------
function emitProjSpawn(pr) {
  io.emit('projSpawn', {
    id: pr.id, kind: pr.kind, owner: pr.ownerId, w: pr.w, x: round(pr.x), y: round(pr.y), z: round(pr.z),
    vx: round(pr.vx), vy: round(pr.vy), vz: round(pr.vz), g: pr.g, radius: pr.radius,
    fuse: pr.kind === 'grenade' ? Math.max(0, pr.fuseAt - now()) : 0,
  });
}

function throwGrenade(p, d) {
  if (gg() || p.dead || !isLive() || !d || !Array.isArray(d.d) || d.d.length !== 3 || !d.d.every(Number.isFinite)) return;
  const t = now();
  if ((p.grenades | 0) <= 0 || t < (p.nextThrow || 0)) return;
  const l = Math.hypot(...d.d); if (l < 0.5) return;
  const aim = d.d.map((v) => v / l);
  const s = p.state, eye = [s.x, s.y + eyeHeight(s.crouch), s.z];
  let reach = 0.6;                                                    // spawn just in front of the eye, but never inside a wall
  const h = traceShot(eye, aim, reach, [], match.mapId);
  if (h.kind === 'world' && h.t < reach) reach = Math.max(0, h.t - 0.15);
  p.grenades--; p.nextThrow = t + GRENADE.cooldownMs; p.lastCombat = t;
  const pr = { id: projSeq++, kind: 'grenade', ownerId: p.id, team: p.team, w: 'grenade',
    x: eye[0] + aim[0] * reach, y: eye[1] + aim[1] * reach, z: eye[2] + aim[2] * reach,
    vx: aim[0] * GRENADE.speed, vy: aim[1] * GRENADE.speed + GRENADE.lift, vz: aim[2] * GRENADE.speed, g: GRENADE.gravity,
    fuseAt: t + GRENADE.fuseMs, dmg: GRENADE.dmg, radius: GRENADE.radius, kb: GRENADE.kb, ground: false };
  projectiles.push(pr);
  emitProjSpawn(pr);
  io.to(p.id).emit('grenades', { n: p.grenades });
}

// Splash damage: linear falloff to the radius, teammates (TDM) are spared, the thrower is NOT (rocket-jumping / grenade-jumping hurts).
function explodeProj(pr) {
  const i = projectiles.indexOf(pr);
  if (i < 0) return;
  projectiles.splice(i, 1);
  const { x, y, z } = pr;
  io.emit('projExplode', { id: pr.id, kind: pr.kind, x: round(x), y: round(y), z: round(z), radius: pr.radius });
  const owner = players.get(pr.ownerId);
  if (!owner) return;
  const t = now();
  for (const q of [...players.values()]) {
    if (q.dead) continue;
    if (q.id !== pr.ownerId && (zm() || (tdm() && pr.team && q.team === pr.team))) continue;       // Zombies: no player-vs-player splash either
    const s = q.state, cy = s.y + (s.crouch ? 0.6 : 0.95);
    const dx = s.x - x, dy = cy - y, dz = s.z - z, dist = Math.hypot(dx, dy, dz);
    if (dist >= pr.radius) continue;
    const dmg = Math.round(pr.dmg * (1 - dist / pr.radius) * (q.id === pr.ownerId ? (pr.selfMul || 1) : 1));   // Ray Gun: reduced self splash
    let killed = false;
    if (dmg >= 1) {
      applyDamage(q, dmg, owner);
      q.lastCombat = t; owner.lastCombat = t;
      killed = q.hp <= 0;
      if (q !== owner) io.to(owner.id).emit('hit', { id: q.id, dmg, head: false, kill: killed });
      io.to(q.id).emit('hurt', { dmg, hp: Math.max(0, q.hp), shield: q.shield, from: [round(x), round(z)] });
      if (killed) { eliminate(owner, q, pr.w, false); continue; }
    }
    const f = Math.max(0.35, 1 - dist / pr.radius) * pr.kb, L = dist || 1;       // shove away from the blast centre + a little lift
    io.to(q.id).emit('knockback', { vx: round(dx / L * f), vy: round(Math.max(0, dy / L * f) + 5), vz: round(dz / L * f) });
  }
}

function stepRocket(pr, dt) {
  const len = pr.speed * dt, dir = [pr.vx / pr.speed, pr.vy / pr.speed, pr.vz / pr.speed];
  const targets = [];
  for (const q of players.values()) {
    if (q.dead || q.id === pr.ownerId || zm() || (tdm() && pr.team && q.team === pr.team)) continue;
    targets.push({ id: q.id, x: q.state.x, y: q.state.y, z: q.state.z, crouch: q.state.crouch });
  }
  const hit = traceShot([pr.x, pr.y, pr.z], dir, len, targets, match.mapId);
  if (hit.kind === 'player' || hit.kind === 'world') {
    const k = Math.max(0, hit.t - 0.05);                              // stop just short of the surface so the blast centre is not inside it
    pr.x += dir[0] * k; pr.y += dir[1] * k; pr.z += dir[2] * k;
    if (hit.kind === 'world' && hit.n) { pr.x += hit.n[0] * 0.2; pr.y += hit.n[1] * 0.2; pr.z += hit.n[2] * 0.2; }
    return explodeProj(pr);
  }
  pr.x += dir[0] * len; pr.y += dir[1] * len; pr.z += dir[2] * len; pr.traveled += len;
  if (pr.traveled >= pr.maxDist || pr.y < -50 || Math.abs(pr.x) > curMap().BOUNDS + 40 || Math.abs(pr.z) > curMap().BOUNDS + 40) explodeProj(pr);
}

function stepGrenade(pr, dt, t) {
  pr.vy -= pr.g * dt;
  const sp = Math.hypot(pr.vx, pr.vy, pr.vz), len = sp * dt;
  if (len > 1e-4) {
    const dir = [pr.vx / sp, pr.vy / sp, pr.vz / sp];
    const hit = traceShot([pr.x, pr.y, pr.z], dir, len + GRENADE.r, [], match.mapId);
    if (hit.kind === 'world' && hit.n) {                              // wall / ceiling / ramp: reflect with restitution, bleed off tangential speed
      const k = Math.max(0, hit.t - GRENADE.r);
      pr.x += dir[0] * k; pr.y += dir[1] * k; pr.z += dir[2] * k;
      const n = hit.n, vn = pr.vx * n[0] + pr.vy * n[1] + pr.vz * n[2];
      if (vn < 0) {
        const tx = pr.vx - vn * n[0], ty = pr.vy - vn * n[1], tz = pr.vz - vn * n[2];
        pr.vx = tx * GRENADE.friction - vn * n[0] * GRENADE.bounce;
        pr.vy = ty * GRENADE.friction - vn * n[1] * GRENADE.bounce;
        pr.vz = tz * GRENADE.friction - vn * n[2] * GRENADE.bounce;
      }
    } else { pr.x += pr.vx * dt; pr.y += pr.vy * dt; pr.z += pr.vz * dt; }
  }
  const gy = surfaceHeight(pr.x, pr.z, pr.y + 0.5, match.mapId) + GRENADE.r;   // floor safety net (and the roll / settle behaviour)
  if (pr.y < gy) {
    pr.y = gy;
    if (pr.vy < 0) pr.vy = -pr.vy * GRENADE.bounce;
    pr.vx *= GRENADE.friction; pr.vz *= GRENADE.friction;
    if (Math.abs(pr.vy) < 1.5) { pr.vy = 0; pr.vx *= 0.9; pr.vz *= 0.9; }
  }
  if (t >= pr.fuseAt || pr.y < -50 || Math.abs(pr.x) > curMap().BOUNDS + 40 || Math.abs(pr.z) > curMap().BOUNDS + 40) explodeProj(pr);
}

function stepProjectiles(t) {
  const dt = Math.min(0.1, Math.max(0.001, (t - projLast) / 1000));
  projLast = t;
  if (!projectiles.length || !isLive()) return;                        // podium: everything is frozen until startRound() clears it
  for (const pr of [...projectiles]) {
    if (!projectiles.includes(pr)) continue;                           // already exploded / cleared by a round end this tick
    if (pr.kind === 'rocket') stepRocket(pr, dt); else stepGrenade(pr, dt, t);
  }
  if (projectiles.length) io.volatile.emit('projPos', projectiles.map((pr) => [pr.id, round(pr.x), round(pr.y), round(pr.z)]));
}

// ---------------- sockets ----------------
io.on('connection', (socket) => {
  socket.on('timeSync', (cb) => { if (typeof cb === 'function') cb(now()); });
  socket.on('ping', (ms) => { const p = players.get(socket.id); if (p && Number.isFinite(ms)) p.ping = Math.min(999, Math.max(0, Math.round(ms))); });

  socket.on('join', (data = {}) => {
    if (players.has(socket.id)) return;
    const name = String(data.name ?? '').replace(/[^\w .-]/g, '').slice(0, 16) || `Player${socket.id.slice(0, 3)}`;
    const color = /^#[0-9a-fA-F]{6}$/.test(data.color) ? data.color : '#e4572e';
    const p = {
      id: socket.id, name, color, epoch: 0, lastT: now(), history: [],
      kills: 0, deaths: 0, streak: 0, multi: 0, lastKillAt: 0, ping: 0, lastCombat: 0, respawnAt: 0, mapVote: null, modeVote: null, team: tdm() ? pickTeam() : null,
      points: zm() ? ZOMBIES.startPoints : 0, lastHurtAt: 0, maxHp: MAX_HP, maxSlots: ZOMBIES.baseSlots, perks: new Set(),
      state: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, crouch: false, grounded: true, ads: false },
    };
    resetLife(p);
    const s = safeSpawn(p);
    p.state = { ...p.state, x: s.x, y: s.y, z: s.z };
    players.set(socket.id, p);
    socket.emit('init', {
      id: p.id, spawn: s, players: [...players.values()].map(publicInfo),
      weapons: weaponInfo(p), slot: p.slot, hp: p.hp, shield: p.shield, grenades: p.grenades | 0, serverTime: now(),
      crates: crateList(),
      loot: [...loot.values()].map(lootInfo),
      round: roundInfo(), champion: currentChampionId, mapId: match.mapId, openDoors: [...match.openDoors],
      ...(zm() ? { points: p.points, maxHp: p.maxHp, maxSlots: p.maxSlots, perks: [...p.perks], box: boxInfo() } : {}),
    });
    socket.broadcast.emit('playerJoined', publicInfo(p));
    if (zm()) sendPoints(p);                                              // Phase 9A: everybody (incl. the joiner, after init) learns the new player's points
    io.emit('scores', scoreboard());
    if (tdm()) io.emit('teamScores', { ...match.teamScore });
    console.log(`+ ${name} joined (${players.size} online)`);
  });

  // Movement is client-predicted; the server sanity-checks it and records history for lag compensation.
  socket.on('state', (d) => {
    const p = players.get(socket.id);
    if (!p || p.dead || !d || d.e !== p.epoch) return;
    const keys = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'pitch'];
    if (!keys.every((k) => Number.isFinite(d[k]))) return;

    const t = now();
    const dt = Math.max(0.016, (t - p.lastT) / 1000);
    const dh = Math.hypot(d.x - p.state.x, d.z - p.state.z);
    const dy = d.y - p.state.y;
    const oob = Math.abs(d.x) > curMap().BOUNDS || Math.abs(d.z) > curMap().BOUNDS || d.y < -50 || d.y > 40;
    if (dh > MAX_H_SPEED * dt + 1.5 || dy > MAX_UP_SPEED * dt + 1.5 || oob) {
      p.epoch++; p.lastT = t;
      socket.emit('correct', { x: p.state.x, y: p.state.y, z: p.state.z, epoch: p.epoch });
      return;
    }
    p.lastT = t;
    p.state = { x: d.x, y: d.y, z: d.z, vx: d.vx, vy: d.vy, vz: d.vz, yaw: d.yaw, pitch: d.pitch, crouch: !!d.crouch, grounded: !!d.grounded, ads: !!d.ads };
    p.history.push({ t, x: d.x, y: d.y, z: d.z, crouch: !!d.crouch });
    while (p.history.length && p.history[0].t < t - HISTORY_MS) p.history.shift();
  });

  socket.on('interact', (d) => { const p = players.get(socket.id); if (p) interact(p, d); });
  socket.on('buyDoor', (d) => { const p = players.get(socket.id); if (p) buyDoor(p, d); });
  socket.on('buyWall', (d) => { const p = players.get(socket.id); if (p) buyWall(p, d); });      // Phase 9C
  socket.on('buyPerk', (d) => { const p = players.get(socket.id); if (p) buyPerk(p, d); });
  socket.on('buyPap', () => { const p = players.get(socket.id); if (p) buyPap(p); });                  // Phase 9D
  socket.on('useBox', () => { const p = players.get(socket.id); if (p) useBox(p); });
  socket.on('claimBox', () => { const p = players.get(socket.id); if (p) claimBox(p); });
  socket.on('useHeal', () => { const p = players.get(socket.id); if (p) useHeal(p); });
  socket.on('dropWeapon', () => { const p = players.get(socket.id); if (p) dropCurrent(p); });
  socket.on('throwGrenade', (d) => { const p = players.get(socket.id); if (p) throwGrenade(p, d); });
  socket.on('adminCmd', (d) => {
    const p = players.get(socket.id);
    if (!p || !d || typeof d.cmd !== 'string') return;
    const raw = d.cmd.trim();
    const lower = raw.toLowerCase();
    console.log(`[ADMIN] ${p.name}: ${raw}`);

    if (lower === 'limpan' && isLive()) {
      endRound('admin');
      return;
    }

    if (lower.startsWith('kick ')) {
      const targetName = raw.slice(5).replace(/\s+/g, ' ').trim().toLowerCase();
      if (!targetName) return;

      for (const [id, target] of players.entries()) {
        if (id === socket.id) continue;
        const pName = target.name.replace(/\s+/g, ' ').trim().toLowerCase();
        if (pName === targetName || pName.startsWith(targetName) || pName.includes(targetName)) {
          console.log(`[ADMIN] Kicking "${target.name}" (${id})`);
          const targetSocket = io.sockets.sockets.get(id);
          if (targetSocket) {
            targetSocket.disconnect(true);
          } else {
            players.delete(id);
            io.emit('playerLeft', id);
            io.emit('scores', scoreboard());
          }
          socket.emit('toast', `Kicked ${target.name}`);
          return;
        }
      }
      socket.emit('toast', `Player "${raw.slice(5).trim()}" not found`);
      return;
    }

    if (lower === 'pap') {
      const W = curW(p);
      if (!W) { socket.emit('toast', 'No weapon in hand'); return; }
      const st = getStats(W.id, W.rarity, true);
      W.pap = true; W.mag = st.mag; W.reserve = st.reserve;
      p.reloadEnd = 0; p.burst = 0; cancelBurst(p);
      sendInventory(p);
      socket.emit('toast', `Pack-a-Punched: ${st.name}`);
      return;
    }

    if (lower.startsWith('points ')) {
      const amt = parseInt(raw.slice(7).trim(), 10);
      if (!Number.isFinite(amt)) { socket.emit('toast', 'Usage: points <amount>'); return; }
      if (!zm()) { socket.emit('toast', 'Points only exist in Zombies'); return; }
      addPoints(p, amt);
      io.emit('scores', scoreboard());
      socket.emit('toast', `${amt >= 0 ? '+' : ''}${amt} points ($${p.points})`);
      return;
    }

    if (lower.startsWith('give ')) {
      const parts = raw.split(/\s+/).slice(1);
      const weaponId = parts[0];
      if (!weaponId || !Object.prototype.hasOwnProperty.call(WEAPONS, weaponId.toLowerCase())) {
        socket.emit('toast', `Unknown weapon "${weaponId || ''}"`);
        return;
      }
      const pap = parts.some((a) => a.toLowerCase() === 'pap');
      const rarityArg = parts.slice(1).find((a) => a.toLowerCase() !== 'pap');
      const rarity = (rarityArg || 'common').toLowerCase();
      if (!RARITY_ORDER.includes(rarity)) {
        socket.emit('toast', `Unknown rarity "${rarity}" (${RARITY_ORDER.join('/')})`);
        return;
      }
      const id = weaponId.toLowerCase();
      const inst = newWeaponInstance(id, rarity, pap);
      const label = getStats(id, rarity, pap).name;
      if (zm() || gg()) {
        p.weapons[p.slot] = inst;
        p.reloadEnd = 0; p.burst = 0; cancelBurst(p);
        sendInventory(p);
      } else {
        spawnLoot({ kind: 'weapon', w: inst }, p.state.x, p.state.y, p.state.z, DROP_TTL_MS, null);
      }
      socket.emit('toast', `Spawned ${label} (${rarity}${pap ? ', PaP' : ''})`);
    }
  });


  socket.on('fire', (d) => { const p = players.get(socket.id); if (p) handleFire(socket, p, d); });

  // Phase 7: map vote, only while the podium is up. One vote per player (re-voting changes it); counted in startRound().
  socket.on('voteMap', (d) => {
    const p = players.get(socket.id);
    if (!p || match.phase !== 'ended' || !d || !isMapId(d.id) || !MAP_ORDER.includes(d.id)) return;   // zombies-only maps cannot be voted
    p.mapVote = d.id;
    socket.emit('myMapVote', d.id);
    io.emit('mapVotes', voteInfo());
  });

  // Phase 8: mode vote, same rules as voteMap. The broadcast `mapVotes` payload carries the mode counts too.
  socket.on('voteMode', (d) => {
    const p = players.get(socket.id);
    if (!p || match.phase !== 'ended' || !d || !isModeId(d.id)) return;
    p.modeVote = d.id;
    socket.emit('myModeVote', d.id);
    io.emit('mapVotes', voteInfo());
  });

  socket.on('reload', () => {
    const p = players.get(socket.id);
    if (!p || p.dead || p.reloadEnd) return;
    const W = curW(p);
    if (!W) return;
    const st = getStats(W.id, W.rarity, W.pap === true);
    if (W.mag >= st.mag || W.reserve <= 0) return;
    cancelBurst(p);
    p.reloadEnd = now() + reloadTime(st, W.mag) * 1000 * (p.perks.has('speed') ? PERKS.speed.reloadMul : 1);    // Speed Cola
    p.reloadSlot = p.slot;
    socket.broadcast.emit('reloadStart', { id: p.id });
  });

  socket.on('switch', (d) => {
    const p = players.get(socket.id);
    const slot = d && d.slot | 0;
    if (!p || p.dead || slot < 0 || slot >= p.weapons.length || slot === p.slot || !p.weapons[slot]) return;     // Phase 9A: 2 slots in Zombies
    cancelBurst(p);
    p.slot = slot; p.reloadEnd = 0; p.burst = 0; p.revFrom = now();
    const st = getStats(p.weapons[slot].id, p.weapons[slot].rarity, p.weapons[slot].pap === true);
    p.nextFire = Math.max(p.nextFire, now() + st.draw * 1000);
    socket.broadcast.emit('weapon', { id: p.id, w: p.weapons[slot].id, r: p.weapons[slot].rarity, pap: p.weapons[slot].pap === true });
  });

  // K / Backspace: "I'm stuck" teleport to a safe spawn. Not allowed right after combat, so it can't be used to escape a fight.
  socket.on('unstuck', () => {
    const p = players.get(socket.id);
    if (!p || p.dead) return;
    if (p.state.y > -20 && now() - p.lastCombat < COMBAT_LOCK_MS) { socket.emit('toast', 'Can\u2019t unstuck right after combat'); return; }
    teleport(p, safeSpawn(p), socket);
  });

  socket.on('disconnect', () => {
    const p = players.get(socket.id);
    if (!p) return;
    players.delete(socket.id);
    for (let i = projectiles.length - 1; i >= 0; i--) {                   // the leaver's grenades / rockets vanish with them (nobody to credit)
      const pr = projectiles[i];
      if (pr.ownerId === socket.id) { projectiles.splice(i, 1); io.emit('projExplode', { id: pr.id, kind: pr.kind, x: round(pr.x), y: round(pr.y), z: round(pr.z), radius: 0 }); }
    }
    if ((p.mapVote || p.modeVote) && match.phase === 'ended') io.emit('mapVotes', voteInfo());     // a leaving voter takes their votes with them
    if (tdm()) rebalanceTeams();                                          // Phase 8: keep the teams within one player of each other
    if (currentChampionId === socket.id) currentChampionId = null;        // Phase 6: the crown does not outlive its owner
    io.emit('playerLeft', socket.id);
    io.emit('scores', scoreboard());
    console.log(`- ${p.name} left (${players.size} online)`);
  });
});

// ---------------- main loop ----------------
let scoreAcc = 0;
setInterval(() => {
  const t = now();
  for (const p of players.values()) {
    if (p.dead && !zm() && t >= p.respawnAt) {                            // Zombies: no respawns, a downed player waits for the next round
      resetLife(p);
      respawnPlayer(p, safeSpawn(p));
    }
    // Phase 9A: passive healing. After regenDelayMs without damage HP climbs regenRate per second (20 Hz steps); `vitals` goes out whenever the integer HP changes.
    if (zm() && !p.dead && p.hp < p.maxHp && t - p.lastHurtAt >= ZOMBIES.regenDelayMs) {
      const before = Math.floor(p.hp);
      p.hp = Math.min(p.maxHp, p.hp + ZOMBIES.regenRate / TICK_RATE);
      if (Math.floor(p.hp) !== before) io.to(p.id).emit('vitals', { hp: Math.floor(p.hp), shield: p.shield });
    }
    if (p.reloadEnd && t >= p.reloadEnd) {
      const W = p.weapons[p.reloadSlot];
      if (!W) { p.reloadEnd = 0; continue; }
      const st = getStats(W.id, W.rarity, W.pap === true);
      const take = Math.min(st.mag - W.mag, W.reserve);
      W.mag += take; W.reserve -= take;
      p.reloadEnd = 0; p.revFrom = t;
      io.to(p.id).emit('ammo', { slot: p.reloadSlot, mag: W.mag, reserve: W.reserve, reloaded: true });
    }
  }
  // Round clock. An empty server holds the clock so the first player to join always gets a full round.
  if (isLive()) {
    if (!players.size) match.endsAt = t + MATCH.roundMs;                  // empty server: the clock (and a Zombies round) is paused
    else if (zm()) { if ([...players.values()].every((p) => p.dead)) endRound('wiped'); }     // Zombies: no clock, no kill limit; the round ends when the whole team is down
    else if (t >= match.endsAt) endRound('time');
  } else if (t >= match.intermissionEnds) startRound();
  lootTick(t);
  boxTick(t);                                                            // Phase 9C: Mystery Box roll / claim window
  stepProjectiles(t);
  if ((scoreAcc += 1000 / TICK_RATE) >= 1000) { scoreAcc = 0; io.emit('scores', scoreboard()); }

  if (players.size < 2) return;
  const list = [...players.values()].map((p) => {
    const s = p.state;
    return {
      id: p.id, x: round(s.x), y: round(s.y), z: round(s.z), vx: round(s.vx), vy: round(s.vy), vz: round(s.vz),
      yaw: round(s.yaw), pitch: round(s.pitch), crouch: s.crouch, grounded: s.grounded, ads: !!s.ads, w: curW(p)?.id ?? null, r: curW(p)?.rarity ?? 'common', ...(curW(p)?.pap ? { pap: true } : {}), dead: p.dead,
    };
  });
  io.volatile.emit('snapshot', { players: list, champion: currentChampionId });
}, 1000 / TICK_RATE);

// Test hook (tests/zombies-core.test.mjs): Phase 9A has no zombies yet, so nothing in the game can hurt / down a player or award points. With BF_TEST=1 the
// suite reaches the real server state + functions through this handle (never set in production; no network surface).
if (process.env.BF_TEST === '1') globalThis.__bfTest = { players, match, applyDamage, eliminate, addPoints, sendPoints, applyPerks, resetLife, box };

server.listen(PORT, () => console.log(`Blockfire running → http://localhost:${PORT}`));
