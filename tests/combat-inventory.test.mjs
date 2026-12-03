// Phase 5 server tests (real server/index.js against stub express / socket.io, fake clock, fake clients):
//  1. "Assist counts as kill": >= 75 % of the damage + someone else lands the final blow => full kill for BOTH; below 75 % or
//     outside the 30 s window => only the finisher. Kill event carries { assist }, scores / kill counts follow.
//  2. Heal slot: healing items are NOT applied on walk-over, are picked up with E (interact), stack to 3, swap on a different type,
//     are used with `useHeal` (never wasted at full health/shield, 700 ms cooldown), drop on death. Ammo packs still auto-pickup.
const realNow = Date.now.bind(Date); let off = 0; Date.now = () => realNow() + off;      // fake clock
const realRandom = Math.random; let forced = null; Math.random = () => (forced === null ? realRandom() : forced);
process.env.PORT = '0';
await import('./server/index.js');
const io = globalThis.__io;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adv = async (ms) => { off += ms; await sleep(90); };
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const ev = (s, name) => s.log.filter((l) => l[0] === name).map((l) => l[1]);

const N = ['A', 'B', 'C'], S = {}, epoch = {};
for (const n of N) { S[n] = io.connect('id' + n); S[n].send('join', { name: n }); epoch[n] = 0; }
await sleep(60);
const crates = ev(S.A, 'init')[0].crates;
const track = () => { for (const n of N) for (const l of S[n].log) if ((l[0] === 'respawn' || l[0] === 'correct') && l[1].epoch > epoch[n]) epoch[n] = l[1].epoch; };
const place = (n, x, y, z) => { track(); S[n].send('state', { x, y, z, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, crouch: false, grounded: true, e: epoch[n] }); };
const stand = async (n, x, y, z) => { await adv(2500); place(n, x, y, z); await adv(60); };      // legal teleport (movement sanity needs elapsed time)
// corridor x=50, z in [-20,0] is free of map geometry. Shooters aim at head height (eye 1.55 = pistol headshot = 38 dmg).
const X = 50, ZA = -5, ZB = -8, ZC = -11;
const fireAt = async (shooter, z, dirz, n = 1) => { for (let i = 0; i < n; i++) { S[shooter].send('fire', { o: [X, 1.55, z], d: [0, 0, dirz], seed: 11 + i, t: Date.now(), ads: false }); await adv(170); } };
const scoreOf = (id) => ev(S.A, 'scores').at(-1).find((r) => r.id === id);
const lastKill = () => ev(S.A, 'kill').at(-1);
const setup = async () => { await stand('A', X, 0, ZA); place('B', X, 0, ZB); place('C', X, 0, ZC); await adv(60); };   // A at -5, B at -8, C at -11 (C shoots +z)

// ================= 1. assist counts as kill =================
await adv(3000); await setup();
await fireAt('A', ZA, -1, 3);                                   // A: 3 headshots = 114 of B's 150 (shield 50 + hp 100) -> B at 36 HP
ok(ev(S.A, 'hit').filter((h) => !h.kill).length === 3, 'A landed 3 headshots on B (B at 36 HP)');
ok(scoreOf('idA').kills === 0, 'no kill yet');
await fireAt('C', ZC, +1, 1);                                   // C finishes B (steals the kill)
let k = lastKill();
ok(k && k.killer === 'idC' && k.victim === 'idB', 'C is the finisher');
ok(k.assist && k.assist.id === 'idA' && k.assist.name === 'A' && k.assist.share === 76, `kill event names the assister with their share (${JSON.stringify(k.assist)})`);
ok(scoreOf('idC').kills === 1 && scoreOf('idA').kills === 1, 'finisher AND assister each get a full kill');
ok(scoreOf('idB').deaths === 1, 'victim dies once (no double death)');
ok(ev(S.A, 'kill').length === 1 && ev(S.B, 'kill').length === 1, 'kill event broadcast to everyone, once');
ok(!ev(S.A, 'hit').some((h) => h.kill), 'assister got no kill hit-marker (the pop-up is client side)');

// below the threshold: A deals 76 of 150 = 51 %  -> no assist
await adv(3300); await setup();
const kA = scoreOf('idA').kills;
await fireAt('A', ZA, -1, 2);                                   // 76
await fireAt('C', ZC, +1, 2);                                   // 76 (overkill ignored)
k = lastKill();
ok(k.victim === 'idB' && k.killer === 'idC' && k.assist === null, 'A dealt 51 % -> no assist credit');
ok(scoreOf('idA').kills === kA && scoreOf('idC').kills === 2, 'only the finisher scored');

// 75 % boundary: 120 of 150 is exactly... (not reachable with 38 dmg shots) -> use body shots to hit exactly: skipped; window test instead
// outside the 30 s window: A's damage expires
await adv(3300); await setup();
await fireAt('A', ZA, -1, 3);                                   // 114
await adv(31000); place('B', X, 0, ZB); place('A', X, 0, ZA); place('C', X, 0, ZC); await adv(60);
await fireAt('C', ZC, +1, 1);
k = lastKill();
ok(k.victim === 'idB' && k.killer === 'idC' && k.assist === null, 'damage older than 30 s no longer counts for an assist');

// the finisher who did most of the damage is simply the killer (no assist entry for themselves)
await adv(3300); await setup();
await fireAt('A', ZA, -1, 4);
k = lastKill();
ok(k.killer === 'idA' && k.assist === null, 'killer who dealt the damage gets a normal kill, no self-assist');

// ================= 2. heal slot =================
const crateOpens = () => ev(S.A, 'crateState').filter((c) => c.open).length;
const openedIds = new Set();
// Opens one closed crate (teleporting P onto it); returns the loot items it spawned. `roll` forces Math.random for the crate roll.
async function openCrate(P, roll) {
  let c = crates.find((x) => !openedIds.has(x.id) && (roll >= 0.45 ? x.tier === 1 : true));
  if (!c) { await adv(40000); openedIds.clear(); c = crates.find((x) => roll < 0.45 || x.tier === 1); }
  openedIds.add(c.id);
  const n0 = ev(S.A, 'lootSpawn').length;
  await adv(2500); forced = roll; place(P, c.x, c.y, c.z); await adv(120); forced = null;
  const items = ev(S.A, 'lootSpawn').slice(n0);
  return items;
}
const itemOf = (items, type) => items.find((i) => i.kind === 'item' && i.type === type);
const e0 = (P, name) => ev(S[P], name).length;
const healOf = (P) => ev(S[P], 'heal').at(-1)?.heal;
const interact = async (P, id) => { S[P].send('interact', { k: 'loot', id }); await adv(60); };
const toasts = (P) => ev(S[P], 'toast');

await adv(3300); await setup();
await fireAt('B', ZB, +1, 1);                                   // B shoots A in the back of... A at -5 is in front (+z) of B at -8: A's shield 50 -> 2
const vitalsA = ev(S.A, 'hurt').at(-1);
ok(vitalsA && vitalsA.shield < 50, `A is damaged (shield ${vitalsA?.shield}) so an old auto-heal would have triggered`);

let items = await openCrate('A', 0.1);                          // forced roll: shield25
const cell = itemOf(items, 'shield25');
ok(!!cell, 'crate dropped a Shield Cell');
const vit0 = e0('A', 'vitals'), gone0 = e0('A', 'lootGone');
await adv(600);
ok(e0('A', 'vitals') === vit0 && e0('A', 'heal') === 0 && ev(S.A, 'lootGone').length === gone0, 'standing next to a healing item does NOT apply or pick it up');
await interact('A', cell.id);
ok(healOf('A') && healOf('A').type === 'shield25' && healOf('A').n === 1, 'E picks the Shield Cell into the heal slot');
ok(ev(S.A, 'lootGone').some((g) => g.id === cell.id), 'picked-up item leaves the floor');
ok(e0('A', 'vitals') === vit0, 'pickup does not heal');

const shieldBefore = ev(S.A, 'hurt').at(-1).shield;
S.A.send('useHeal'); await adv(80);
let v = ev(S.A, 'vitals').at(-1);
ok(v && v.heal === true && v.shield === shieldBefore + 25 && v.hp === 100, `useHeal restores shield +25 (${shieldBefore} -> ${v?.shield})`);
ok(healOf('A') === null, 'slot is empty after using the only item');
const v1 = e0('A', 'vitals'); S.A.send('useHeal'); await adv(80);
ok(e0('A', 'vitals') === v1, 'useHeal with an empty slot does nothing');

// stack to 3 (+ refusal of the 4th), cooldown, never waste at full shield
const got = [];
// Crates are far apart on the big map, so each item is picked up right after its own crate opens (A stands beside it).
for (let i = 0; i < 4; i++) { items = await openCrate('A', 0.1); got.push(itemOf(items, 'shield25')); if (i < 3) await interact('A', got[i].id); }
ok(healOf('A').type === 'shield25' && healOf('A').n === 3, 'same type stacks up to 3');
await interact('A', got[3].id);
ok(healOf('A').n === 3 && toasts('A').at(-1).includes('stack is full'), '4th item refused: stack is full');
ok(!ev(S.A, 'lootGone').slice(-1).some((g) => g.id === got[3].id), 'refused item stays on the floor');

const vv = e0('A', 'vitals'); S.A.send('useHeal'); S.A.send('useHeal'); await adv(80);
ok(e0('A', 'vitals') === vv + 1 && healOf('A').n === 2, 'two rapid uses: second is blocked by the 700 ms cooldown');
ok(ev(S.A, 'vitals').at(-1).shield === 50, 'shield is capped at 50 (27 + 25 -> 50)');
await adv(800); const vFull = e0('A', 'vitals'); S.A.send('useHeal'); await adv(80);
ok(e0('A', 'vitals') === vFull && healOf('A').n === 2 && toasts('A').at(-1).includes('already full'), 'shield cell is not wasted at full shield');

// swap: different type drops the old stack, medkit goes in
items = await openCrate('A', 0.5);                              // forced roll: medkit (tier 1 crates only)
const kit = itemOf(items, 'medkit');
ok(!!kit, 'crate dropped a Medkit');
const spawned0 = ev(S.A, 'lootSpawn').length;
await interact('A', kit.id);
ok(healOf('A').type === 'medkit' && healOf('A').n === 1, 'picking up a different type swaps it into the slot');
const dropped = ev(S.A, 'lootSpawn').slice(spawned0).filter((i) => i.kind === 'item' && i.type === 'shield25');
ok(dropped.length === 2, 'the old stack (2 Shield Cells) dropped on the floor');
await adv(600); ok(healOf('A').type === 'medkit', 'dropped stack is not re-picked automatically');

// medkit heals HP
await adv(3300); await setup();
await fireAt('B', ZB, +1, 3);                                   // 114 dmg to A: shield 50 -> 0, hp 100 -> 36
const hurt = ev(S.A, 'hurt').at(-1);
ok(hurt.hp > 0 && hurt.hp < 40, `A is nearly dead (hp ${hurt.hp})`);
S.A.send('useHeal'); await adv(80);
v = ev(S.A, 'vitals').at(-1);
ok(v.heal && v.hp === hurt.hp + 50, `Medkit restores 50 HP (${hurt.hp} -> ${v.hp})`);
ok(healOf('A') === null, 'medkit consumed');

// ammo packs are still instant on walk-over
items = await openCrate('A', 0.9);                              // forced roll: ammo pack
const ammo = itemOf(items, 'ammo');
ok(!!ammo, 'crate dropped an Ammo Pack');
await adv(300);
ok(ev(S.A, 'lootGone').some((g) => g.id === ammo.id) && ev(S.A, 'inv').at(-1)?.keepState === true, 'ammo pack is still auto-picked up (instantly applied)');

// death drops the heal stack; respawn gives an empty slot
await adv(3300); await setup();
S.A.send('useHeal'); // (no item: harmless)
items = await openCrate('A', 0.5); const kit2 = itemOf(items, 'medkit'); await interact('A', kit2.id);
items = await openCrate('A', 0.5); const kit3 = itemOf(items, 'medkit'); await interact('A', kit3.id);
ok(healOf('A') && healOf('A').type === 'medkit' && healOf('A').n === 2, 'holding 2 Medkits');
await stand('A', X, 0, ZA); place('C', X, 0, ZC); await adv(60);
const sp0 = ev(S.A, 'lootSpawn').length; forced = 0.99;        // (no random bonus drop on death)
await fireAt('C', ZC, +1, 1);                                   // C is behind B?  -> use B as the shooter lane below if A not hit
forced = null;
// C at -11 shooting +z hits B first when B is alive at -8: kill A with B instead (B is in front of A)
await adv(3300); place('B', X, 0, ZB); place('A', X, 0, ZA); await adv(60);
const sp1 = ev(S.A, 'lootSpawn').length, deaths0 = scoreOf('idA').deaths; forced = 0.99;
await fireAt('B', ZB, +1, 4);                                   // B kills A (4 headshots = 192 >= 150)
forced = null;
ok(scoreOf('idA').deaths === deaths0 + 1, 'A was eliminated');
const spill = ev(S.A, 'lootSpawn').slice(sp1).filter((i) => i.kind === 'item' && i.type === 'medkit');
ok(spill.length === 2, `the 2-Medkit stack spilled on death (${spill.length} floor items)`);
await adv(3300);
const rs = ev(S.A, 'respawn').at(-1);
ok(rs && rs.heal === null, 'respawn payload: heal slot is empty');

console.log(fails ? `\n${fails} FAILED` : '\nALL ASSIST / INVENTORY TESTS PASSED'); process.exit(fails ? 1 : 0);
