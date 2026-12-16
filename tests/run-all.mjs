// Dependency-free test runner:  node tests/run-all.mjs   (or: npm test)
// Each suite runs against stub express / socket.io / three modules (tests/stubs) so no `npm install` and no browser is needed.
//  1. server-rounds : real server/index.js with a fake clock + fake sockets (rounds, streaks, reset, intermission freeze, loot clear)
//  2. hud           : Phase 4 HUD block of public/js/main.js executed in a vm with a fake DOM (timer, leader, podium, streak banners, scope, compass)
//  3. rig           : every WeaponRig builder (public/js/weapons.js) built + fired + reloaded against stub three
//  4. combat-inventory : server loot/heal/inventory flow
//  5. character     : Phase 6 champion crown on createCharacter (visibility, setDead, shared assets, no lights / additive meshes)
//  6. maps          : Phase 7 shared/map.js registry + per-map collision / raycast / movement + design validation of the symmetry arena
//  7. world         : Phase 7 public/js/world.js map rebuild against a tracking three stub (disposal, in-place colliders, no leaks, no extra lights)
//  8. tdm-server    : Phase 8 Team Deathmatch on the real server (team balance, friendly fire, win condition, spawns, mode vote, rebalance)
//  9. tdm-hud       : Phase 8 TDM HUD in a vm with a fake DOM (team score strip, scoreboard grouping, podium, mode vote, team-tint wiring)
// 10. zombies-core  : Phase 9A Zombies foundation on the real server (mode selection, 2-slot loadout, no PvP damage, passive regen, points broadcast, team-wipe round end) + Zombies HUD / first-person camera wiring
// 11. zombies-doors : Phase 9B outpost layout rules, door collision / raycast, buyDoor on the real server, relock on reset, client prompt
// 13. zombies-pap  : Phase 9D Pack-a-Punch machine (buyPap, upgraded stats / reload / fire rate, reset) + the 6 new Zombies weapons (Ray Gun bolt, Wunderwaffe chain lightning, Mystery Box pool) + client prompt / HUD / models
// 12. zombies-stations : Phase 9C wall buys + ammo refill, the 3 perks (+ loss on death / round start), Mystery Box roll -> claim -> relocation, client prompts / badges
import fs from 'fs'; import os from 'os'; import path from 'path'; import { spawnSync } from 'child_process'; import { fileURLToPath } from 'url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), T = path.join(root, 'tests');
let bad = 0;
const run = (name, cwd, file) => {
  console.log(`\n=== ${name} ===`);
  const r = spawnSync(process.execPath, [file], { cwd, stdio: 'inherit', timeout: 240000 });
  if (r.status !== 0) { bad++; console.log(`*** ${name} FAILED`); }
};
const sandbox = (stubs, copy) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-'));
  fs.writeFileSync(path.join(d, 'package.json'), '{"type":"module"}');
  for (const s of stubs) fs.cpSync(path.join(T, 'stubs', s), path.join(d, 'node_modules', s), { recursive: true });
  for (const [from, to] of copy) fs.cpSync(path.join(root, from), path.join(d, to), { recursive: true });
  return d;
};
// 1
let d = sandbox(['express', 'socket.io'], [['server', 'server'], ['shared', 'shared']]);
fs.mkdirSync(path.join(d, 'public')); fs.cpSync(path.join(T, 'server-rounds.test.mjs'), path.join(d, 'test.mjs'));
run('server-rounds', d, 'test.mjs');
// 2 (reads main.js directly)
run('hud', root, path.join(T, 'hud.test.mjs'));
// 3
d = sandbox(['three'], [['shared', 'shared'], ['public/js/weapons.js', 'public/js/weapons.js']]);
fs.writeFileSync(path.join(d, 'public/js/weapons.js'), fs.readFileSync(path.join(d, 'public/js/weapons.js'), 'utf8').replaceAll("'/shared/", "'../../shared/"));
fs.cpSync(path.join(T, 'rig.test.mjs'), path.join(d, 'test.mjs'));
run('rig', d, 'test.mjs');
// 4
d = sandbox(['express', 'socket.io'], [['server', 'server'], ['shared', 'shared']]);
fs.mkdirSync(path.join(d, 'public')); fs.cpSync(path.join(T, 'combat-inventory.test.mjs'), path.join(d, 'test.mjs'));
run('combat-inventory', d, 'test.mjs');
// 5
d = sandbox(['three'], [['shared', 'shared'], ['public/js/weapons.js', 'public/js/weapons.js'], ['public/js/character.js', 'public/js/character.js']]);
for (const f of ['weapons.js', 'character.js']) fs.writeFileSync(path.join(d, 'public/js', f), fs.readFileSync(path.join(d, 'public/js', f), 'utf8').replaceAll("'/shared/", "'../../shared/"));
fs.cpSync(path.join(T, 'character.test.mjs'), path.join(d, 'test.mjs'));
run('character', d, 'test.mjs');
// 6 (pure shared code, no stubs)
run('maps', root, path.join(T, 'maps.test.mjs'));
// 7 (three-world stub is installed AS `three`)
d = sandbox([], [['shared', 'shared'], ['public/js/world.js', 'public/js/world.js']]);
fs.cpSync(path.join(T, 'stubs', 'three-world'), path.join(d, 'node_modules', 'three'), { recursive: true });
fs.writeFileSync(path.join(d, 'public/js/world.js'), fs.readFileSync(path.join(d, 'public/js/world.js'), 'utf8').replaceAll("'/shared/", "'../../shared/"));
fs.cpSync(path.join(T, 'world.test.mjs'), path.join(d, 'test.mjs'));
run('world', d, 'test.mjs');
// 8 (same sandbox as suite 1: real server against stub express / socket.io)
d = sandbox(['express', 'socket.io'], [['server', 'server'], ['shared', 'shared']]);
fs.mkdirSync(path.join(d, 'public')); fs.cpSync(path.join(T, 'tdm-server.test.mjs'), path.join(d, 'test.mjs'));
run('tdm-server', d, 'test.mjs');
// 9 (reads main.js directly, like suite 2)
run('tdm-hud', root, path.join(T, 'tdm-hud.test.mjs'));
// 10 (real server like suite 8, plus public/ so the test can read main.js + index.html for the HUD vm and the first-person wiring checks)
d = sandbox(['express', 'socket.io'], [['server', 'server'], ['shared', 'shared'], ['public', 'public']]);
fs.cpSync(path.join(T, 'zombies-core.test.mjs'), path.join(d, 'test.mjs'));
run('zombies-core', d, 'test.mjs');
// 11 (same sandbox shape as suite 10)
d = sandbox(['express', 'socket.io'], [['server', 'server'], ['shared', 'shared'], ['public', 'public']]);
fs.cpSync(path.join(T, 'zombies-doors.test.mjs'), path.join(d, 'test.mjs'));
run('zombies-doors', d, 'test.mjs');
// 12 (same sandbox shape as suites 10 / 11)
d = sandbox(['express', 'socket.io'], [['server', 'server'], ['shared', 'shared'], ['public', 'public']]);
fs.cpSync(path.join(T, 'zombies-stations.test.mjs'), path.join(d, 'test.mjs'));
run('zombies-stations', d, 'test.mjs');
// 13 (same sandbox shape as suites 10-12)
d = sandbox(['express', 'socket.io'], [['server', 'server'], ['shared', 'shared'], ['public', 'public']]);
fs.cpSync(path.join(T, 'zombies-pap.test.mjs'), path.join(d, 'test.mjs'));
run('zombies-pap', d, 'test.mjs');
console.log(bad ? `\n${bad} suite(s) FAILED` : '\nALL SUITES PASSED'); process.exit(bad ? 1 : 0);
