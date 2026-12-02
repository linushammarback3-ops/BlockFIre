// Phase 7: multi-map architecture. Pure shared code (no stubs): map registry, active-map switching, per-map collision / raycast /
// movement, and design validation of the "symmetry" (Twin Bridges) arena: spawns, crates, mirror symmetry, walk connectivity, pads.
import { MAPS, MAP_ORDER, MAP_LIST, DEFAULT_MAP_ID, getMap, setActiveMap, getActiveMapId, isMapId } from '../shared/map.js';
import * as MapMod from '../shared/map.js';
import { C, createPlayerState, stepPlayer, surfaceHeight, blocked } from '../shared/movement.js';
import { rayWorld, traceShot, resolveOrigin, getSolids } from '../shared/combat.js';

let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const near = (a, b, e = 0.02) => Math.abs(a - b) <= e;
const SYM = MAPS.symmetry, CMP = MAPS.compound;

// ---------- registry + active map ----------
ok(MAP_ORDER.join() === 'compound,symmetry' && DEFAULT_MAP_ID === 'compound' && MAP_LIST.length === 2 && MAP_LIST[1].name === 'Twin Bridges', 'registry: compound + symmetry, rotation order, display names');
ok(getActiveMapId() === 'compound' && MapMod.MAP === CMP, 'default active map is compound (live MAP binding)');
ok(setActiveMap('symmetry') && getActiveMapId() === 'symmetry' && MapMod.MAP === SYM && getMap() === SYM && getMap('compound') === CMP, 'setActiveMap switches the live MAP binding; getMap(id) resolves explicitly');
ok(!setActiveMap('nope') && MapMod.MAP === SYM && getMap('nope') === SYM && !isMapId('__proto__'), 'unknown ids are rejected (active map kept)');
setActiveMap('compound');
ok(CMP.boxes.length === 595 && CMP.ramps.length === 26 && CMP.lootCrates.length === 14 && CMP.pads.length === 8 && CMP.spawns.length === 20 && CMP.BOUNDS === 135, 'compound geometry unchanged by the refactor (595 boxes, 26 ramps, 14 crates, 8 pads, 20 spawns)');
ok(getSolids('symmetry') === getSolids('symmetry') && getSolids('symmetry') !== getSolids('compound') && getSolids('symmetry').length === SYM.boxes.length + SYM.ramps.length, 'SOLIDS are built per map and cached');

// ---------- per-map invariants ----------
for (const id of MAP_ORDER) {
  const M = MAPS[id], pre = `[${id}] `;
  const badSpawn = M.spawns.filter((s) => blocked(s.x, s.z, s.y, C.STAND_H, id) || surfaceHeight(s.x, s.z, s.y + C.STEP, id) !== s.y || Math.abs(s.x) > M.BOUNDS - 2 || Math.abs(s.z) > M.BOUNDS - 2);
  ok(badSpawn.length === 0, pre + `all ${M.spawns.length} spawns are free standing spots on the floor` + (badSpawn.length ? ' BAD: ' + JSON.stringify(badSpawn) : ''));
  const badCrate = M.lootCrates.filter((c) => blocked(c.x, c.z, c.y, C.STAND_H, id) || !near(surfaceHeight(c.x, c.z, c.y + 0.6, id), c.y, 0.01));
  ok(badCrate.length === 0, pre + `all ${M.lootCrates.length} loot crates sit on a surface with head room` + (badCrate.length ? ' BAD: ' + JSON.stringify(badCrate) : ''));
  ok(M.lootCrates.every((c, i) => c.id === i), pre + 'crate ids are 0..n-1');
  const c = M.corridor; let blk = 0;
  for (const x of [c.x - 0.5, c.x, c.x + 0.5]) for (let z = c.z0; z <= c.z1; z += 0.5) if (blocked(x, z, 0, C.STAND_H, id) || surfaceHeight(x, z, 0.6, id) !== 0) blk++;
  ok(blk === 0, pre + `test corridor x=${c.x}, z in [${c.z0}, ${c.z1}] is open floor`);
  const ray = rayWorld([c.x, 1.5, c.z1 > 0 ? 0 : -5], [0, 0, -1], 60, id);
  ok(!ray || ray.t > Math.abs(c.z0) - 5 - 0.01 + 0, pre + 'shooting down the corridor hits nothing before its end');
  // ground + boundary wall raycasts
  const g = rayWorld([10, 5, 10], [0, -1, 0], 20, id);
  ok(g && near(g.t, 5) || (g && g.t < 5), pre + 'downward ray hits the floor or a surface');
  const w = rayWorld([M.BOUNDS - 3, 1.5, (c.z0 + c.z1) / 2], [1, 0, 0], 50, id);
  ok(w && near(w.t, 3, 0.01) && w.n[0] === -1, pre + `ray east from 3 m inside hits the boundary wall at 3 m with the right normal (got ${w && w.t.toFixed(2)})`);
  const wn = rayWorld([(c.x + 1), 1.5, -(M.BOUNDS - 3)], [0, 0, -1], 50, id);
  ok(wn && near(wn.t, 3, 0.01) && wn.n[2] === 1, pre + 'north boundary wall is solid too');
  ok(M.pads.every((p) => surfaceHeight(p.x, p.z, 0.4, id) === 0), pre + 'jump pads sit on the floor');
}

// ---------- explicit mapId vs active map ----------
// Ray from (15, 1.5, 40) toward -z: on symmetry the pit deck ring (N strip face at z = 22) stops it at 18 m; on compound it does not.
setActiveMap('compound');
const o = [15, 1.5, 40], dz = [0, 0, -1];
const hs = rayWorld(o, dz, 100, 'symmetry'), hc = rayWorld(o, dz, 100);
ok(hs && near(hs.t, 18) && hs.n[2] === 1 && hc && !near(hc.t, 18), `rayWorld(o, d, max, 'symmetry') uses symmetry solids even while compound is active (${hs && hs.t.toFixed(2)} vs ${hc && hc.t.toFixed(2)})`);
setActiveMap('symmetry');
const hs2 = rayWorld(o, dz, 100);
ok(hs2 && near(hs2.t, 18), 'after setActiveMap(symmetry) the default ray uses symmetry (shot prediction follows the round map)');
const tgt = [{ id: 'x', x: 15, y: 0, z: 30, crouch: false }];
ok(traceShot([15, 1.5, 40], dz, 100, tgt, 'symmetry').kind === 'player' && traceShot([15, 1.5, 40], dz, 100, [{ id: 'x', x: 15, y: 0, z: 15, crouch: false }], 'symmetry').kind === 'world', 'traceShot: player in front is hit, player behind the pit wall is not (symmetry)');
ok(traceShot([15, 1.5, 40], dz, 100, [{ id: 'x', x: 15, y: 0, z: 30, crouch: false }], 'compound').kind === 'player', 'traceShot with explicit compound id still works');
// resolveOrigin: muzzle behind the pit wall falls back to the eye
const eye = [15, 1.5, 23.0];
ok(resolveOrigin([15, 1.5, 20.5], eye, 'symmetry') === eye && resolveOrigin([15, 1.5, 24.5], eye, 'symmetry')[2] === 24.5, 'resolveOrigin: origin through the deck wall -> eye (symmetry), open origin kept');
setActiveMap('compound');

// ---------- mirror symmetry of the symmetry map (both axes) ----------
{
  const swap = (c) => (c === '#b5533c' ? '#3c6eb5' : c === '#3c6eb5' ? '#b5533c' : c);
  const dirX = (d) => (d === 0 ? 1 : d === 1 ? 0 : d), dirZ = (d) => (d === 2 ? 3 : d === 3 ? 2 : d);
  const bk = (b) => [b.x, b.z, b.w, b.d, b.y0, b.y1, b.color].join('|');
  const set = new Set(SYM.boxes.map(bk));
  ok(SYM.boxes.every((b) => set.has(bk({ ...b, x: -b.x === 0 ? 0 : -b.x }))) && SYM.boxes.every((b) => set.has(bk({ ...b, z: -b.z === 0 ? 0 : -b.z, color: swap(b.color) }))), 'boxes mirror across x (same colour) and across z (red/blue swapped)');
  const rk = (r) => [r.x, r.z, r.w, r.d, r.h, r.dir, r.color].join('|'), rset = new Set(SYM.ramps.map(rk));
  ok(SYM.ramps.every((r) => rset.has(rk({ ...r, x: r.x === 0 ? 0 : -r.x, dir: dirX(r.dir) }))) && SYM.ramps.every((r) => rset.has(rk({ ...r, z: r.z === 0 ? 0 : -r.z, dir: dirZ(r.dir), color: swap(r.color) }))), 'ramps mirror with their rise direction flipped');
  const ck = (c) => [c.x, c.y, c.z, c.tier].join('|'), cset = new Set(SYM.lootCrates.map(ck));
  ok(SYM.lootCrates.every((c) => cset.has(ck({ ...c, x: -c.x || 0 })) && cset.has(ck({ ...c, z: -c.z || 0 }))), 'loot crates are mirror images (same tier)');
  const t = (team, tier) => SYM.lootCrates.filter((c) => (team === 'blue' ? c.z > 0 : c.z < 0) && (tier === undefined || c.tier === tier)).length;
  ok(SYM.lootCrates.length >= 8 && SYM.lootCrates.length <= 10 && t('blue') === t('red') && t('blue', 1) === t('red', 1) && SYM.lootCrates.filter((c) => c.tier === 1).length === 5, `${SYM.lootCrates.length} balanced crates (8-10): equal hot/normal count per half, 5 hot`);
  const sp = (team) => SYM.spawns.filter((s) => s.team === team);
  ok(sp('blue').length === sp('red').length && sp('blue').length >= 6 && sp('blue').every((s) => s.z > 0) && sp('red').every((s) => s.z < 0), `team spawn clusters: ${sp('red').length} red (z<0) / ${sp('blue').length} blue (z>0)`);
  ok(SYM.pads.length === 4 && SYM.symmetric === true && CMP.symmetric === false, 'symmetric flag for later CTF lock; 4 pit pads');
}

// ---------- walk connectivity (1 m grid, step-up <= C.STEP, drops allowed, no jumping) ----------
function reach(id, sx, sz) {
  const M = MAPS[id], key = (x, z, y) => `${x}|${z}|${Math.round(y * 4)}`, seen = new Map(), q = [];
  const y0 = surfaceHeight(sx, sz, 0.6, id); seen.set(key(sx, sz, y0), [sx, sz, y0]); q.push([sx, sz, y0]);
  for (let i = 0; i < q.length; i++) {
    const [x, z, y] = q[i];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz;
      if (Math.abs(nx) > M.BOUNDS || Math.abs(nz) > M.BOUNDS || blocked(nx, nz, y, C.STAND_H, id)) continue;
      const ny = surfaceHeight(nx, nz, y + C.STEP, id);
      if (blocked(nx, nz, ny, C.STAND_H, id)) continue;
      const k = key(nx, nz, ny); if (seen.has(k)) continue;
      seen.set(k, [nx, nz, ny]); q.push([nx, nz, ny]);
    }
  }
  return [...seen.values()];
}
const canReach = (cells, x, y, z, tolH = 1.5) => cells.some(([cx, cz, cy]) => Math.hypot(cx - x, cz - z) <= tolH && Math.abs(cy - y) < 0.6);
{
  const s0 = SYM.spawns[0], cells = reach('symmetry', s0.x, s0.z);
  const lostS = SYM.spawns.filter((s) => !canReach(cells, s.x, s.y, s.z)), lostC = SYM.lootCrates.filter((c) => !canReach(cells, c.x, c.y, c.z));
  ok(lostS.length === 0, `[symmetry] every spawn walkable from every other (red -> blue base)` + (lostS.length ? ' LOST ' + JSON.stringify(lostS) : ''));
  ok(lostC.length === 0, `[symmetry] every loot crate (perches, bridges, roofs, pit) reachable on foot, no jump needed` + (lostC.length ? ' LOST ' + JSON.stringify(lostC) : ''));
  ok(canReach(cells, 0, 0, 0) && canReach(cells, 32, 4.5, 20) && canReach(cells, 0, 4.5, -68) && canReach(cells, -66, 7.5, 0), '[symmetry] pit floor, bridge deck, red roof, west perch walkable');
  ok(cells.some(([x, z, y]) => y > 7.4) && cells.some(([x, z, y]) => Math.abs(x) < 10 && Math.abs(z) < 10 && y === 0), '[symmetry] flood fill reaches both 7.5 m perches and the pit floor');
}

// ---------- movement on each map ----------
const sim = (id, start, inp, ticks, hook) => {
  const p = createPlayerState(start[0], start[1], start[2]); let maxY = 0;
  for (let i = 0; i < ticks; i++) { stepPlayer(p, { yaw: 0, fwd: 0, right: 0, jump: false, crouch: false, sprint: false, ...(typeof inp === 'function' ? inp(i, p) : inp) }, C.TICK, id); maxY = Math.max(maxY, p.y); if (hook) hook(p, i); }
  return { p, maxY };
};
{ // walk up the mid-bridge ramp (rises -x): face -x
  const r = sim('symmetry', [50, 0, 0], { yaw: Math.PI / 2, fwd: 1 }, 170);
  ok(near(r.maxY, 4.5, 0.05), `[symmetry] running west from the flank walks up the mid-bridge ramp onto the 4.5 m catwalk (maxY ${r.maxY.toFixed(2)})`);
}
{ // same input on compound must NOT do that (different geometry at that spot) - proves mapId is honoured by stepPlayer
  const r = sim('compound', [50, 0, 0], { yaw: Math.PI / 2, fwd: 1 }, 170);
  ok(r.maxY < 1, `[compound] same run stays low (maxY ${r.maxY.toFixed(2)}): stepPlayer honours the mapId`);
}
{ // active map is used when no id is passed
  setActiveMap('symmetry'); const p = createPlayerState(50, 0, 0); let my = 0;
  for (let i = 0; i < 170; i++) { stepPlayer(p, { yaw: Math.PI / 2, fwd: 1, right: 0, jump: false, crouch: false, sprint: false }); my = Math.max(my, p.y); }
  ok(near(my, 4.5, 0.05), 'stepPlayer without mapId follows the active map'); setActiveMap('compound');
}
{ // pit: jump pad + holding toward the wall lifts a player out onto the 3 m deck
  let onDeck = null;
  const r = sim('symmetry', [8.2, 0, 5], { yaw: -Math.PI / 2, fwd: 1 }, 240, (p) => { if (!onDeck && p.grounded && near(p.y, 3, 0.01) && p.x > 12.3 && p.x < 21.7) onDeck = { x: p.x, y: p.y }; });
  ok(!!onDeck, `[symmetry] pit jump pad + strafing toward the wall lands on the 3 m deck (landed at x=${onDeck && onDeck.x.toFixed(2)})`);
  const lane = sim('symmetry', [0, 0, 35], { yaw: 0, fwd: 1 }, 240, null);
  ok(lane.p.z < 10 && lane.p.y === 0, `[symmetry] the ground lane at x=0 runs from the base straight into the pit at y=0 (ended z=${lane.p.z.toFixed(1)})`);
}
{ // tower perch ramp
  const r = sim('symmetry', [66, 0, 22], { yaw: 0, fwd: 1 }, 220);
  ok(near(r.maxY, 7.5, 0.05), `[symmetry] the flank ramp climbs to the 7.5 m sniper perch (maxY ${r.maxY.toFixed(2)})`);
}
{ // base roof ramp: walk from the pit lane side up the front ramp at x=8
  const r = sim('symmetry', [8, 0, 40], { yaw: Math.PI, fwd: 1 }, 190);   // yaw PI faces +z
  ok(near(r.maxY, 4.5, 0.05), `[symmetry] the front ramp gets you onto the base roof (maxY ${r.maxY.toFixed(2)})`);
}

console.log(fails ? `\n${fails} MAP TEST(S) FAILED` : '\nALL MAP TESTS PASSED'); process.exit(fails ? 1 : 0);
