import fs from 'fs'; import vm from 'vm';
import { TEAMS } from '../shared/weapons.js';
const src = fs.readFileSync(new URL('../public/js/main.js', import.meta.url), 'utf8');
const a = src.indexOf('// ---------- Phase 4 HUD'), b = src.indexOf('// ---------- Main loop');
const block = src.slice(a, b);
// Phase 8: the team helpers (teamById, teamScores, isTdm, myTeam, isTeammate) live just above the networking code; run the REAL lines in the vm
const th1 = src.indexOf('// ---- Phase 8 team helpers'), th2 = src.indexOf('// ---- end Phase 8 team helpers');
const teamHelpers = src.slice(th1, th2);
// socket handler block for streak banners
const s1 = src.indexOf("socket.on('streak'"), s2 = src.indexOf('function sendState');
const streakBlock = src.slice(s1, s2);

class El { constructor(tag){this.tag=tag;this.children=[];this.style={};this._t='';this.className='';this.classList={s:new Set(),toggle:(c,f)=>f?this.classList.s.add(c):this.classList.s.delete(c),add:(c)=>this.classList.s.add(c),remove:(c)=>this.classList.s.delete(c)};this.clientWidth=440;this.clientHeight=36;this.width=0;this.height=0;this.calls=[];}
  set textContent(v){this._t=String(v);this.children=[];} get textContent(){return this._t+this.children.map(c=>c.textContent).join('');}
  append(...n){for(const x of n){ if(typeof x==='string'){const e=new El('#t');e._t=x;this.children.push(e);} else { x.parent=this; this.children.push(x);} } }
  appendChild(c){c.parent=this;this.children.push(c);return c;} remove(){ if(this.parent){const i=this.parent.children.indexOf(this); if(i>=0) this.parent.children.splice(i,1);} } get firstChild(){return this.children[0];}
  getContext(){ const calls=this.calls; const st={}; return new Proxy({}, {get:(t,k)=>k==='measureText'?()=>({width:10}):(typeof k==='string'&&/^(fill|stroke|move|line|begin|close|clear|set)/.test(k)?(...a)=>calls.push([k,...a]):t[k]), set:(t,k,v)=>{t[k]=v;return true;}}); } }
const els = {}; const $ = (id) => (els[id] ||= new El(id));
const ctx = { TEAMS, $, document: { createElement: (t) => new El(t) }, devicePixelRatio: 2, addEventListener(){}, Math, String, Set, Map, Array, Object, console, setTimeout: (f)=>0, performance: { now: () => 1000 },
  SFX: { rare(){}, streak(t){ctx.sfx.push(t)}, scope(){ctx.sfx.push('scope')} }, sfx: [] };
vm.createContext(ctx);
vm.runInContext(`
let scores = [], myId = 'me', yaw = 0, dead = false, scopeK = 0, scopeShown = false, mouseHeld = false;
const MATCH = { roundMs: 300000, killLimit: 15 };
let round = { n: 1, phase: 'live', endsAt: 0, intermissionEnds: 0, timeLimit: 300000, killLimit: 15, result: null };
const roundLive = () => round.phase === 'live';
${teamHelpers}
let srv = 1000000; const serverNow = () => srv;
const me = { x: 0, y: 0, z: 0 };
const loot = { crates: new Map() };
let toastMsg = ''; const toast = (m) => { toastMsg = m; };
const myIdRef = () => myId;
const socket = { on(ev, fn) { (globalThis.H ||= {})[ev] = fn; }, emit(ev, d) { (globalThis.EM ||= []).push([ev, d]); } };
${block}
${streakBlock}
`, ctx);
const run = (c) => vm.runInContext(c, ctx);
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

// timer
run('round.endsAt = srv + 272500; updateRoundHud()');
ok($('rtime').textContent === '4:33', 'timer shows mm:ss (ceil) -> ' + $('rtime').textContent);
run('round.endsAt = srv + 20000; lastSec=-1; updateRoundHud()');
ok($('rtime').textContent === '0:20' && $('rtime').classList.s.has('low'), 'last 30 s turns red');
run('round.endsAt = srv - 5; lastSec=-1; updateRoundHud()');
ok($('rtime').textContent === '0:00', 'timer clamps at 0:00');

// leader
run("scores = []; updateLeader()"); ok($('rlead').textContent === 'First to 15 kills', 'no kills yet text');
run("scores = [{id:'x',name:'Zed',kills:7,deaths:1},{id:'me',name:'Me',kills:4,deaths:2}]; updateLeader()");
ok($('rlead').textContent === '★ Zed 7 / 15 · You 4', 'leader line: ' + $('rlead').textContent);
run("scores = [{id:'x',name:'Zed',kills:3,deaths:1},{id:'me',name:'Me',kills:9,deaths:2}]; updateLeader()");
ok($('rlead').textContent === '★ You 9 / 15', 'you lead: ' + $('rlead').textContent);

// round end overlay
run(`applyRound({ n: 2, phase: 'ended', intermissionEnds: srv + 6400, killLimit: 15, result: { n: 2, reason: 'kills', draw: false, winnerId: 'me', podium: [
  { id: 'me', name: 'Me', kills: 15, deaths: 3 }, { id: 'x', name: 'Zed', kills: 9, deaths: 5 }, { id: 'y', name: 'Yo', kills: 4, deaths: 9 }] } })`);
ok($('roundend').style.display === 'grid' && $('rwinner').textContent === 'You win!' && $('rtitle').textContent === 'ROUND 2 COMPLETE', 'overlay shown, you win');
ok($('podium').children.length === 3 && $('podium').children.map((c) => c.className).join('|') === 'pod p2|pod p1 me|pod p3', 'podium order 2nd,1st,3rd + me highlight: ' + $('podium').children.map((c) => c.className).join('|'));
run('updateRoundHud()'); ok($('rcount').textContent === '7', 'intermission countdown ' + $('rcount').textContent);
run(`applyRound({ n: 3, phase: 'live', endsAt: srv + 300000, intermissionEnds: 0, result: null })`);
ok($('roundend').style.display === 'none' && $('rnum').textContent === 'Round 3', 'overlay hidden on new round');
run(`applyRound({ n: 3, phase: 'ended', intermissionEnds: srv + 1000, killLimit: 15, result: { n: 3, reason: 'time', draw: true, winnerId: null, podium: [{ id: 'a', name: 'A', kills: 0, deaths: 0 }] } })`);
ok($('rwinner').textContent === 'No winner' && $('podium').children.length === 1, 'draw shows no winner');

// Phase 6: champion badge on the round-end card + podium (winner only; hidden on a draw)
run(`applyRound({ n: 4, phase: 'ended', intermissionEnds: srv + 5000, killLimit: 15, result: { n: 4, reason: 'kills', draw: false, winnerId: 'x', podium: [
  { id: 'x', name: 'Zed', kills: 15, deaths: 3 }, { id: 'me', name: 'Me', kills: 9, deaths: 5 }, { id: 'y', name: 'Yo', kills: 4, deaths: 9 }] } })`);
ok($('rchamp').style.display === 'inline-block' && $('rwinner').textContent === 'Zed wins', 'Phase 6: [CHAMPION] badge shown next to the winner on the round-end card');
const pods = $('podium').children, p1 = pods.find((c) => c.className.startsWith('pod p1')), p2 = pods.find((c) => c.className.startsWith('pod p2'));
ok(p1.children[0].textContent === 'ZedCHAMPION' && p2.children[0].textContent === 'Me', 'Phase 6: only the 1st-place podium name carries the badge: ' + p1.children[0].textContent + ' / ' + p2.children[0].textContent);
run(`applyRound({ n: 5, phase: 'ended', intermissionEnds: srv + 1000, killLimit: 15, result: { n: 5, reason: 'time', draw: true, winnerId: null, podium: [{ id: 'a', name: 'A', kills: 0, deaths: 0 }] } })`);
ok($('rchamp').style.display === 'none' && !$('podium').children[0].children[0].textContent.includes('CHAMPION'), 'Phase 6: draw shows no champion badge');

// Phase 6: applyChampion (main.js networking section) puts the crown on exactly one character
{
  const m1 = src.indexOf('function applyChampion'), m2 = src.indexOf('function addRemote');
  const log = [], mk = (n) => ({ setChampion: (v) => log.push(n + ':' + v) });
  const c2 = { myChar: mk('me'), remotes: new Map([['x', { char: mk('x') }], ['y', { char: mk('y') }]]), console };
  vm.createContext(c2);
  vm.runInContext(`let myId = 'me', championId = null, myChar = globalThis.myChar, remotes = globalThis.remotes;\n${src.slice(m1, m2)}\nglobalThis.__ac = applyChampion; globalThis.__id = () => championId;`, Object.assign(c2, { globalThis: c2 }));
  c2.__ac('x'); ok(log.join() === 'me:false,x:true,y:false' && c2.__id() === 'x', 'Phase 6: remote champion crowned, me + others not: ' + log.join());
  log.length = 0; c2.__ac('me'); ok(log.join() === 'me:true,x:false,y:false', 'Phase 6: I can be the champion: ' + log.join());
  log.length = 0; c2.__ac(null); ok(log.join() === 'me:false,x:false,y:false' && c2.__id() === null, 'Phase 6: null clears every crown');
  log.length = 0; c2.__ac(undefined); ok(log.length === 0, 'Phase 6: absent field is ignored');
}

// Phase 7: map name in the round HUD + next-map vote on the podium
{
  const MAPS2 = [{ id: 'compound', name: 'Compound' }, { id: 'symmetry', name: 'Twin Bridges' }];
  run(`applyRound({ n: 6, phase: 'live', mapId: 'symmetry', mapName: 'Twin Bridges', maps: ${JSON.stringify(MAPS2)}, endsAt: srv + 300000, intermissionEnds: 0, result: null })`);
  ok($('rmap').textContent === 'Twin Bridges' && $('rnum').textContent === 'Round 6' && $('mapvote').style.display === 'none', 'Phase 7: HUD shows the current map name; no vote UI while the round is live');
  run(`applyRound({ n: 6, phase: 'ended', mapId: 'symmetry', mapName: 'Twin Bridges', maps: ${JSON.stringify(MAPS2)}, mapVotes: { compound: 0, symmetry: 0 }, nextMapId: 'compound', nextMapName: 'Compound', intermissionEnds: srv + 8000, killLimit: 15, result: { n: 6, reason: 'kills', draw: false, winnerId: 'me', podium: [{ id: 'me', name: 'Me', kills: 15, deaths: 3 }] } })`);
  const box = $('mapvote'), btns = () => box.children[1].children;
  ok(box.style.display === 'block' && btns().length === 2 && btns()[0].textContent === '1 Compound 0' && btns()[1].textContent === '2 Twin Bridges 0', 'Phase 7: podium shows one vote button per map with its number + count: ' + btns().map((b) => b.textContent).join(' | '));
  ok(btns()[0].className.includes('next') && !btns()[1].className.includes('next') && box.children[2].textContent === 'Next map: Compound', 'Phase 7: the projected next map is highlighted + named');
  globalThis.EM = []; btns()[1].onclick();
  ok(JSON.stringify(ctx.EM) === JSON.stringify([['voteMap', { id: 'symmetry' }]]) && btns()[1].className.includes('sel') && !btns()[0].className.includes('sel'), 'Phase 7: clicking a button sends voteMap and marks it selected');
  ctx.H.mapVotes({ votes: { compound: 2, symmetry: 1 }, next: 'compound', nextName: 'Compound' });
  ok(btns()[0].textContent === '1 Compound 2' && btns()[1].textContent === '2 Twin Bridges 1' && btns()[1].className.includes('sel'), 'Phase 7: mapVotes event refreshes the counts and keeps my selection');
  ctx.H.myMapVote('compound'); ok(btns()[0].className.includes('sel') && !btns()[1].className.includes('sel'), 'Phase 7: server echo (myMapVote) is authoritative');
  globalThis.EM = []; ctx.EM = [];
  ok(run('mapVoteKey(0)') === true && run('mapVoteKey(1)') === true && ctx.EM.length === 2 && ctx.EM[1][1].id === 'symmetry', 'Phase 7: keys 1/2 vote while the podium is up');
  ok(run('mapVoteKey(2)') === false, 'Phase 7: a slot key with no matching map still switches weapons (returns false)');
  run("round.phase = 'live'"); ctx.EM = [];
  ok(run('mapVoteKey(0)') === false && run("voteMap('symmetry')") === undefined && ctx.EM.length === 0, 'Phase 7: no voting while a round is live (key falls through to the hotbar)');
  run(`applyRound({ n: 7, phase: 'live', endsAt: srv + 300000, intermissionEnds: 0, result: null })`);
  ok($('mapvote').style.display === 'none', 'Phase 7: vote UI hidden again when the next round starts');
}

// streak banners
globalThis.H = undefined;
// handlers were registered during block eval: fetch via ctx.H
const H = ctx.H; ok(typeof H.streak === 'function', 'streak handler registered');
H.streak({ id: 'me', name: 'Me', tier: 'rampage', label: 'Rampage', streak: 5 });
H.streak({ id: 'x', name: 'Zed', tier: 'double', label: 'Double Kill', streak: 2 });
const box = $('streak');
ok(box.children[0].className === 'me rampage' && box.children[0].textContent === 'Rampage5 kill streak', 'own banner + sub line: ' + box.children[0].textContent);
ok(box.children[1].className === 'other double' && box.children[1].textContent === 'Zed — Double Kill', 'others get a small banner');
ok(ctx.sfx.includes('rampage'), 'own streak plays sting');
for (let i = 0; i < 5; i++) H.streak({ id: 'x', name: 'Z', tier: 'triple', label: 'Triple Kill', streak: 3 });
ok(box.children.length <= 3, 'banner stack capped at 3');

run("round.phase='live'");
// scope overlay
run('scopeK = 0.5; updateScopeOverlay()'); ok($('scope').style.display !== 'block', 'no scope at half zoom');
run('scopeK = 0.95; updateScopeOverlay()'); ok($('scope').style.display === 'block' && $('cross').style.visibility === 'hidden', 'scope overlay shown, crosshair hidden');
run("round.phase='ended'; updateScopeOverlay()"); ok($('scope').style.display === 'none' && $('cross').style.visibility === 'visible', 'scope hides during intermission');
run("round.phase='live'; scopeK = 0; updateScopeOverlay()");

// compass: facing North, crates N (tier1), E(tier0, open -> hidden), S behind
run(`yaw = 0; me.x = 0; me.y = 0; me.z = 0;
 loot.crates.set(0, { open: false, data: { x: 0, y: 6, z: -40, tier: 1 } });
 loot.crates.set(1, { open: true,  data: { x: 40, y: 0, z: 0, tier: 0 } });
 loot.crates.set(2, { open: false, data: { x: 0, y: 0, z: 40, tier: 0 } });
 sizeCompass(); drawCompass();`);
const calls = $('compass').calls;
ok(calls.length > 20, 'compass drew ' + calls.length + ' ops');
ok($('compass').width === 880 && $('compass').height === 72, 'hi-dpi backing store');
const fills = calls.filter((c) => c[0] === 'fillText').map((c) => c[1]);
ok(fills.includes('N') && !fills.includes('S'), 'facing north shows N, S is outside the +-90 window: ' + fills.join(','));
ok(fills.some((t) => /^40m ▲$/.test(t)), 'nearest closed crate distance + height hint: ' + fills.filter((t)=>/m/.test(t)).join(','));
const colorsSeq = []; let cur; for (const c of calls) { if (c[0] === 'fillStyle') cur = c[1]; }
// facing East (yaw = -90deg): the East crate is open (hidden); N crate now at -90 (left edge), S crate at +90 (right edge)
run('yaw = -Math.PI / 2; $("compass").calls.length = 0; drawCompass();');
ok($('compass').calls.some((c) => c[0] === 'fillText' && c[1] === 'E'), 'facing east shows E');
// bearing sanity: player facing yaw=0 and a crate directly +X must be at rel +90 (right edge); facing -90deg it must be dead centre
run(`loot.crates.set(1, { open: false, data: { x: 40, y: 0, z: 0, tier: 0 } }); yaw = -Math.PI / 2; $("compass").calls.length = 0; drawCompass();`);
const mv = $('compass').calls.filter((c) => c[0] === 'moveTo');
ok(mv.some((c) => Math.abs(c[1] - 220) < 0.01 && c[2] === 36 - 9 - 5.5), 'crate due East is centred when facing East (diamond tip at x=220)');
console.log(fails ? `\n${fails} FAILED` : '\nALL CLIENT HUD TESTS PASSED'); process.exit(fails ? 1 : 0);
