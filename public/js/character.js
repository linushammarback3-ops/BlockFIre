import * as THREE from 'three';
import { WeaponRig } from './weapons.js';
import { RARITY, TEAMS } from '/shared/weapons.js';

const lambert = (c) => new THREE.MeshLambertMaterial({ color: c });

// Floating nameplate (canvas sprite). Phase 8: `userData.paint(tint)` repaints it with a team-coloured plate behind the name (null = plain).
function nameSprite(text) {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 64;
  const g = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv);
  const paint = (tint) => {
    g.clearRect(0, 0, 256, 64);
    g.font = 'bold 34px "Trebuchet MS", sans-serif';
    g.textAlign = 'center';
    if (tint) {
      const w = Math.min(250, (g.measureText(text).width || 150) + 30);
      g.globalAlpha = 0.9; g.fillStyle = tint; g.fillRect(128 - w / 2, 10, w, 48); g.globalAlpha = 1;
    }
    g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.8)';
    g.strokeText(text, 128, 44);
    g.fillStyle = '#fff';
    g.fillText(text, 128, 44);
  };
  paint(null);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
  sp.userData.paint = (tint) => { paint(tint); tex.needsUpdate = true; };
  sp.scale.set(1.8, 0.45, 1);
  sp.position.y = 2.25;
  return sp;
}

// Phase 6 champion crown: a tiny procedural gold crown (octagonal band + 5 pyramid spikes = 6 low-poly meshes). Geometries and the
// material are shared by every character and created lazily on the first champion. Opaque Lambert only: no lights, no additive glow.
let crownAssets = null;
function buildCrown() {
  crownAssets ||= {
    band: new THREE.CylinderGeometry(0.25, 0.27, 0.1, 8),
    spike: new THREE.CylinderGeometry(0, 0.065, 0.2, 4),          // radiusTop 0 = a 4-sided cone
    mat: new THREE.MeshLambertMaterial({ color: '#ffc933', emissive: '#5a3d00' }),
  };
  const g = new THREE.Group();
  g.add(new THREE.Mesh(crownAssets.band, crownAssets.mat));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2, sp = new THREE.Mesh(crownAssets.spike, crownAssets.mat);
    sp.position.set(Math.sin(a) * 0.21, 0.15, Math.cos(a) * 0.21);
    g.add(sp);
  }
  g.position.set(0, 0.55, 0);                                       // head-local: just above the cap (cap top = 0.48)
  return g;
}

// Enemy sniper scope glint: a small soft white-cyan flare drawn on a canvas radial gradient. The texture + material are shared by every
// character and created lazily on the first glint; each character gets its own cheap Sprite the first time it needs one. Plain alpha
// blending, no depth write, no lights, unfogged, and scaled with viewer distance so it keeps a minimum apparent size at 50-300 m: it obeys the Phase 3-5 performance rules.
let glintMat = null;
function glintMaterial() {
  if (!glintMat) {
    const cv = document.createElement('canvas');
    cv.width = 64; cv.height = 64;
    const g = cv.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.12, 'rgba(255,255,255,1)');                // tighter, brighter hot core
    gr.addColorStop(0.3, 'rgba(225,248,255,0.8)');
    gr.addColorStop(0.55, 'rgba(150,225,255,0.3)');
    gr.addColorStop(1, 'rgba(150,225,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    glintMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false, fog: false });   // fog: false -> distance fog never dims the glint
  }
  return glintMat;
}

export function createCharacter(colorHex, name = null, fx = null) {
  const root = new THREE.Group();
  const rig = new THREE.Group();
  rig.scale.setScalar(0.9);
  root.add(rig);

  const body = lambert(colorHex);
  const dark = lambert(new THREE.Color(colorHex).multiplyScalar(0.55));
  const skin = lambert('#f1c27d');
  const metal = lambert('#2b2f36');

  const box = (w, h, d, mat, x, y, z, parent = rig) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  };

  box(0.7, 0.8, 0.4, body, 0, 1.2, 0);                 // torso
  const head = new THREE.Group();
  head.position.set(0, 1.6, 0);
  rig.add(head);
  box(0.42, 0.42, 0.42, skin, 0, 0.22, 0, head);
  box(0.46, 0.12, 0.46, dark, 0, 0.42, 0, head);       // cap
  box(0.34, 0.08, 0.05, metal, 0, 0.26, -0.22, head);  // visor

  const makeLimb = (x, y, w, h, mat) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    rig.add(pivot);
    box(w, h, w, mat, 0, -h / 2, 0, pivot);
    return pivot;
  };
  const legL = makeLimb(-0.18, 0.8, 0.3, 0.8, dark);
  const legR = makeLimb(0.18, 0.8, 0.3, 0.8, dark);
  const armL = makeLimb(-0.5, 1.5, 0.25, 0.75, body);
  const armR = makeLimb(0.5, 1.5, 0.25, 0.75, body);
  box(0.26, 0.2, 0.26, skin, 0, -0.75, 0, armL);
  box(0.26, 0.2, 0.26, skin, 0, -0.75, 0, armR);

  // Weapon mount: rides on a shoulder-height pivot that follows aim pitch. Arms angle inward to grip it.
  const aim = new THREE.Group();
  aim.position.set(0, 1.5, 0);
  rig.add(aim);
  const mount = new THREE.Group();
  mount.position.set(0.1, -0.03, -0.66);
  mount.scale.setScalar(1.3);
  aim.add(mount);
  const rigs = {};
  let cur = null, curId = null;
  let curRar = null, curPap = false;
  const _w = new THREE.Vector3();

  if (name) root.add(nameSprite(name));

  let phase = 0;
  let crouchK = 0, deadK = 0, dead = false;
  let champ = false, crown = null, crownT = 0;
  let glint = null, glintOn = false, glintT = 0;

  const nameplate = root.children.find((c) => c.isSprite);
  let curTeam = null;

  return {
    group: root,
    get weaponRig() { return cur; },
    get isChampion() { return champ; },
    get crown() { return crown; },
    get team() { return curTeam; },
    // Phase 8: Team Deathmatch tint. 'red' | 'blue' repaints the torso/arms (+ darker legs) and the nameplate in the team colour;
    // null restores the player's own colour. Only recolours the existing materials: no new meshes, lights or glow.
    setTeam(team) {
      const t = team && TEAMS[team] ? team : null;
      if (t === curTeam) return;
      curTeam = t;
      const hex = t ? TEAMS[t].color : colorHex;
      body.color.set(hex);
      dark.color.set(hex); dark.color.multiplyScalar(0.55);
      if (nameplate) nameplate.userData.paint(t ? TEAMS[t].color : null);
    },
    // Phase 6: previous round's winner wears a gold crown (hidden while dead, restored on respawn).
    setChampion(isChamp) {
      champ = !!isChamp;
      if (champ && !crown) { crown = buildCrown(); head.add(crown); }
      if (crown) crown.visible = champ && !dead;
    },
    setWeapon(id, rarity = 'common', drawTime = 0.3, pap = false) {
      if (!fx) return;
      if (!id) { if (cur) cur.group.visible = false; cur = null; curId = null; curRar = null; curPap = false; return; }   // empty hands
      pap = pap === true;
      if (id === curId) {                                  // same weapon, maybe a different rarity / Pack-a-Punch state: recolour only
        if (cur && pap !== curPap) { cur.setPap(pap); curPap = pap; if (curRar === rarity) cur.setRarityColor(RARITY[rarity].color); }
        if (rarity !== curRar && cur) { cur.setRarityColor(RARITY[rarity].color); curRar = rarity; }
        return;
      }
      curRar = rarity; curPap = pap;
      if (cur) cur.group.visible = false;
      if (!rigs[id]) { rigs[id] = new WeaponRig(id, fx); mount.add(rigs[id].group); }
      cur = rigs[id]; curId = id;
      cur.group.visible = !dead;
      cur.setPap(pap);                                     // the rig is shared per weapon id: always match this instance's finish
      cur.setRarityColor(RARITY[rarity].color);
      cur.draw(drawTime);
    },
    fire() { if (cur) cur.fire(); },
    setRev(k) { if (cur) cur.setRev(k); },
    reload(dur) { if (cur) cur.reload(dur); },
    cancelReload() { if (cur) cur.cancelReload(); },
    // Sniper scope glint: shown while this (remote) player is scoped in with the sniper. Sits at the scope / muzzle height on the aim
    // pivot (rig space (0.12, 1.56, -0.95)) so it pitches with the aim; hidden whenever the character is dead.
    setGlint(visible) {
      glintOn = !!visible;
      if (glintOn && !glint) { glint = new THREE.Sprite(glintMaterial()); glint.position.set(0.12, 0.06, -0.95); glint.scale.setScalar(0.5); aim.add(glint); }
      if (glint) glint.visible = glintOn && !dead;
    },
    get glint() { return glint; },
    setDead(d) {
      dead = d;
      if (glint) glint.visible = glintOn && !d;
      if (cur) cur.group.visible = !d;
      if (nameplate) nameplate.visible = !d;
      if (crown) crown.visible = champ && !d;
    },
    muzzleWorld(out) {
      root.updateMatrixWorld(true);
      return cur ? cur.muzzle.getWorldPosition(out) : out.set(root.position.x, root.position.y + 1.4, root.position.z);
    },
    // s: { x,y,z,yaw,pitch,speed,grounded,crouch }
    update(s, dt, camDist = 0) {   // camDist (optional): distance from the viewer's camera, used to keep the scope glint visible at range
      root.position.set(s.x, s.y, s.z);
      root.rotation.y = s.yaw;
      const k = 1 - Math.exp(-14 * dt);

      deadK += ((dead ? 1 : 0) - deadK) * (1 - Math.exp(-9 * dt));
      rig.rotation.x = -deadK * (Math.PI / 2);
      rig.position.y = deadK * 0.22;

      crouchK += ((s.crouch ? 1 : 0) - crouchK) * k;
      rig.scale.y = 0.9 - 0.2 * crouchK;

      if (!s.grounded) {
        legL.rotation.x += (0.7 - legL.rotation.x) * k;
        legR.rotation.x += (-0.5 - legR.rotation.x) * k;
      } else {
        const amp = Math.min(s.speed / 8, 1);
        phase += s.speed * dt * 1.5;
        const sw = Math.sin(phase) * 0.95 * amp;
        legL.rotation.x += (sw - legL.rotation.x) * k;
        legR.rotation.x += (-sw - legR.rotation.x) * k;
      }
      head.rotation.x = s.pitch * 0.7;
      aim.rotation.x = s.pitch;
      armL.rotation.set(Math.PI / 2 + s.pitch, 0, 0.85);   // left hand reaches the handguard
      armR.rotation.set(Math.PI / 2 + s.pitch, 0, -0.5);   // right hand on the grip
      if (crown && crown.visible) {                       // gentle spin + bob (cheap transform only)
        crownT += dt;
        crown.rotation.y = crownT * 1.1;
        crown.position.y = 0.55 + Math.sin(crownT * 2.2) * 0.012;
      }
      if (glint && glint.visible) { glintT += dt; glint.scale.setScalar(Math.max(0.55, camDist * 0.022) * (1 + Math.sin(glintT * 9) * 0.14)); }   // gentle twinkle; world size grows with viewer distance (~constant angular size)
      if (cur) cur.update(dt);
    },
  };
}
