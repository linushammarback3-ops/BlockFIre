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

// ---------- Phase 8: team tint (setTeam) ----------
{
  const t = createCharacter('#e4572e', 'Tinted', null), other = createCharacter('#e4572e', 'Other', null);
  const mats = (c) => [...new Set(all(c.group).filter((x) => x instanceof THREE.Mesh && x.material).map((m) => m.material))];
  const by = (c, hex) => mats(c).filter((m) => m.color.hex === hex);
  const nodes0 = all(t.group).length;
  const plate = t.group.children.find((x) => x.isSprite), paints = []; const orig = plate.userData.paint; plate.userData.paint = (c) => { paints.push(c); orig(c); };
  ok(t.team === null && by(t, '#e4572e').length === 2 && mats(t).length === 4, 'starts untinted: torso/arm material + a darker leg/cap material in the player colour, skin + metal');
  t.setTeam('red');
  ok(t.team === 'red' && by(t, '#b5533c').length === 2 && by(t, '#b5533c').some((m) => Math.abs(m.color.k - 0.55) < 1e-9) && by(t, '#b5533c').some((m) => m.color.k === 1), 'setTeam(red): body + (darker) legs/cap take Red #b5533c');
  ok(by(t, '#e4572e').length === 0 && by(t, '#f1c27d').length === 1 && by(t, '#2b2f36').length === 1, 'skin and visor stay untouched; the player colour is gone while tinted');
  ok(paints.length === 1 && paints[0] === '#b5533c' && plate.material.map.needsUpdate === true, 'the nameplate is repainted with the team colour and its texture flagged for upload');
  t.setTeam('blue'); ok(t.team === 'blue' && by(t, '#3c6eb5').length === 2 && paints.at(-1) === '#3c6eb5', 'setTeam(blue): Blue #3c6eb5 on the mesh + nameplate');
  const n = paints.length; t.setTeam('blue'); ok(paints.length === n, 'setting the same team again is a no-op (no repaint)');
  t.setTeam('purple'); ok(t.team === null && by(t, '#e4572e').length === 2 && paints.at(-1) === null, 'an unknown team id behaves like null (own colour restored)');
  t.setTeam('red'); t.setTeam(null);
  ok(t.team === null && by(t, '#e4572e').length === 2 && by(t, '#e4572e').some((m) => Math.abs(m.color.k - 0.55) < 1e-9) && paints.at(-1) === null, 'setTeam(null) restores the player colour (body + 0.55x legs) and the plain nameplate');
  t.setTeam('blue');
  ok(by(other, '#e4572e').length === 2 && other.team === null, 'tinting one character never recolours another (materials are per character)');
  ok(all(t.group).length === nodes0 && !all(t.group).some((x) => x instanceof THREE.PointLight), 'Phase 3-5 invariant: tinting adds no meshes and no lights');
  ok(mats(t).every((m) => m.blending !== THREE.AdditiveBlending), 'Phase 3-5 invariant: no additive glow material');
  t.setChampion(true); t.setTeam('red'); ok(t.crown.visible && by(t, '#b5533c').length === 2, 'the champion crown is unaffected by the tint');
  const noName = createCharacter('#3b82f6', null, null); noName.setTeam('red'); ok(noName.team === 'red' && by(noName, '#b5533c').length === 2, 'a character without a nameplate (my own) is tinted too');
}
console.log(fails ? `\n${fails} FAILED` : '\nALL CHARACTER TESTS PASSED'); process.exit(fails ? 1 : 0);
