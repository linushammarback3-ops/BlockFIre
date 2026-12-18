import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import path from 'path';
import { fileURLToPath } from 'url';
import { MAP_ORDER, MAP_LIST, DEFAULT_MAP_ID, getMap, setActiveMap, isMapId } from '../shared/map.js';
import { surfaceHeight } from '../shared/movement.js';
import { traceShot, resolveOrigin } from '../shared/combat.js';
import {
  getStats, reloadTime, spreadDeg, spreadDir, damageAtRange, startingLoadout, newWeaponInstance, WEAPONS,
  LOOT, CONSUMABLES, rollRarity, rollWeaponId, rollConsumable, MATCH, STREAK_LABELS,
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
const MAX_UP_SPEED = 30;
const MAX_HP = 100, MAX_SHIELD = 50;
const RESPAWN_MS = 3000;
const HISTORY_MS = 1000;          // position history kept for lag compensation
const MAX_REWIND_MS = 400;
const FIRE_SLACK_MS = 50;         // tolerance for network jitter on fire-rate checks
const COMBAT_LOCK_MS = 5000;      // 'unstuck' (K) is refused this long after taking/dealing damage

const players = new Map();
const round = (n) => Math.round(n * 100) / 100;      // (number rounding helper; the match round state lives in `match` below)
const now = () => Date.now();
const eyeHeight = (c) => (c ? 1.05 : 1.55);

function safeSpawn(self) {
  // Pick the spawn point whose nearest living enemy is farthest away (random among the best 3).
  const enemies = [...players.values()].filter((p) => p !== self && !p.dead);
  const scored = curMap().spawns.map((s) => ({
    s, d: enemies.length ? Math.min(...enemies.map((e) => Math.hypot(e.state.x - s.x, e.state.z - s.z))) : Math.random() * 100,
  })).sort((a, b) => b.d - a.d);
  return scored[Math.floor(Math.random() * Math.min(3, scored.length))].s;
}

// ---------------- match rounds (Phase 4) ----------------
// phase 'live'  : normal play until `endsAt` (5 min) or until someone reaches MATCH.killLimit kills.
// phase 'ended' : podium overlay for MATCH.intermissionMs; combat + looting are frozen, then startRound() resets everything.
const match = { n: 1, phase: 'live', endsAt: now() + MATCH.roundMs, intermissionEnds: 0, result: null, mapId: DEFAULT_MAP_ID };
const isLive = () => match.phase === 'live';
// Phase 7: multi-map. `match.mapId` is the arena of the CURRENT round. startRound() switches to the next map: the one most voted for
// during the intermission (voteMap), otherwise simple rotation through MAP_ORDER. The server always passes the id explicitly to the
// shared physics functions; setActiveMap() only keeps shared defaults (and tests) in sync.
setActiveMap(match.mapId);
const curMap = () => getMap(match.mapId);
const mapName = (id) => getMap(id).name;
const mapVotes = () => { const t = Object.fromEntries(MAP_ORDER.map((id) => [id, 0])); for (const p of players.values()) if (p.mapVote && p.mapVote in t) t[p.mapVote]++; return t; };
function nextMapId() {
  const t = mapVotes(), max = Math.max(...Object.values(t));
  const cur = MAP_ORDER.indexOf(match.mapId);
  const order = MAP_ORDER.map((_, i) => MAP_ORDER[(cur + 1 + i) % MAP_ORDER.length]);      // rotation order starting after the current map
  return (max > 0 ? order.find((id) => t[id] === max) : order[0]);                          // most votes; ties + no votes -> rotation order
}
const voteInfo = () => { const next = nextMapId(); return { votes: mapVotes(), next, nextName: mapName(next) }; };
// Phase 6: round-winner cosmetics. The previous round's winner (socket id) wears the champion crown until another player wins a
// round, a round ends in a draw, or the champion leaves. Purely cosmetic: it never touches combat, loot or movement.
let currentChampionId = null;
const roundInfo = () => ({
  n: match.n, phase: match.phase, endsAt: match.endsAt, intermissionEnds: match.intermissionEnds,
  timeLimit: MATCH.roundMs, killLimit: MATCH.killLimit, result: match.phase === 'ended' ? match.result : null,
  champion: currentChampionId,
  mapId: match.mapId, mapName: mapName(match.mapId), maps: MAP_LIST,
  ...(match.phase === 'ended' ? { mapVotes: mapVotes(), nextMapId: nextMapId(), nextMapName: mapName(nextMapId()) } : {}),
});
const ranked = () => [...players.values()].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);

const weaponInfo = (p) => p.weapons.map((w) => (w ? { ...w } : null));
const curW = (p) => p.weapons[p.slot] || null;
const publicInfo = (p) => ({ id: p.id, name: p.name, color: p.color, w: curW(p)?.id ?? null, r: curW(p)?.rarity ?? 'common', dead: p.dead, champ: p.id === currentChampionId, ...p.state });

function scoreboard() {
  return [...players.values()].map((p) => ({ id: p.id, name: p.name, kills: p.kills, deaths: p.deaths, ping: p.ping, champ: p.id === currentChampionId }));
}

function resetLife(p) {
  p.hp = MAX_HP; p.shield = MAX_SHIELD; p.dead = false;
  p.weapons = startingLoadout(); p.slot = 0; p.heal = null; p.dmgLog = [];
  p.reloadEnd = 0; p.nextFire = 0; p.burst = 0; p.lastShot = 0; p.nextHeal = 0;
}

function placePlayer(p, s) {
  p.epoch++; p.lastT = now(); p.history.length = 0;
  p.state = { ...p.state, x: s.x, y: s.y, z: s.z, vx: 0, vy: 0, vz: 0 };
}
function sendRespawn(p) {
  io.to(p.id).emit('respawn', { x: p.state.x, y: p.state.y, z: p.state.z, epoch: p.epoch, hp: p.hp, shield: p.shield, weapons: weaponInfo(p), slot: p.slot, heal: p.heal });
}
function respawnPlayer(p, s) { placePlayer(p, s); sendRespawn(p); }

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
const crateList = () => crates.map((c) => ({ id: c.id, x: c.x, y: c.y, z: c.z, tier: c.tier, open: c.open }));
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
  items.push({ kind: 'weapon', w: newWeaponInstance(rollWeaponId(), rollRarity(c.tier)) });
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
  io.emit('weapon', { id: p.id, w: curW(p)?.id ?? null, r: curW(p)?.rarity ?? 'common' });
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
      const base = WEAPONS[w.id].reserve, cap = base * 2;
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
  if (p.dead || !loot.has(l.id) || l.kind !== 'item' || l.type === 'ammo') return;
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

function useHeal(p) {
  if (p.dead || !p.heal || !isLive()) return;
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
  p.slot = slot; p.reloadEnd = 0; p.burst = 0;
  const st = getStats(l.w.id, l.w.rarity);
  p.nextFire = Math.max(p.nextFire, now() + st.draw * 1000);
  sendInventory(p);
  io.to(p.id).emit('toast', `Picked up ${st.name}`);
}

function dropCurrent(p) {
  const w = curW(p);
  if (p.dead || !w || !isLive()) return;
  p.weapons[p.slot] = null; p.reloadEnd = 0; p.burst = 0;
  const next = p.weapons.findIndex((x) => x);
  if (next >= 0) p.slot = next;
  dropAt(p, w, DROP_TTL_MS);
  sendInventory(p);
}

function interact(p, d) {
  if (p.dead || !d || !isLive()) return;
  const s = p.state;
  if (d.k === 'crate') {
    const c = crates[d.id | 0];
    if (c && !c.open && dist2(p, c) < REACH_CRATE + 0.8 && Math.abs(s.y - c.y) < 3) openCrate(c, p);
  } else if (d.k === 'loot') {
    const l = loot.get(d.id | 0);
    if (!l || dist2(p, l) >= REACH_WEAPON + 1.5 || Math.abs(s.y - l.y) >= 3) return;
    if (l.kind === 'weapon') pickupWeapon(p, l);
    else if (l.kind === 'item' && l.type !== 'ammo') pickupHeal(p, l);
  }
}

function lootTick(t) {
  for (const c of crates) if (c.open && t >= c.respawnAt) { c.open = false; io.emit('crateState', { id: c.id, open: false }); }
  for (const l of [...loot.values()]) if (t >= l.expires) removeLoot(l);
  if (!isLive()) return;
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
  const podium = ranked().slice(0, 3).map((p) => ({ id: p.id, name: p.name, color: p.color, kills: p.kills, deaths: p.deaths }));
  const draw = !podium.length || podium[0].kills === 0;                 // nobody scored: "no winner"
  match.phase = 'ended';
  match.intermissionEnds = now() + MATCH.intermissionMs;
  match.result = { n: match.n, reason, draw, winnerId: draw ? null : podium[0].id, podium };
  currentChampionId = match.result.winnerId;                              // Phase 6: new winner takes the crown; a draw (no winner) clears it
  io.emit('roundEnd', roundInfo());
  io.emit('scores', scoreboard());
  console.log(`# round ${match.n} over (${reason}) winner: ${draw ? '-' : podium[0].name}`);
}

function startRound() {
  const nextId = nextMapId();                                            // Phase 7: voted map, else rotation
  const switched = nextId !== match.mapId;
  match.mapId = nextId; setActiveMap(nextId);
  if (switched) crates = makeCrates(nextId);                             // new arena = new crate list (ids/positions differ)
  match.n++; match.phase = 'live'; match.endsAt = now() + MATCH.roundMs; match.intermissionEnds = 0; match.result = null;
  for (const l of [...loot.values()]) removeLoot(l);                     // clear old floor loot (each client gets lootGone)
  for (const c of crates) { if (c.open) io.emit('crateState', { id: c.id, open: false }); c.open = false; c.respawnAt = 0; }   // every crate closed + full again
  const spawns = shuffled(curMap().spawns); let i = 0;
  for (const p of players.values()) {
    p.kills = 0; p.deaths = 0; p.streak = 0; p.multi = 0; p.lastKillAt = 0; p.lastCombat = 0; p.mapVote = null;
    resetLife(p);                                                        // starter loadout, full HP/shield, dead = false
    placePlayer(p, spawns[i++ % spawns.length]);                         // distinct spawn points, round-robin
  }
  // roundStart (with mapId + the new crate list) goes out BEFORE the per-player respawns, so a client has already switched to the new
  // arena when it is teleported onto the new map's spawn point.
  io.emit('roundStart', { ...roundInfo(), crates: crateList() });
  for (const p of players.values()) sendRespawn(p);
  io.emit('scores', scoreboard());
  console.log(`# round ${match.n} started on ${match.mapId}${switched ? ' (map changed)' : ''} (${players.size} players)`);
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
  if (attacker && attacker !== victim && dealt > 0) {
    victim.dmgLog.push({ id: attacker.id, name: attacker.name, dmg: dealt, t: now() });
  }
}

function eliminate(killer, victim, weaponId, head) {
  const tk = now();
  victim.dead = true;
  victim.deaths++;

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
    if (ap) ap.kills++;
  }
  const assists = [...totals.values()]
    .filter((a) => a.dmg > 0 && !(assist && a.id === assist.id))
    .map((a) => ({ id: a.id, name: a.name, dmg: Math.round(a.dmg) }));

  if (killer !== victim) {
    killer.kills++;
    killer.streak = (killer.streak || 0) + 1;
    killer.multi = tk - (killer.lastKillAt || 0) <= MATCH.multiWindowMs ? (killer.multi || 0) + 1 : 1;
    killer.lastKillAt = tk;
  }
  victim.streak = 0; victim.multi = 0;
  victim.respawnAt = now() + RESPAWN_MS;
  victim.reloadEnd = 0;
  const st = victim.state;
  st.y = surfaceHeight(st.x, st.z, st.y + 0.5, match.mapId);
  st.vx = st.vy = st.vz = 0;
  victim.weapons.forEach((w) => { if (w && !(w.id === 'pistol' && w.rarity === 'common')) dropAt(victim, w, DROP_TTL_MS); });
  if (victim.heal) {
    for (let i = 0; i < victim.heal.n; i++) dropItem(victim, { kind: 'item', type: victim.heal.type }, DROP_TTL_MS);
    victim.heal = null;
  }
  if (Math.random() < 0.35) spawnLoot({ kind: 'item', type: Math.random() < 0.5 ? 'shield25' : 'medkit' }, st.x, st.y, st.z, DROP_TTL_MS, null);
  victim.weapons = [null, null, null];
  io.emit('kill', { killer: killer.id, victim: victim.id, kname: killer.name, vname: victim.name, w: weaponId, head, assist, assists });
  io.to(victim.id).emit('died', { by: killer.id, byName: killer.name, w: weaponId, respawnIn: RESPAWN_MS, x: st.x, y: st.y, z: st.z });
  io.emit('scores', scoreboard());
  if (killer !== victim) {
    const tier = streakTier(killer);
    if (tier) io.emit('streak', { id: killer.id, name: killer.name, tier, label: STREAK_LABELS[tier], streak: killer.streak, multi: killer.multi });
    if (killer.kills >= MATCH.killLimit) endRound('kills');
  }
}


function handleFire(socket, p, d) {
  if (p.dead || !isLive() || !d || !Array.isArray(d.o) || !Array.isArray(d.d)) return;
  const vals = [...d.o, ...d.d, d.seed, d.t];
  if (d.o.length !== 3 || d.d.length !== 3 || !vals.every(Number.isFinite)) return;
  const t = now();
  const W = curW(p);
  if (!W) return;
  const st = getStats(W.id, W.rarity);

  const sync = () => socket.emit('ammo', { slot: p.slot, mag: W.mag, reserve: W.reserve });
  if (p.reloadEnd) return sync();                        // can't fire mid-reload
  if (W.mag <= 0) return sync();
  if (t + FIRE_SLACK_MS < p.nextFire) return;            // fire-rate cap (semi/auto/pump cooldown)
  p.nextFire = Math.max(p.nextFire, t - FIRE_SLACK_MS) + st.cooldown * 1000;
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

  // Rewind enemies to what the shooter was looking at.
  const rewindT = Math.min(t, Math.max(t - MAX_REWIND_MS, d.t));
  const targets = [];
  for (const q of players.values()) {
    if (q === p || q.dead) continue;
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

  socket.broadcast.emit('shot', { id: p.id, w: W.id, r: W.rarity, o: o.map(round), ends });

  for (const [vid, a] of perVictim) {
    const v = players.get(vid);
    if (!v || v.dead) continue;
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
// ---------------- name filter ----------------
const BANNED_WORDS = [
  'nigger', 'nigga', 'nigr', 'negro', 'niga',
  'jewhater', 'hitler', 'nazi', 'heil', 'holocaust', 'kike', 'kyke',
  'faggot', 'fag', 'retard', 'tranny', 'spic', 'chink', 'gook',
  'rape', 'rapist', 'pedo', 'pedophile', 'kys', 'jew', 'hater',
];

function cleanName(raw, fallbackId) {
  const cleaned = String(raw ?? '').replace(/[^\w .-]/g, '').trim().slice(0, 16);
  if (!cleaned) return `Player${fallbackId.slice(0, 3)}`;

  const norm = cleaned
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/[1!|]/g, 'i')
    .replace(/3/g, 'e')
    .replace(/[4@]/g, 'a')
    .replace(/[5$]/g, 's')
    .replace(/7/g, 't')
    .replace(/8/g, 'b')
    .replace(/[^a-z]/g, '');

  if (BANNED_WORDS.some((w) => norm.includes(w))) {
    return `Player${fallbackId.slice(0, 3)}`;
  }
  return cleaned;
}

// ---------------- sockets ----------------
io.on('connection', (socket) => {
  socket.on('timeSync', (cb) => { if (typeof cb === 'function') cb(now()); });
  socket.on('ping', (ms) => { const p = players.get(socket.id); if (p && Number.isFinite(ms)) p.ping = Math.min(999, Math.max(0, Math.round(ms))); });

  socket.on('join', (data = {}) => {
    if (players.has(socket.id)) return;
    const name = cleanName(data.name, socket.id);

    const color = /^#[0-9a-fA-F]{6}$/.test(data.color) ? data.color : '#e4572e';
    const p = {
      id: socket.id, name, color, epoch: 0, lastT: now(), history: [],
      kills: 0, deaths: 0, streak: 0, multi: 0, lastKillAt: 0, ping: 0, lastCombat: 0, respawnAt: 0, mapVote: null,
      state: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, crouch: false, grounded: true },
    };
    resetLife(p);
    const s = safeSpawn(p);
    p.state = { ...p.state, x: s.x, y: s.y, z: s.z };
    players.set(socket.id, p);
    socket.emit('init', {
      id: p.id, spawn: s, players: [...players.values()].map(publicInfo),
      weapons: weaponInfo(p), slot: p.slot, hp: p.hp, shield: p.shield, serverTime: now(),
      crates: crateList(),
      loot: [...loot.values()].map(lootInfo),
      round: roundInfo(), champion: currentChampionId, mapId: match.mapId,
    });
    socket.broadcast.emit('playerJoined', publicInfo(p));
    io.emit('scores', scoreboard());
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
    p.state = { x: d.x, y: d.y, z: d.z, vx: d.vx, vy: d.vy, vz: d.vz, yaw: d.yaw, pitch: d.pitch, crouch: !!d.crouch, grounded: !!d.grounded };
    p.history.push({ t, x: d.x, y: d.y, z: d.z, crouch: !!d.crouch });
    while (p.history.length && p.history[0].t < t - HISTORY_MS) p.history.shift();
  });

  socket.on('interact', (d) => { const p = players.get(socket.id); if (p) interact(p, d); });
  socket.on('useHeal', () => { const p = players.get(socket.id); if (p) useHeal(p); });
  socket.on('dropWeapon', () => { const p = players.get(socket.id); if (p) dropCurrent(p); });

  socket.on('adminCmd', (d) => {
    const p = players.get(socket.id);
    if (!p || !d || typeof d.cmd !== 'string') return;
    const raw = d.cmd.trim();
    const lower = raw.toLowerCase();

    if (lower === 'limpan' && isLive()) {
      endRound('admin');
      return;
    }

    if (lower.startsWith('kick ')) {
      const targetName = raw.slice(5).trim().toLowerCase();
      if (!targetName) return;

      for (const [id, target] of players.entries()) {
        if (target.name.toLowerCase() === targetName) {
          const targetSocket = io.sockets.sockets.get(id);
          if (targetSocket) {
            targetSocket.emit('toast', 'You were kicked from the server');
            targetSocket.disconnect(true);
          }
          socket.emit('toast', `Kicked ${target.name}`);
          return;
        }
      }
      socket.emit('toast', `Player "${raw.slice(5).trim()}" not found`);
    }
  });

  socket.on('fire', (d) => { const p = players.get(socket.id); if (p) handleFire(socket, p, d); });


  // Phase 7: map vote, only while the podium is up. One vote per player (re-voting changes it); counted in startRound().
  socket.on('voteMap', (d) => {
    const p = players.get(socket.id);
    if (!p || match.phase !== 'ended' || !d || !isMapId(d.id)) return;
    p.mapVote = d.id;
    socket.emit('myMapVote', d.id);
    io.emit('mapVotes', voteInfo());
  });

  socket.on('reload', () => {
    const p = players.get(socket.id);
    if (!p || p.dead || p.reloadEnd) return;
    const W = curW(p);
    if (!W) return;
    const st = getStats(W.id, W.rarity);
    if (W.mag >= st.mag || W.reserve <= 0) return;
    p.reloadEnd = now() + reloadTime(st, W.mag) * 1000;
    p.reloadSlot = p.slot;
    socket.broadcast.emit('reloadStart', { id: p.id });
  });

  socket.on('switch', (d) => {
    const p = players.get(socket.id);
    const slot = d && d.slot | 0;
    if (!p || p.dead || slot < 0 || slot > 2 || slot === p.slot || !p.weapons[slot]) return;
    p.slot = slot; p.reloadEnd = 0; p.burst = 0;
    const st = getStats(p.weapons[slot].id, p.weapons[slot].rarity);
    p.nextFire = Math.max(p.nextFire, now() + st.draw * 1000);
    socket.broadcast.emit('weapon', { id: p.id, w: p.weapons[slot].id, r: p.weapons[slot].rarity });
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
    if (p.mapVote && match.phase === 'ended') io.emit('mapVotes', voteInfo());     // a leaving voter takes their vote with them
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
    if (p.dead && t >= p.respawnAt) {
      resetLife(p);
      respawnPlayer(p, safeSpawn(p));
    }
    if (p.reloadEnd && t >= p.reloadEnd) {
      const W = p.weapons[p.reloadSlot];
      if (!W) { p.reloadEnd = 0; continue; }
      const st = getStats(W.id, W.rarity);
      const take = Math.min(st.mag - W.mag, W.reserve);
      W.mag += take; W.reserve -= take;
      p.reloadEnd = 0;
      io.to(p.id).emit('ammo', { slot: p.reloadSlot, mag: W.mag, reserve: W.reserve, reloaded: true });
    }
  }
  // Round clock. An empty server holds the clock so the first player to join always gets a full round.
  if (isLive()) {
    if (!players.size) match.endsAt = t + MATCH.roundMs;
    else if (t >= match.endsAt) endRound('time');
  } else if (t >= match.intermissionEnds) startRound();
  lootTick(t);
  if ((scoreAcc += 1000 / TICK_RATE) >= 1000) { scoreAcc = 0; io.emit('scores', scoreboard()); }

  if (players.size < 2) return;
  const list = [...players.values()].map((p) => {
    const s = p.state;
    return {
      id: p.id, x: round(s.x), y: round(s.y), z: round(s.z), vx: round(s.vx), vy: round(s.vy), vz: round(s.vz),
      yaw: round(s.yaw), pitch: round(s.pitch), crouch: s.crouch, grounded: s.grounded, w: curW(p)?.id ?? null, r: curW(p)?.rarity ?? 'common', dead: p.dead,
    };
  });
  io.volatile.emit('snapshot', { players: list, champion: currentChampionId });
}, 1000 / TICK_RATE);

server.listen(PORT, () => console.log(`Blockfire running → http://localhost:${PORT}`));
