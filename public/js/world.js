import * as THREE from 'three';
import { getMap, DEFAULT_MAP_ID } from '/shared/map.js';

// ---------- procedural textures (canvas, no asset files) ----------
function canvasTex(size, draw, repeat = true) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  draw(cv.getContext('2d'), size);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
const speckle = (g, s, n, a) => { for (let i = 0; i < n; i++) { const v = Math.random() * 255 | 0; g.fillStyle = `rgba(${v},${v},${v},${a})`; g.fillRect(Math.random() * s, Math.random() * s, 2, 2); } };

const TEX = {
  concrete: () => canvasTex(256, (g, s) => {
    g.fillStyle = '#c9cdd2'; g.fillRect(0, 0, s, s); speckle(g, s, 2500, 0.12);
    g.strokeStyle = 'rgba(40,46,56,.55)'; g.lineWidth = 3; g.strokeRect(1.5, 1.5, s - 3, s - 3);
    g.strokeStyle = 'rgba(40,46,56,.18)'; g.lineWidth = 1; g.beginPath(); g.moveTo(s / 2, 0); g.lineTo(s / 2, s); g.stroke();
    g.fillStyle = 'rgba(30,34,40,.5)'; for (const [x, y] of [[14, 14], [s - 14, 14], [14, s - 14], [s - 14, s - 14]]) { g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); }
  }),
  crate: () => canvasTex(256, (g, s) => {
    g.fillStyle = '#d9b27c'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 6; i++) { g.fillStyle = i % 2 ? 'rgba(90,55,20,.18)' : 'rgba(255,230,180,.12)'; g.fillRect(0, i * s / 6, s, s / 6); }
    speckle(g, s, 1200, 0.08);
    g.strokeStyle = '#4a3a2a'; g.lineWidth = 14; g.strokeRect(7, 7, s - 14, s - 14);
    g.lineWidth = 10; g.beginPath(); g.moveTo(10, 10); g.lineTo(s - 10, s - 10); g.moveTo(s - 10, 10); g.lineTo(10, s - 10); g.stroke();
  }),
  metal: () => canvasTex(256, (g, s) => {
    g.fillStyle = '#9aa4b2'; g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 32) { g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(0, y, s, 2); g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(0, y + 2, s, 2); }
    speckle(g, s, 1500, 0.1);
    g.fillStyle = '#ffd24a'; for (let x = 0; x < s; x += 64) g.fillRect(x, s - 14, 32, 8);   // hazard dashes
  }),
  ground: () => canvasTex(256, (g, s) => {
    g.fillStyle = '#68776c'; g.fillRect(0, 0, s, s); speckle(g, s, 3500, 0.1);
    g.strokeStyle = 'rgba(30,40,34,.55)'; g.lineWidth = 3; g.strokeRect(0, 0, s, s);
    g.strokeStyle = 'rgba(30,40,34,.15)'; g.lineWidth = 1; g.beginPath(); g.moveTo(s / 2, 0); g.lineTo(s / 2, s); g.moveTo(0, s / 2); g.lineTo(s, s / 2); g.stroke();
  }),
  chevron: () => canvasTex(128, (g, s) => {
    g.fillStyle = '#06303a'; g.fillRect(0, 0, s, s);
    g.strokeStyle = '#3ff3e4'; g.lineWidth = 12; g.lineCap = 'round'; g.lineJoin = 'round';
    for (const y of [s * 0.3, s * 0.78]) { g.beginPath(); g.moveTo(s * 0.18, y + 22); g.lineTo(s * 0.5, y - 14); g.lineTo(s * 0.82, y + 22); g.stroke(); }
  }),
};

// Box UVs scaled by real face size so textures keep a constant world scale.
function worldUV(geo, w, h, d, tile = 4) {
  const uv = geo.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; // px nx py ny pz nz
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
    const i = f * 4 + v; uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile);
  }
  return geo;
}

// Phase 7: multi-map. buildWorld() creates the map-independent scenery once (fog, sky, skyline, lights, outer plain) and then
// builds the ARENA (ground, boxes, ramps, jump pads) for one map into a single THREE.Group. setMap(id) removes that group, disposes
// every geometry / material / texture inside it and builds the next one, so switching maps every round never leaks GPU memory.
// `colliders` is one array that is cleared and refilled IN PLACE, so references held by main.js (camera raycasts) stay valid.
export function buildWorld(scene, mapId = DEFAULT_MAP_ID) {
  const colliders = [];
  const horizon = '#bcd6ee';
  scene.fog = new THREE.Fog(horizon, 140, 420);

  // ---- sky dome (gradient + sun glow) ----
  const sunDir = new THREE.Vector3(50, 90, 30).normalize();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(550, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color('#4d86c8') }, bot: { value: new THREE.Color(horizon) }, sun: { value: sunDir } },
    vertexShader: 'varying vec3 v; void main(){ v = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 bot; uniform vec3 sun; varying vec3 v; void main(){ float h = clamp(v.y*1.4,0.,1.); vec3 c = mix(bot, top, pow(h,0.7)); float s = max(dot(normalize(v), sun),0.); c += vec3(1.,.85,.6)*(pow(s,600.)*2. + pow(s,12.)*0.25); gl_FragColor = vec4(c,1.); }',
  }));
  sky.renderOrder = -10; scene.add(sky);

  // ---- distant skyline silhouettes ----
  const skyMat = new THREE.MeshLambertMaterial({ color: '#7f93ab' });
  for (let i = 0; i < 44; i++) {
    const a = (i / 44) * Math.PI * 2 + Math.random() * 0.1, r = 210 + Math.random() * 50, h = 14 + Math.random() * 36, w = 8 + Math.random() * 12;
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), skyMat);
    m.position.set(Math.cos(a) * r, h / 2 - 1, Math.sin(a) * r); scene.add(m);
  }

  // ---- lights (3 total, created once; the shadow frustum is fitted to each map in buildMap) ----
  scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x4a5560, 0.95));
  const sun = new THREE.DirectionalLight(0xfff1d6, 1.15);
  sun.position.set(50, 90, 30);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -145, right: 145, top: 145, bottom: -145, near: 1, far: 350 });
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  const outer = new THREE.Mesh(new THREE.CircleGeometry(650, 32), new THREE.MeshLambertMaterial({ color: '#4d5a52' }));
  outer.rotation.x = -Math.PI / 2; outer.position.y = -0.05; scene.add(outer);

  // ---- the arena for one map ----
  let arena = null, chev = null, padRings = [], curId = null;

  function disposeArena() {
    if (!arena) return;
    scene.remove(arena);
    const done = new Set();
    arena.traverse((o) => {
      if (o.geometry && !done.has(o.geometry)) { done.add(o.geometry); o.geometry.dispose(); }
      const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of ms) { if (done.has(m)) continue; done.add(m); if (m.map && !done.has(m.map)) { done.add(m.map); m.map.dispose(); } m.dispose(); }
    });
    arena = null; chev = null; padRings = []; colliders.length = 0;
  }

  function buildArena(id) {
    const M = getMap(id);
    curId = M.id;
    arena = new THREE.Group(); arena.name = 'arena:' + M.id;
    const add = (o) => { arena.add(o); return o; };

    // shadow frustum fitted to this map (compound: +-145 as before)
    const R = M.BOUNDS + 10;
    Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R });
    if (sun.shadow.camera.updateProjectionMatrix) sun.shadow.camera.updateProjectionMatrix();

    // ---- ground ----
    const size = M.BOUNDS * 2 + 4;
    const gt = TEX.ground(); gt.repeat.set(size / 4, size / 4);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshLambertMaterial({ map: gt, color: (M.theme && M.theme.ground) || '#ffffff' }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
    add(ground); colliders.push(ground);

    // ---- boxes ----
    const mats = {};
    const lineMat = new THREE.LineBasicMaterial({ color: '#1d232b', transparent: true, opacity: 0.45 });
    for (const b of M.boxes) {
      const key = b.tex + b.color;
      if (!mats[key]) mats[key] = new THREE.MeshLambertMaterial({ map: TEX[b.tex || 'concrete'](), color: b.color });
      const h = b.y1 - b.y0;
      const geo = worldUV(new THREE.BoxGeometry(b.w, h, b.d), b.w, h, b.d, b.tex === 'crate' ? 2 : 4);
      const mesh = new THREE.Mesh(geo, mats[key]);
      mesh.position.set(b.x, (b.y0 + b.y1) / 2, b.z);
      mesh.castShadow = mesh.receiveShadow = true;
      add(mesh); colliders.push(mesh);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), lineMat);
      edges.position.copy(mesh.position); add(edges);
    }

    // ---- ramps (extruded triangle) ----
    const rampTex = TEX.metal(); rampTex.repeat.set(0.25, 0.25);
    const rampMats = {};
    for (const r of M.ramps) {
      const vertical = r.dir >= 2, len = vertical ? r.d : r.w, width = vertical ? r.w : r.d;
      const shape = new THREE.Shape(); shape.moveTo(0, 0); shape.lineTo(len, 0); shape.lineTo(len, r.h); shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
      geo.translate(-len / 2, 0, -width / 2);
      const mat = rampMats[r.color] || (rampMats[r.color] = new THREE.MeshLambertMaterial({ map: rampTex, color: r.color }));
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(r.x, 0, r.z);
      mesh.rotation.y = [0, Math.PI, -Math.PI / 2, Math.PI / 2][r.dir];
      mesh.castShadow = mesh.receiveShadow = true;
      add(mesh); colliders.push(mesh);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), lineMat);
      edges.position.copy(mesh.position); edges.rotation.copy(mesh.rotation); add(edges);
    }

    // ---- jump pads: emissive scrolling chevrons + launch column ----
    chev = TEX.chevron(); chev.repeat.set(1, 1.5);
    const baseMat = new THREE.MeshStandardMaterial({ color: '#10242b', metalness: 0.6, roughness: 0.4 });
    const topMat = new THREE.MeshBasicMaterial({ map: chev }), ringMat = new THREE.MeshBasicMaterial({ color: '#c8fffb' });
    for (const p of M.pads) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(p.r + 0.15, p.r + 0.2, 0.14, 28), baseMat);
      base.position.set(p.x, 0.07, p.z); add(base);
      const top = new THREE.Mesh(new THREE.CircleGeometry(p.r, 28), topMat);
      top.rotation.x = -Math.PI / 2; top.position.set(p.x, 0.16, p.z); add(top);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(p.r, 0.07, 8, 32), ringMat);
      ring.rotation.x = Math.PI / 2; ring.position.set(p.x, 0.2, p.z); add(ring); padRings.push(ring);
    }

    scene.add(arena);
    scene.updateMatrixWorld(true);
  }

  buildArena(mapId);
  return {
    colliders,
    get mapId() { return curId; },
    // Switch to another map (no-op when it is already built). Everything of the old arena is disposed first.
    setMap(id) {
      const next = getMap(id).id;
      if (next === curId && arena) return false;
      disposeArena(); buildArena(next); return true;
    },
    update(t) { if (chev) chev.offset.y = -t * 0.9; for (const r of padRings) r.scale.setScalar(1 + 0.04 * Math.sin(t * 4)); },
    dispose() { disposeArena(); },
  };
}
