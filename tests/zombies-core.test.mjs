// Phase 9A: Zombies PvE foundation on the real server/index.js (stub express/socket.io, fake clock, fake clients) + the Zombies HUD in a vm.
//  1. shared constants + mode registry      2. mode selection (BF_MODE=zombies): init.round, no clock / kill limit, no crates
//  3. loadout: 2 slots, pistol, no shield / heal / grenades, Mule Kick = 3 slots, no drops
//  4. no PvP damage (bullets pass through, no hit / hurt / knockback)     5. passive HP regen (delay, rate, vitals on integer change, maxHp, reset on damage)
//  6. points broadcast (join, change, roundStart, scoreboard)             7. no 5-min timer
//  8. team wipe ends the round ('wiped'), no respawn while the round runs, mode vote + next round, PvP / crates / loadout come back in FFA
//  9. empty server pauses the round       10. client HUD (Wave 1, no shield bar / countdown, $points) + first-person camera wiring (source checks)
// The game has no zombies yet, so damage / downing / points are driven through the BF_TEST hook (globalThis.__bfTest) of the real server.
import fs from 'fs'; import vm from 'vm';
const realNow = Date.now.bind(Date); let off = 0; Date.now = () => realNow() + off;   // fake clock
process.env.PORT = '0'; process.env.BF_MODE = 'zombies'; process.env.BF_TEST = '1';
await import('./server/index.js');
const io = globalThis.__io, T = globalThis.__bfTest;
const { MAPS } = await import('./shared/map.js');
const { MATCH, MODES, MODE_ORDER, MODE_LIST, ZOMBIES, modeKillLimit, isModeId, DEFAULT_MODE } = await import('./shared/weapons.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adv = async (ms) => { off += ms; await sleep(90); };
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const ev = (s, name) => s.log.filter((l) => l[0] === name).map((l) => l[1]);

const S = {}, epoch = {}, gone = new Set();
const join = async (n) => { S[n] = io.connect('id' + n); S[n].send('join', { name: n }); epoch[n] = 0; await sleep(40); };
const track = () => { for (const n of Object.keys(S)) for (const l of S[n].log) if ((l[0] === 'respawn' || l[0] === 'correct') && l[1].epoch > epoch[n]) epoch[n] = l[1].epoch; };
const st = (n, x, z, y = 0) => { track(); S[n].send('state', { x, y, z, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, crouch: false, grounded: true, e: epoch[n] }); };
const P = (n) => T.players.get('id' + n);
const SHX = 50, SHZ = -5;                                                // open corridor of the compound map (x = 50, z in [-20, 0]); the shooter looks down -z
const shoot = async (shooter, n = 4, gap = 150) => { for (let i = 0; i < n; i++) { S[shooter].send('fire', { o: [SHX, 1.55, SHZ], d: [0, 0, -1], seed: 7 + i, t: Date.now(), ads: false }); await adv(gap); } };
const waitFor = async (cond, ms = 4000) => { const t0 = realNow(); while (!cond() && realNow() - t0 < ms) await sleep(25); return cond(); };

// =====================================================================================================================
// 1. Shared constants + mode registry
// =====================================================================================================================
ok(MODES.zombies && MODES.zombies.id === 'zombies' && MODES.zombies.name === 'Zombies', "MODES.zombies = { id: 'zombies', name: 'Zombies' }");
ok(MODE_ORDER.includes('zombies') && MODE_LIST.some((m) => m.id === 'zombies' && m.name === 'Zombies') && isModeId('zombies'), 'zombies is in MODE_ORDER, MODE_LIST and isModeId (joins the mode vote automatically)');
ok(DEFAULT_MODE === 'ffa', 'the default mode is still FFA');
ok(JSON.stringify(ZOMBIES) === JSON.stringify({ startPoints: 500, hitPoints: 10, killPoints: 60, headKillPoints: 100, regenDelayMs: 4000, regenRate: 25, baseSlots: 2, muleKickSlots: 3 }), 'ZOMBIES constants match the spec');
ok(modeKillLimit('zombies') === 0 && modeKillLimit('ffa') === 15 && modeKillLimit('tdm') === MATCH.tdmKillLimit, 'Zombies has no kill limit (0); FFA / TDM limits unchanged');

// =====================================================================================================================
// 2. Mode selection + loadout (first round = zombies via BF_MODE)
// =====================================================================================================================
await join('A');
const initA = ev(S.A, 'init')[0];
ok(T.match.mode === 'zombies' && initA.round.mode === 'zombies' && initA.round.modeName === 'Zombies', 'BF_MODE=zombies: the first round is Zombies (init.round.mode / modeName)');
ok(initA.round.killLimit === 0 && initA.round.timeLimit === 0 && initA.round.endsAt === 0, 'init.round: no kill limit, no time limit, no round clock (killLimit / timeLimit / endsAt = 0)');
ok(initA.round.wave === 1 && initA.round.phase === 'live' && initA.round.modes.some((m) => m.id === 'zombies'), 'init.round: wave 1, live, the mode list offers Zombies');
ok(initA.crates.length === 0 && initA.loot.length === 0, 'no crates and no loot are sent in Zombies');
ok(initA.weapons.length === 2 && initA.weapons[0] && initA.weapons[0].id === 'pistol' && initA.weapons[0].rarity === 'common' && initA.weapons[1] === null, 'loadout: exactly 2 slots = [Common pistol, empty]');
ok(initA.hp === 100 && initA.shield === 0 && (initA.grenades | 0) === 0, 'spawn with 100 HP, NO shield, no grenades');
ok(initA.points === 500 && initA.maxHp === 100 && initA.maxSlots === 2, 'init carries points 500, maxHp 100, maxSlots 2');
{
  const pa = P('A');
  ok(pa.points === 500 && pa.maxHp === 100 && pa.maxSlots === 2 && pa.perks instanceof Set && pa.perks.size === 0 && pa.heal === null && pa.grenades === 0 && pa.shield === 0 && pa.weapons.length === 2,
    'player state: points 500, maxHp 100, maxSlots 2, empty perks Set, heal null, grenades 0, shield 0, 2 weapon slots');
}
ok(ev(S.A, 'points').some((p) => p.id === 'idA' && p.points === 500), 'points { id, points } is broadcast when a player joins');
await join('B');
ok(ev(S.A, 'points').some((p) => p.id === 'idB' && p.points === 500) && ev(S.B, 'points').some((p) => p.id === 'idB' && p.points === 500), "everybody (joiner included) gets the new player's points");
ok(ev(S.B, 'init')[0].players.every((p) => p.points === 500) && ev(S.A, 'playerJoined')[0].points === 500, 'init.players[] and playerJoined carry points');

// ---- Mule Kick: 3 slots, lost again on a life reset ----
{
  const pb = P('B');
  pb.perks.add('mulekick'); T.applyPerks(pb);
  ok(pb.maxSlots === ZOMBIES.muleKickSlots && pb.maxSlots === 3, 'Mule Kick perk -> maxSlots 3');
  T.resetLife(pb);
  ok(pb.maxSlots === 2 && pb.perks.size === 0 && pb.weapons.length === 2 && pb.weapons[0].id === 'pistol' && pb.weapons[1] === null && pb.shield === 0 && pb.heal === null && pb.grenades === 0,
    'resetLife in Zombies: perks cleared, 2 slots, pistol, no shield / heal / grenades');
  pb.perks.add('mulekick'); T.applyPerks(pb); T.resetLife(pb);                       // (perks never survive a reset: the next round starts clean)
  ok(pb.maxSlots === 2, 'perks do not carry over a life reset');
}

// =====================================================================================================================
// 3. No PvP damage: bullets pass straight through other players, no hit marker / hurt / knockback / kill
// =====================================================================================================================
await adv(3000);
st('A', SHX, SHZ); st('B', SHX, -12);                                  // B stands right in A's line of fire (headshot height in any PvP mode)
await adv(200);
S.A.log.length = 0; S.B.log.length = 0;
await shoot('A', 6);
ok(ev(S.A, 'hit').length === 0, 'shooting another player never produces a `hit` marker (0 hits for 6 shots)');
ok(ev(S.B, 'hurt').length === 0 && ev(S.B, 'knockback').length === 0 && ev(S.B, 'died').length === 0 && P('B').hp === 100 && P('B').dead === false, 'the target takes no damage, no knockback, does not die (HP stays 100)');
ok(ev(S.A, 'kill').length === 0 && P('A').kills === 0, 'no kill is scored');
const seen = ev(S.B, 'shot').filter((s) => s.id === 'idA');
ok(seen.length >= 6 && seen.every((s) => s.ends.every((e) => e[3] !== 2)), 'the shots are still broadcast and no tracer ends on a player (bullets pass through)');

// ---- no crates, no loot tick, no drops ----
await adv(3000);
const crate = MAPS.compound.lootCrates.find((c) => c.y === 0);
st('A', crate.x, crate.z); await adv(300);
S.A.send('interact', { k: 'crate', id: 0 });
S.A.log.length = 0; await sleep(300);
ok(ev(S.A, 'crateState').length === 0 && ev(S.B, 'crateState').length === 0, 'standing on a crate (walk-open) or pressing E on one opens nothing in Zombies');
S.A.log.length = 0;
S.A.send('adminCmd', { cmd: 'give smg rare' }); await sleep(60);
const sp = ev(S.A, 'lootSpawn').at(-1);
S.A.send('interact', { k: 'loot', id: sp.id }); await sleep(60);
const inv1 = ev(S.A, 'inv').at(-1);
ok(inv1 && inv1.weapons.length === 2 && inv1.weapons[1] && inv1.weapons[1].id === 'smg' && inv1.slot === 1, 'a picked-up weapon fills the 2nd (and last) slot');
S.A.send('adminCmd', { cmd: 'give shotgun common' }); await sleep(60);
S.A.send('interact', { k: 'loot', id: ev(S.A, 'lootSpawn').at(-1).id }); await sleep(60);
const inv2 = ev(S.A, 'inv').at(-1);
ok(inv2.weapons.length === 2 && inv2.weapons[1].id === 'shotgun', 'with both slots full a pickup swaps the held weapon (still 2 slots)');
const invCount = ev(S.A, 'inv').length;
S.A.send('dropWeapon'); await sleep(60);
ok(ev(S.A, 'inv').length === invCount && P('A').weapons[1].id === 'shotgun', 'dropWeapon does nothing in Zombies');
S.A.send('switch', { slot: 2 }); S.A.send('switch', { slot: 0 }); await sleep(60);
ok(P('A').slot === 0, 'switching to a non-existent 3rd slot is refused; slot 1 -> 0 works');
S.A.send('switch', { slot: 1 }); await sleep(30);
T.resetLife(P('A')); T.sendPoints(P('A'));                              // back to the plain pistol loadout for the rest of the suite
{
  const spawnsBefore = ev(S.A, 'lootSpawn').length;
  T.eliminate(P('B'), P('B'), null, false);                              // B downs itself (suicide path): the victim must not drop anything
  await sleep(120);
  ok(ev(S.A, 'lootSpawn').length === spawnsBefore, 'a downed player drops no weapons / items / grenades in Zombies');
  T.resetLife(P('B')); P('B').respawnAt = 0;
  S.A.log.length = 0; S.B.log.length = 0;
}

// =====================================================================================================================
// 4. Passive healing: 4 s after the last damage, +25 HP/s (20 Hz steps), `vitals` whenever the integer HP changes, capped at maxHp
// =====================================================================================================================
{
  const pb = P('B');
  ok(pb.hp === 100 && pb.dead === false, 'B is back at full HP (alive) for the regen test');
  T.applyDamage(pb, 40, P('A')); S.B.log.length = 0;
  ok(pb.hp === 60 && pb.shield === 0, 'B takes 40 damage straight off HP (no shield): 60 HP');
  await adv(2500);
  ok(pb.hp === 60 && ev(S.B, 'vitals').length === 0, 'no regeneration during the 4 s delay (2.5 s after damage: still 60, no vitals)');
  await adv(1900);                                                       // > 4 s since the damage
  await sleep(500);
  const v1 = ev(S.B, 'vitals');
  ok(pb.hp > 60 && pb.hp < 100 && v1.length > 0, `after the delay HP climbs (hp ${pb.hp.toFixed(2)}, ${v1.length} vitals)`);
  ok(v1.every((v) => Number.isInteger(v.hp) && v.shield === 0) && v1.every((v, i) => i === 0 || (v.hp > v1[i - 1].hp && v.hp - v1[i - 1].hp <= 2)), 'vitals carry integer HP, strictly increasing, at most +2 per 20 Hz tick (25 HP/s = 1.25 per tick)');
  // damage during the regen restarts the delay
  T.applyDamage(pb, 10, P('A')); const hpHit = pb.hp, nV = ev(S.B, 'vitals').length;
  await sleep(400);
  ok(pb.hp === hpHit && ev(S.B, 'vitals').length === nV, 'taking damage again restarts the 4 s delay (HP frozen, no vitals)');
  await adv(4200);
  ok(await waitFor(() => pb.hp === 100), `regeneration continues after the new delay and stops exactly at maxHp (hp ${pb.hp})`);
  await sleep(150);
  const vN = ev(S.B, 'vitals').length, last = ev(S.B, 'vitals').at(-1);
  await sleep(300);
  ok(last.hp === 100 && ev(S.B, 'vitals').length === vN && pb.hp === 100, 'the last vitals reports 100 and nothing more is sent at full HP');
  // maxHp is the cap, not a hard-coded 100
  pb.maxHp = 120; await sleep(60);
  ok(await waitFor(() => pb.hp === 120) && ev(S.B, 'vitals').at(-1).hp === 120, 'a raised maxHp (120) is respected: HP regenerates up to 120 and no further');
  await sleep(200); ok(pb.hp === 120, 'no overshoot above maxHp');
  pb.maxHp = 100; pb.hp = 100;
  // no regeneration while dead
  T.applyDamage(pb, 30, P('A')); T.eliminate(P('A'), pb, 'pistol', false);
  ok(pb.dead === true, 'B is down');
  const hpDown = pb.hp; await adv(5000); await sleep(300);
  ok(pb.hp === hpDown, 'a downed player does not regenerate');
  // (B stays down here on purpose: the wipe section below uses it; A is still standing)
}

// =====================================================================================================================
// 5. Points broadcast
// =====================================================================================================================
{
  const pa = P('A'); S.A.log.length = 0; S.B.log.length = 0;
  T.addPoints(pa, ZOMBIES.hitPoints);
  ok(ev(S.A, 'points').at(-1)?.id === 'idA' && ev(S.A, 'points').at(-1).points === 510 && ev(S.B, 'points').at(-1)?.points === 510, 'addPoints(+10) broadcasts { id, points: 510 } to everybody');
  T.addPoints(pa, ZOMBIES.killPoints); T.addPoints(pa, ZOMBIES.headKillPoints);
  ok(pa.points === 670 && ev(S.B, 'points').at(-1).points === 670 && ev(S.B, 'points').length === 3, 'every point change is its own broadcast (510, 570, 670)');
  T.addPoints(pa, -100000);
  ok(pa.points === 0 && ev(S.A, 'points').at(-1).points === 0, 'points never go below 0');
  T.addPoints(pa, 500);
  await sleep(1150);
  const rows = ev(S.B, 'scores').at(-1);
  ok(rows && rows.find((r) => r.id === 'idA').points === 500 && rows.find((r) => r.id === 'idB').points === 500, 'the scoreboard rows carry points while in Zombies');
}

// =====================================================================================================================
// 6. No round clock / kill limit; the round only ends when everybody is down
// =====================================================================================================================
{
  const re0 = ev(S.A, 'roundEnd').length;
  await adv(MATCH.roundMs + 20000);                                      // way past the 5 minute limit of the other modes
  await sleep(150);
  ok(ev(S.A, 'roundEnd').length === re0 && T.match.phase === 'live', 'a Zombies round does not end at the 5:00 time limit');
  P('A').kills = 99; await sleep(150);
  ok(T.match.phase === 'live', 'and there is no kill limit (99 kills does nothing)');
  P('A').kills = 0;
}

// =====================================================================================================================
// 7. Team wipe: B is already down, A still stands -> the round runs; A goes down -> the round ends ('wiped')
// =====================================================================================================================
{
  const rs0 = ev(S.B, 'respawn').length;
  await adv(4000);                                                       // > RESPAWN_MS (3 s): any other mode would have respawned B by now
  ok(ev(S.B, 'respawn').length === rs0 && P('B').dead === true, 'a downed player is NOT respawned while the round runs (stays down)');
  ok(T.match.phase === 'live' && ev(S.A, 'roundEnd').length === 0, 'one player still standing = the round continues');
  T.addPoints(P('B'), 100);                                              // B 600 vs A 500 -> B first on the podium
  S.A.log.length = 0; S.B.log.length = 0;
  T.eliminate(P('A'), P('A'), null, false);                              // the last living player goes down
  ok(await waitFor(() => ev(S.A, 'roundEnd').length > 0), 'all players dead -> roundEnd is emitted');
  const info = ev(S.A, 'roundEnd')[0], r = info.result;
  ok(T.match.phase === 'ended' && info.phase === 'ended' && r.reason === 'wiped' && r.mode === 'zombies', "round result: reason 'wiped', mode 'zombies'");
  ok(r.draw === true && r.winnerId === null && info.champion === null, 'PvE: no winner, no champion');
  ok(r.podium.length === 2 && r.podium[0].id === 'idB' && r.podium[0].points === 600 && r.podium[1].id === 'idA' && r.podium[1].points === 500, 'podium lists the players by points: ' + r.podium.map((p) => p.name + ' $' + p.points).join(', '));
  ok(r.wave === 1 && info.wave === 1, 'the result carries the wave (1)');
  ok(ev(S.A, 'died').length === 1 && ev(S.A, 'died')[0].respawnIn === 0, "the last player's `died` has respawnIn 0 (no respawn timer in Zombies)");
  // mode vote works with zombies in the list, then FFA wins
  S.A.send('voteMode', { id: 'zombies' }); S.B.send('voteMode', { id: 'ffa' }); S.A.send('voteMode', { id: 'ffa' }); await sleep(60);
  ok(ev(S.A, 'myModeVote').at(-1) === 'ffa' && ev(S.A, 'mapVotes').at(-1).nextMode === 'ffa' && ev(S.A, 'mapVotes').at(-1).modeVotes.zombies === 0 && ev(S.A, 'mapVotes').at(-1).modeVotes.ffa === 2, 'the podium mode vote accepts zombies / ffa (votes counted, next mode = ffa)');
  S.A.log.length = 0; S.B.log.length = 0;
  await adv(MATCH.intermissionMs + 500);
  await waitFor(() => ev(S.A, 'roundStart').length > 0);
}

// =====================================================================================================================
// 8. Round 2 = FFA: everything Zombies switched off is back (3 slots, shield, crates, PvP damage); no points traffic
// =====================================================================================================================
{
  const rs = ev(S.A, 'roundStart')[0], ra = ev(S.A, 'respawn').at(-1);
  ok(rs && rs.mode === 'ffa' && rs.killLimit === MATCH.killLimit && rs.timeLimit === MATCH.roundMs && rs.endsAt > 0 && rs.wave === undefined, 'FFA round: kill limit 15, 5:00 clock, no wave');
  ok(rs.crates.length > 0, 'FFA round: crates are back');
  ok(ra.weapons.length === 3 && ra.shield === 50 && ra.hp === 100 && ra.points === undefined, 'FFA loadout: 3 slots, 50 shield, no points in the payload');
  ok(ev(S.A, 'points').length === 0 && ev(S.B, 'points').length === 0, 'no `points` events outside Zombies');
  T.addPoints(P('A'), 50); await sleep(60);
  ok(ev(S.A, 'points').length === 0, 'addPoints is a no-op outside Zombies');
  await sleep(1150);
  ok(ev(S.A, 'scores').at(-1).every((r) => r.points === undefined), 'scoreboard rows have no points outside Zombies');
  // PvP control: the very same shots now hurt
  await adv(3000);
  st('A', SHX, SHZ); st('B', SHX, -12); await adv(200);
  S.A.log.length = 0; S.B.log.length = 0;
  await shoot('A', 3);
  ok(ev(S.A, 'hit').length === 3 && ev(S.B, 'hurt').length === 3 && P('B').hp + P('B').shield < 150, 'control: in FFA the same shots hit and hurt (friendly fire switch is Zombies-only)');
  // end the FFA round (admin) and vote Zombies back in
  S.A.send('adminCmd', { cmd: 'limpan' }); await sleep(80);
  ok(T.match.phase === 'ended', 'FFA round ended (admin)');
  S.A.send('voteMode', { id: 'zombies' }); S.B.send('voteMode', { id: 'zombies' }); await sleep(60);
  S.A.log.length = 0; S.B.log.length = 0;
  await adv(MATCH.intermissionMs + 500);
  await waitFor(() => ev(S.A, 'roundStart').length > 0);
}

// =====================================================================================================================
// 9. Round 3 = Zombies again: clean start (points 500, 2 slots, no shield), points re-broadcast on roundStart
// =====================================================================================================================
{
  const rs = ev(S.A, 'roundStart')[0], ra = ev(S.A, 'respawn').at(-1), rb = ev(S.B, 'respawn').at(-1);
  ok(rs && rs.mode === 'zombies' && rs.wave === 1 && rs.killLimit === 0 && rs.timeLimit === 0 && rs.endsAt === 0 && rs.crates.length === 0, 'roundStart (Zombies): wave 1, no limits, no clock, no crates');
  ok(ra.weapons.length === 2 && ra.weapons[0].id === 'pistol' && ra.weapons[1] === null && ra.shield === 0 && ra.hp === 100 && ra.heal === null && ra.grenades === 0, 'round-start respawn: 2 slots [pistol, empty], 0 shield, 100 HP, no heal, no grenades');
  ok(ra.points === 500 && rb.points === 500 && ra.maxHp === 100 && ra.maxSlots === 2, 'respawn payload carries points 500 / maxHp / maxSlots');
  const pts = ev(S.A, 'points');
  ok(pts.some((p) => p.id === 'idA' && p.points === 500) && pts.some((p) => p.id === 'idB' && p.points === 500), 'points are re-broadcast for every player on roundStart (reset to 500 from 600 / 500)');
  ok(P('A').dead === false && P('B').dead === false && P('A').points === 500 && P('B').points === 500 && P('B').perks.size === 0, 'everybody is alive again with 500 points and no perks');
}

// =====================================================================================================================
// 10. Empty server pauses the round
// =====================================================================================================================
{
  const n = T.match.n;
  io.disconnect('idA'); io.disconnect('idB'); gone.add('A'); gone.add('B');
  await sleep(80);
  await adv(MATCH.roundMs * 2);
  ok(T.match.phase === 'live' && T.match.n === n && T.players.size === 0, 'with nobody connected the round neither ends nor wipes ("!players.size pauses")');
  await join('C');
  const iC = ev(S.C, 'init')[0];
  ok(iC.round.phase === 'live' && iC.round.n === n && iC.round.mode === 'zombies' && iC.points === 500, 'the first player back joins the same live Zombies round with 500 points');
}

// =====================================================================================================================
// 11. Client: HUD in a vm (real Phase 4 HUD block + helper region of main.js) + first-person camera wiring (source checks)
// =====================================================================================================================
const src = fs.readFileSync('./public/js/main.js', 'utf8'), html = fs.readFileSync('./public/index.html', 'utf8');
{
  const a = src.indexOf('// ---------- Phase 4 HUD'), b = src.indexOf('// ---------- Main loop');
  const th1 = src.indexOf('// ---- Phase 8 team helpers'), th2 = src.indexOf('// ---- end Phase 8 team helpers');
  class El { constructor(tag) { this.tag = tag; this.children = []; this.style = {}; this._t = ''; this.className = ''; this.classList = { s: new Set(), toggle: (c, f) => (f ? this.classList.s.add(c) : this.classList.s.delete(c)), add: (c) => this.classList.s.add(c), remove: (c) => this.classList.s.delete(c) }; this.clientWidth = 440; this.clientHeight = 36; this.width = 0; this.height = 0; this.calls = []; }
    set textContent(v) { this._t = String(v); this.children = []; } get textContent() { return this._t + this.children.map((c) => c.textContent).join(''); }
    append(...n) { for (const x of n) { if (typeof x === 'string') { const e = new El('#t'); e._t = x; this.children.push(e); } else { x.parent = this; this.children.push(x); } } }
    appendChild(c) { c.parent = this; this.children.push(c); return c; } remove() { } get firstChild() { return this.children[0]; }
    getContext() { const calls = this.calls; return new Proxy({}, { get: (t, k) => (k === 'measureText' ? () => ({ width: 10 }) : (typeof k === 'string' && /^(fill|stroke|move|line|begin|close|clear|set)/.test(k) ? (...x) => calls.push([k, ...x]) : t[k])), set: (t, k, v) => { t[k] = v; return true; } }); } }
  const els = {}; const $ = (id) => (els[id] ||= new El(id));
  const { TEAMS } = await import('./shared/weapons.js');
  const ctx = { TEAMS, $, document: { createElement: (t) => new El(t) }, devicePixelRatio: 2, addEventListener() { }, Math, String, Set, Map, Array, Object, console, setTimeout: () => 0, performance: { now: () => 1000 }, SFX: { rare() { }, streak() { }, scope() { } } };
  vm.createContext(ctx);
  vm.runInContext(`
let scores = [], myId = 'me', yaw = 0, dead = false, scopeK = 0, scopeShown = false, mouseHeld = false;
const MATCH = { roundMs: 300000, killLimit: 15 };
let round = { n: 1, phase: 'live', endsAt: 0, intermissionEnds: 0, timeLimit: 300000, killLimit: 15, result: null };
const roundLive = () => round.phase === 'live';
${src.slice(th1, th2)}
let srv = 1000000; const serverNow = () => srv;
const me = { x: 0, y: 0, z: 0 }; const loot = { crates: new Map() };
let toastMsg = ''; const toast = (m) => { toastMsg = m; };
const socket = { on() { }, emit() { } };
${src.slice(a, b)}
`, ctx);
  const run = (c) => vm.runInContext(c, ctx);
  run("applyRound({ n: 1, phase: 'live', mode: 'ffa', modeName: 'Free For All', endsAt: srv + 272500, intermissionEnds: 0, timeLimit: 300000, killLimit: 15, mapName: 'Compound', result: null })");
  run('lastSec = -1; updateRoundHud()');
  ok($('rnum').textContent === 'Round 1' && $('rtime').style.display === '' && $('rtime').textContent === '4:33', 'control: FFA still shows "Round 1" and the mm:ss countdown');
  run("applyRound({ n: 3, phase: 'live', mode: 'zombies', modeName: 'Zombies', wave: 1, endsAt: 0, intermissionEnds: 0, timeLimit: 0, killLimit: 0, mapName: 'Compound', result: null })");
  ok($('rnum').textContent === 'Wave 1', 'Zombies: #rnum shows "Wave 1": ' + $('rnum').textContent);
  ok($('rtime').style.display === 'none', 'Zombies: the #rtime countdown is hidden');
  const t0 = $('rtime').textContent; run('lastSec = -1; updateRoundHud()');
  ok($('rtime').textContent === t0, 'Zombies: updateRoundHud does not write a countdown');
  ok($('rmap').textContent === 'Compound · Zombies', '#rmap: map · Zombies (' + $('rmap').textContent + ')');
  run("pointsById.set('me', 500); updateLeader()");
  ok($('rlead').textContent === '$500' && $('rlead').classList.s.has('pts'), 'Zombies: #rlead shows the player points "$500"');
  ok($('rteams').style.display === 'none', 'Zombies: no team strip');
  run("pointsById.set('me', 1260); pointsById.set('x', 40); updateLeader()");
  ok($('rlead').textContent === '$1260', 'only MY points are shown (others: ' + $('rlead').textContent + ')');
  ok(run('isZm()') === true && run('myPoints()') === 1260, 'isZm() / myPoints()');
  run("applyRound({ n: 3, phase: 'ended', mode: 'zombies', modeName: 'Zombies', wave: 1, intermissionEnds: srv + 6000, killLimit: 0, maps: [], result: { n: 3, reason: 'wiped', draw: true, winnerId: null, mode: 'zombies', wave: 1, podium: [{ id: 'me', name: 'Me', kills: 0, deaths: 1, points: 1260 }, { id: 'x', name: 'Ex', kills: 0, deaths: 1, points: 40 }] } })");
  ok($('roundend').style.display === 'grid' && $('rwinner').textContent.includes('Wave 1') && $('rchamp').style.display === 'none', 'Zombies round-end card: "Wave 1 - team down", no champion badge: ' + $('rwinner').textContent);
  ok($('podium').children.length === 2 && $('podium').children.some((c) => c.children[1].textContent === '$1260') && !$('podium').children.some((c) => c.textContent.includes('CHAMPION')), 'Zombies podium shows points ($1260), no CHAMPION');
  run("applyRound({ n: 4, phase: 'live', mode: 'ffa', modeName: 'Free For All', endsAt: srv + 300000, intermissionEnds: 0, timeLimit: 300000, killLimit: 15, result: null }); scores = []; updateLeader()");
  ok($('rnum').textContent === 'Round 4' && $('rtime').style.display === '' && !$('rlead').classList.s.has('pts') && $('rlead').textContent === 'First to 15 kills', 'back to FFA: Round N, countdown + kill leader line return');
}
ok(/const isZm = \(\) => round\.mode === 'zombies';/.test(src), "main.js: const isZm = () => round.mode === 'zombies'");
ok(/id="shwrap"[^>]*><div id="shbar">/.test(html) && /\$\('shwrap'\)\.style\.display = zmHud \? 'none'/.test(src), 'index.html + updateHud: the #shbar parent .bar (#shwrap) is hidden in Zombies');
{
  const cam = src.slice(src.indexOf('function updateCamera('), src.indexOf('function updateDeathCam'));
  ok(/const fp = isZm\(\) && !dead;/.test(cam) && /if \(fp\) \{ sh = 0; cd = 0\.03; myChar\.group\.visible = false; \}/.test(cam), 'updateCamera: Zombies + alive => sh = 0, cd = 0.03, body hidden (first person)');
  ok(/_dir\.y \+= fp \? 0 :/.test(cam), 'updateCamera: no over-the-shoulder lift in first person');
  ok(/const vm = \{ root: new THREE\.Group\(\)/.test(src) && /camera\.add\(vm\.root\); scene\.add\(camera\);/.test(src) && /new WeaponRig\(w\.id, fx\)/.test(src), 'first-person viewmodel: camera-local WeaponRig rig attached to the camera (camera is in the scene)');
  ok(/vmMuzzle\(_m\); else myChar\.muzzleWorld\(_m\)/.test(src) && /hookViewmodel\(myChar\)/.test(src), 'tryFire uses the viewmodel muzzle in first person; weapon events are mirrored onto the viewmodel');
  ok(/for \(let i = 1; i <= inv\.length; i\+\+\)/.test(src) && /if \(isZm\(\)\) return;/.test(src), 'hotbar / weapon cycling follow inv.length (2 slots, 3 with Mule Kick); no heal slot in Zombies');
}
ok(!/PointLight|SpotLight|DirectionalLight|AmbientLight|HemisphereLight|AdditiveBlending/.test(src), 'Phase 3-5 invariant: no Three.js lights and no additive blending in main.js');

console.log(fails ? `\n${fails} ZOMBIES TEST(S) FAILED` : '\nALL ZOMBIES CORE TESTS PASSED');
process.exit(fails ? 1 : 0);
