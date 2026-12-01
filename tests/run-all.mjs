// Dependency-free test runner:  node tests/run-all.mjs   (or: npm test)
// Each suite runs against stub express / socket.io / three modules (tests/stubs) so no `npm install` and no browser is needed.
//  1. server-rounds : real server/index.js with a fake clock + fake sockets (rounds, streaks, reset, intermission freeze, loot clear)
//  2. hud           : Phase 4 HUD block of public/js/main.js executed in a vm with a fake DOM (timer, leader, podium, streak banners, scope, compass)
//  3. rig           : every WeaponRig builder (public/js/weapons.js) built + fired + reloaded against stub three
//  4. combat-inventory : server loot/heal/inventory flow
//  5. character     : Phase 6 champion crown on createCharacter (visibility, setDead, shared assets, no lights / additive meshes)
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
console.log(bad ? `\n${bad} suite(s) FAILED` : '\nALL SUITES PASSED'); process.exit(bad ? 1 : 0);
