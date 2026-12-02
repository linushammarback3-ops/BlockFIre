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

console.log(fails ? `\n${fails} WORLD TEST(S) FAILED` : '\nALL WORLD TESTS PASSED'); process.exit(fails ? 1 : 0);
