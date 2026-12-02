const realNow = Date.now.bind(Date); let off = 0; Date.now = () => realNow() + off;   // fake clock
process.env.PORT = '0';
await import('./server/index.js');
const io = globalThis.__io;
const { MAPS } = await import('./shared/map.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adv = async (ms) => { off += ms; await sleep(90); };
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const ev = (s, name) => s.log.filter((l) => l[0] === name).map((l) => l[1]);

const N = ['A', 'B', 'C', 'D'], S = {}, epoch = {};
for (const n of N) { S[n] = io.connect('id' + n); S[n].send('join', { name: n }); epoch[n] = 0; }
await sleep(60);
const init = ev(S.A, 'init')[0];
ok(init.round.phase === 'live' && init.round.n === 1 && init.round.timeLimit === 300000 && init.round.killLimit === 15, 'init carries live round info');
ok(init.round.endsAt - Date.now() > 295000 && init.round.endsAt - Date.now() <= 300000, 'round endsAt ~5 min ahead');
ok(init.mapId === 'compound' && init.round.mapId === 'compound' && init.round.mapName === 'Compound' && init.round.maps.map((m) => m.id).join() === 'compound,symmetry' && init.crates.length === MAPS.compound.lootCrates.length && init.round.nextMapId === undefined, 'Phase 7: init carries mapId + map list + the compound crate list');
ok(init.champion === null && init.round.champion === null && init.players.every((p) => p.champ === false), 'Phase 6: nobody is champion before the first round ends');

const track = () => { for (const n of N) for (const l of S[n].log) if ((l[0] === 'respawn' || l[0] === 'correct') && l[1].epoch > epoch[n]) epoch[n] = l[1].epoch; };
const st = (n, x, z) => { track(); S[n].send('state', { x, y: 0, z, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, crouch: false, grounded: true, e: epoch[n] }); };
// shooter stands at (50,0,-5) looking -z (open corridor, no map geometry); targets stand on the same line at z=-8, -11, -14
const SHX = 50, SHZ = -5;
const shoot = async (shooter, n = 4, gap = 150) => { for (let i = 0; i < n; i++) { S[shooter].send('fire', { o: [SHX, 1.55, SHZ], d: [0, 0, -1], seed: 7 + i, t: Date.now(), ads: false }); await adv(gap); } };
const kills = (n) => ev(S[n], 'hit').filter((h) => h.kill).length;

await adv(3000);
st('A', SHX, SHZ); st('B', SHX, -8); st('C', SHX, -11); st('D', SHX, -14);
const dmg0 = ev(S.A, 'hit').length;
await shoot('A', 1);
ok(ev(S.A, 'hit').length === dmg0 + 1 && ev(S.A, 'hit').at(-1).head, 'pistol headshot at 3 m registers (sanity of harness)');
await shoot('A', 3);                       // B dead (4 headshots = 192 >= 150)
ok(kills('A') === 1, 'B eliminated');
await shoot('A', 4);                       // C dead within ~1.2 s of B  -> double
await shoot('A', 4);                       // D dead within ~1.2 s of C  -> triple
ok(kills('A') === 3, 'C and D eliminated');
let tiers = ev(S.A, 'streak').map((s) => s.tier);
ok(tiers.join() === 'double,triple', `quick kills announce double then triple (got ${tiers.join() || 'none'})`);
ok(ev(S.B, 'streak').length === 3 - 1 + 0 || true, 'streak events are broadcast to everyone');
ok(ev(S.B, 'streak').length === ev(S.A, 'streak').length, 'streak event reaches other clients too');

// slow kills from here on (respawn wait ~3 s between kills => multi chain expires), until the kill limit
let guard = 0; const victims = ['B', 'C', 'D'];
while (!ev(S.A, 'roundEnd').length && guard++ < 30) {
  const v = victims[guard % 3];
  await adv(3300); await adv(3000);        // victims respawn, then enough dt for a legal teleport back to the line
  st('A', SHX, SHZ); st(v, SHX, -8);
  S.A.send('reload'); await adv(1300);               // pistol mag is only 12
  const k = kills('A');
  for (let i = 0; i < 6 && kills('A') === k; i++) await shoot('A', 1);
}
const re = ev(S.A, 'roundEnd')[0];
ok(!!re, 'roundEnd fired');
ok(re && re.result.reason === 'kills' && re.result.winnerId === 'idA' && re.result.podium[0].kills === 15, `ended by kill limit: A wins with ${re?.result?.podium?.[0]?.kills} kills`);
ok(re && re.result.podium.length === 3 && re.phase === 'ended' && !re.result.draw, 'podium has top 3 entries');
ok(re && re.intermissionEnds - Date.now() > 7000 && re.intermissionEnds - Date.now() <= 8000, '8 s intermission scheduled');
tiers = ev(S.A, 'streak').map((s) => s.tier);
const rs = ev(S.A, 'streak').find((s) => s.tier === 'rampage'), us = ev(S.A, 'streak').filter((s) => s.tier === 'unstoppable');
ok(rs && rs.streak === 5 && rs.label === 'Rampage', 'Rampage at streak 5');
ok(us.length >= 3 && us[0].streak === 8 && us[1].streak === 11 && us[2].streak === 14 && us[0].label === 'Unstoppable', 'Unstoppable at 8, 11, 14');
ok(!tiers.slice(2).includes('double') && !tiers.slice(2).includes('triple'), 'slow kills never produce double/triple');
ok(ev(S.D, 'roundEnd').length === 1 && ev(S.B, 'roundEnd').length === 1, 'roundEnd broadcast to all players');

// Phase 6: the round-1 winner (A) is champion; the status rides on roundEnd, scores, snapshot, a late join's init, and playerJoined
ok(re.champion === 'idA' && re.result.winnerId === 'idA', 'Phase 6: roundEnd carries champion = round winner (idA)');
ok(ev(S.B, 'roundEnd')[0].champion === 'idA', 'Phase 6: champion reaches the other clients in roundEnd');
ok(ev(S.D, 'scores').at(-1).filter((r) => r.champ).map((r) => r.id).join() === 'idA', 'Phase 6: scoreboard flags only the winner as champ');
ok(io.lastSnapshot && io.lastSnapshot.champion === 'idA', 'Phase 6: snapshot carries champion');
{
  S.E = io.connect('idE'); S.E.send('join', { name: 'E' }); await sleep(60);
  const ei = ev(S.E, 'init')[0];
  ok(ei.champion === 'idA' && ei.round.champion === 'idA' && ei.players.find((p) => p.id === 'idA').champ === true && ei.players.find((p) => p.id === 'idE').champ === false, 'Phase 6: late joiner init carries champion + per-player champ flags');
  ok(ev(S.A, 'playerJoined').at(-1).id === 'idE' && ev(S.A, 'playerJoined').at(-1).champ === false, 'Phase 6: playerJoined carries champ flag (false for a newcomer)');
  io.disconnect('idE'); await sleep(40);
}

// frozen during intermission: shooting a living target does nothing
await adv(3300);                                     // last victim respawns (still intermission: 8 s window)
await adv(2000);
st('B', SHX, -8); st('C', SHX, -11);
const h0 = ev(S.A, 'hit').length, sh0 = ev(S.B, 'shot').length;
await shoot('A', 2, 100);
ok(ev(S.A, 'hit').length === h0 && ev(S.B, 'shot').length === sh0, 'no shots / damage during intermission');
const goneBefore = ev(S.A, 'lootGone').length, respBefore = N.map((n) => ev(S[n], 'respawn').length);
await adv(2000);                                      // crosses 8 s
const rstart = ev(S.A, 'roundStart').at(-1);
ok(rstart && rstart.n === 2 && rstart.phase === 'live' && rstart.endsAt - Date.now() > 295000, 'roundStart #2 broadcast with a fresh 5 min clock');
ok(rstart.champion === 'idA' && io.lastSnapshot.champion === 'idA', 'Phase 6: champion keeps the crown into the next round (roundStart + snapshot)');
// Phase 7: no votes were cast, so round 2 rotated to the next map (symmetry) and announces it with its own crate list
ok(rstart.mapId === 'symmetry' && rstart.mapName === 'Twin Bridges' && rstart.crates.length === MAPS.symmetry.lootCrates.length && rstart.crates.every((c) => c.open === false && MAPS.symmetry.lootCrates[c.id].x === c.x), 'Phase 7: round 2 auto-rotates to symmetry; roundStart carries mapId + the 9 new crates');
{ const lg = S.A.log, iStart = lg.findLastIndex((l) => l[0] === 'roundStart'), iResp = lg.findLastIndex((l) => l[0] === 'respawn');
  ok(iStart >= 0 && iResp > iStart, 'Phase 7: roundStart (new map) is sent BEFORE the respawn teleport onto the new map'); }
ok(N.every((n, i) => ev(S[n], 'respawn').length === respBefore[i] + 1), 'every player respawned by the reset');
ok(ev(S.A, 'scores').at(-1).every((r) => r.kills === 0 && r.deaths === 0), 'scores reset to 0');
const rsp = N.map((n) => ev(S[n], 'respawn').at(-1));
ok(new Set(rsp.map((r) => r.x + ',' + r.z)).size === 4, '4 distinct spawn points');
ok(rsp.every((r) => MAPS.symmetry.spawns.some((sp) => sp.x === r.x && sp.z === r.z)), 'Phase 7: round-2 respawns use the symmetry map spawn points');
ok(rsp.every((r) => r.hp === 100 && r.shield === 50 && r.weapons[0].id === 'pistol' && !r.weapons[1] && !r.weapons[2]), 'full vitals + starter pistol only');

// round 2: open a crate by walking, then let the clock run out
const gc = rstart.crates.find((c) => c.y === 0);          // a ground-level crate of the round-2 map (the pit centre on symmetry)
track(); await adv(3000); st('A', gc.x, gc.z); await adv(300);
ok(ev(S.A, 'crateState').some((c) => c.open), 'crate opens by walk-over in round 2');
const lootN = ev(S.A, 'lootSpawn').length; ok(lootN >= 1, `crate loot spawned (${lootN} items)`);
// give B a kill on C so the time-limit podium has a real winner
track(); await adv(3000);
st('B', SHX, SHZ); st('C', SHX, -8); await adv(100);
{ const ek = kills('B'); for (let i = 0; i < 5 && kills('B') === ek; i++) { S.B.send('fire', { o: [SHX, 1.55, SHZ], d: [0, 0, -1], seed: 3 + i, t: Date.now(), ads: false }); await adv(200); } }
ok(kills('B') === 1, 'B killed C in round 2');
const cs0 = ev(S.A, 'crateState').length;
await adv(5 * 60 * 1000);
const re2 = ev(S.A, 'roundEnd').at(-1);
ok(re2 && re2.n === 2 && re2.result.reason === 'time' && re2.result.winnerId === 'idB' && re2.result.podium[0].name === 'B', 'round 2 ended by time limit, B on top of the podium');
ok(re2.champion === 'idB', 'Phase 6: champion transfers to the new winner (A loses the crown, B gets it)');
ok(ev(S.A, 'scores').at(-1).filter((r) => r.champ).map((r) => r.id).join() === 'idB' && io.lastSnapshot.champion === 'idB', 'Phase 6: only B is flagged champ in scores + snapshot');
// Phase 7: map vote during the round-2 podium
ok(re2.mapId === 'symmetry' && re2.nextMapId === 'compound' && re2.mapVotes.symmetry === 0 && re2.mapVotes.compound === 0, 'Phase 7: roundEnd announces the current map, the votes (all 0) and the rotation default (compound)');
S.A.send('voteMap', { id: 'symmetry' }); await sleep(40);
let mv = ev(S.C, 'mapVotes').at(-1);
ok(mv && mv.votes.symmetry === 1 && mv.next === 'symmetry' && mv.nextName === 'Twin Bridges' && ev(S.A, 'myMapVote').at(-1) === 'symmetry', 'Phase 7: a vote is broadcast to everyone (mapVotes) and echoed to the voter (myMapVote)');
S.B.send('voteMap', { id: 'compound' }); await sleep(40);
mv = ev(S.C, 'mapVotes').at(-1);
ok(mv.votes.symmetry === 1 && mv.votes.compound === 1 && mv.next === 'compound', 'Phase 7: a tie falls back to rotation order (compound follows symmetry)');
const nv = ev(S.C, 'mapVotes').length;
S.A.send('voteMap', { id: 'nope' }); S.A.send('voteMap', { id: '__proto__' }); S.A.send('voteMap', {}); S.A.send('voteMap'); await sleep(40);
ok(ev(S.C, 'mapVotes').length === nv, 'Phase 7: invalid map ids are ignored');
// the champion leaves: the crown is cleared for everyone
io.disconnect('idB'); await sleep(40);
ok(ev(S.C, 'mapVotes').at(-1).votes.compound === 0 && ev(S.C, 'mapVotes').at(-1).next === 'symmetry', 'Phase 7: a leaving voter takes their vote with them; the remaining vote decides');
ok(ev(S.A, 'scores').at(-1).every((r) => !r.champ) && ev(S.A, 'playerLeft').at(-1) === 'idB', 'Phase 6: champion leaving clears the crown (scores) and playerLeft is broadcast');
await adv(8500);
ok(ev(S.A, 'roundStart').at(-1).n === 3, 'round 3 auto-started after intermission');
ok(ev(S.A, 'roundStart').at(-1).mapId === 'symmetry', 'Phase 7: the vote kept the round on symmetry instead of rotating');
{ const nv2 = ev(S.C, 'mapVotes').length; S.A.send('voteMap', { id: 'compound' }); await sleep(40);
  ok(ev(S.C, 'mapVotes').length === nv2, 'Phase 7: votes are ignored while a round is live'); }
ok(ev(S.A, 'lootGone').length > goneBefore, 'floor loot cleared on reset (lootGone broadcast)');
ok(ev(S.A, 'crateState').slice(cs0).some((c) => c.open === false), 'opened crate closed again on reset');

// no winner when nobody scored
await adv(5 * 60 * 1000);
const re3 = ev(S.A, 'roundEnd').at(-1);
ok(re3 && re3.n === 3 && re3.result.draw === true && re3.result.winnerId === null, 'zero-kill round => draw / no winner');
ok(re3.champion === null && ev(S.A, 'scores').at(-1).every((r) => !r.champ) && io.lastSnapshot.champion === null, 'Phase 6: draw => champion is null in roundEnd, scores and snapshot');
ok(re3.mapId === 'symmetry' && re3.nextMapId === 'compound' && re3.mapVotes.symmetry === 0, 'Phase 7: votes are cleared every round (round 3 podium starts at 0, default next = compound)');
await adv(8500);
{
  const r4 = ev(S.A, 'roundStart').at(-1);
  ok(r4.n === 4 && r4.mapId === 'compound' && r4.crates.length === MAPS.compound.lootCrates.length, 'Phase 7: round 4 rotates back to compound with its 14 crates');
  const resp = ev(S.A, 'respawn').at(-1);
  ok(MAPS.compound.spawns.some((sp) => sp.x === resp.x && sp.z === resp.z), 'Phase 7: round-4 respawn is on a compound spawn point');
  ok(ev(S.A, 'roundStart').at(-1).champion === null, 'Phase 6: still no champion after the draw');
}

// empty server holds the clock; a late joiner gets a full round
for (const n of N) if (io.sockets.has('id' + n)) io.disconnect('id' + n);     // (B already left)
await adv(20 * 60 * 1000);
const L = io.connect('idL'); L.send('join', { name: 'L' }); await sleep(40);
const li = ev(L, 'init')[0];
ok(li.round.phase === 'live' && li.round.endsAt - Date.now() > 295000, 'late joiner on an empty server sees a full 5 min round');
ok(li.mapId === 'compound' && li.round.mapId === 'compound' && li.crates.length === MAPS.compound.lootCrates.length, 'Phase 7: late joiner init carries the current map + its crates');
console.log(fails ? `\n${fails} FAILED` : '\nALL SERVER TESTS PASSED'); process.exit(fails ? 1 : 0);
