// Phase 9D: Pack-a-Punch upgrade machine + the 6 new Zombies weapons.
//  1. shared data: PAP constants, getStats / newWeaponInstance(pap), papName for every weapon, the 6 new weapons' numbers, loot tables, the machine on the Outpost
//  2. buyPap on the real server (upgrade, upgraded ammo, validation, rate / reload / shot payloads use the upgraded stats, reset on round start)
//  3. Ray Gun bolt speed + Mystery Box pool, Wunderwaffe chain lightning (chainCount / chainRadius, arcs in `shot` + `chain`)
//  4. client: E prompts, papName in magenta on the HUD, wstats(pap), SFX, procedural models / setPap wiring, no new lights / additive meshes
import fs from 'fs'; import vm from 'vm';
const realNow = Date.now.bind(Date); let off = 0; Date.now = () => realNow() + off;   // fake clock
process.env.PORT = '0'; process.env.BF_MODE = 'zombies'; process.env.BF_TEST = '1';
await import('./server/index.js');
const io = globalThis.__io, T = globalThis.__bfTest;
const { MAPS, setOpenDoors, getMap, PAP: PAP2 } = await import('./shared/map.js');
const { blocked, C } = await import('./shared/movement.js');
const { MATCH, WEAPONS, WEAPON_IDS, LOOT, PAP, PAP_REACH, RARITY, getStats, newWeaponInstance, tracerColor } = await import('./shared/weapons.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adv = async (ms) => { off += ms; await sleep(90); };
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;
const ev = (s, name) => s.log.filter((l) => l[0] === name).map((l) => l[1]);
const M = MAPS.outpost;

// ---------- 1. shared data ----------
ok(JSON.stringify(PAP) === JSON.stringify({ cost: 5000, ammoCost: 2500, dmgMul: 2.0, magMul: 1.5, reserveMul: 1.5, rateMul: 1.15, tracer: '#ff3df7' }), 'PAP = { cost 5000, ammoCost 2500, dmgMul 2, magMul 1.5, reserveMul 1.5, rateMul 1.15, tracer #ff3df7 }');
ok(PAP2 === PAP && PAP_REACH === 3.5, 'shared/map.js re-exports PAP; reach is 3.5 m');
ok(WEAPON_IDS.length === 24 && ['raygun', 'wunderwaffe', 'thompson', 'galil', 'ppsh', 'hk21'].every((id) => WEAPONS[id]), '24 weapons including the 6 new ones');
ok(WEAPON_IDS.every((id) => typeof WEAPONS[id].papName === 'string' && WEAPONS[id].papName.length > 2 && WEAPONS[id].papName !== WEAPONS[id].name), 'every weapon has its own papName');
const pn = { pistol: 'Mustang', ar: 'Skullpiercer', shotgun: 'Gut Renovator', raygun: "Porter's X2 Ray Gun", wunderwaffe: 'Wunderwaffe DG-3 JZ', thompson: 'Gibs-O-Matic', galil: 'Lamentation', ppsh: 'The Reaper', hk21: 'H115 Oscillator' };
ok(Object.entries(pn).every(([id, n]) => WEAPONS[id].papName === n), 'papNames from the brief (Mustang, Skullpiercer, Gut Renovator, the 6 new ones)');
{
  const b = getStats('ar', 'epic'), u = getStats('ar', 'epic', true);
  ok(near(u.damage, b.damage * 2) && near(u.cooldown, b.cooldown / 1.15) && u.mag === Math.round(WEAPONS.ar.mag * RARITY.epic.mag * 1.5) && u.reserve === Math.round(WEAPONS.ar.reserve * 1.5) && u.tracer === '#ff3df7' && u.name === 'Skullpiercer' && u.pap === true, 'getStats(pap): damage x2, cooldown / 1.15, mag x1.5 (on top of rarity), reserve x1.5, magenta tracer, papName');
  ok(b.pap === false && b.name === 'Assault Rifle' && b.tracer === WEAPONS.ar.tracer && b.reserve === WEAPONS.ar.reserve && getStats('ar').damage === 14 && getStats('ar', 'common', false).damage === 14, 'getStats without pap is unchanged (default arg false)');
  const i = newWeaponInstance('pistol', 'common', true), j = newWeaponInstance('pistol');
  ok(i.pap === true && i.mag === 18 && i.reserve === 90 && j.pap === undefined && j.mag === 12 && j.reserve === 60 && JSON.stringify(Object.keys(j)) === '["id","rarity","mag","reserve"]', 'newWeaponInstance(pap): upgraded mag + reserve and pap:true; the normal instance shape is untouched');
  ok(tracerColor(getStats('pistol', 'legendary', true)) === '#ff3df7' && tracerColor(getStats('pistol', 'legendary')) === '#ffd24a', 'legendary shots are gold, but Pack-a-Punch keeps the magenta tracer');
  ok(getStats('shotgun', 'common', true).reloadPerShell === WEAPONS.shotgun.reloadPerShell && getStats('rpg', 'common', true).damage === 230, 'pap keeps the other fields (reloadPerShell, projectile stats scale)');
}
{
  const w = WEAPONS, spec = {
    raygun: { name: 'Ray Gun', zombiesOnly: true, damage: 140, splashRadius: 2.8, knockback: 4, cooldown: 0.32, mag: 20, reserve: 160, reload: 2.4, tracer: '#39ff14' },
    wunderwaffe: { name: 'Wunderwaffe DG-2', zombiesOnly: true, damage: 350, chainCount: 5, chainRadius: 6.0, cooldown: 0.9, mag: 3, reserve: 15, reload: 3.2, tracer: '#00f5ff' },
    thompson: { name: 'M1A1 Thompson', auto: true, damage: 14, headMult: 1.6, cooldown: 0.08, mag: 40, reserve: 200, reload: 1.8, tracer: '#ffd166' },
    galil: { name: 'Galil', auto: true, damage: 18, headMult: 1.9, cooldown: 0.11, mag: 35, reserve: 175, reload: 2.1, tracer: '#a8ff78' },
    ppsh: { name: 'PPSh-41', auto: true, damage: 12, headMult: 1.5, cooldown: 0.05, mag: 71, reserve: 284, reload: 2.4, tracer: '#ff9f1c' },
    hk21: { name: 'HK21', auto: true, damage: 17, headMult: 1.6, cooldown: 0.095, mag: 125, reserve: 375, reload: 3.6, tracer: '#ff6b6b' },
  };
  ok(Object.entries(spec).every(([id, s]) => Object.entries(s).every(([k, v]) => w[id][k] === v)), 'the 6 new weapons carry exactly the numbers from the brief');
  ok(w.raygun.projectile === 'rocket' && w.raygun.projSpeed > 42 && !w.wunderwaffe.projectile && !w.thompson.zombiesOnly && !w.hk21.zombiesOnly, 'raygun is a fast projectile, wunderwaffe hitscan, the 4 guns are not zombiesOnly');
  ok(WEAPON_IDS.every((id) => w[id].spread && w[id].falloff && w[id].recoil && w[id].range > 0 && w[id].adsFov > 0 && w[id].draw > 0 && w[id].burstReset > 0), 'every weapon has the full field set (spread / falloff / recoil / range / adsFov / draw / burstReset)');
  const ww = LOOT.weaponWeights, sum = Object.values(ww).reduce((a, b) => a + b, 0);
  ok(sum === 100 && Object.keys(ww).every((id) => w[id] && !w[id].zombiesOnly) && !('raygun' in ww) && !('wunderwaffe' in ww) && ['thompson', 'galil', 'ppsh', 'hk21'].every((id) => ww[id] > 0), 'LOOT.weaponWeights sums to 100, holds the 4 new guns, and never the zombiesOnly wonder weapons');
}
{ // the machine
  const pm = M.papMachine;
  ok(pm && pm.id === 'pap' && pm.zone === 3 && pm.y === 0 && Math.abs(pm.x) < 27 && pm.z < -1 && pm.z > -75, 'outpost.papMachine { id pap, x, y, z, yaw, zone 3 } sits inside the Vault Hall');
  ok(MAPS.compound.papMachine === null && MAPS.symmetry.papMachine === null, 'other maps have no machine');
  const stand = [pm.x + Math.sin(pm.yaw) * 1.6, pm.z + Math.cos(pm.yaw) * 1.6];
  ok(!blocked(stand[0], stand[1], 0, C.STAND_H, 'outpost') && blocked(pm.x - Math.sin(pm.yaw) * 0.6, pm.z - Math.cos(pm.yaw) * 0.6, 0, C.STAND_H, 'outpost'), 'the spot 1.6 m in front is free floor and a wall hangs right behind the cabinet');
  const rect = Math.abs(Math.sin(pm.yaw)) > 0.5 ? { x: pm.x, z: pm.z, w: 0.9, d: 1.5 } : { x: pm.x, z: pm.z, w: 1.5, d: 0.9 };
  const ov = (b) => Math.abs(rect.x - b.x) < (rect.w + b.w) / 2 - 0.01 && Math.abs(rect.z - b.z) < (rect.d + b.d) / 2 - 0.01;
  ok(!M.boxes.some((b) => b.y0 < 2.4 && ov(b) && !(b.x === 0 && b.z === 0 && b.w === 54)) && !M.ramps.some(ov), 'the 1.5 x 0.9 m cabinet intersects no box (except the wall it hangs on) or ramp');
  setOpenDoors(['A', 'B', 'C', 'D']);
  const free = (x, z) => Math.abs(x) < 75 && Math.abs(z) < 75 && !blocked(x, z, 0, C.STAND_H, 'outpost');
  const start = [M.spawns[0].x, M.spawns[0].z], seen = new Set([start.join()]), q = [start];
  while (q.length) { const [x, z] = q.pop(); for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = `${x + dx},${z + dz}`; if (!seen.has(k) && free(x + dx, z + dz)) { seen.add(k); q.push([x + dx, z + dz]); } } }
  ok([-1, 0, 1].some((dx) => [-1, 0, 1].some((dz) => seen.has(`${Math.round(stand[0]) + dx},${Math.round(stand[1]) + dz}`))), 'the machine is reachable on foot from the spawn once the doors are open');
  setOpenDoors([]);
}

// ---------- server helpers ----------
const S = {}; const P = (n) => T.players.get('id' + n);
const join = async (n) => { S[n] = io.connect('id' + n); S[n].send('join', { name: n }); await sleep(40); };
const tp = (n, x, z, y = 0) => Object.assign(P(n).state, { x, y, z });
const pm = M.papMachine, front = (d) => [pm.x + Math.sin(pm.yaw) * d, pm.z + Math.cos(pm.yaw) * d];
const atPap = (n, d = 1.6) => tp(n, ...front(d));
const send = async (n, e, d) => { S[n].send(e, d); await sleep(40); };
const setPts = (n, v) => T.addPoints(P(n), v - P(n).points);
const wipe = async () => { for (const p of T.players.values()) if (!p.dead) T.eliminate(p, p, null, false); await adv(100); };
const nextRound = async () => { await adv(MATCH.intermissionMs + 500); await sleep(60); };
const mark = (...ns) => ns.forEach((n) => { S[n].log.length = 0; });

await join('A'); await join('B');

// ---------- 2. buyPap ----------
{
  const a = P('A'); a.state.grounded = true;
  atPap('A'); setPts('A', 4999); mark('A', 'B');
  await send('A', 'buyPap');
  ok(a.points === 4999 && !a.weapons[0].pap && ev(S.A, 'toast').includes('Not enough points'), '4999 < 5000: rejected, nothing deducted, toast');
  setPts('A', 9000); atPap('A', 3.6); mark('A', 'B'); await send('A', 'buyPap');
  ok(a.points === 9000 && !a.weapons[0].pap, 'out of reach (3.6 m): rejected');
  atPap('A', 3.4); await send('A', 'buyPap'); ok(a.weapons[0].pap === true, '3.4 m is inside the 3.5 m reach'); a.weapons[0] = newWeaponInstance('pistol'); setPts('A', 9000);
  tp('A', pm.x, pm.z - 3, 6); await send('A', 'buyPap'); ok(!a.weapons[0].pap, 'a different floor height (6 m up) is out of reach'); tp('A', ...front(1.6));
  a.dead = true; await send('A', 'buyPap'); a.dead = false; ok(!a.weapons[0].pap && a.points === 9000, 'a downed player cannot buy');
  a.slot = 1; await send('A', 'buyPap'); a.slot = 0; ok(a.points === 9000 && a.weapons[1] === null, 'empty hands (no weapon in the held slot): rejected');
  S.A.send('buyPap', { cost: 1 }); await sleep(40); ok(a.points === 9000 - PAP.cost && a.weapons[0].pap === true, 'a payload cannot change the price (always PAP.cost)');
  a.weapons[0] = newWeaponInstance('pistol'); setPts('A', 9000);

  // fire-rate baseline BEFORE the upgrade (cooldown 0.21 s -> the server sets nextFire = t - 50 + cooldown after a long idle)
  const shoot = async (n) => { const p = P(n), s = p.state; await adv(1500); S[n].send('fire', { o: [s.x, s.y + 1.55, s.z], d: [0, 0, -1], seed: 7, t: Date.now() }); await sleep(40); return p.nextFire - p.lastShot; };
  const d0 = await shoot('A');
  ok(near(d0, 0.21 * 1000 - 50, 1.5), `baseline Common pistol: cooldown ${WEAPONS.pistol.cooldown * 1000} ms (nextFire - lastShot = ${d0.toFixed(1)})`);
  mark('A', 'B'); a.weapons[0].mag = 3; a.weapons[0].reserve = 5;
  await send('A', 'buyPap');
  const W = a.weapons[0], st = getStats('pistol', 'common', true);
  ok(a.points === 4000 && W.pap === true && W.mag === st.mag && W.reserve === st.reserve && W.mag === 18 && W.reserve === 90, 'upgrade: $5000 deducted, pap:true, mag + reserve refilled to the UPGRADED maximum (18 / 90)');
  const inv = ev(S.A, 'inv').at(-1), pts = ev(S.A, 'points').at(-1), wev = ev(S.B, 'weapon').at(-1);
  ok(inv && inv.keepState === true && inv.weapons[0].pap === true && inv.weapons[0].mag === 18 && pts.points === 4000 && ev(S.A, 'scores').length >= 1 && ev(S.A, 'toast').some((t) => t.includes('Mustang')), 'emits inv (pap, upgraded ammo), points, scores and a toast naming the Mustang');
  ok(wev && wev.id === 'idA' && wev.pap === true && wev.w === 'pistol', 'everybody is told the held weapon is Pack-a-Punched (`weapon { pap: true }`)');
  const d1 = await shoot('A');
  ok(near(d1, (0.21 / 1.15) * 1000 - 50, 1.5) && d1 < d0 - 20, `handleFire uses the upgraded cooldown (${d1.toFixed(1)} ms vs ${d0.toFixed(1)} ms)`);
  const shotEv = ev(S.B, 'shot').at(-1);
  ok(shotEv && shotEv.pap === true && shotEv.w === 'pistol' && W.mag === 17, 'other players get shot { pap: true } (magenta tracer), the shot costs 1 round');
  W.mag = 5; W.reserve = 90; await send('A', 'reload'); ok(a.reloadEnd > 0, 'reload started'); await adv(1300);
  ok(W.mag === 18 && W.reserve === 77 && a.reloadEnd === 0, 'reload completion fills to the UPGRADED magazine (18), not 12');
  // second purchase = upgraded ammo
  W.mag = 1; W.reserve = 2; mark('A'); await send('A', 'buyPap');
  ok(a.points === 4000 - PAP.ammoCost && W.mag === 18 && W.reserve === 90 && W.pap === true && ev(S.A, 'toast').some((t) => t.includes('ammo refilled')), 'holding an upgraded weapon: $2500 refill to 18 / 90, still upgraded');
  setPts('A', 2499); W.mag = 1; await send('A', 'buyPap'); ok(W.mag === 1 && a.points === 2499, 'upgraded ammo needs $2500');
  // a switch to the other slot and back keeps the upgrade, with the upgraded stats
  setPts('A', 20000); a.weapons[1] = newWeaponInstance('smg', 'epic'); await send('A', 'switch', { slot: 1 }); mark('B');
  atPap('A'); await send('A', 'buyPap');
  const W2 = a.weapons[1], s2 = getStats('smg', 'epic', true);
  ok(W2.pap === true && W2.mag === s2.mag && W2.reserve === s2.reserve && a.weapons[0].pap === true && W2.rarity === 'epic' && W2.mag === Math.round(30 * 1.25 * 1.5), 'upgrades the HELD slot only; rarity stacks (Epic SMG mag 30 x 1.25 x 1.5 = 56)');
  await send('A', 'switch', { slot: 0 }); const sw = ev(S.B, 'weapon').at(-1); ok(sw && sw.w === 'pistol' && sw.pap === true, 'switch broadcasts pap for the new held weapon');
  const snap = io.lastSnapshot && io.lastSnapshot.players.find((p) => p.id === 'idA'); ok(snap && snap.pap === true, 'snapshot carries pap for the held weapon');
}

// ---------- reset ----------
await join('C');
await wipe(); await nextRound();
ok(T.match.mode === 'zombies' && P('A').weapons.every((w) => !w || !w.pap) && P('A').weapons[0].mag === 12, 'round start: every upgrade is gone with the old weapons (fresh Common pistol, mag 12)');
setPts('C', 8000); atPap('C'); await send('C', 'buyPap'); ok(P('C').weapons[0].pap === true && P('C').points === 3000, 'a new round: buy again from scratch');
await wipe();

// ---------- 3. Ray Gun + Mystery Box + Wunderwaffe ----------
await nextRound();
{
  const a = P('A'); a.state.grounded = true; tp('A', 0, 30); mark('A', 'B', 'C');
  a.weapons[0] = newWeaponInstance('raygun'); a.nextFire = 0; await adv(1000);
  const s = a.state; S.A.send('fire', { o: [s.x, s.y + 1.55, s.z], d: [0, 0, -1], seed: 1, t: Date.now() }); await sleep(40);
  const ps = ev(S.A, 'projSpawn').at(-1);
  ok(ps && ps.kind === 'rocket' && ps.w === 'raygun' && ps.radius === 2.8 && near(Math.hypot(ps.vx, ps.vy, ps.vz), WEAPONS.raygun.projSpeed, 0.3), 'Ray Gun fires a fast plasma projectile (85 m/s, splash radius 2.8)');
  ok(a.weapons[0].mag === 19 && ev(S.B, 'shot').at(-1).w === 'raygun', 'one round used; other players hear / see it');
  // PaP'd Ray Gun: double splash damage on the projectile
  await adv(2000); const rp = newWeaponInstance('raygun', 'common', true); a.weapons[0] = rp; a.nextFire = 0; mark('A');
  S.A.send('fire', { o: [s.x, s.y + 1.55, s.z], d: [0, 0, -1], seed: 2, t: Date.now() }); await sleep(40);
  ok(rp.mag === 29 && ev(S.A, 'projSpawn').at(-1).radius === 2.8, 'upgraded Ray Gun: 30-round mag (20 x 1.5), same blast radius');
  // Mystery Box pool
  const pool = WEAPON_IDS.filter((id) => id !== 'pistol'), realRnd = Math.random;
  {
    const spot = M.boxSpots[0]; tp('A', spot.x + Math.sin(spot.yaw) * 1.6, spot.z + Math.cos(spot.yaw) * 1.6); setPts('A', 5000);
    const roll = async (id) => { Math.random = () => (pool.indexOf(id) + 0.5) / pool.length; mark('A'); await send('A', 'useBox'); Math.random = realRnd; const w = T.box.weaponId; await adv(3400); await send('A', 'claimBox'); return w; };
    const r1 = await roll('raygun'), got1 = a.weapons.find((w) => w && w.id === 'raygun' && !w.pap);
    ok(r1 === 'raygun' && !!got1 && !got1.pap, 'the Mystery Box can roll the Ray Gun (Common, not upgraded)');
    setPts('A', 5000); const r2 = await roll('wunderwaffe'); ok(r2 === 'wunderwaffe' && a.weapons.some((w) => w && w.id === 'wunderwaffe'), 'the Mystery Box can roll the Wunderwaffe');
  }
}
// chain lightning needs targets: players are never targets in Zombies, so it runs in FFA (Zombies targets plug into the same `targets` list later)
for (const n of ['D', 'E', 'F', 'G', 'H', 'I']) await join(n);
await wipe();
for (const n of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I']) S[n].send('voteMode', { id: 'ffa' });
await nextRound();
{
  ok(T.match.mode === 'ffa' && T.match.mapId === 'compound', 'FFA on compound for the chain tests');
  const place = (n, z, x = 50) => { Object.assign(P(n).state, { x, y: 0, z, grounded: true, vx: 0, vy: 0, vz: 0, crouch: false }); P(n).dead = false; };
  const fire = async (shooter, wid = 'wunderwaffe', pap = false) => {
    const a = P(shooter); a.weapons[0] = newWeaponInstance(wid, 'common', pap); a.slot = 0; a.nextFire = 0; a.lastCombat = 0; await adv(1500);
    mark(...Object.keys(S)); const s = a.state; S[shooter].send('fire', { o: [s.x, s.y + 1.55, s.z], d: [0, 0, -1], seed: 5, t: Date.now() }); await sleep(60);
  };
  // A shoots down the corridor (x 50, z 0..-20): B is the first thing hit; C and D are 5 m apart (inside the 6 m chain radius); H stands beside A, 6.5 m from B.
  place('A', -1); place('B', -6); place('C', -11); place('D', -16); place('H', -1, 56.5); place('I', -1, 43);
  for (const n of ['E', 'F', 'G']) { place(n, -1, 20 + 3 * 'EFG'.indexOf(n)); }
  await fire('A');
  const hits = ev(S.A, 'hit').map((h) => h.id).sort(), seg = ev(S.A, 'chain').at(-1), sh = ev(S.I, 'shot').at(-1);
  ok(JSON.stringify(hits) === JSON.stringify(['idB', 'idC', 'idD']) && ev(S.A, 'hit').every((h) => h.kill && h.dmg >= 350), 'the bolt hits B, then arcs to C and D: 3 targets, 350 damage each (all down)');
  ok(P('B').dead && P('C').dead && P('D').dead && !P('H').dead && !P('E').dead, 'H (6.5 m from the chain) and bystanders are untouched');
  const A0 = seg && seg.segs[0], A1 = seg && seg.segs[1], eq = (arr, exp) => arr && arr.every((v, i) => near(v, exp[i], 0.01));
  ok(seg && seg.segs.length === 2 && seg.id === 'idA' && eq(A0, [50, 0.95, -6, 50, 0.95, -11]) && eq(A1, [50, 0.95, -11, 50, 0.95, -16]), 'the shooter receives `chain { segs }`: arc 1 runs B -> C, arc 2 runs C -> D (body-centre positions)');
  ok(sh && Array.isArray(sh.chain) && sh.chain.length === 2 && sh.w === 'wunderwaffe', 'other players get the arcs inside the `shot` payload');
  ok(ev(S.C, 'hurt').length === 1 && ev(S.D, 'hurt').length === 1 && ev(S.B, 'hurt').length === 1, 'every chained victim gets a hurt event');

  // chainCount: six targets 2.5 m apart -> the first + 4 chained, the sixth survives
  await wipe(); await nextRound();
  for (const n of ['A', 'B', 'C', 'D', 'E', 'F', 'G']) { P(n).dead = false; }
  place('A', -1); [['B', -4], ['C', -6.5], ['D', -9], ['E', -11.5], ['F', -14], ['G', -16.5]].forEach(([n, z]) => place(n, z));
  for (const n of ['H', 'I']) place(n, -1, 20 + 4 * 'HI'.indexOf(n));
  await fire('A');
  const h2 = ev(S.A, 'hit').map((h) => h.id).sort();
  ok(JSON.stringify(h2) === JSON.stringify(['idB', 'idC', 'idD', 'idE', 'idF']) && !P('G').dead && ev(S.A, 'chain').at(-1).segs.length === 4, 'chainCount 5: the first hit + 4 arcs; the sixth target in line is not chained');

  // no line of sight -> no arc (walls block the chain)
  await wipe(); await nextRound();
  place('A', -1); place('B', -6); place('C', -8, 50);
  { const wall = getMap('compound'); const blockedPair = (() => { for (const bx of wall.boxes) { if (bx.y0 < 1 && bx.y1 > 2 && bx.w < 12 && bx.d < 12) return bx; } return null; })();
    ok(!!blockedPair, 'the compound has free-standing walls to test line of sight with');
    if (blockedPair) {
      // B stands just west of a wall, C just east of it (within 4 m of each other)
      const bx = blockedPair; place('B', bx.z, bx.x - bx.w / 2 - 1.2); place('C', bx.z, bx.x + bx.w / 2 + 1.2); place('A', bx.z, bx.x - bx.w / 2 - 6);
      P('A').state.x = bx.x - bx.w / 2 - 6;
      const a = P('A'); a.weapons[0] = newWeaponInstance('wunderwaffe'); a.nextFire = 0; await adv(1500); mark(...Object.keys(S)); const s = a.state;
      S.A.send('fire', { o: [s.x, s.y + 1.55, s.z], d: [1, 0, 0], seed: 5, t: Date.now() }); await sleep(60);
      ok(ev(S.A, 'hit').some((h) => h.id === 'idB') && !ev(S.A, 'hit').some((h) => h.id === 'idC') && !ev(S.A, 'chain').length, 'a wall between two targets blocks the arc');
    }
  }
  // upgraded Wunderwaffe: 700 damage on the arcs too
  await wipe(); await nextRound();
  place('A', -1); place('B', -6); place('C', -11);
  await fire('A', 'wunderwaffe', true);
  ok(ev(S.A, 'hit').length === 2 && ev(S.A, 'hit').every((h) => h.dmg >= 700) && ev(S.B, 'shot').length === 1 && P('A').weapons[0].mag === 4, 'Wunderwaffe DG-3 JZ: damage x2 on every link, 5-round mag');
  // other hitscan weapons never chain
  await wipe(); await nextRound(); place('A', -1); place('B', -6); place('C', -11);
  await fire('A', 'galil');
  ok(!ev(S.A, 'chain').length && !(ev(S.B, 'shot')[0] || {}).chain, 'only the Wunderwaffe chains');
}

// ---------- 4. client ----------
const main = fs.readFileSync('./public/js/main.js', 'utf8'), world = fs.readFileSync('./public/js/world.js', 'utf8'), wjs = fs.readFileSync('./public/js/weapons.js', 'utf8'), audio = fs.readFileSync('./public/js/audio.js', 'utf8'), chr = fs.readFileSync('./public/js/character.js', 'utf8');
{
  const code = main.slice(main.indexOf('let promptTarget'), main.indexOf('function switchTo'));
  const sent = [], el = { style: {}, innerHTML: '' };
  const ctx = { $: () => el, socket: { emit: (e, d) => sent.push([e, d && d.id]) }, me: { x: 0, y: 0, z: 0 }, dead: false, roundLive: () => true, isGg: () => false, isZm: () => true, pts: 9000, mapId: 'outpost', getMap, getOpenDoors: () => [],
    doorDistance: () => 99, loot: { nearest: () => null }, inv: [newWeaponInstance('pistol'), null], slot: 0, PERKS: {}, MYSTERY_BOX: {}, PAP, getStats, myPerks: [], myId: 'me', performance, boxSt: { spotId: 0, state: 'idle', ownerId: null, weaponId: null } };
  ctx.myPoints = () => ctx.pts;
  vm.createContext(ctx); vm.runInContext(code, ctx);
  const prompt = () => { el.innerHTML = ''; vm.runInContext('updatePrompt()', ctx); return el.style.display === 'none' ? '' : el.innerHTML; };
  const press = () => { sent.length = 0; vm.runInContext('interact()', ctx); return sent.map((s) => s.join(':')).join(); };
  [ctx.me.x, ctx.me.z] = front(1.6);
  let p1 = prompt(); ok(p1.includes('Pack-a-Punch ($5000)') && p1.includes('#ff3df7') && press() === 'buyPap:', 'prompt "Pack-a-Punch ($5000)" in magenta; E sends buyPap');
  ctx.pts = 4000; ok(prompt().includes('Pack-a-Punch ($5000)') && prompt().includes('color:#ff5a4d'), 'unaffordable: the prompt turns red'); ctx.pts = 9000;
  ctx.inv = [newWeaponInstance('pistol', 'common', true), null]; p1 = prompt();
  ok(p1.includes('Upgraded Ammo ($2500)') && !p1.includes('Pack-a-Punch') && press() === 'buyPap:', 'holding an upgraded weapon: "Upgraded Ammo ($2500)"');
  ctx.pts = 2000; ok(prompt().includes('color:#ff5a4d'), 'upgraded ammo is red below $2500'); ctx.pts = 9000;
  ctx.inv = [null, null]; ok(prompt() === '', 'empty hands: no prompt');
  ctx.inv = [newWeaponInstance('pistol'), null];
  [ctx.me.x, ctx.me.z] = front(3.6); ok(prompt() === '', 'no prompt out of reach (3.6 m)');
  [ctx.me.x, ctx.me.z] = front(1.6); ctx.dead = true; ok(prompt() === '', 'no prompt while down'); ctx.dead = false;
  ctx.isZm = () => false; ok(prompt() === '', 'no prompt outside Zombies'); ctx.isZm = () => true;
  ctx.mapId = 'compound'; ok(prompt() === '', 'no machine on other maps'); ctx.mapId = 'outpost';
}
{ // HUD: papName in magenta, hotbar, wstats
  const fn = main.slice(main.indexOf('function updateHud()'), main.indexOf('// Phase 8: TDM groups the table by team'));
  const els = {}; const E = (id) => els[id] || (els[id] = { style: {}, classList: { toggle() {}, remove() {} }, textContent: '', innerHTML: '', children: [] });
  const c2 = { $: E, isZm: () => true, hp: 100, maxHp: 100, shield: 0, slot: 0, inv: [newWeaponInstance('ar', 'rare', true), null], RARITY, PAP, getStats, performance, setTimeout };
  c2.wstats = (w) => getStats(w.id, w.rarity, w.pap === true);
  vm.createContext(c2); vm.runInContext(fn + '\nupdateHud();', c2);
  ok(els.wname.textContent === 'Skullpiercer' && els.wname.style.color === '#ff3df7', 'HUD: the upgraded weapon shows its papName in magenta #ff3df7');
  c2.inv = [newWeaponInstance('ar', 'rare'), null]; vm.runInContext('updateHud();', c2);
  ok(els.wname.textContent === 'Rare Assault Rifle' && els.wname.style.color === RARITY.rare.color, 'HUD: a normal weapon keeps "<Rarity> <Name>" in its rarity colour');
  const ws = main.slice(main.indexOf('const wstats ='), main.indexOf('\n', main.indexOf('const wstats =')));
  const c3 = { getStats, _ws: new Map() }; vm.createContext(c3); vm.runInContext(ws + '\nglobalThis.a = wstats({id:"ar",rarity:"common"}); globalThis.b = wstats({id:"ar",rarity:"common",pap:true}); globalThis.c = wstats({id:"ar",rarity:"common",pap:true});', c3);
  ok(c3.a.damage === 14 && c3.b.damage === 28 && c3.b === c3.c && c3.a !== c3.b, 'wstats(w) passes w.pap (separate memo entry per upgrade state)');
  ok(/getStats\(w\.id, 'common', w\.pap === true\)\.name/.test(main) && /myChar\.setWeapon\(w\.id, w\.rarity, st\.draw, w\.pap === true\)/.test(main) && /vm\.cur\.setPap\(/.test(main) && /socket\.on\('chain'/.test(main) && /SFX\.pap\(\)/.test(main), 'source: hotbar papName, setWeapon(pap), viewmodel setPap, chain arcs, SFX.pap wiring');
}
ok(/stations\.pap = g/.test(world) && /M\.papMachine/.test(world) && /PACK-A-PUNCH/.test(world), 'world.js builds the Pack-a-Punch machine from map.papMachine');
{
  const blk = world.slice(world.indexOf('// ---- Phase 9D: Pack-a-Punch machine'), world.indexOf('// ---- Mystery Box: wooden chest'));
  ok(blk.length > 500 && !/PointLight|SpotLight|DirectionalLight|AdditiveBlending|blending|emissive|transparent/.test(blk.replace(/\/\/.*$/gm, '')), 'invariant: the machine has no lights, no emissive / additive / transparent materials');
}
ok(['raygun', 'wunderwaffe', 'thompson', 'galil', 'ppsh', 'hk21'].every((id) => new RegExp(`id === '${id}'`).test(audio)) && /pap\(vol = 1\)/.test(audio), 'audio.js: SFX.shot branches for all 6 new weapons + SFX.pap()');
ok(['raygun', 'wunderwaffe', 'thompson', 'galil', 'ppsh', 'hk21'].every((id) => new RegExp(`\\b${id}: build`).test(wjs) && new RegExp(`\\b${id}: 0\\.`).test(wjs)), 'weapons.js: BUILDERS + FLASH_SCALE entries for all 6 new weapons');
{
  const blk = wjs.slice(wjs.indexOf('// ---------------------------------------------------------------- Phase 9D: Zombies arsenal'), wjs.indexOf('export const BUILDERS'));
  const code = blk.replace(/\/\/.*$/gm, '');
  ok(!/PointLight|SpotLight|DirectionalLight|AdditiveBlending|Sprite|blending/.test(code) && !/PointLight|AdditiveBlending/.test(wjs.slice(wjs.indexOf('setPap(on)'), wjs.indexOf('fire() {'))), 'invariant: new models + setPap add no lights and no additive meshes');
  ok(/setPap\(pap\)/.test(chr) && /curPap/.test(chr), 'character.js: setWeapon(..., pap) re-finishes the held rig');
}

console.log(fails ? `\n${fails} ZOMBIES PAP TEST(S) FAILED` : '\nALL ZOMBIES PAP TESTS PASSED'); process.exit(fails ? 1 : 0);
