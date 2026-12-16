// Phase 8: Team Deathmatch on the real server/index.js (stub express/socket.io, fake clock, fake clients).
//  teams: auto-balance on join / round start / disconnect, tie-break by score        friendly fire: no damage / hit marker / hurt / knockback, bullets pass through
//  win condition: team kill limit (30, lowered to 3 here), higher score at the time limit, equal = draw, podium = winning team, champion = its top player
//  spawns: team bases on symmetric maps, farthest-from-ENEMIES (teammates ignored) on `compound`        votes: mode vote on the podium (tie keeps the mode)
const realNow = Date.now.bind(Date); let off = 0; Date.now = () => realNow() + off;   // fake clock
process.env.PORT = '0';
process.env.BF_MODE = 'tdm';                                                            // first round is Team Deathmatch
await import('./server/index.js');
const io = globalThis.__io;
const { MAPS } = await import('./shared/map.js');
const { MATCH, MODES, TEAMS, TEAM_IDS, MODE_LIST, modeKillLimit } = await import('./shared/weapons.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adv = async (ms) => { off += ms; await sleep(90); };
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const ev = (s, name) => s.log.filter((l) => l[0] === name).map((l) => l[1]);

// ---------- static data ----------
ok(TEAMS.red.color === '#b5533c' && TEAMS.blue.color === '#3c6eb5' && TEAM_IDS.join() === 'red,blue', 'team colours are Red #b5533c / Blue #3c6eb5');
ok(MODE_LIST.map((m) => m.id).join() === 'ffa,tdm,gungame,zombies' && MODES.tdm.name === 'Team Deathmatch' && MATCH.tdmKillLimit === 30 && modeKillLimit('tdm') === 30 && modeKillLimit('ffa') === 15, 'modes ffa + tdm + gungame + zombies, TDM kill limit 30 (FFA 15)');
ok(MAPS.symmetry.symmetric && MAPS.symmetry.spawns.filter((s) => s.team === 'red').length === 7 && MAPS.symmetry.spawns.filter((s) => s.team === 'blue').length === 7 &&
  MAPS.symmetry.spawns.filter((s) => s.team === 'red').every((s) => s.z < 0) && MAPS.symmetry.spawns.filter((s) => s.team === 'blue').every((s) => s.z > 0), 'symmetry: 7 red spawns (z<0) + 7 blue spawns (z>0)');
ok(!MAPS.compound.symmetric && MAPS.compound.spawns.every((s) => !s.team), 'compound: not symmetric, spawns carry no team (fallback = farthest from enemies)');

// ---------- harness ----------
const S = {}, epoch = {}, gone = new Set();
const join = async (n) => { S[n] = io.connect('id' + n); S[n].send('join', { name: n }); epoch[n] = 0; await sleep(40); };
const leave = async (n) => { io.disconnect('id' + n); gone.add(n); await sleep(40); };
const live = () => Object.keys(S).filter((n) => !gone.has(n));
const track = () => { for (const n of Object.keys(S)) for (const l of S[n].log) if ((l[0] === 'respawn' || l[0] === 'correct') && l[1].epoch > epoch[n]) epoch[n] = l[1].epoch; };
const st = (n, x, z) => { track(); S[n].send('state', { x, y: 0, z, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, crouch: false, grounded: true, e: epoch[n] }); };
let scoresCache = null;                                                  // (logs get cleared in places: keep the last roster we saw)
const lastScores = () => { for (const n of live()) { const e = ev(S[n], 'scores'); if (e.length) return (scoresCache = e.at(-1)); } return scoresCache; };
const teamOf = (n) => lastScores().find((r) => r.id === 'id' + n)?.team ?? null;
const counts = () => { const c = { red: 0, blue: 0 }; for (const r of lastScores()) if (r.team) c[r.team]++; return c; };
const SHX = 50, SHZ = -5;                                                // open corridor of both maps (x=50, z in [-20, 0]); shooter looks down -z
const shoot = async (shooter, n = 4, gap = 150) => { for (let i = 0; i < n; i++) { S[shooter].send('fire', { o: [SHX, 1.55, SHZ], d: [0, 0, -1], seed: 7 + i, t: Date.now(), ads: false }); await adv(gap); } };
const killsBy = (n) => ev(S[n], 'hit').filter((h) => h.kill).length;
const spawnsOf = (mapId, team) => MAPS[mapId].spawns.filter((s) => !team || s.team === team);
const isSpawn = (p, list) => list.some((s) => Math.abs(s.x - p.x) < 0.01 && Math.abs(s.z - p.z) < 0.01);

// =====================================================================================================================
// 1. Team assignment: auto-balance on join
// =====================================================================================================================
for (const n of ['A', 'B', 'C', 'D']) await join(n);
await sleep(60);
const initD = ev(S.D, 'init')[0];
ok(initD.round.mode === 'tdm' && initD.round.modeName === 'Team Deathmatch' && initD.round.modes.length === 4 && initD.round.killLimit === 30 && initD.round.timeLimit === 300000, 'init.round carries mode tdm, mode list and the TDM kill limit (30)');
ok(initD.round.teamScores.red === 0 && initD.round.teamScores.blue === 0, 'init.round.teamScores starts 0-0');
ok(initD.players.length === 4 && initD.players.every((p) => p.team === 'red' || p.team === 'blue'), 'init.players[] each carry team red|blue');
ok(teamOf('A') !== teamOf('B'), 'the 2nd joiner always lands on the other team than the 1st: ' + teamOf('A') + ' / ' + teamOf('B'));
ok(counts().red === 2 && counts().blue === 2, `4 players auto-balance 2 v 2 (red ${counts().red}, blue ${counts().blue})`);
ok(ev(S.A, 'playerJoined').at(-1).id === 'idD' && ev(S.A, 'playerJoined').at(-1).team === teamOf('D'), 'playerJoined carries the newcomer\'s team');
await join('E');
ok(Math.abs(counts().red - counts().blue) === 1 && counts().red + counts().blue === 5, '5th joiner makes it 3 v 2 (smaller team gets the newcomer)');
await join('F');
ok(counts().red === 3 && counts().blue === 3, '6th joiner makes it 3 v 3');
await leave('E'); await leave('F');
ok(counts().red === 2 && counts().blue === 2, 'E and F leave again -> 2 v 2 (no rebalance move needed)');
const R = ['A', 'B', 'C', 'D'].filter((n) => teamOf(n) === 'red'), B = ['A', 'B', 'C', 'D'].filter((n) => teamOf(n) === 'blue');
const [r1, r2] = R, [b1, b2] = B;
console.log(`# red: ${R.join('+')}  blue: ${B.join('+')}`);

// =====================================================================================================================
// 2. Friendly fire: teammates cannot be damaged / pushed / hit-marked, bullets pass through them
// =====================================================================================================================
await adv(3000);
st(r1, SHX, SHZ); st(r2, SHX, -8); st(b1, SHX, -11); st(b2, SHX, -19);   // r1 shoots down -z: teammate r2 first, enemy b1 right behind it
const hit0 = ev(S[r1], 'hit').length, hurtR2 = ev(S[r2], 'hurt').length, hurtB1 = ev(S[b1], 'hurt').length;
await shoot(r1, 3);                                                      // 3 headshots = 144 < 150 (no kill)
const newHits = ev(S[r1], 'hit').slice(hit0);
ok(newHits.length === 3 && newHits.every((h) => h.id === 'id' + b1), `bullets pass through the teammate and hit the enemy behind: ${newHits.length} hits, all on ${b1}`);
ok(ev(S[r2], 'hurt').length === hurtR2, 'teammate receives no `hurt` event (no damage)');
ok(ev(S[b1], 'hurt').length === hurtB1 + 3, 'the enemy takes the 3 hits');
ok(['A', 'B', 'C', 'D'].every((n) => ev(S[n], 'knockback').length === 0), 'nobody was knocked back');
st(r1, SHX, SHZ); st(r2, SHX, -8); st(b1, SHX, -1); st(b2, SHX, -2);   // enemies now BEHIND the shooter; only the teammate is in front
await adv(1000);
S[r1].send('reload'); await adv(1500);
const hit1 = ev(S[r1], 'hit').length, hurt1 = ev(S[r2], 'hurt').length, kill1 = ev(S[r1], 'kill').length;
S[b1].log.length = 0;
await shoot(r1, 8);                                                      // 8 shots straight into the teammate
ok(ev(S[r1], 'hit').length === hit1, 'shooting a teammate never produces a `hit` event (no hit marker) - 0 hit events for 8 shots');
ok(ev(S[r2], 'hurt').length === hurt1 && ev(S[r2], 'died').length === 0 && ev(S[r1], 'kill').length === kill1, 'teammate takes no damage, does not die, no kill is scored');
const shotsSeen = ev(S[b1], 'shot').filter((s) => s.id === 'id' + r1);
ok(shotsSeen.length >= 8 && shotsSeen.every((s) => s.ends.every((e) => e[3] !== 2)), 'the shots are still broadcast and none of the tracers ends on a player (they pass through)');
ok(ev(S[r2], 'knockback').length === 0, 'teammate is never knocked back');

// =====================================================================================================================
// 3. Spawns on `compound` (not symmetric): farthest from ENEMIES, teammates ignored
// =====================================================================================================================
await adv(6000);                                                         // out of the 5 s combat lock so `unstuck` (= safeSpawn) works
const enemies = [{ x: SHX, z: -1 }, { x: SHX, z: -2 }];                  // b1, b2 are still standing here
const ranked = [...MAPS.compound.spawns].map((s) => ({ s, d: Math.min(...enemies.map((e) => Math.hypot(e.x - s.x, e.z - s.z))) })).sort((a, b) => b.d - a.d).map((x) => x.s);
await adv(3000);
st(r2, ranked[0].x, ranked[0].z);                                        // the BEST spawn is occupied by a teammate: must not matter
st(b1, enemies[0].x, enemies[0].z); st(b2, enemies[1].x, enemies[1].z);
await adv(100);
const picked = [];
for (let i = 0; i < 40; i++) { const n0 = ev(S[r1], 'correct').length; S[r1].send('unstuck'); const c = ev(S[r1], 'correct'); if (c.length > n0) picked.push(c.at(-1)); }
ok(picked.length === 40 && picked.every((p) => isSpawn(p, MAPS.compound.spawns)), 'compound TDM: respawn points are always real map spawns');
ok(picked.every((p) => isSpawn(p, ranked.slice(0, 3))), 'compound TDM: always one of the 3 spawns farthest from the nearest ENEMY');
ok(picked.some((p) => isSpawn(p, [ranked[0]])), 'a teammate standing on the best spawn does not exclude it (teammates are not threats)');

// =====================================================================================================================
// 4. Win condition: first team to the kill limit (lowered 30 -> 3 for the test)
// =====================================================================================================================
MATCH.tdmKillLimit = 3;
const killOnce = async (shooter, victim) => {
  await adv(3300); await adv(3000);
  st(shooter, SHX, SHZ); st(victim, SHX, -8);
  S[shooter].send('reload'); await adv(1300);
  const k = killsBy(shooter);
  for (let i = 0; i < 6 && killsBy(shooter) === k; i++) await shoot(shooter, 1);
  return killsBy(shooter) === k + 1;
};
ok(await killOnce(r1, b1), 'red kills blue once');
ok(ev(S[r2], 'teamScores').at(-1).red === 1 && ev(S[r2], 'teamScores').at(-1).blue === 0, 'teamScores event: red 1 - blue 0');
ok(ev(S.A, 'roundEnd').length === 0, 'round continues below the limit');
ok(await killOnce(r1, b1), 'red kills blue again');
ok(ev(S.A, 'roundEnd').length === 0 && ev(S[r2], 'teamScores').at(-1).red === 2, 'red 2 - blue 0: still running');
ok(await killOnce(r1, b2), 'red\'s third team kill');
const e1 = ev(S[b1], 'roundEnd')[0];
ok(!!e1 && e1.result.reason === 'kills' && e1.result.mode === 'tdm' && e1.result.winnerTeam === 'red' && !e1.result.draw, 'roundEnd: ended by kills, TDM, winner = red team');
ok(e1 && e1.result.teamScores.red === 3 && e1.result.teamScores.blue === 0 && e1.killLimit === 3, 'result.teamScores = red 3 - blue 0 (kill limit 3)');
ok(e1 && e1.result.podium.length >= 1 && e1.result.podium.every((p) => p.team === 'red') && e1.result.podium[0].id === 'id' + r1 && e1.result.winnerId === 'id' + r1, 'podium lists the WINNING team\'s players, its top scorer first = winnerId');
ok(e1 && e1.champion === 'id' + r1, 'Phase 6 champion crown goes to the winning team\'s top player');
ok(ev(S.A, 'scores').at(-1).find((r) => r.id === 'id' + r1).kills === 3, 'the top player\'s own kill count is still tracked (3)');
ok(e1 && e1.intermissionEnds - Date.now() > 7000, '8 s intermission scheduled');

// =====================================================================================================================
// 5. Mode vote on the podium (+ map vote), tie keeps the current mode
// =====================================================================================================================
S.A.log.length = 0; S.B.log.length = 0;
S.A.send('voteMap', { id: 'symmetry' });
S.A.send('voteMode', { id: 'ffa' });
ok(ev(S.A, 'myModeVote').at(-1) === 'ffa', 'voteMode is echoed (myModeVote)');
let mv = ev(S.B, 'mapVotes').at(-1);
ok(mv.modeVotes.ffa === 1 && mv.modeVotes.tdm === 0 && mv.nextMode === 'ffa' && mv.nextModeName === 'Free For All', 'mapVotes broadcast carries the mode counts: 1 vote for ffa -> next mode ffa');
S.B.send('voteMode', { id: 'tdm' });
mv = ev(S.A, 'mapVotes').at(-1);
ok(mv.modeVotes.ffa === 1 && mv.modeVotes.tdm === 1 && mv.nextMode === 'tdm', '1 v 1 tie keeps the CURRENT mode (tdm)');
const nv = ev(S.A, 'mapVotes').length; S.C.send('voteMode', { id: 'bogus' }); S.C.send('voteMode', {}); S.C.send('voteMode');
ok(ev(S.A, 'mapVotes').length === nv && ev(S.C, 'myModeVote').length === 0, 'invalid mode ids are ignored');
S.B.send('voteMode', { id: 'ffa' });                                     // B changes their vote (one vote per player)
mv = ev(S.A, 'mapVotes').at(-1);
ok(mv.modeVotes.ffa === 2 && mv.modeVotes.tdm === 0 && mv.nextMode === 'ffa', 're-voting moves the vote (one per player): 2 for ffa');
S.B.send('voteMode', { id: 'tdm' }); S.C.send('voteMode', { id: 'tdm' });
mv = ev(S.A, 'mapVotes').at(-1);
ok(mv.modeVotes.tdm === 2 && mv.modeVotes.ffa === 1 && mv.nextMode === 'tdm', '2 v 1 -> tdm');
const ended = ev(S.D, 'roundEnd')[0];
ok(ended.mode === 'tdm' && ended.phase === 'ended' && ended.nextModeId !== undefined && ended.modeVotes !== undefined, 'the ended roundInfo exposes the mode vote fields');

// =====================================================================================================================
// 6. Round 2 = TDM on symmetry: team bases, scores reset, teams kept
// =====================================================================================================================
const teamsBefore = Object.fromEntries(['A', 'B', 'C', 'D'].map((n) => [n, teamOf(n)]));
for (const n of ['A', 'B', 'C', 'D']) S[n].log.length = 0;
await adv(8100);
const rs = ev(S.A, 'roundStart').at(-1);
ok(rs && rs.mode === 'tdm' && rs.mapId === 'symmetry' && rs.n === 2 && rs.teamScores.red === 0 && rs.teamScores.blue === 0 && rs.killLimit === 3, 'round 2: TDM on symmetry, team scores reset to 0-0');
ok(['A', 'B', 'C', 'D'].every((n) => teamOf(n) === teamsBefore[n]), 'teams are kept between TDM rounds (balanced already)');
const placed = {};
for (const n of ['A', 'B', 'C', 'D']) {
  const lg = S[n].log, i = lg.findIndex((l) => l[0] === 'roundStart'), r = lg.slice(i).find((l) => l[0] === 'respawn');
  placed[n] = r && { x: r[1].x, z: r[1].z };
}
ok(['A', 'B', 'C', 'D'].every((n) => placed[n] && isSpawn(placed[n], spawnsOf('symmetry', teamOf(n)))), 'every player respawns in their OWN team base (red z<0, blue z>0)');
ok(new Set(['A', 'B', 'C', 'D'].map((n) => placed[n].x + ',' + placed[n].z)).size === 4, 'round-start spawn points are distinct');
ok(S.A.log.map((l) => l[0]).indexOf('roundStart') < S.A.log.map((l) => l[0]).indexOf('respawn'), 'roundStart is still emitted before the respawns');
{ // later respawns / unstuck stay in the base
  const got = [];
  for (const n of [r1, b1]) for (let i = 0; i < 12; i++) { const n0 = ev(S[n], 'correct').length; S[n].send('unstuck'); const c = ev(S[n], 'correct'); if (c.length > n0) got.push([n, c.at(-1)]); }
  ok(got.length === 24 && got.every(([n, p]) => isSpawn(p, spawnsOf('symmetry', teamOf(n)))), 'unstuck / respawn picks (safeSpawn) only come from the player\'s own base: 24/24');
}
await join('G');
{ const g = ev(S.G, 'init')[0]; ok(isSpawn(g.spawn, spawnsOf('symmetry', teamOf('G'))) && teamOf('G') && g.round.mode === 'tdm', `late joiner (${teamOf('G')}) spawns in their own base`); }
await leave('G');

// =====================================================================================================================
// 7. Time limit with a tie -> draw; podium has no winning team
// =====================================================================================================================
await adv(MATCH.roundMs);
const e2 = ev(S.A, 'roundEnd').at(-1);
ok(e2 && e2.result.reason === 'time' && e2.result.draw && e2.result.winnerTeam === null && e2.result.winnerId === null && e2.champion === null, 'time limit with 0-0: draw, no winning team, no champion');

// =====================================================================================================================
// 8. FFA round: no teams, friendly fire is back
// =====================================================================================================================
for (const n of ['A', 'B', 'C']) S[n].send('voteMode', { id: 'ffa' });
await adv(8100);
const rs3 = ev(S.A, 'roundStart').at(-1);
ok(rs3.n === 3 && rs3.mode === 'ffa' && rs3.killLimit === 15 && rs3.mapId === 'compound' && rs3.modeName === 'Free For All', 'round 3: FFA (3 of 4 voted), kill limit back to 15, map rotated to compound');
ok(lastScores().every((r) => r.team === null), 'FFA: nobody has a team');
await adv(3000);
st(r1, SHX, SHZ); st(r2, SHX, -8);
const h3 = ev(S[r1], 'hit').length;
await shoot(r1, 2);
ok(ev(S[r1], 'hit').length === h3 + 2 && ev(S[r1], 'hit').slice(h3).every((h) => h.id === 'id' + r2), 'FFA: the old teammate can be shot again (hit markers + damage)');
ok(await killOnce(r1, r2), 'FFA: r1 kills r2 (1 kill for the ranking below)');
const others = ['A', 'B', 'C', 'D'].filter((n) => n !== r1 && n !== r2);

await adv(MATCH.roundMs);
const e3 = ev(S.A, 'roundEnd').at(-1);
ok(e3 && e3.result.mode === 'ffa' && e3.result.winnerTeam === null && e3.result.teamScores === null && e3.result.winnerId === 'id' + r1 && e3.result.podium.every((p) => p.team === null), 'FFA round end is unchanged (winner = top player, no team fields)');

// =====================================================================================================================
// 9. FFA -> TDM: snake-draft by last round's ranking; tie-break by score on join; higher score wins at the time limit
// =====================================================================================================================
for (const n of ['A', 'B', 'C', 'D']) S[n].send('voteMode', { id: 'tdm' });
await adv(8100);
const rs4 = ev(S.A, 'roundStart').at(-1);
ok(rs4.n === 4 && rs4.mode === 'tdm' && rs4.mapId === 'symmetry' && rs4.killLimit === 3, 'round 4: TDM again on symmetry');
const expTeams = { [r1]: 'red', [others[0]]: 'blue', [others[1]]: 'blue', [r2]: 'red' };      // ranked: r1 (1-0), the 0-0 players in join order, r2 (0-1) -> R B B R
ok(['A', 'B', 'C', 'D'].every((n) => teamOf(n) === expTeams[n]), `FFA -> TDM snake draft by ranking (R,B,B,R): ${JSON.stringify(Object.fromEntries(['A', 'B', 'C', 'D'].map((n) => [n, teamOf(n)])))}`);
ok(counts().red === 2 && counts().blue === 2, 'drafted teams are 2 v 2');
const bl = others;                                                       // blue = others[0], others[1]; red = r1, r2
ok(await killOnce(bl[0], r2), 'blue scores a team kill');
ok(ev(S[r1], 'teamScores').at(-1).blue === 1 && ev(S[r1], 'teamScores').at(-1).red === 0, 'teamScores: blue 1 - red 0');
await join('G');
ok(counts().red + counts().blue === 5 && teamOf('G') === 'red', 'equal team sizes: the newcomer joins the team that is BEHIND on score (red)');
ok(ev(S.G, 'init')[0].round.teamScores.blue === 1, 'late joiner sees the running team score');
await leave('G');
await adv(MATCH.roundMs);
const e4 = ev(S.A, 'roundEnd').at(-1);
ok(e4 && e4.result.reason === 'time' && e4.result.winnerTeam === 'blue' && !e4.result.draw && e4.result.teamScores.blue === 1 && e4.result.teamScores.red === 0, 'time limit: the team with the higher score (blue 1 - 0) wins');
ok(e4.result.podium.length === 2 && e4.result.podium.every((p) => p.team === 'blue') && e4.result.winnerId === 'id' + bl[0] && e4.champion === 'id' + bl[0], 'podium = blue team\'s top players, champion = blue\'s top scorer');

// =====================================================================================================================
// 10. Disconnect keeps the teams balanced (|red - blue| <= 1)
// =====================================================================================================================
await leave(bl[0]);
ok(Math.abs(counts().red - counts().blue) <= 1, `one blue player leaves: ${counts().red} v ${counts().blue} (no move needed)`);
for (const n of live()) S[n].log.length = 0;
await leave(bl[1]);
ok(counts().red === 1 && counts().blue === 1, `both blue players left: a red player is moved over -> ${counts().red} v ${counts().blue}`);
const movedToasts = live().flatMap((n) => ev(S[n], 'toast').filter((t) => /rebalanced/.test(t)).map(() => n));
ok(movedToasts.length === 1 && teamOf(movedToasts[0]) === 'blue', 'exactly one player is told "Teams rebalanced" and is now on blue');

console.log(fails ? `\n${fails} FAILED` : '\nALL TDM SERVER TESTS PASSED'); process.exit(fails ? 1 : 0);
