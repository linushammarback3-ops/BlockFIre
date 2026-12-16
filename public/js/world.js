import * as THREE from 'three';
import { getMap, DEFAULT_MAP_ID } from '/shared/map.js';
import { WEAPONS, PERKS, PAP } from '/shared/weapons.js';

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
export function buildWorld(scene, mapId = DEFAULT_MAP_ID, opts = {}) {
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
  const doorMeshes = new Map();   // Phase 9B: door id -> { mesh, edges } of the current arena
  // Phase 9C: stations of the current arena. Everything is opaque Lambert (perk signs use a STATIC emissive colour): no lights, no additive meshes,
  // no colliders (they stand flush against walls and never change the movement / camera layout). Disposed with the arena like everything else.
  const stations = { wallBuys: new Map(), perkMachines: new Map(), boxes: new Map(), pap: null };   // id -> Group (boxes: { chest, lid, outline }); pap = the Pack-a-Punch Group or null
  let lastBox = { spotId: 0, state: 'idle' };

  function disposeArena() {
    if (!arena) return;
    scene.remove(arena);
    const done = new Set();
    arena.traverse((o) => {
      if (o.geometry && !done.has(o.geometry)) { done.add(o.geometry); o.geometry.dispose(); }
      const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of ms) { if (done.has(m)) continue; done.add(m); if (m.map && !done.has(m.map)) { done.add(m.map); m.map.dispose(); } m.dispose(); }
    });
    arena = null; chev = null; padRings = []; doorMeshes.clear(); colliders.length = 0;
    stations.wallBuys.clear(); stations.perkMachines.clear(); stations.boxes.clear(); stations.pap = null;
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

    // ---- doors (Phase 9B): steel-banded gates, opaque Lambert only (no lights / additive). Closed until setDoorOpen(). ----
    if (M.doors.length) {
      const gateTex = TEX.metal(), bandMat = new THREE.MeshLambertMaterial({ color: '#2b2f36' }), signMat = new THREE.MeshLambertMaterial({ color: '#ffb703' });
      for (const d of M.doors) {
        const h = d.y1 - d.y0;
        const mesh = new THREE.Mesh(worldUV(new THREE.BoxGeometry(d.w, h, d.d), d.w, h, d.d, 2), new THREE.MeshLambertMaterial({ map: gateTex, color: d.color }));
        mesh.position.set(d.x, (d.y0 + d.y1) / 2, d.z);
        mesh.castShadow = mesh.receiveShadow = true;
        // steel bands + a yellow "buy" plate, children of the gate so they hide with it (they stand slightly proud of both faces)
        for (const y of [-h * 0.32, h * 0.32]) { const band = new THREE.Mesh(new THREE.BoxGeometry(d.w + 0.16, 0.28, d.d - 0.1), bandMat); band.position.set(0, y, 0); mesh.add(band); }
        for (let k = -3; k <= 3; k += 2) { const bar = new THREE.Mesh(new THREE.BoxGeometry(d.w + 0.1, h - 0.1, 0.18), bandMat); bar.position.set(0, 0, k * d.d / 8); mesh.add(bar); }
        const plate = new THREE.Mesh(new THREE.BoxGeometry(d.w + 0.24, 0.5, 1.4), signMat); plate.position.set(0, -0.2, 0); mesh.add(plate);
        add(mesh); colliders.push(mesh);
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), lineMat);
        edges.position.copy(mesh.position); add(edges);
        doorMeshes.set(d.id, { mesh, edges });
      }
    }

    // ---- jump pads: emissive scrolling chevrons + launch column ----
    // (the pad texture + materials are only created for maps that have pads: the Outpost has none, and an unused texture would never be disposed)
    let baseMat, topMat, ringMat;
    if (M.pads.length) {
      chev = TEX.chevron(); chev.repeat.set(1, 1.5);
      baseMat = new THREE.MeshStandardMaterial({ color: '#10242b', metalness: 0.6, roughness: 0.4 });
      topMat = new THREE.MeshBasicMaterial({ map: chev }); ringMat = new THREE.MeshBasicMaterial({ color: '#c8fffb' });
    }
    for (const p of M.pads) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(p.r + 0.15, p.r + 0.2, 0.14, 28), baseMat);
      base.position.set(p.x, 0.07, p.z); add(base);
      const top = new THREE.Mesh(new THREE.CircleGeometry(p.r, 28), topMat);
      top.rotation.x = -Math.PI / 2; top.position.set(p.x, 0.16, p.z); add(top);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(p.r, 0.07, 8, 32), ringMat);
      ring.rotation.x = Math.PI / 2; ring.position.set(p.x, 0.2, p.z); add(ring); padRings.push(ring);
    }

    // ---- stations (Phase 9C) ----
    buildStations(M, add);

    scene.add(arena);
    scene.updateMatrixWorld(true);
  }

  // A text label on a flat canvas texture (name + price). Owned by the arena (its material's map is disposed with it).
  function labelTex(w, h, draw) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    draw(cv.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  function buildStations(M, add) {
    const wallBuys = M.wallBuys || [], perkMachines = M.perkMachines || [], boxSpots = M.boxSpots || [], papM = M.papMachine || null;
    if (!wallBuys.length && !perkMachines.length && !boxSpots.length && !papM) return;
    const lineMat = new THREE.LineBasicMaterial({ color: '#d8c9a3', transparent: true, opacity: 0.55 });
    const place = (g, st, y = 0) => { g.position.set(st.x, st.y + y, st.z); g.rotation.y = st.yaw; add(g); return g; };
    const sil = opts.weaponModel ? new THREE.MeshLambertMaterial({ color: '#15171b' }) : null;   // flat dark weapon silhouette (the one shared material)

    // ---- wall buys: wooden board + painted weapon silhouette + name / price strip ----
    const boardMat = new THREE.MeshLambertMaterial({ color: '#b79a64' }), frameMat = new THREE.MeshLambertMaterial({ color: '#3a2a1a' });
    for (const wb of wallBuys) {
      const g = new THREE.Group(); g.name = 'wallbuy:' + wb.id;
      const board = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.5, 0.1), boardMat); board.castShadow = board.receiveShadow = true; g.add(board);
      for (const [w, h, x, y] of [[2.62, 0.08, 0, 0.79], [2.62, 0.08, 0, -0.79], [0.08, 1.5, 1.27, 0], [0.08, 1.5, -1.27, 0]]) { const f = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.14), frameMat); f.position.set(x, y, 0.01); g.add(f); }
      const gun = opts.weaponModel && opts.weaponModel(wb.weaponId);                 // static procedural rig model (barrel -Z, origin at the grip)
      if (gun) {
        gun.traverse((o) => { if (o.material) o.material = sil; o.castShadow = false; });
        gun.rotation.y = Math.PI / 2; gun.position.set(0.5, 0.2, 0.08); gun.scale.setScalar(1.15); g.add(gun);   // barrel along the board's -x, centred
      }
      const name = (WEAPONS[wb.weaponId] && WEAPONS[wb.weaponId].name) || wb.weaponId;
      const tex = labelTex(512, 96, (c, w, h) => {
        c.fillStyle = '#20150c'; c.fillRect(0, 0, w, h);
        c.fillStyle = '#ffd36b'; c.font = 'bold 40px sans-serif'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(String(name).toUpperCase(), 18, h * 0.5);
        c.textAlign = 'right'; c.fillStyle = '#ffffff'; c.fillText('$' + wb.cost, w - 18, h * 0.32);
        c.fillStyle = '#b9c2cc'; c.font = '26px sans-serif'; c.fillText('ammo $' + wb.ammoCost, w - 18, h * 0.74);
      });
      const strip = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.43, 0.03), new THREE.MeshLambertMaterial({ map: tex })); strip.position.set(0, -0.48, 0.07); g.add(strip);
      place(g, wb, 1.9);
      stations.wallBuys.set(wb.id, g);
    }

    // ---- perk machines: colour-coded vending cabinet, static emissive sign on top ----
    const darkMat = new THREE.MeshLambertMaterial({ color: '#23262c' }), steelMat = new THREE.MeshLambertMaterial({ color: '#8b929c' });
    for (const pm of perkMachines) {
      const perk = PERKS[pm.perkId]; if (!perk) continue;
      const g = new THREE.Group(); g.name = 'perk:' + pm.id;
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.3, 0.9), new THREE.MeshLambertMaterial({ color: perk.color })); body.position.y = 1.15; body.castShadow = body.receiveShadow = true; g.add(body);
      const front = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.5, 0.06), darkMat); front.position.set(0, 1.25, 0.46); g.add(front);        // glass-front panel
      for (const y of [0.85, 1.35, 1.85]) { const shelf = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.05, 0.08), steelMat); shelf.position.set(0, y, 0.5); g.add(shelf); }
      for (const x of [-0.36, 0, 0.36]) { const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.34, 8), new THREE.MeshLambertMaterial({ color: perk.color })); bottle.position.set(x, 1.05, 0.5); g.add(bottle); }
      const slot = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.06), steelMat); slot.position.set(0, 0.45, 0.47); g.add(slot);
      const signTex = labelTex(512, 128, (c, w, h) => {
        c.fillStyle = '#101214'; c.fillRect(0, 0, w, h);
        c.fillStyle = perk.color; c.font = 'bold 56px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(perk.name.toUpperCase(), w / 2, h * 0.38);
        c.fillStyle = '#ffffff'; c.font = '36px sans-serif'; c.fillText('$' + perk.cost, w / 2, h * 0.8);
      });
      const sign = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.5, 0.2), new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: perk.color, emissiveIntensity: 0.55, map: signTex }));
      sign.position.set(0, 2.55, 0.05); g.add(sign);                                   // static emissive tint (no light, no additive blending)
      place(g, pm);
      stations.perkMachines.set(pm.id, g);
    }

    // ---- Phase 9D: Pack-a-Punch machine. Gunmetal cabinet with magenta + gold trim, a glass-front bay with a box gun silhouette, a feed slot / anvil and an unlit
    //      magenta sign (MeshBasicMaterial). Same rules as everything here: opaque materials only (no light, no emissive, no additive mesh), no collider, owned + disposed by the arena. ----
    if (papM) {
      const g = new THREE.Group(); g.name = 'pap:' + papM.id;
      const hull = new THREE.MeshLambertMaterial({ color: '#2b2f3a' }), mag = new THREE.MeshLambertMaterial({ color: '#b02aa8' }), gld = new THREE.MeshLambertMaterial({ color: '#d8b04a' });
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.3, 0.9), hull); body.position.y = 1.15; body.castShadow = body.receiveShadow = true; g.add(body);
      for (const x of [-0.72, 0.72]) { const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.3, 0.94), mag); rail.position.set(x, 1.15, 0); g.add(rail); }   // magenta side rails
      for (const y of [0.1, 2.28]) { const band = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.1, 0.96), gld); band.position.set(0, y, 0); g.add(band); }       // gold top / bottom bands
      const bay = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.0, 0.06), darkMat); bay.position.set(0, 1.35, 0.46); g.add(bay);                                 // glass-front bay
      const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.1, 0.08), mag); barrel.position.set(0.05, 1.42, 0.5); g.add(barrel);                         // simple gun-shaped silhouette in the bay (plain boxes: no rig model, so the wall-buy silhouette stays the only one)
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.3, 0.08), mag); grip.position.set(-0.17, 1.25, 0.5); g.add(grip);
      const slot = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.22, 0.12), mag); slot.position.set(0, 0.62, 0.48); g.add(slot);                                    // feed slot
      const anvil = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.3), gld); anvil.position.set(0, 0.8, 0.52); g.add(anvil);
      const signTex = labelTex(512, 128, (c, w, h) => {
        c.fillStyle = '#12091a'; c.fillRect(0, 0, w, h);
        c.fillStyle = '#ff3df7'; c.font = 'bold 54px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('PACK-A-PUNCH', w / 2, h * 0.38);
        c.fillStyle = '#ffd36b'; c.font = '34px sans-serif'; c.fillText('$' + PAP.cost + '  \u00b7  ammo $' + PAP.ammoCost, w / 2, h * 0.8);
      });
      const sign = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.5, 0.2), new THREE.MeshBasicMaterial({ map: signTex }));   // unlit canvas sign: reads as glowing without any light, emissive or additive blending
      sign.position.set(0, 2.55, 0.05); g.add(sign);
      place(g, papM);
      stations.pap = g;
    }

    // ---- Mystery Box: wooden chest at the active spot, a base outline at every other spot ----
    const wood = new THREE.MeshLambertMaterial({ color: '#7a4a26' }), band = new THREE.MeshLambertMaterial({ color: '#2b2f36' }), gold = new THREE.MeshLambertMaterial({ color: '#d8b04a' });
    for (const sp of boxSpots) {
      const chest = new THREE.Group(); chest.name = 'box:' + sp.id;
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.7, 0.9), wood); base.position.y = 0.35; base.castShadow = base.receiveShadow = true; chest.add(base);
      for (const x of [-0.5, 0.5]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.72, 0.94), band); b.position.set(x, 0.35, 0); chest.add(b); }
      const lock = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.22, 0.06), gold); lock.position.set(0, 0.62, 0.47); chest.add(lock);
      const lid = new THREE.Group(); lid.position.set(0, 0.7, -0.45);                  // hinge on the back edge
      const top = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.22, 0.9), wood); top.position.set(0, 0.11, 0.45); top.castShadow = true; lid.add(top);
      for (const x of [-0.5, 0.5]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.26, 0.94), band); b.position.set(x, 0.11, 0.45); lid.add(b); }
      chest.add(lid);
      place(chest, sp);
      const ob = new THREE.BoxGeometry(1.5, 0.08, 0.9), outline = new THREE.LineSegments(new THREE.EdgesGeometry(ob), lineMat); ob.dispose();   // only the edges are kept
      outline.position.y = 0.05; const og = new THREE.Group(); og.add(outline); place(og, sp);
      stations.boxes.set(sp.id, { chest, lid, outline: og });
    }
    applyBox(lastBox);
  }
  // Show the chest at the active spot (outline everywhere else) and open the lid while it is rolling / ready.
  function applyBox(b) {
    if (!b) return;
    lastBox = { spotId: b.spotId | 0, state: b.state || 'idle' };
    const open = lastBox.state === 'rolling' || lastBox.state === 'ready';
    for (const [id, o] of stations.boxes) {
      const active = id === lastBox.spotId;
      o.chest.visible = active; o.outline.visible = !active;
      o.lid.rotation.x = active && open ? -1.25 : 0;
    }
  }

  buildArena(mapId);
  // Show / hide one door and add / remove it from the camera colliders. Nothing is disposed (the arena owns it until setMap).
  function setDoorOpen(id, open) {
    const d = doorMeshes.get(id);
    if (!d) return false;
    d.mesh.visible = d.edges.visible = !open;
    const i = colliders.indexOf(d.mesh);
    if (open && i >= 0) colliders.splice(i, 1);
    else if (!open && i < 0) colliders.push(d.mesh);
    return true;
  }

  return {
    colliders,
    doorMeshes,
    setDoorOpen,
    stations,
    updateBox: applyBox,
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
