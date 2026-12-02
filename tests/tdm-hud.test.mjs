// Phase 8: Team Deathmatch HUD. Like tests/hud.test.mjs this slices REAL code out of public/js/main.js and runs it in a vm with a fake DOM:
//  - the "Phase 8 team helpers" lines (teamById / teamScores / isTdm / myTeam / isTeammate)
//  - the "Phase 4 HUD" block (round HUD, leader line / team score strip, podium + winning team, map + mode vote)
//  - renderScores / scoreRow (team-grouped Tab scoreboard) and applyTeams / syncTeams (team tint wiring)
import fs from 'fs'; import vm from 'vm';
import { TEAMS } from '../shared/weapons.js';
const src = fs.readFileSync(new URL('../public/js/main.js', import.meta.url), 'utf8');
const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error('slice markers missing: ' + a + ' .. ' + b); return src.slice(i, j); };
const helpers = cut('// ---- Phase 8 team helpers', '// ---- end Phase 8 team helpers');
const teamsWiring = cut('// Phase 8: paint every character', 'function addRemote');
const scoreboard = cut('// Phase 8: TDM groups the table by team', "setInterval(() => { if ($('score')");
const block = cut('// ---------- Phase 4 HUD', '// ---------- Main loop');

class El { constructor(tag) { this.tag = tag; this.children = []; this.style = {}; this._t = ''; this.className = ''; this.classList = { s: new Set(), toggle: (c, f) => (f ? this.classList.s.add(c) : this.classList.s.delete(c)), add: (c) => this.classList.s.add(c), remove: (c) => this.classList.s.delete(c) }; this.clientWidth = 440; this.clientHeight = 36; this.width = 0; this.height = 0; this.calls = []; }
  set textContent(v) { this._t = String(v); this.children = []; } get textContent() { return this._t + this.children.map((c) => c.textContent).join(''); }
  append(...n) { for (const x of n) { if (typeof x === 'string') { const e = new El('#t'); e._t = x; this.children.push(e); } else { x.parent = this; this.children.push(x); } } }
  appendChild(c) { c.parent = this; this.children.push(c); return c; } remove() { if (this.parent) { const i = this.parent.children.indexOf(this); if (i >= 0) this.parent.children.splice(i, 1); } } get firstChild() { return this.children[0]; }
  getContext() { const calls = this.calls; return new Proxy({}, { get: (t, k) => (k === 'measureText' ? () => ({ width: 10 }) : (typeof k === 'string' && /^(fill|stroke|move|line|begin|close|clear|set)/.test(k) ? (...a) => calls.push([k, ...a]) : t[k])), set: (t, k, v) => { t[k] = v; return true; } }); } }
const els = {}; const $ = (id) => (els[id] ||= new El(id));            // every DOM id is auto-created, so new ids need no mocking
const ctx = { TEAMS, $, document: { createElement: (t) => new El(t) }, devicePixelRatio: 2, addEventListener() {}, Math, String, Set, Map, Array, Object, console, setTimeout: () => 0, performance: { now: () => 1000 },
  SFX: { rare() {}, streak() {}, scope() {} } };
vm.createContext(ctx);
vm.runInContext(`
let scores = [], myId = 'me', yaw = 0, dead = false, scopeK = 0, scopeShown = false, mouseHeld = false, rtt = 40;
const MATCH = { roundMs: 300000, killLimit: 15 };
let round = { n: 1, phase: 'live', endsAt: 0, intermissionEnds: 0, timeLimit: 300000, killLimit: 15, result: null };
const roundLive = () => round.phase === 'live';
${helpers}
let srv = 1000000; const serverNow = () => srv;
const me = { x: 0, y: 0, z: 0 };
const loot = { crates: new Map() };
const toast = () => {};
const socket = { on(ev, fn) { (globalThis.H ||= {})[ev] = fn; }, emit(ev, d) { (globalThis.EM ||= []).push([ev, d]); } };
const mkChar = (n) => ({ team: undefined, calls: 0, setTeam(t) { this.team = t; this.calls++; this.n = n; } });
let myChar = mkChar('me'); const remotes = new Map([['x', { char: mkChar('x') }], ['y', { char: mkChar('y') }], ['z', { char: mkChar('z') }]]);
${block}
${scoreboard}
${teamsWiring}
`, ctx);
const run = (c) => vm.runInContext(c, ctx);
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const MAPS2 = [{ id: 'compound', name: 'Compound' }, { id: 'symmetry', name: 'Twin Bridges' }], MODES2 = [{ id: 'ffa', name: 'Free For All' }, { id: 'tdm', name: 'Team Deathmatch' }];
const setTeams = (o) => run(`teamById.clear(); ${Object.entries(o).map(([k, v]) => `teamById.set('${k}', ${JSON.stringify(v)});`).join('')}`);
const rows = [
  { id: 'me', name: 'Me', kills: 4, deaths: 2, ping: 0, team: 'red' }, { id: 'x', name: 'Xan', kills: 7, deaths: 1, ping: 30, team: 'red' },
  { id: 'y', name: 'Yo', kills: 5, deaths: 3, ping: 55, team: 'blue', champ: true }, { id: 'z', name: 'Zed', kills: 1, deaths: 6, ping: 80, team: 'blue' },
];

// ---------- helpers ----------
setTeams({ me: 'red', x: 'red', y: 'blue' });
run("round.mode = 'ffa'");
ok(run('isTdm()') === false && run('myTeam()') === null && run("isTeammate('x')") === false, 'FFA: no teams, nobody is a teammate');
run("round.mode = 'tdm'");
ok(run('isTdm()') === true && run('myTeam()') === 'red' && run("isTeammate('x')") === true && run("isTeammate('y')") === false && run("isTeammate('nobody')") === false, 'TDM: myTeam = red, x is a teammate, y is an enemy, unknown id is not');
setTeams({ x: 'red' });
ok(run('myTeam()') === null && run("isTeammate('x')") === false, 'no team known for me yet -> nobody counts as a teammate (shots are never blocked by guesswork)');
ok(/!isTeammate\(id\)/.test(cut('const targets = [];', 'const aimHit')), 'tryFire builds its target list WITHOUT teammates (client prediction matches the server pass-through)');

// ---------- round HUD ----------
setTeams({ me: 'red', x: 'red', y: 'blue', z: 'blue' });
run(`scores = ${JSON.stringify(rows)}`);
run(`applyRound({ n: 2, phase: 'live', mode: 'tdm', modeName: 'Team Deathmatch', killLimit: 30, mapId: 'symmetry', mapName: 'Twin Bridges', maps: ${JSON.stringify(MAPS2)}, modes: ${JSON.stringify(MODES2)}, teamScores: { red: 4, blue: 7 }, endsAt: srv + 300000, intermissionEnds: 0, result: null })`);
ok($('rteams').style.display === 'flex' && $('rredn').textContent === '4' && $('rbluen').textContent === '7', 'TDM round HUD shows the Red vs Blue score strip: ' + $('rredn').textContent + ' - ' + $('rbluen').textContent);
ok($('rredbox').classList.s.has('mine') && !$('rbluebox').classList.s.has('mine'), 'my team\'s box is highlighted');
const lead = $('rlead'), tag = lead.children.find((c) => c.tag === 'b');
ok(lead.textContent === 'You are RED · first to 30' && tag && tag.style.color === '#b5533c', 'leader line becomes "You are RED · first to 30" with the team colour: ' + lead.textContent);
ok($('rmap').textContent === 'Twin Bridges · Team Deathmatch' && $('rnum').textContent === 'Round 2', 'map line names the mode in TDM');
ctx.H.teamScores({ red: 5, blue: 7 });
ok($('rredn').textContent === '5' && $('rbluen').textContent === '7', 'live `teamScores` event updates the strip');
setTeams({ me: 'blue', x: 'red', y: 'blue' }); run('updateLeader()');
ok($('rbluebox').classList.s.has('mine') && !$('rredbox').classList.s.has('mine') && $('rlead').textContent === 'You are BLUE · first to 30', 'blue player: blue box highlighted, line says BLUE');
setTeams({}); run('updateLeader()');
ok($('rlead').textContent === 'First team to 30 kills', 'team not known yet: neutral line');
setTeams({ me: 'red', x: 'red', y: 'blue', z: 'blue' });

// FFA display unchanged
run(`applyRound({ n: 3, phase: 'live', mode: 'ffa', modeName: 'Free For All', killLimit: 15, mapName: 'Compound', teamScores: { red: 0, blue: 0 }, endsAt: srv + 300000, result: null })`);
run("scores = [{id:'x',name:'Zed',kills:7,deaths:1},{id:'me',name:'Me',kills:4,deaths:2}]; updateLeader()");
ok($('rteams').style.display === 'none' && $('rlead').textContent === '★ Zed 7 / 15 · You 4' && $('rmap').textContent === 'Compound', 'FFA keeps the old display: no team strip, leader line, plain map name');
ok(run('myTeam()') === null, 'myTeam() is null in FFA even if stale team data exists');
run(`scores = ${JSON.stringify(rows)}`);

// ---------- scoreboard (Tab) ----------
run(`applyRound({ n: 4, phase: 'live', mode: 'tdm', modeName: 'Team Deathmatch', killLimit: 30, mapName: 'Twin Bridges', teamScores: { red: 12, blue: 9 }, endsAt: srv + 1000, result: null })`);
run('renderScores()');
let body = $('scorebody'), cls = body.children.map((r) => r.className);
ok(cls.join('|') === 'teamhead red mine|team-red|me team-red|teamhead blue|team-blue|team-blue', 'TDM scoreboard groups by team: red header + 2 red rows, blue header + 2 blue rows: ' + cls.join('|'));
ok(body.children[0].textContent === 'RED TEAM · 12 kills · 2 players' && body.children[3].textContent === 'BLUE TEAM · 9 kills · 2 players', 'team headers show the team score (not the sum of members) + head count: ' + body.children[0].textContent);
ok(body.children[1].children[0].textContent.startsWith('Xan') && body.children[2].children[0].textContent.startsWith('Me'), 'players are sorted by kills inside their team (Xan 7 before Me 4)');
const badge = body.children[1].children[0].children.find((c) => c.className === 'tbadge red');
ok(badge && badge.textContent === 'RED', 'every row carries a team badge');
ok(body.children[4].children[0].children.some((c) => c.className === 'champ') && body.children[4].children[0].children.some((c) => c.className === 'tbadge blue'), 'Phase 6 CHAMPION badge still renders next to the team badge');
ok(body.children[2].children[3].textContent === '40', 'own ping column uses the measured rtt');
setTeams({ me: 'blue' }); run('renderScores()');
ok($('scorebody').children[0].className === 'teamhead red' && $('scorebody').children[3].className === 'teamhead blue mine', 'the viewer\'s own team header is marked');
run(`scores = scores.concat([{ id: 'w', name: 'NoTeam', kills: 0, deaths: 0, ping: 1, team: null }]); renderScores()`);
ok($('scorebody').children.at(-1).children[0].textContent === 'NoTeam', 'a player without a team is still listed (never hidden)');
run(`applyRound({ n: 5, phase: 'live', mode: 'ffa', killLimit: 15, mapName: 'Compound', endsAt: srv + 1000, result: null })`);
run(`scores = ${JSON.stringify(rows.map((r) => ({ ...r, team: null })))}; renderScores()`);
body = $('scorebody');
ok(body.children.length === 4 && body.children.every((r) => !r.className.includes('team')) && body.children[0].children[0].textContent === 'Xan', 'FFA scoreboard stays a flat list sorted by kills, no team rows / badges');
setTeams({ me: 'red', x: 'red', y: 'blue', z: 'blue' }); run(`scores = ${JSON.stringify(rows)}`);

// ---------- podium: winning team + top players ----------
const podium = [{ id: 'x', name: 'Xan', kills: 11, deaths: 2, team: 'red' }, { id: 'me', name: 'Me', kills: 9, deaths: 4, team: 'red' }];
run(`applyRound({ n: 6, phase: 'ended', mode: 'tdm', modeName: 'Team Deathmatch', mapId: 'symmetry', mapName: 'Twin Bridges', maps: ${JSON.stringify(MAPS2)}, modes: ${JSON.stringify(MODES2)}, killLimit: 30, intermissionEnds: srv + 8000, teamScores: { red: 30, blue: 22 },
  result: { n: 6, reason: 'kills', draw: false, winnerId: 'x', winnerTeam: 'red', mode: 'tdm', teamScores: { red: 30, blue: 22 }, podium: ${JSON.stringify(podium)} } })`);
ok($('roundend').style.display === 'grid' && $('rwinner').textContent === 'Red Team wins' && $('rwinner').style.color === '#b5533c' && $('rtitle').textContent === 'ROUND 6 COMPLETE', 'podium headline names the winning team in its colour: ' + $('rwinner').textContent);
ok($('rscore').style.display === 'block' && $('rscore').textContent === 'RED (you) 30 – 22 BLUE' && $('rscore').children[0].style.color === '#b5533c' && $('rscore').children[2].style.color === '#3c6eb5', 'final score line: ' + $('rscore').textContent);
ok($('rreason').textContent === 'First team to 30 kills', 'reason line: ' + $('rreason').textContent);
ok($('podium').children.map((c) => c.className).join('|') === 'pod p2 me t-red|pod p1 t-red', 'podium shows the winning team\'s top players with team classes: ' + $('podium').children.map((c) => c.className).join('|'));
ok($('rchamp').style.display === 'none' && $('podium').children.find((c) => c.className.startsWith('pod p1')).children[0].textContent === 'XanCHAMPION' && !$('podium').children.find((c) => c.className.startsWith('pod p2')).children[0].textContent.includes('CHAMPION'), 'CHAMPION badge goes on the winning team\'s top player only (not next to the team headline)');
run(`applyRound({ n: 7, phase: 'ended', mode: 'tdm', maps: ${JSON.stringify(MAPS2)}, killLimit: 30, intermissionEnds: srv + 8000, teamScores: { red: 20, blue: 24 },
  result: { n: 7, reason: 'time', draw: false, winnerId: 'y', winnerTeam: 'blue', mode: 'tdm', teamScores: { red: 20, blue: 24 }, podium: [{ id: 'y', name: 'Yo', kills: 8, deaths: 2, team: 'blue' }] } })`);
ok($('rwinner').textContent === 'Blue Team wins' && $('rwinner').style.color === '#3c6eb5' && $('rscore').textContent === 'RED (you) 20 – 24 BLUE' && $('rreason').textContent === 'Time limit reached', 'time-limit win by the other team: ' + $('rscore').textContent);
run(`applyRound({ n: 8, phase: 'ended', mode: 'tdm', killLimit: 30, intermissionEnds: srv + 8000, teamScores: { red: 5, blue: 5 },
  result: { n: 8, reason: 'time', draw: true, winnerId: null, winnerTeam: null, mode: 'tdm', teamScores: { red: 5, blue: 5 }, podium: [{ id: 'x', name: 'Xan', kills: 3, deaths: 1, team: 'red' }] } })`);
ok($('rwinner').textContent === 'Draw' && $('rwinner').style.color === '' && $('rreason').textContent === 'Teams are tied' && !$('podium').children[0].children[0].textContent.includes('CHAMPION'), 'tied teams: "Draw", no champion badge');
run(`applyRound({ n: 9, phase: 'ended', mode: 'ffa', killLimit: 15, intermissionEnds: srv + 8000,
  result: { n: 9, reason: 'kills', draw: false, winnerId: 'me', winnerTeam: null, mode: 'ffa', teamScores: null, podium: [{ id: 'me', name: 'Me', kills: 15, deaths: 3, team: null }, { id: 'x', name: 'Xan', kills: 9, deaths: 5, team: null }] } })`);
ok($('rwinner').textContent === 'You win!' && $('rwinner').style.color === '' && $('rscore').style.display === 'none' && $('rchamp').style.display === 'inline-block' && $('podium').children.map((c) => c.className).join('|') === 'pod p2|pod p1 me', 'switching back to an FFA result restores the FFA podium (no team classes / score line)');

// ---------- map + mode vote on the podium ----------
const info = (extra = {}) => ({ n: 10, phase: 'ended', mode: 'tdm', mapId: 'compound', mapName: 'Compound', maps: MAPS2, modes: MODES2, mapVotes: { compound: 0, symmetry: 0 }, nextMapId: 'symmetry', nextMapName: 'Twin Bridges',
  modeVotes: { ffa: 0, tdm: 0 }, nextModeId: 'tdm', nextModeName: 'Team Deathmatch', killLimit: 30, intermissionEnds: 1000000 + 8000, teamScores: { red: 30, blue: 3 },
  result: { n: 10, reason: 'kills', draw: false, winnerId: 'x', winnerTeam: 'red', mode: 'tdm', teamScores: { red: 30, blue: 3 }, podium: podium }, ...extra });
run(`applyRound(${JSON.stringify(info())})`);
const mb = $('mapvote'), mbtns = () => mb.children[1].children, mobtns = () => mb.children[4].children;
ok(mb.style.display === 'block' && mb.children.length === 6 && mbtns().length === 2, 'vote box = map section (3 children, unchanged order) + mode section (3 children)');
ok(mb.children[3].textContent === 'Vote for the next mode (press 3-4 or click)' && mobtns().length === 2 && mobtns()[0].textContent === '3 Free For All 0' && mobtns()[1].textContent === '4 Team Deathmatch 0', 'mode buttons continue the key numbering after the maps: ' + mobtns().map((b) => b.textContent).join(' | '));
ok(mobtns()[1].className.includes('next') && !mobtns()[0].className.includes('next') && mb.children[5].textContent === 'Next mode: Team Deathmatch', 'the projected next mode is highlighted + named');
run('EM = []'); ctx.EM = []; mobtns()[0].onclick();
ok(JSON.stringify(ctx.EM) === JSON.stringify([['voteMode', { id: 'ffa' }]]) && mobtns()[0].className.includes('sel') && !mobtns()[1].className.includes('sel'), 'clicking a mode sends voteMode and marks it selected');
ctx.H.mapVotes({ votes: { compound: 1, symmetry: 2 }, next: 'symmetry', nextName: 'Twin Bridges', modeVotes: { ffa: 3, tdm: 1 }, nextMode: 'ffa', nextModeName: 'Free For All' });
ok(mobtns()[0].textContent === '3 Free For All 3' && mobtns()[1].textContent === '4 Team Deathmatch 1' && mobtns()[0].className.includes('next') && mbtns()[1].textContent === '2 Twin Bridges 2' && mb.children[5].textContent === 'Next mode: Free For All', 'mapVotes event refreshes map AND mode counts + next mode');
ctx.H.mapVotes({ votes: { compound: 0, symmetry: 0 }, next: 'compound', nextName: 'Compound' });
ok(mobtns()[0].textContent === '3 Free For All 3', 'a mapVotes payload without mode data leaves the mode section as it was');
ctx.H.myModeVote('tdm');
ok(mobtns()[1].className.includes('sel') && !mobtns()[0].className.includes('sel'), 'server echo (myModeVote) is authoritative');
ctx.EM = [];
ok(run('mapVoteKey(0)') === true && run('mapVoteKey(1)') === true && run('mapVoteKey(2)') === true && run('mapVoteKey(3)') === true && run('mapVoteKey(4)') === false, 'keys 1-2 vote maps, 3-4 vote modes, 5 falls through');
ok(JSON.stringify(ctx.EM.map((e) => e[0] + ':' + e[1].id)) === JSON.stringify(['voteMap:compound', 'voteMap:symmetry', 'voteMode:ffa', 'voteMode:tdm']), 'the key presses emitted the right votes: ' + ctx.EM.map((e) => e[0] + ':' + e[1].id).join(','));
run(`applyRound(${JSON.stringify(info({ modes: [MODES2[1]] }))})`);
ok($('mapvote').children.length === 3 && run('mapVoteKey(2)') === false, 'a single mode offers no mode vote (map vote only)');
run(`applyRound(${JSON.stringify(info({ modes: undefined, modeVotes: undefined }))})`);
ok($('mapvote').children.length === 3, 'server without modes (Phase 7 payload) still renders the map vote only');
run(`applyRound(${JSON.stringify(info())})`); run("round.phase = 'live'"); ctx.EM = [];
ok(run('mapVoteKey(2)') === false && run("voteMode('ffa')") === undefined && ctx.EM.length === 0, 'no voting while a round is live (the key falls through to the hotbar / heal)');
run(`applyRound({ n: 11, phase: 'live', mode: 'tdm', killLimit: 30, endsAt: srv + 300000, intermissionEnds: 0, result: null, teamScores: { red: 0, blue: 0 } })`);
ok($('mapvote').style.display === 'none' && $('roundend').style.display === 'none' && $('rredn').textContent === '0', 'vote UI hidden and team scores reset on the next round');

// ---------- team tint wiring (applyTeams / syncTeams) ----------
const chars = () => JSON.parse(run("JSON.stringify({ me: myChar.team ?? null, x: remotes.get('x').char.team ?? null, y: remotes.get('y').char.team ?? null, z: remotes.get('z').char.team ?? null })"));
const calls = () => run("myChar.calls + remotes.get('x').char.calls + remotes.get('y').char.calls + remotes.get('z').char.calls");
setTeams({ me: 'red', x: 'red', y: 'blue', z: 'blue' }); run("round.mode = 'tdm'; applyTeams()");
ok(JSON.stringify(chars()) === JSON.stringify({ me: 'red', x: 'red', y: 'blue', z: 'blue' }), 'TDM: my character and every remote get their team colour');
run("round.mode = 'ffa'; applyTeams()");
ok(JSON.stringify(chars()) === JSON.stringify({ me: null, x: null, y: null, z: null }), 'FFA: every character goes back to its own colour (setTeam(null))');
run("round.mode = 'tdm'; teamById.clear(); applyTeams()");
ok(JSON.stringify(chars()) === JSON.stringify({ me: null, x: null, y: null, z: null }), 'TDM with no team data yet: nobody is tinted');
const swap = [{ id: 'me', team: 'blue' }, { id: 'x', team: 'red' }, { id: 'y', team: 'blue' }, { id: 'z', team: 'red' }];
run(`syncTeams(${JSON.stringify(swap)})`);
ok(JSON.stringify(chars()) === JSON.stringify({ me: 'blue', x: 'red', y: 'blue', z: 'red' }), 'syncTeams (from the scores rows) repaints everyone');
const c0 = calls(); run(`syncTeams(${JSON.stringify(swap)})`);
ok(calls() === c0, 'syncTeams with unchanged teams does not touch any character (called every second)');
run(`syncTeams(${JSON.stringify(swap.map((r) => (r.id === 'z' ? { ...r, team: 'blue' } : r)))})`);
ok(chars().z === 'blue' && run("teamById.get('z')") === 'blue', 'a rebalanced player is repainted');
run(`syncTeams(${JSON.stringify(swap.filter((r) => r.id !== 'y'))})`);
ok(run("teamById.has('y')") === false && run("teamById.size") === 3, 'players who left the roster are dropped from the team map');
run("syncTeams([{ id: 'me', team: null }, { id: 'x', team: null }])");
ok(chars().me === null && chars().x === null, 'null teams (FFA rows) clear the tint');

// ---------- invariants (HANDOFF 3.4): no new lights / additive glow in the client files touched by Phase 8 ----------
const charSrc = fs.readFileSync(new URL('../public/js/character.js', import.meta.url), 'utf8');
ok(!/PointLight|SpotLight|DirectionalLight|AdditiveBlending/.test(src) && !/PointLight|SpotLight|DirectionalLight|AdditiveBlending/.test(charSrc), 'Phase 3-5 invariant: no Three.js lights and no additive blending in main.js / character.js');
ok(/serverNow\(\)/.test(src) && !/Date\.now\(\)\s*[-<>]\s*round\./.test(src), 'round clocks still use serverNow()');

console.log(fails ? `\n${fails} FAILED` : '\nALL TDM HUD TESTS PASSED'); process.exit(fails ? 1 : 0);
