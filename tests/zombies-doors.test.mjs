// Phase 9B: "outpost" Zombies arena + purchasable doors.
//  1. registry + layout rules (6 m lanes, per-door connectivity)   2. collision / raycast / movement, closed vs open
//  3. real server: buyDoor validation, point deduction, broadcast, late join, relock on round reset, mode switching
//  4. client E prompt + buyDoor wiring (main.js functions in a vm)
import fs from 'fs'; import vm from 'vm';
const realNow = Date.now.bind(Date); let off = 0; Date.now = () => realNow() + off;   // fake clock
process.env.PORT = '0'; process.env.BF_MODE = 'zombies'; process.env.BF_TEST = '1';
await import('./server/index.js');
const io = globalThis.__io, T = globalThis.__bfTest;
const Map9 = await import('./shared/map.js');
const { MAPS, MAP_ORDER, MAP_LIST, setOpenDoors, getOpenDoors, doorDistance, isMapId } = Map9;
const { blocked, stepPlayer, createPlayerState, C } = await import('./shared/movement.js');
const { rayWorld, resolveOrigin, getSolids } = await import('./shared/combat.js');
const { MATCH } = await import('./shared/weapons.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adv = async (ms) => { off += ms; await sleep(90); };
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const ev = (s, name) => s.log.filter((l) => l[0] === name).map((l) => l[1]);
const M = MAPS.outpost, door = Object.fromEntries(M.doors.map((d) => [d.id, d]));
const serverDoors = getOpenDoors();                                         // state the server set on startup

// ---------- 1. registry + layout ----------
ok(isMapId('outpost') && M.zombiesOnly && M.BOUNDS === 75 && M.name === 'Outpost', 'outpost is registered: BOUNDS 75, zombiesOnly');
ok(!MAP_ORDER.includes('outpost') && !MAP_LIST.some((m) => m.id === 'outpost'), 'outpost is not in the FFA / TDM rotation or vote list');
ok(MAPS.compound.doors.length === 0 && MAPS.symmetry.doors.length === 0 && M.doors.length === 4, 'only outpost has doors (4)');
ok(['A:750:0>1', 'B:750:0>2', 'C:1250:1>3', 'D:1250:2>3'].join() === M.doors.map((d) => `${d.id}:${d.cost}:${d.zones.join('>')}`).join(), 'door costs and zone links');
ok(M.doors.every((d) => d.y0 === 0 && d.y1 === 4.2 && d.color === '#7a4a26' && Math.max(d.w, d.d) >= 6), 'doors: 0..4.2 m, >= 6 m wide');
ok(M.spawns.length === 4 && M.spawns.every((s) => Math.abs(s.x) < 27 && s.z > 1), '4 spawns, all in the courtyard');

// every pair of ground-level solids either touches or leaves a >= 6 m lane
const rects = [...M.boxes.filter((b) => b.y0 < C.STAND_H && b.y1 > C.STEP), ...M.ramps];
const gap = (a, b) => Math.hypot(Math.max(0, Math.abs(a.x - b.x) - (a.w + b.w) / 2), Math.max(0, Math.abs(a.z - b.z) - (a.d + b.d) / 2));
const narrow = [];
for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) { const g = gap(rects[i], rects[j]); if (g > 1e-6 && g < 6 - 1e-6) narrow.push([rects[i].x, rects[i].z, rects[j].x, rects[j].z, g]); }
ok(narrow.length === 0, `no lane narrower than 6 m ${narrow.length ? JSON.stringify(narrow.slice(0, 4)) : ''}`);

// walk flood fill (1 m grid, ground level)
const zoneOf = (x, z) => (x > 29 ? 1 : x < -29 ? 2 : Math.abs(x) < 27 ? (z > 1 ? 0 : z < -1 ? 3 : -1) : -1);
function flood(open) {
  setOpenDoors(open);
  const free = (x, z) => Math.abs(x) < 75 && Math.abs(z) < 75 && !blocked(x, z, 0, C.STAND_H, 'outpost');
  const start = [M.spawns[0].x, M.spawns[0].z], seen = new Set([start.join()]), q = [start];
  while (q.length) {
    const [x, z] = q.pop();
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = `${x + dx},${z + dz}`; if (!seen.has(k) && free(x + dx, z + dz)) { seen.add(k); q.push([x + dx, z + dz]); } }
  }
  const zones = [...new Set([...seen].map((k) => zoneOf(...k.split(',').map(Number))).filter((n) => n >= 0))].sort().join();
  let total = 0; for (let x = -74; x <= 74; x++) for (let z = -74; z <= 74; z++) if (free(x, z)) total++;
  return { zones, reached: seen.size, total };
}
ok(flood([]).zones === '0', 'all doors closed: only the courtyard is reachable');
ok(flood(['A']).zones === '0,1' && flood(['B']).zones === '0,2', 'A opens the East Wing only, B the West Wing only');
ok(flood(['A', 'C']).zones === '0,1,3' && flood(['B', 'D']).zones === '0,2,3', 'A+C and B+D each reach the Vault Hall');
ok(flood(['C', 'D']).zones === '0', 'C / D alone open nothing from spawn');
const all = flood(['A', 'B', 'C', 'D']);
ok(all.zones === '0,1,2,3' && all.reached === all.total, `all open: every free cell is connected, no sealed pockets (${all.reached}/${all.total})`);

// ---------- 2. collision / raycast / movement ----------
const walk = (x, z, yaw, secs, onTick) => {
  const p = createPlayerState(x, 0, z); p.grounded = true;
  for (let i = 0; i < secs * 60; i++) { stepPlayer(p, { fwd: 1, right: 0, jump: false, crouch: false, sprint: false, yaw }, C.TICK, 'outpost'); onTick?.(p); }
  return p;
};
setOpenDoors([]);
const solids = getSolids('outpost');
const shot = () => rayWorld([20, 1.5, 38], [1, 0, 0], 20, 'outpost');
ok(blocked(28, 38, 0, C.STAND_H, 'outpost') && Math.abs(shot().t - 7.4) < 1e-6 && shot().n[0] === -1, 'closed door blocks movement and rays (hit at its face)');
ok(walk(22, 38, -Math.PI / 2, 2).x < 27.01, 'walking into a closed door stops at it');
const eye = [26, 1.55, 38], muzzle = [28.8, 1.55, 38];
ok(resolveOrigin(muzzle, eye, 'outpost') === eye, 'a muzzle poked through a closed door falls back to the eye');
setOpenDoors(['A']);
ok(!blocked(28, 38, 0, C.STAND_H, 'outpost') && shot() === null, 'open door: no collision, the ray passes through');
ok(walk(22, 38, -Math.PI / 2, 2).x > 30, 'walking through the open doorway reaches the East Wing');
ok(resolveOrigin(muzzle, eye, 'outpost') === muzzle, 'open door: the muzzle origin is accepted');
ok(blocked(-28, 38, 0, C.STAND_H, 'outpost'), 'opening A leaves B closed');
ok(rayWorld([20, 6, 38], [1, 0, 0], 20, 'outpost').t < 8, 'the lintel above the door stays solid');
ok(getSolids('outpost') === solids, 'static SOLID_CACHE is untouched by door changes');
setOpenDoors([]);
ok(shot() !== null, 'closing again restores the hit');
{ // catwalk: up the south ramp, along deck + bridge + deck, down the north ramp
  let minOnDeck = 9;
  const p = walk(52, 56, 0, 14, (q) => { if (Math.abs(q.z) < 39.5) minOnDeck = Math.min(minOnDeck, q.y); });
  ok(Math.abs(minOnDeck - 3) < 1e-6 && p.z < -46 && p.y === 0, `catwalk runs end to end at 3 m (min ${minOnDeck}, end z ${p.z.toFixed(1)})`);
  ok(!blocked(52, 0, 0, C.STAND_H, 'outpost'), 'the figure-8 crossing under the bridge is walkable');
}

// ---------- 3. server ----------
const S = {}, epoch = {};
const join = async (n) => { S[n] = io.connect('id' + n); S[n].send('join', { name: n }); epoch[n] = 0; await sleep(40); };
const track = () => { for (const n of Object.keys(S)) for (const l of S[n].log) if ((l[0] === 'respawn' || l[0] === 'correct') && l[1].epoch > epoch[n]) epoch[n] = l[1].epoch; };
const P = (n) => T.players.get('id' + n);
const move = async (n, x, z) => { await adv(3000); track(); S[n].send('state', { x, y: 0, z, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, crouch: false, grounded: true, e: epoch[n] }); await sleep(20); };
const buy = async (n, id) => { S[n].send('buyDoor', { id }); await sleep(40); };
const give = (n, pts) => T.addPoints(P(n), pts);
const wipe = async () => { for (const p of T.players.values()) if (!p.dead) T.eliminate(p, p, null, false); await adv(100); };
const nextRound = async () => { await adv(MATCH.intermissionMs + 500); await sleep(60); };
const untouched = (n, pts) => P(n).points === pts && T.match.openDoors.size === 0 && ev(S[n], 'doorOpened').length === 0;

ok(serverDoors.length === 0 && T.match.mapId === 'outpost', 'BF_MODE=zombies starts on outpost with all doors closed');
await join('A'); await join('B');
const init = ev(S.A, 'init')[0];
ok(init.mapId === 'outpost' && Array.isArray(init.openDoors) && init.openDoors.length === 0, 'init: mapId outpost, openDoors []');
ok([P('A'), P('B')].every((p) => M.spawns.some((s) => s.x === p.state.x && s.z === p.state.z)), 'players spawn on courtyard spawns');

await move('A', 25, 38);
await buy('A', 'A');
ok(untouched('A', 500) && ev(S.A, 'toast').includes('Not enough points'), 'insufficient funds (500 < 750): rejected, nothing deducted');
give('A', 1000);                                                            // 1500
await move('A', 23.8, 38); await buy('A', 'A');
ok(untouched('A', 1500), 'out of reach (3.6 m): rejected');
await move('A', 24, 38);
P('A').dead = true; await buy('A', 'A'); P('A').dead = false;
ok(untouched('A', 1500), 'a downed player cannot buy');
await buy('A', 'Z'); S.A.send('buyDoor'); S.A.send('buyDoor', null); await buy('A', 'C');
ok(untouched('A', 1500), 'unknown id, empty payload and a far door are rejected');
S.A.log.length = 0; S.B.log.length = 0;
await buy('A', 'A');                                                        // 3.4 m
ok(P('A').points === 750 && T.match.openDoors.has('A') && getOpenDoors().join() === 'A', 'purchase: 750 deducted, door A open on the server');
ok(['A', 'B'].every((n) => ev(S[n], 'doorOpened').some((d) => d.id === 'A' && d.by === 'idA')), 'doorOpened { id, by } reaches everybody');
ok(ev(S.B, 'points').some((p) => p.id === 'idA' && p.points === 750) && ev(S.B, 'scores').at(-1).find((r) => r.id === 'idA').points === 750, 'updated points + scores are broadcast');
give('B', 1000); await move('B', 25, 38); await buy('B', 'A');
ok(P('B').points === 1500, 'buying an already open door charges nothing');
await join('L');
ok(ev(S.L, 'init')[0].openDoors.join() === 'A', 'a late joiner gets openDoors in init');

await wipe();
S.B.send('buyDoor', { id: 'B' }); await move('B', -25, 38); await buy('B', 'B');
ok(!T.match.openDoors.has('B'), 'no purchases once the round has ended');
S.A.send('voteMap', { id: 'outpost' });
ok(P('A').mapVote === null, 'voteMap refuses the zombies-only map');
S.A.log.length = 0; await nextRound();
const rs = ev(S.A, 'roundStart').at(-1);
ok(rs && rs.openDoors.length === 0 && rs.mapId === 'outpost' && T.match.openDoors.size === 0 && getOpenDoors().length === 0 && blocked(28, 38, 0, C.STAND_H, 'outpost'),
  'round reset relocks every door (roundStart.openDoors = [])');

// zombies -> ffa -> zombies
await wipe();
for (const n of ['A', 'B', 'L']) S[n].send('voteMode', { id: 'ffa' });
await nextRound();
ok(T.match.mode === 'ffa' && T.match.mapId === 'compound' && ev(S.A, 'roundStart').at(-1).maps.every((m) => m.id !== 'outpost'), 'voting FFA leaves outpost for the normal rotation');
P('A').points = 5000; await move('A', 25, 38); await buy('A', 'A');
ok(T.match.openDoors.size === 0 && P('A').points === 5000, 'buyDoor is ignored outside Zombies');
S.A.send('adminCmd', { cmd: 'limpan' }); await sleep(40);
for (const n of ['A', 'B', 'L']) { S[n].send('voteMap', { id: 'symmetry' }); S[n].send('voteMode', { id: 'zombies' }); }
await sleep(40);
ok(ev(S.A, 'mapVotes').at(-1).next === 'outpost', 'with Zombies winning the mode vote, the next map shows as outpost');
await nextRound();
ok(T.match.mode === 'zombies' && T.match.mapId === 'outpost', 'Zombies forces outpost even when another map was voted');

// ---------- 4. client ----------
const main = fs.readFileSync('./public/js/main.js', 'utf8');
const code = main.slice(main.indexOf('let promptTarget'), main.indexOf('function switchTo'));
const sent = [], el = { style: {}, innerHTML: '' };
const ctx = { $: () => el, socket: { emit: (e, d) => sent.push([e, d.id, d.k]) }, me: { x: 25, y: 0, z: 38 }, dead: false, roundLive: () => true, isGg: () => false, isZm: () => true,
  pts: 500, mapId: 'outpost', getMap: Map9.getMap, getOpenDoors, doorDistance, loot: { nearest: () => null }, inv: [], slot: 0 };
ctx.myPoints = () => ctx.pts;
vm.createContext(ctx); vm.runInContext(code, ctx);
const prompt = () => { el.innerHTML = ''; vm.runInContext('updatePrompt()', ctx); return el.style.display === 'none' ? '' : el.innerHTML; };
setOpenDoors([]);
ok(prompt().includes('Open Door ($750)') && prompt().includes('color:#ff5a4d'), 'prompt shows the price, tinted red when unaffordable');
ctx.pts = 900;
ok(prompt().includes('<b>E</b>') && !prompt().includes('color:'), 'affordable: no red tint');
vm.runInContext('interact()', ctx);
ok(sent.length === 1 && sent[0][0] === 'buyDoor' && sent[0][1] === 'A', 'E sends buyDoor { id }');
ctx.me.x = 23.9; ok(prompt() === '', 'no prompt beyond 3.2 m');
ctx.me.x = 25; ctx.dead = true; ok(prompt() === '', 'no prompt while down'); ctx.dead = false;
setOpenDoors(['A']); ok(prompt() === '', 'no prompt for an open door');
ok((main.match(/syncDoors\(/g) || []).length === 4 && /socket\.on\('doorOpened'[\s\S]{0,400}SFX\.buy/.test(main), 'doors are synced on init / roundStart / doorOpened, which plays SFX.buy');

console.log(fails ? `\n${fails} ZOMBIES DOOR TEST(S) FAILED` : '\nALL ZOMBIES DOOR TESTS PASSED'); process.exit(fails ? 1 : 0);
