// Phase 9C: wall buys, perk machines and the Mystery Box (Zombies on the Outpost arena).
//  1. data + layout (PERKS / MYSTERY_BOX constants, station arrays per map, free + reachable spots, mounted on walls)
//  2. wall buys on the real server (buy, ammo refill, slot replacement, validation)      3. the three perks (+ loss on death and on round start)
//  4. Mystery Box: roll -> ready -> claim, expiry, ownership, relocation after maxRolls, reset on round start, init / roundStart payloads
//  5. client: E prompts / sends (main.js region in a vm), perk badge + Speed Cola wiring, SFX, no lights / additive meshes in the station code
import fs from 'fs'; import vm from 'vm';
const realNow = Date.now.bind(Date); let off = 0; Date.now = () => realNow() + off;   // fake clock
process.env.PORT = '0'; process.env.BF_MODE = 'zombies'; process.env.BF_TEST = '1';
await import('./server/index.js');
const io = globalThis.__io, T = globalThis.__bfTest;
const { MAPS, setOpenDoors, getMap } = await import('./shared/map.js');
const { blocked, C } = await import('./shared/movement.js');
const { MATCH, PERKS, MYSTERY_BOX, WEAPONS, WEAPON_IDS, ZOMBIES, getStats, reloadTime, newWeaponInstance } = await import('./shared/weapons.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adv = async (ms) => { off += ms; await sleep(90); };
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const ev = (s, name) => s.log.filter((l) => l[0] === name).map((l) => l[1]);
const M = MAPS.outpost;

// ---------- 1. data + layout ----------
ok(JSON.stringify(PERKS) === JSON.stringify({
  jugg: { id: 'jugg', name: 'Juggernog', cost: 2500, color: '#ef4444', maxHp: 250 },
  speed: { id: 'speed', name: 'Speed Cola', cost: 3000, color: '#22c55e', reloadMul: 0.5 },
  mule: { id: 'mule', name: 'Mule Kick', cost: 4000, color: '#eab308', slots: 3 } }), 'PERKS: jugg 2500 / 250 HP, speed 3000 / x0.5 reload, mule 4000 / 3 slots');
ok(MYSTERY_BOX.cost === 950 && MYSTERY_BOX.rollMs === 3200 && MYSTERY_BOX.claimWindowMs === 8000 && MYSTERY_BOX.movesAfterRolls.join() === '5,9', 'MYSTERY_BOX constants');
ok(['compound', 'symmetry'].every((id) => ['wallBuys', 'perkMachines', 'boxSpots'].every((k) => Array.isArray(MAPS[id][k]) && MAPS[id][k].length === 0)), 'other maps have empty station arrays');
ok(M.wallBuys.length === 5 && M.perkMachines.length === 3 && M.boxSpots.length === 4, 'outpost: 5 wall buys, 3 perk machines, 4 box spots');
ok(M.wallBuys.every((w) => WEAPONS[w.weaponId] && w.cost > 0 && w.ammoCost === w.cost / 2 && [0, 1, 2].includes(w.zone) && ['id', 'x', 'y', 'z', 'yaw', 'weaponId', 'cost', 'ammoCost'].every((k) => k in w)), 'wall buys: valid weapons, ammo = half price, zones 0-2');
const wb = Object.fromEntries(M.wallBuys.map((w) => [w.weaponId, w]));
ok(wb.shotgun.cost === 500 && wb.shotgun.ammoCost === 250 && wb.smg.cost === 750 && wb.burst_ar.cost === 1000 && wb.ar.cost === 1250 && wb.auto_shotgun.cost === 1400 && wb.auto_shotgun.ammoCost === 700, 'wall buy prices (shotgun 500/250 ... auto_shotgun 1400/700)');
ok(M.perkMachines.map((p) => `${p.perkId}:${p.zone}`).join() === 'jugg:1,speed:2,mule:3' && M.perkMachines.every((p) => PERKS[p.perkId]), 'perk machines: jugg in zone 1, speed in zone 2, mule in zone 3');
ok(M.boxSpots.map((b) => b.id).join() === '0,1,2,3' && M.boxSpots.map((b) => b.zone).join() === '0,1,2,3', '4 box spots, one per zone, ids 0..3 (spot 0 = courtyard)');
const ids = [...M.wallBuys, ...M.perkMachines].map((s) => s.id); ok(new Set(ids).size === ids.length, 'station ids are unique');

const stand = (st) => [st.x + Math.sin(st.yaw) * 1.6, st.z + Math.cos(st.yaw) * 1.6];
const all = [...M.wallBuys, ...M.perkMachines, ...M.boxSpots];
ok(all.every((s) => Math.abs(s.x) < M.BOUNDS && Math.abs(s.z) < M.BOUNDS && s.y === 0), 'every station is inside the arena bounds');
ok(all.every((s) => { const [x, z] = stand(s); return !blocked(x, z, 0, C.STAND_H, 'outpost'); }), 'the spot 1.6 m in front of every station is free floor');
ok(M.wallBuys.every((s) => blocked(s.x - Math.sin(s.yaw) * 0.25, s.z - Math.cos(s.yaw) * 0.25, 0, C.STAND_H, 'outpost')), 'wall plaques hang flush on a wall (solid just behind them)');
const rectOf = (s, w, d) => { const sw = Math.abs(Math.sin(s.yaw)) > 0.5; return { x: s.x, z: s.z, w: sw ? d : w, d: sw ? w : d }; };
const overlap = (a, b) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 - 0.01 && Math.abs(a.z - b.z) < (a.d + b.d) / 2 - 0.01;
ok([...M.perkMachines, ...M.boxSpots].every((s) => !M.boxes.some((b) => b.y0 < 2.4 && overlap(rectOf(s, 1.5, 0.9), b)) && !M.ramps.some((r) => overlap(rectOf(s, 1.5, 0.9), r))), 'cabinets and chests (1.5 x 0.9 m) do not intersect any box or ramp');
{ // every stand-up spot is reachable on foot once all doors are open
  setOpenDoors(['A', 'B', 'C', 'D']);
  const free = (x, z) => Math.abs(x) < 75 && Math.abs(z) < 75 && !blocked(x, z, 0, C.STAND_H, 'outpost');
  const start = [M.spawns[0].x, M.spawns[0].z], seen = new Set([start.join()]), q = [start];
  while (q.length) { const [x, z] = q.pop(); for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = `${x + dx},${z + dz}`; if (!seen.has(k) && free(x + dx, z + dz)) { seen.add(k); q.push([x + dx, z + dz]); } } }
  const reach = (x, z) => [-1, 0, 1].some((dx) => [-1, 0, 1].some((dz) => seen.has(`${Math.round(x) + dx},${Math.round(z) + dz}`)));
  ok(all.every((s) => reach(...stand(s))), 'all 12 station spots are reachable from the spawn with every door open');
  setOpenDoors([]);
}

// ---------- server helpers ----------
const S = {}; const P = (n) => T.players.get('id' + n);
const join = async (n) => { S[n] = io.connect('id' + n); S[n].send('join', { name: n }); await sleep(40); };
const tp = (n, x, z, y = 0) => Object.assign(P(n).state, { x, y, z });          // the server's distance checks read p.state
const at = (n, st) => tp(n, ...stand(st));
const far = (n, st) => tp(n, st.x + Math.sin(st.yaw) * 3.6, st.z + Math.cos(st.yaw) * 3.6);
const send = async (n, e, d) => { S[n].send(e, d); await sleep(40); };
const setPts = (n, v) => T.addPoints(P(n), v - P(n).points);
const wipe = async () => { for (const p of T.players.values()) if (!p.dead) T.eliminate(p, p, null, false); await adv(100); };
const nextRound = async () => { await adv(MATCH.intermissionMs + 500); await sleep(60); };
const mark = (...ns) => ns.forEach((n) => { S[n].log.length = 0; });

await join('A'); await join('B'); await join('C');
ok(T.match.mode === 'zombies' && T.match.mapId === 'outpost' && ev(S.A, 'init')[0].box.spotId === 0 && ev(S.A, 'init')[0].box.state === 'idle', 'zombies on outpost; init carries the idle box at spot 0');
ok(ev(S.A, 'init')[0].perks.length === 0, 'init carries an empty perk list');

// ---------- 2. wall buys ----------
const W0 = wb.shotgun, W1 = wb.smg;
at('A', W0); mark('A', 'B');
setPts('A', 400); await send('A', 'buyWall', { id: W0.id });
ok(P('A').points === 400 && P('A').weapons[1] === null && ev(S.A, 'toast').includes('Not enough points'), 'wall buy: 400 < 500 is rejected, nothing deducted');
setPts('A', 500); mark('A', 'B');
far('A', W0); await send('A', 'buyWall', { id: W0.id });
ok(P('A').points === 500 && P('A').weapons[1] === null, 'out of reach (3.6 m): rejected');
at('A', W0); P('A').dead = true; await send('A', 'buyWall', { id: W0.id }); P('A').dead = false;
ok(P('A').points === 500, 'a downed player cannot buy');
await send('A', 'buyWall', { id: 'nope' }); S.A.send('buyWall'); S.A.send('buyWall', null); await send('A', 'buyWall', { id: W1.id });
ok(P('A').points === 500, 'unknown id, empty payload and a far plaque are rejected');
mark('A', 'B');
await send('A', 'buyWall', { id: W0.id });
const a = P('A');
ok(a.points === 0 && a.weapons[1] && a.weapons[1].id === 'shotgun' && a.weapons[1].rarity === 'common' && a.slot === 1 && a.weapons[0].id === 'pistol', 'purchase: $500 deducted, Common shotgun in the empty slot 2, switched to it, pistol kept');
const sg = a.weapons[1];
ok(sg.mag === getStats('shotgun').mag && sg.reserve === WEAPONS.shotgun.reserve, 'the new weapon comes with a full magazine + reserve');
ok(ev(S.A, 'inv').at(-1).weapons[1].id === 'shotgun' && ev(S.A, 'inv').at(-1).slot === 1 && ev(S.A, 'points').at(-1).points === 0 && ev(S.A, 'scores').length > 0 && ev(S.A, 'toast').some((t) => /shotgun/i.test(t)), 'inv + points + scores + toast are emitted');
ok(ev(S.B, 'points').some((p) => p.id === 'idA' && p.points === 0) && ev(S.B, 'weapon').some((w) => w.id === 'idA' && w.w === 'shotgun'), 'the others learn the new points and the weapon in hand');

// ammo refill (the same plaque while holding the gun)
sg.mag = 1; sg.reserve = 3; setPts('A', 200); mark('A');
await send('A', 'buyWall', { id: W0.id });
ok(a.points === 200 && sg.mag === 1 && ev(S.A, 'toast').includes('Not enough points'), 'ammo refill: 200 < 250 is rejected');
setPts('A', 300); mark('A');
await send('A', 'buyWall', { id: W0.id });
ok(a.points === 50 && sg.mag === getStats('shotgun').mag && sg.reserve === WEAPONS.shotgun.reserve && a.weapons[1] === sg, 'ammo refill: $250 charged (not 500), mag + reserve back to full, same weapon');
const inv2 = ev(S.A, 'inv').at(-1);
ok(inv2.keepState === true && inv2.weapons[1].mag === sg.mag && inv2.weapons[1].reserve === sg.reserve && ev(S.A, 'points').at(-1).points === 50, 'refill emits inv (keepState) + points');
setPts('A', 300); mark('A');
await send('A', 'buyWall', { id: W0.id });
ok(a.points === 300 && ev(S.A, 'toast').includes('Ammo already full'), 'a full gun is not charged for ammo');
// a held pistol is not buyable but ammo for it is not on any plaque: buying another gun fills slots; with all slots full the weapon in hand is replaced
setPts('A', 750); at('A', W1); mark('A');
await send('A', 'buyWall', { id: W1.id });
ok(a.points === 0 && a.weapons.length === 2 && a.weapons[0].id === 'pistol' && a.weapons[1].id === 'smg' && a.slot === 1, 'both slots full: the SMG replaces the weapon in hand (slot 2), the pistol is untouched');

// ---------- 3. perks ----------
const [PJ, PS, PM] = ['jugg', 'speed', 'mule'].map((id) => M.perkMachines.find((p) => p.perkId === id));
at('A', PJ); setPts('A', 2000); mark('A', 'B');
await send('A', 'buyPerk', { id: PJ.id });
ok(a.points === 2000 && !a.perks.has('jugg') && ev(S.A, 'toast').includes('Not enough points'), 'Juggernog: 2000 < 2500 is rejected');
setPts('A', 2600); far('A', PJ); await send('A', 'buyPerk', { id: PJ.id });
ok(a.points === 2600 && a.perks.size === 0, 'out of reach: rejected');
at('A', PJ); a.dead = true; await send('A', 'buyPerk', { id: PJ.id }); a.dead = false; await send('A', 'buyPerk', { id: 'nope' }); await send('A', 'buyPerk', { id: M.perkMachines[1].id });
ok(a.points === 2600 && a.perks.size === 0, 'a downed player / unknown id / a far machine cannot buy');
a.hp = 40; mark('A', 'B');
await send('A', 'buyPerk', { id: PJ.id });
ok(a.points === 100 && a.perks.has('jugg') && a.maxHp === 250 && a.hp === 250, 'Juggernog: $2500 deducted, maxHp 250 and HP filled to 250');
ok(JSON.stringify(ev(S.A, 'perks').at(-1)) === JSON.stringify({ perks: ['jugg'], maxHp: 250, maxSlots: 2 }) && ev(S.A, 'vitals').at(-1).hp === 250 && ev(S.A, 'inv').length > 0 && ev(S.A, 'points').at(-1).points === 100 && ev(S.A, 'scores').length > 0,
  'perks { perks, maxHp, maxSlots } + vitals + inv + points + scores are emitted');
setPts('A', 3000); await send('A', 'buyPerk', { id: PJ.id });
ok(a.points === 3000 && a.perks.size === 1, 'a perk is bought only once');
a.hp = 100; a.lastHurtAt = Date.now() - 5000; await adv(1500);
ok(a.hp > 100 && a.hp <= 250, 'passive regeneration now heals toward the 250 cap');

// Speed Cola: reload takes half as long (server)
at('A', PS); setPts('A', 3000); await send('A', 'buyPerk', { id: PS.id });
ok(a.perks.has('speed') && a.points === 0 && a.perks.size === 2 && a.maxHp === 250, 'Speed Cola: $3000 deducted; Juggernog is kept');
const dur = (n) => { const q = P(n), W = q.weapons[q.slot]; W.mag = 1; q.reloadEnd = 0; q.nextFire = 0; S[n].send('reload'); const d = q.reloadEnd - Date.now(); q.reloadEnd = 0; return d; };
a.slot = 0; const base = reloadTime(getStats('pistol'), 1) * 1000;
const speedDur = dur('A'); P('B').slot = 0;
const plainDur = dur('B');
ok(Math.abs(plainDur - base) < 5 && Math.abs(speedDur - base * PERKS.speed.reloadMul) < 5, `reload duration: ${plainDur} ms plain, ${speedDur} ms with Speed Cola (x${PERKS.speed.reloadMul})`);

// Mule Kick: 3 slots
at('A', PM); setPts('A', 4000); mark('A');
await send('A', 'buyPerk', { id: PM.id });
ok(a.perks.has('mule') && a.maxSlots === 3 && a.weapons.length === 3 && a.weapons[2] === null && a.points === 0, 'Mule Kick: $4000 deducted, maxSlots 3, a third (empty) weapon slot');
ok(ev(S.A, 'perks').at(-1).maxSlots === 3 && ev(S.A, 'inv').at(-1).weapons.length === 3 && [...ev(S.A, 'perks').at(-1).perks].sort().join() === 'jugg,mule,speed', 'perks + inv events carry the 3 slots and all three perks');
at('A', wb.burst_ar); setPts('A', 1000); await send('A', 'buyWall', { id: wb.burst_ar.id });
ok(a.weapons[2] && a.weapons[2].id === 'burst_ar' && a.weapons[0].id === 'pistol' && a.weapons[1].id === 'smg' && a.slot === 2, 'a wall buy now fills the third slot');
// the mule slot is usable by B too (own machine purchase is independent)
ok(P('B').perks.size === 0 && P('B').maxSlots === 2 && P('B').maxHp === 100, 'perks are per player');

// loss on death
mark('A', 'B');
T.eliminate(a, a, null, false); await sleep(40);
ok(a.perks.size === 0 && a.maxHp === 100 && a.maxSlots === 2 && a.weapons.length === 2 && a.slot < 2, 'death: all perks lost, maxHp 100, maxSlots 2, the Mule slot is gone');
ok(JSON.stringify(ev(S.A, 'perks').at(-1)) === JSON.stringify({ perks: [], maxHp: 100, maxSlots: 2 }) && ev(S.A, 'inv').at(-1).weapons.length === 2, 'death emits an empty perks event + a 2-slot inv');
ok(a.dead && !T.match.openDoors.size && T.match.phase === 'live', 'the round goes on while B and C are alive');
await send('A', 'buyPerk', { id: PJ.id }); setPts('A', 9999); await send('A', 'buyPerk', { id: PJ.id });
ok(!a.perks.has('jugg') && a.points === 9999, 'a downed player cannot buy perks (no respawn in Zombies)');

// ---------- 4. Mystery Box ----------
const box = T.box, SP = M.boxSpots;
ok(box.spotId === 0 && box.state === 'idle' && box.maxRolls === 6 && box.rolls === 0 && box.ownerId === null && box.weaponId === null, 'box starts idle at spot 0 (maxRolls 6)');
const b = P('B'), c = P('C');
at('B', SP[0]); setPts('B', 900); mark('B', 'C');
await send('B', 'useBox');
ok(b.points === 900 && box.state === 'idle' && ev(S.B, 'toast').includes('Not enough points'), 'Mystery Box: 900 < 950 is rejected');
far('B', SP[0]); setPts('B', 2000); await send('B', 'useBox');
ok(b.points === 2000 && box.state === 'idle', 'out of reach: rejected');
at('C', SP[1]); setPts('C', 2000); await send('C', 'useBox');
ok(c.points === 2000 && box.state === 'idle', 'standing at an inactive spot does nothing');
at('B', SP[0]); mark('B', 'C');
await send('B', 'useBox');
ok(b.points === 1050 && box.state === 'rolling' && box.ownerId === 'idB' && box.readyAt - Date.now() > 3000 && box.readyAt - Date.now() <= MYSTERY_BOX.rollMs && box.weaponId && box.weaponId !== 'pistol' && WEAPON_IDS.includes(box.weaponId),
  'useBox: $950 deducted, rolling, owner = B, a non-pistol weapon is picked');
const roll = ev(S.C, 'boxState').at(-1);
ok(roll && roll.state === 'rolling' && roll.ownerId === 'idB' && roll.spotId === 0 && roll.weaponId === null, 'boxState is broadcast while rolling WITHOUT revealing the weapon');
at('C', SP[0]); await send('C', 'useBox'); await send('C', 'claimBox'); await send('B', 'claimBox');
ok(c.points === 2000 && b.points === 1050 && box.state === 'rolling' && b.weapons.every((w) => !w || w.id !== box.weaponId), 'a rolling box cannot be bought again or claimed');
const picked = box.weaponId;
await adv(MYSTERY_BOX.rollMs + 200);
ok(box.state === 'ready' && box.expiresAt > Date.now() && box.expiresAt - Date.now() <= MYSTERY_BOX.claimWindowMs, 'after rollMs the tick moves the box to ready with a claim window');
const rdy = ev(S.C, 'boxState').at(-1);
ok(rdy.state === 'ready' && rdy.weaponId === picked && rdy.ownerId === 'idB' && rdy.expiresAt === box.expiresAt, 'boxState ready reveals the weapon + owner + expiry to everybody');
mark('B', 'C');
await send('C', 'claimBox');
ok(box.state === 'ready' && c.weapons.every((w) => !w || w.id !== picked || w.id === 'pistol'), 'only the owner can claim');
far('B', SP[0]); await send('B', 'claimBox'); at('B', SP[0]);
ok(box.state === 'ready', 'the owner out of reach cannot claim');
await send('B', 'claimBox');
ok(box.state === 'idle' && box.ownerId === null && box.weaponId === null && box.rolls === 1 && box.spotId === 0, 'claim: back to idle, rolls 1, same spot');
ok(b.weapons.some((w) => w && w.id === picked && w.rarity === 'common') && b.weapons[b.slot].id === picked, 'the Common weapon is in the slots and in hand');
ok(ev(S.B, 'inv').at(-1).weapons.some((w) => w && w.id === picked) && ev(S.C, 'boxState').at(-1).state === 'idle' && ev(S.C, 'boxState').at(-1).weaponId === null, 'inv for the owner, boxState idle for everybody');
// a claim with all slots full replaces the weapon in hand
ok(b.weapons.length === 2 && b.weapons.every(Boolean), 'B now holds 2 guns (all slots full)');

// the weapon pool never contains the pistol
{ const seen = new Set(); for (let i = 0; i < 60; i++) { b.points = 5000; at('B', SP[0]); box.state = 'idle'; await send('B', 'useBox'); seen.add(box.weaponId); box.state = 'idle'; box.ownerId = null; box.weaponId = null; box.rolls = 1; }
  ok(seen.size > 5 && !seen.has('pistol') && [...seen].every((w) => WEAPON_IDS.includes(w)), `60 rolls produced ${seen.size} different weapons, never the pistol`); }
box.state = 'idle'; box.ownerId = null; box.weaponId = null; box.readyAt = box.expiresAt = 0; box.rolls = 1;

// unclaimed -> expires, no refund
setPts('B', 3000); at('B', SP[0]); mark('B', 'C');
await send('B', 'useBox'); await adv(MYSTERY_BOX.rollMs + 200);
ok(box.state === 'ready' && b.points === 2050, 'second roll is ready');
await adv(MYSTERY_BOX.claimWindowMs + 300);
ok(box.state === 'idle' && box.ownerId === null && box.weaponId === null && box.rolls === 1 && b.points === 2050, 'unclaimed for 8 s: the box closes (rolls unchanged, no refund)');
const cl = ev(S.C, 'boxState').at(-1); ok(cl.state === 'idle' && cl.weaponId === null && cl.ownerId === null, 'the expiry is broadcast');
await send('B', 'claimBox'); ok(box.state === 'idle' && box.rolls === 1, 'claiming after expiry does nothing');

// relocation after maxRolls claimed rolls
mark('B', 'C'); b.points = 100000;
const hop = [];
for (let i = 0; i < 5; i++) {
  const sp = SP[box.spotId]; at('B', sp);
  await send('B', 'useBox'); await adv(MYSTERY_BOX.rollMs + 200); await send('B', 'claimBox'); hop.push([box.spotId, box.rolls, box.state]);
}
ok(hop.slice(0, 4).every((h, i) => h[0] === 0 && h[1] === i + 2 && h[2] === 'idle'), `rolls 2..5 stay on spot 0 (${hop.map((h) => h[1]).join(',')})`);
ok(box.spotId !== 0 && box.rolls === 0 && box.state === 'idle' && SP.some((s) => s.id === box.spotId), `the 6th claim moves the box to spot ${box.spotId} and resets rolls`);
ok(ev(S.C, 'toast').includes('Mystery Box moved!') && ev(S.B, 'toast').includes('Mystery Box moved!') && ev(S.C, 'boxState').at(-1).spotId === box.spotId, '"Mystery Box moved!" toast + boxState with the new spot reach everybody');
const oldSpot = SP[0], newSpot = SP[box.spotId], pts0 = b.points;
at('B', oldSpot); await send('B', 'useBox');
ok(b.points === pts0 && box.state === 'idle', 'the old spot no longer sells boxes');
at('B', newSpot); await send('B', 'useBox');
ok(b.points === pts0 - 950 && box.state === 'rolling' && box.spotId === newSpot.id, 'the new spot works');
await adv(MYSTERY_BOX.rollMs + 200); await send('B', 'claimBox'); ok(box.state === 'idle' && box.rolls === 1, 'and a claim there counts from 1 again');
// the owner going down or leaving closes a ready box
at('B', newSpot); await send('B', 'useBox'); await adv(MYSTERY_BOX.rollMs + 200);
ok(box.state === 'ready', 'ready again'); const bp = b.points;
io.disconnect('idB'); await adv(200);
ok(box.state === 'idle' && box.ownerId === null && !T.players.has('idB'), 'the owner leaving closes the box');

// ---------- round start: everything resets ----------
await join('D'); const d = P('D');
at('D', PJ); setPts('D', 9000); await send('D', 'buyPerk', { id: PJ.id }); at('D', PM); await send('D', 'buyPerk', { id: PM.id });
const sp2 = SP[box.spotId]; at('D', sp2); await send('D', 'useBox'); await adv(MYSTERY_BOX.rollMs + 200);
ok(d.perks.size === 2 && d.maxHp === 250 && d.maxSlots === 3 && box.state === 'ready' && box.spotId !== 0, 'D owns Juggernog + Mule Kick and a ready box at a relocated spot');
mark('C', 'D');
S.D.send('adminCmd', { cmd: 'limpan' }); await sleep(40);
await nextRound();
const rs = ev(S.D, 'roundStart').at(-1);
ok(rs && rs.box && rs.box.spotId === 0 && rs.box.state === 'idle' && rs.box.rolls === 0 && rs.box.ownerId === null && rs.box.weaponId === null && box.spotId === 0 && box.state === 'idle' && box.rolls === 0, 'roundStart: the Mystery Box is back at spot 0, idle, rolls 0 (and is in the payload)');
ok(d.perks.size === 0 && d.maxHp === 100 && d.maxSlots === 2 && d.weapons.length === 2 && d.hp === 100, 'round start clears perks, maxHp 100, 2 slots, full 100 HP');
ok(JSON.stringify(ev(S.D, 'perks').at(-1)) === JSON.stringify({ perks: [], maxHp: 100, maxSlots: 2 }) && ev(S.D, 'respawn').at(-1).maxHp === 100 && ev(S.D, 'respawn').at(-1).maxSlots === 2, 'the clients are told (perks event + respawn payload)');
ok(c.points === ZOMBIES.startPoints && d.points === ZOMBIES.startPoints && !c.dead && !a.dead, 'points reset to 500, the downed player is back');
await join('L');
ok(ev(S.L, 'init')[0].box.spotId === 0 && ev(S.L, 'init')[0].box.state === 'idle', 'a late joiner gets the box in init');
// stations only work in Zombies
await wipe();
for (const n of ['C', 'D', 'L']) S[n].send('voteMode', { id: 'ffa' });
await nextRound();
ok(T.match.mode === 'ffa', 'switched to FFA');
const cc = P('C'); cc.points = 99999; at('C', W0); const before = JSON.stringify(cc.weapons); await send('C', 'buyWall', { id: W0.id }); await send('C', 'buyPerk', { id: PJ.id }); await send('C', 'useBox'); await send('C', 'claimBox');
ok(JSON.stringify(cc.weapons) === before && cc.perks.size === 0 && box.state === 'idle', 'wall buys / perks / the box are ignored outside Zombies');

// ---------- 5. client ----------
const main = fs.readFileSync('./public/js/main.js', 'utf8'), world = fs.readFileSync('./public/js/world.js', 'utf8'), html = fs.readFileSync('./public/index.html', 'utf8');
const code = main.slice(main.indexOf('let promptTarget'), main.indexOf('function switchTo'));
const sent = [], el = { style: {}, innerHTML: '' };
const ctx = { $: () => el, socket: { emit: (e, d) => sent.push([e, d && d.id]) }, me: { x: 0, y: 0, z: 0 }, dead: false, roundLive: () => true, isGg: () => false, isZm: () => true, pts: 5000, mapId: 'outpost', getMap, getOpenDoors: () => [],
  doorDistance: () => 99, loot: { nearest: () => null }, inv: [newWeaponInstance('pistol'), null], slot: 0, PERKS, MYSTERY_BOX, getStats, myPerks: [], myId: 'me', performance,
  boxSt: { spotId: 0, state: 'idle', ownerId: null, weaponId: null } };
ctx.myPoints = () => ctx.pts;
vm.createContext(ctx); vm.runInContext(code, ctx);
const prompt = () => { el.innerHTML = ''; vm.runInContext('updatePrompt()', ctx); return el.style.display === 'none' ? '' : el.innerHTML; };
const go = (st) => { [ctx.me.x, ctx.me.z] = stand(st); };
const press = () => { sent.length = 0; vm.runInContext('interact()', ctx); return sent.map((s) => s.join(':')).join(); };
go(W0); const sgName = getStats('shotgun').name;
ok(prompt().includes(`Buy ${sgName} ($500)`) && !prompt().includes('Refill'), 'wall buy prompt: "Buy <weapon> ($cost)"');
ok(press() === `buyWall:${W0.id}`, 'E sends buyWall { id }');
ctx.pts = 400; ok(prompt().includes('color:#ff5a4d'), 'unaffordable prompt is tinted red'); ctx.pts = 5000;
ctx.inv = [newWeaponInstance('pistol'), newWeaponInstance('shotgun')];
ok(prompt().includes('Refill Ammo ($250)') && !prompt().includes('Buy'), 'holding the weapon: "Refill Ammo ($ammoCost)"');
ctx.inv = [newWeaponInstance('pistol'), null];
go(PJ); ok(prompt().includes('Buy Juggernog ($2500)') && prompt().includes(PERKS.jugg.color) && press() === `buyPerk:${PJ.id}`, 'perk prompt + E sends buyPerk { id }');
ctx.pts = 2000; ok(prompt().includes('color:#ff5a4d'), 'perk prompt turns red when unaffordable'); ctx.pts = 5000;
ctx.myPerks = ['jugg']; ok(prompt() === '', 'an owned perk gives no prompt'); ctx.myPerks = [];
go(SP[0]); ok(prompt().includes('Buy Mystery Box $950') && press() === 'useBox:', 'box prompt "Buy Mystery Box $950" + E sends useBox');
ctx.boxSt = { spotId: 0, state: 'rolling', ownerId: 'me', weaponId: null }; ok(prompt() === 'Rolling...' && press() === '', 'rolling: "Rolling..." and E does nothing');
ctx.boxSt = { spotId: 0, state: 'ready', ownerId: 'me', weaponId: 'dmr' }; ok(prompt().includes(`Take ${getStats('dmr').name}`) && press() === 'claimBox:', 'ready (mine): "Take <weapon>" + E sends claimBox');
ctx.boxSt = { spotId: 0, state: 'ready', ownerId: 'other', weaponId: 'dmr' }; ok(!prompt().includes('Take') && press() === '', 'somebody else\'s ready box cannot be taken');
ctx.boxSt = { spotId: 2, state: 'idle', ownerId: null, weaponId: null }; ok(prompt() === '', 'no prompt at an inactive spot');
ctx.boxSt = { spotId: 0, state: 'idle', ownerId: null, weaponId: null };
ctx.me.x = SP[0].x + 5; ok(prompt() === '', 'no prompt out of reach'); go(W0); ctx.dead = true; ok(prompt() === '', 'no prompt while down'); ctx.dead = false;
go(W0); ctx.isZm = () => false; ok(prompt() === '', 'no station prompts outside Zombies'); ctx.isZm = () => true;

ok(/const reloadMul = \(\) => \(myPerks\.includes\('speed'\) \? PERKS\.speed\.reloadMul : 1\)/.test(main) && (main.match(/reloadMul\(\)/g) || []).length >= 2, 'client applies the Speed Cola multiplier to its own reload + reload bar');
ok(/socket\.on\('perks'/.test(main) && /socket\.on\('boxState'/.test(main) && /world\.updateBox\(/.test(main) && (main.match(/setBox\(/g) || []).length >= 3 && /\$\('perks'\)/.test(main) && /id="perks"/.test(html) && /#perks \.perk/.test(html), 'perks / boxState handlers, world.updateBox, #perks badges (HUD + CSS)');
ok(/SFX\.buy\(\)/.test(main) && (main.match(/SFX\.crate\(\)/g) || []).length >= 2, 'SFX.buy() / SFX.crate() are played');
{ // badges rendered from the perk list
  const badges = []; const box = { style: {}, innerHTML: '', appendChild: (x) => badges.push(x) };
  const fn = main.slice(main.indexOf('function renderPerks'), main.indexOf('function setBox'));
  const c2 = { $: () => box, PERKS, document: { createElement: () => ({ style: {} }) }, myPerks: ['jugg', 'speed'], maxHp: 100 };
  vm.createContext(c2); vm.runInContext(fn + '\nrenderPerks();', c2);
  ok(badges.length === 2 && badges[0].textContent === 'Juggernog' && badges[1].textContent === 'Speed Cola' && box.style.display === 'flex', 'renderPerks: one badge per owned perk, container shown');
  c2.myPerks = []; vm.runInContext('renderPerks()', c2); ok(box.style.display === 'none', 'no perks: badge row hidden');
}
const st = world.slice(world.indexOf('function buildStations'), world.indexOf('// Show the chest at the active spot'));
ok(st.length > 500 && !/PointLight|SpotLight|DirectionalLight|AdditiveBlending|Sprite|SpriteMaterial|PointsMaterial/.test(st), 'invariant: no lights and no additive / glow meshes in the station meshes');
ok(/emissive: perk\.color/.test(st) && /updateBox/.test(world) && /outline/.test(st), 'perk sign = static emissive material; chest + base outlines + updateBox');

console.log(fails ? `\n${fails} ZOMBIES STATION TEST(S) FAILED` : '\nALL ZOMBIES STATION TESTS PASSED'); process.exit(fails ? 1 : 0);
