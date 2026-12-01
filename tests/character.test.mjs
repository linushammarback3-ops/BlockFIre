// Phase 6: champion crown on the blocky character (against the stub three). Checks the crown's cost + invariants, not looks.
globalThis.document = { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => ({ addColorStop() {} }) }), width: 0, height: 0 }) };
const THREE = await import('three');
const { createCharacter } = await import('./public/js/character.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const all = (o) => { const out = []; o.traverse((x) => out.push(x)); return out; };
const sample = { x: 1, y: 0, z: 2, yaw: 0.3, pitch: 0.1, speed: 3, grounded: true, crouch: false };

const a = createCharacter('#e4572e', 'Alpha', null), b = createCharacter('#3b82f6', null, null);
ok(a.crown === null && a.isChampion === false, 'no crown (and nothing allocated) until someone is champion');
const base = all(a.group).length;

a.setChampion(true);
ok(a.isChampion && a.crown && a.crown.visible, 'setChampion(true) attaches a visible crown');
const meshes = all(a.crown).filter((x) => x instanceof THREE.Mesh);
ok(meshes.length === 6 && all(a.group).length === base + 7, 'crown is tiny: 6 meshes (band + 5 spikes) in 1 group (' + meshes.length + ')');
ok(!all(a.group).some((x) => x instanceof THREE.PointLight), 'Phase 3-5 invariant: no Three.js light added by the crown');
ok(meshes.every((m) => m.material.blending !== THREE.AdditiveBlending && !m.material.transparent), 'Phase 3-5 invariant: crown is opaque, no additive glow mesh');
const crown1 = a.crown;

a.setDead(true);  ok(!a.crown.visible, 'setDead(true) hides the crown');
a.setDead(false); ok(a.crown.visible, 'setDead(false) (respawn) shows it again');
a.setChampion(false); ok(!a.crown.visible && !a.isChampion, 'setChampion(false) hides the crown');
a.setDead(false); ok(!a.crown.visible, 'respawning does not crown a non-champion');
a.setChampion(true); ok(a.crown === crown1 && a.crown.visible, 'crowning again reuses the same crown (no new allocation)');
a.setDead(true); a.setChampion(true); ok(!a.crown.visible, 'a dead champion stays uncrowned until respawn');
a.setDead(false);

const y0 = a.crown.rotation.y; for (let i = 0; i < 10; i++) a.update(sample, 0.016);
ok(a.crown.rotation.y > y0, 'crown spins gently while visible');

b.setChampion(true);
ok(b.crown !== a.crown && b.crown.children[0].geometry === a.crown.children[0].geometry && b.crown.children[0].material === a.crown.children[0].material, 'geometries + material are shared between characters');
b.setChampion(false); ok(!b.crown.visible, 'second character toggles independently');
console.log(fails ? `\n${fails} FAILED` : '\nALL CHARACTER TESTS PASSED'); process.exit(fails ? 1 : 0);
