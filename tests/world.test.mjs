// Phase 7: public/js/world.js multi-map rebuild. Runs against tests/stubs/three-world (installed as `three`), which tracks every
// geometry / material / texture that is created and not disposed, so a leak across map switches shows up as a growing live set.
const noop = new Proxy(function () {}, { get: () => noop, set: () => true, apply: () => noop });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => noop }) };
const THREE = await import('three');
const { buildWorld } = await import('./public/js/world.js');
const { MAPS } = await import('./shared/map.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const live = globalThis.__live, lights = globalThis.__lights;
const arenaOf = (scene) => scene.children.filter((c) => c.name && c.name.startsWith('arena:'));
const expectColliders = (id) => 1 + MAPS[id].boxes.length + MAPS[id].ramps.length;

const scene = new THREE.Scene();
const world = buildWorld(scene);                                          // default = compound
const cArr = world.colliders;
ok(world.mapId === 'compound' && arenaOf(scene).length === 1 && cArr.length === expectColliders('compound'), `default build is compound: 1 arena group, ${cArr.length} colliders (ground + boxes + ramps)`);
const sharedLive = live.size;
const lightCount = lights.size;
ok(lightCount === 2, 'Phase 3-5 invariant: only 2 scene lights (hemisphere + sun), no per-map lights');
const compoundLive = live.size;
const oldArena = arenaOf(scene)[0];
const oldDisposables = []; oldArena.traverse((o) => { if (o.geometry) oldDisposables.push(o.geometry); for (const m of [].concat(o.material || [])) { oldDisposables.push(m); if (m.map) oldDisposables.push(m.map); } });
ok(oldDisposables.length > 50 && oldDisposables.every((d) => !d.disposed), `arena owns ${oldDisposables.length} geometries / materials / textures`);

ok(world.setMap('compound') === false, 'setMap to the current map is a no-op');
ok(world.setMap('symmetry') === true && world.mapId === 'symmetry', 'setMap(symmetry) rebuilds');
ok(arenaOf(scene).length === 1 && arenaOf(scene)[0] !== oldArena && arenaOf(scene)[0].name === 'arena:symmetry', 'old arena group removed from the scene, new one added');
ok(world.colliders === cArr && cArr.length === expectColliders('symmetry') && cArr.every((m) => m.parent), `colliders array is refilled in place (${cArr.length} = ground + ${MAPS.symmetry.boxes.length} boxes + ${MAPS.symmetry.ramps.length} ramps)`);
ok(oldDisposables.every((d) => d.disposed), 'every geometry / material / texture of the old arena was disposed');
ok(oldDisposables.every((d) => !live.has(d)), 'none of them is still in the live set');
const symLive = live.size;
ok(lights.size === lightCount, 'no lights were added by the rebuild');
ok(THREE.DirectionalLight && [...lights].some((l) => l.shadow.camera.right === MAPS.symmetry.BOUNDS + 10 && l.shadow.camera.updated > 0), 'sun shadow frustum is fitted to the new map (BOUNDS + 10) and the projection updated');

// switch back and forth: the live resource count must not grow (no leak)
for (let i = 0; i < 6; i++) { world.setMap(i % 2 ? 'symmetry' : 'compound'); }
world.setMap('compound');
ok(live.size === compoundLive, `after 7 more switches back on compound the live resource count is unchanged (${live.size} vs ${compoundLive})`);
world.setMap('symmetry');
ok(live.size === symLive && arenaOf(scene).length === 1 && cArr.length === expectColliders('symmetry'), `... and on symmetry (${live.size} vs ${symLive}), still exactly 1 arena group`);
ok(scene.children.length === (() => { const s2 = new THREE.Scene(); buildWorld(s2, 'symmetry'); return s2.children.length; })(), 'scene graph size equals a fresh build (no orphans)');

world.update(1.5);
ok(true, 'update(t) runs on the rebuilt pads');
world.dispose();
ok(arenaOf(scene).length === 0 && cArr.length === 0, 'dispose() removes the arena and empties colliders');
world.update(2);
const w2 = buildWorld(new THREE.Scene(), 'symmetry');
ok(w2.mapId === 'symmetry' && w2.colliders.length === expectColliders('symmetry'), 'buildWorld(scene, mapId) can start directly on another map');

// Phase 9B: door meshes
const lightsBefore = lights.size, s3 = new THREE.Scene(), w3 = buildWorld(s3, 'outpost'), closed = expectColliders('outpost') + MAPS.outpost.doors.length;
ok(w3.doorMeshes.size === 4 && w3.colliders.length === closed, 'outpost: 4 door meshes, each a camera collider');
const gate = w3.doorMeshes.get('A'), before = live.size;
w3.setDoorOpen('A', true); w3.setDoorOpen('A', true);
ok(!gate.mesh.visible && !gate.edges.visible && !w3.colliders.includes(gate.mesh) && w3.colliders.length === closed - 1, 'open: mesh + edges hidden, collider removed (idempotent)');
w3.setDoorOpen('A', false); w3.setDoorOpen('A', false);
ok(gate.mesh.visible && gate.edges.visible && w3.colliders.length === closed && live.size === before, 'closed again: restored once, nothing disposed');
ok(w3.setDoorOpen('nope', true) === false && lights.size === lightsBefore + 2, 'unknown id is ignored; outpost adds no lights beyond the usual 2');
const gateGeo = gate.mesh.geometry; w3.setMap('compound');
ok(w3.doorMeshes.size === 0 && gateGeo.disposed, 'map switch clears the door map and disposes the gates');


// Phase 9C: station meshes (wall plaques with a weapon silhouette, perk cabinets, Mystery Box chests)
{
  const lightsB = lights.size, s4 = new THREE.Scene();
  const origMat = { name: 'rig material (shared, must never be disposed here)' }, models = [];
  const weaponModel = (id) => { const g = new THREE.Group(), m = new THREE.Mesh({ dispose() {} }, origMat); g.add(m); models.push([id, m]); return g; };
  const w4 = buildWorld(s4, 'outpost', { weaponModel }), st = w4.stations;
  ok(st.pap && st.pap.name === 'pap:pap' && Math.abs(st.pap.position.z + 1.45) < 1e-6, 'outpost: the Pack-a-Punch machine is built at map.papMachine');
  ok(st.wallBuys.size === 5 && st.perkMachines.size === 3 && st.boxes.size === 4, 'outpost: 5 wall plaques, 3 perk cabinets, 4 box spots');
  ok(w4.colliders.length === expectColliders('outpost') + MAPS.outpost.doors.length, 'stations add no camera colliders');
  ok(models.length === 5 && models.every(([, m]) => m.material !== origMat && m.material.color === '#15171b') && new Set(models.map(([, m]) => m.material)).size === 1, 'wall-buy rig models are re-skinned with ONE flat dark silhouette material (the shared rig materials are not touched)');
  ok(lights.size === lightsB + 2, 'stations add no lights (only the 2 base scene lights of the new world)');
  const emissive = []; arenaOf(s4)[0].traverse((o) => { if (o.material && o.material.emissive) emissive.push(o.material); });
  ok(emissive.length === 3 && emissive.every((m) => !m.blending && !m.transparent), 'perk signs: 3 static emissive materials, no blending / transparency');
  const vis = () => [...st.boxes.values()].map((o) => (o.chest.visible ? 'C' : '-') + (o.outline.visible ? 'o' : '-') + (o.lid.rotation.x < 0 ? '^' : '_')).join(' ');
  ok(vis() === 'C-_ -o_ -o_ -o_', 'spot 0 shows the closed chest, the other spots only their base outline');
  w4.updateBox({ spotId: 0, state: 'rolling' }); const rolling = vis();
  w4.updateBox({ spotId: 2, state: 'ready' }); const moved = vis();
  w4.updateBox({ spotId: 2, state: 'idle' });
  ok(rolling === 'C-^ -o_ -o_ -o_' && moved === '-o_ -o_ C-^ -o_' && vis() === '-o_ -o_ C-_ -o_', 'updateBox: the chest moves to the active spot, the lid is open while rolling / ready and closed when idle');
  const before = live.size; w4.setMap('compound'); w4.setMap('outpost'); w4.setMap('compound'); w4.setMap('outpost');
  ok(live.size === before, `outpost <-> compound switches leave the live resource count unchanged (${live.size} vs ${before})`);
  ok(vis() === '-o_ -o_ C-_ -o_', 'the last box state is re-applied to a rebuilt arena');
  w4.setMap('compound');
  ok(st.pap === null, 'switching away clears the Pack-a-Punch machine');
  ok(st.wallBuys.size === 0 && st.perkMachines.size === 0 && st.boxes.size === 0 && origMat.disposed !== true, 'switching away clears the station maps; shared materials stay alive');
  const w5 = buildWorld(new THREE.Scene(), 'outpost'); ok(w5.stations.wallBuys.size === 5, 'buildWorld without opts still builds the plaques (no silhouette)');
  const w6 = buildWorld(new THREE.Scene(), 'compound'); ok(w6.stations.wallBuys.size + w6.stations.perkMachines.size + w6.stations.boxes.size === 0, 'maps without stations build none');
}

console.log(fails ? `\n${fails} WORLD TEST(S) FAILED` : '\nALL WORLD TESTS PASSED'); process.exit(fails ? 1 : 0);
