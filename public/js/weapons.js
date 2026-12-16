// Procedural high-detail weapon meshes + animation rig + combat FX (tracers, sparks, decals, shells, flash lights).
// Model convention: local origin = right-hand grip, barrel points -Z, up = +Y, right side = +X.
import * as THREE from 'three';
import { surfaceHeight } from '/shared/movement.js';

const std = (color, metal = 0.6, rough = 0.42, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough, ...extra });
const MAT = {
  gun: std('#2c3038', 0.7, 0.38), steel: std('#5a606b', 0.8, 0.3), dark: std('#15171b', 0.5, 0.6),
  poly: std('#24272c', 0.1, 0.7), wood: std('#7a4a26', 0.05, 0.75), brass: std('#d2a63a', 0.9, 0.3),
  shell: std('#b3261e', 0.1, 0.6), glass: new THREE.MeshStandardMaterial({ color: '#6fd0ff', transparent: true, opacity: 0.35, metalness: 0.2, roughness: 0.05 }),
  dot: new THREE.MeshBasicMaterial({ color: '#ff3030' }),
};

function B(parent, w, h, d, mat, x = 0, y = 0, z = 0, rx = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z); m.rotation.x = rx; m.castShadow = true;
  parent.add(m); return m;
}
function Cyl(parent, r, len, mat, x = 0, y = 0, z = 0) { // cylinder along Z
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 12), mat);
  m.rotation.x = Math.PI / 2; m.position.set(x, y, z); m.castShadow = true;
  parent.add(m); return m;
}
const grp = (parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };

function flashSprite() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const g = cv.getContext('2d'), c = 32;
  const grad = g.createRadialGradient(c, c, 0, c, c, 30);
  grad.addColorStop(0, 'rgba(255,255,235,1)'); grad.addColorStop(0.3, 'rgba(255,200,90,.9)'); grad.addColorStop(1, 'rgba(255,120,0,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  g.fillStyle = 'rgba(255,230,150,.9)';
  for (let i = 0; i < 6; i++) { g.save(); g.translate(c, c); g.rotate(i * Math.PI / 3); g.fillRect(-1.5, 0, 3, 30); g.restore(); }
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  sp.visible = false;
  return sp;
}

// ---------------------------------------------------------------- models
function buildPistol() {
  const g = new THREE.Group(), trim = std('#ffffff', 0.3, 0.4, { emissive: '#ffffff', emissiveIntensity: 0.55 });
  B(g, 0.06, 0.05, 0.3, MAT.poly, 0, 0.02, -0.1);                       // frame
  const slide = grp(g, 0, 0.075, -0.1);
  B(slide, 0.066, 0.07, 0.34, MAT.steel);                                 // slide
  B(slide, 0.068, 0.012, 0.2, trim, 0, 0.012, -0.02);                     // rarity trim stripe
  for (let i = 0; i < 4; i++) B(slide, 0.07, 0.05, 0.008, MAT.dark, 0, 0, 0.1 + i * 0.02); // rear serrations
  B(slide, 0.014, 0.02, 0.02, MAT.dark, 0, 0.045, -0.15);                 // front sight
  B(slide, 0.03, 0.018, 0.02, MAT.dark, 0, 0.044, 0.15);                  // rear sight
  B(slide, 0.004, 0.03, 0.06, MAT.dark, 0.034, 0.005, -0.02);             // ejection port
  Cyl(g, 0.017, 0.05, MAT.dark, 0, 0.075, -0.285);                        // barrel tip
  B(g, 0.058, 0.15, 0.08, MAT.poly, 0, -0.07, 0.06, 0.2);                 // grip
  B(g, 0.012, 0.012, 0.09, MAT.poly, 0, -0.02, -0.06);                    // trigger guard (bottom)
  B(g, 0.012, 0.035, 0.012, MAT.poly, 0, -0.012, -0.105);                 // trigger guard (front)
  B(g, 0.01, 0.03, 0.012, MAT.dark, 0, 0.0, -0.025);                      // trigger
  const mag = grp(g, 0, -0.115, 0.075);
  B(mag, 0.05, 0.1, 0.07, MAT.dark, 0, 0, 0); B(mag, 0.054, 0.014, 0.075, MAT.steel, 0, -0.055, 0);
  const muzzle = grp(g, 0, 0.075, -0.315), eject = grp(g, 0.04, 0.08, -0.05);
  return { group: g, muzzle, eject, mag, slide, slideTravel: 0.06, trim: [trim], ejectType: 'small', ejectOnFire: true };
}

function buildAR() {
  const g = new THREE.Group(), trim = std('#ffffff', 0.3, 0.4, { emissive: '#ffffff', emissiveIntensity: 0.55 });
  B(g, 0.07, 0.085, 0.36, MAT.gun, 0, 0, -0.07);                          // lower receiver
  B(g, 0.06, 0.14, 0.07, MAT.poly, 0, -0.095, 0.03, 0.3);                 // pistol grip
  B(g, 0.014, 0.012, 0.1, MAT.poly, 0, -0.048, -0.1);                     // trigger guard
  B(g, 0.01, 0.03, 0.012, MAT.dark, 0, -0.03, -0.075);                    // trigger
  B(g, 0.062, 0.04, 0.09, MAT.dark, 0, -0.06, -0.14);                     // magwell
  B(g, 0.076, 0.082, 0.44, MAT.gun, 0, 0.082, -0.12);                     // upper receiver
  B(g, 0.077, 0.012, 0.3, trim, 0, 0.1, -0.1);                            // rarity trim line
  B(g, 0.004, 0.035, 0.08, MAT.dark, 0.039, 0.085, -0.06);                // ejection port
  const rail = grp(g, 0, 0.13, -0.3);
  B(rail, 0.036, 0.012, 0.7, MAT.steel);
  for (let i = 0; i < 9; i++) B(rail, 0.04, 0.01, 0.014, MAT.dark, 0, 0.002, -0.3 + i * 0.075 + 0.2);
  B(g, 0.088, 0.088, 0.46, MAT.poly, 0, 0.04, -0.6);                      // handguard
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) B(g, 0.004, 0.03, 0.05, MAT.dark, s * 0.045, 0.04, -0.46 - i * 0.1); // vents
  B(g, 0.036, 0.095, 0.036, MAT.poly, 0, -0.04, -0.66);                   // foregrip
  Cyl(g, 0.014, 0.3, MAT.steel, 0, 0.045, -0.98);                         // barrel
  B(g, 0.03, 0.05, 0.04, MAT.dark, 0, 0.07, -0.88);                       // gas block
  B(g, 0.01, 0.06, 0.012, MAT.dark, 0, 0.115, -0.88);                     // front sight post
  Cyl(g, 0.026, 0.09, MAT.dark, 0, 0.045, -1.14);                         // muzzle brake
  Cyl(g, 0.03, 0.012, MAT.steel, 0, 0.045, -1.1);
  Cyl(g, 0.021, 0.26, MAT.steel, 0, 0.04, 0.3);                           // buffer tube
  B(g, 0.056, 0.13, 0.2, MAT.poly, 0, 0.0, 0.42);                         // stock
  B(g, 0.062, 0.14, 0.03, MAT.dark, 0, 0.0, 0.535);                       // butt pad
  // holo sight
  const op = grp(g, 0, 0.17, -0.12);
  B(op, 0.05, 0.012, 0.13, MAT.dark, 0, -0.03, 0); B(op, 0.012, 0.06, 0.11, MAT.dark, -0.025, 0, 0); B(op, 0.012, 0.06, 0.11, MAT.dark, 0.025, 0, 0);
  B(op, 0.045, 0.05, 0.004, MAT.glass, 0, 0, -0.04); B(op, 0.006, 0.006, 0.004, MAT.dot, 0, 0, -0.042);
  const bolt = grp(g, 0.034, 0.085, -0.04);                               // visible bolt carrier in port
  B(bolt, 0.012, 0.025, 0.06, MAT.brass);
  B(g, 0.04, 0.02, 0.03, MAT.dark, 0, 0.132, 0.12);                       // charging handle
  const mag = grp(g, 0, -0.14, -0.14);
  B(mag, 0.05, 0.11, 0.085, MAT.dark, 0, 0.03, 0); B(mag, 0.05, 0.1, 0.085, MAT.dark, 0, -0.07, 0.014, -0.12);
  B(mag, 0.052, 0.012, 0.09, trim, 0, -0.01, 0);
  const muzzle = grp(g, 0, 0.045, -1.2), eject = grp(g, 0.045, 0.085, -0.04);
  return { group: g, muzzle, eject, mag, slide: bolt, slideTravel: 0.07, trim: [trim], ejectType: 'small', ejectOnFire: true };
}

function buildShotgun() {
  const g = new THREE.Group(), trim = std('#ffffff', 0.3, 0.4, { emissive: '#ffffff', emissiveIntensity: 0.55 });
  B(g, 0.072, 0.1, 0.32, MAT.gun, 0, 0.02, -0.06);                        // receiver
  B(g, 0.074, 0.012, 0.2, trim, 0, 0.06, -0.06);                          // rarity trim
  B(g, 0.004, 0.035, 0.09, MAT.dark, 0.037, 0.035, -0.12);                // ejection port
  B(g, 0.05, 0.01, 0.09, MAT.dark, 0, -0.032, -0.1);                      // loading port
  Cyl(g, 0.03, 0.82, MAT.gun, 0, 0.065, -0.6);                            // barrel
  B(g, 0.016, 0.01, 0.74, MAT.steel, 0, 0.1, -0.6);                       // vent rib
  Cyl(g, 0.024, 0.62, MAT.steel, 0, 0.0, -0.55);                          // magazine tube
  Cyl(g, 0.029, 0.03, MAT.dark, 0, 0.0, -0.87);                           // tube cap
  const bead = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 8), MAT.brass); bead.position.set(0, 0.108, -0.99); g.add(bead);
  const pump = grp(g, 0, -0.012, -0.5);                                   // sliding forend
  B(pump, 0.082, 0.07, 0.24, MAT.wood);
  for (let i = 0; i < 5; i++) B(pump, 0.086, 0.05, 0.008, MAT.dark, 0, 0, -0.08 + i * 0.04);
  B(g, 0.05, 0.1, 0.12, MAT.wood, 0, 0.0, 0.17);                          // wrist
  B(g, 0.056, 0.13, 0.38, MAT.wood, 0, -0.035, 0.4);                      // stock
  B(g, 0.062, 0.15, 0.03, MAT.dark, 0, -0.035, 0.6);                      // butt pad
  B(g, 0.012, 0.012, 0.1, MAT.poly, 0, -0.045, -0.02);                    // trigger guard
  B(g, 0.01, 0.03, 0.012, MAT.dark, 0, -0.025, -0.02);                    // trigger
  const shell = grp(g, 0, -0.09, -0.1); Cyl(shell, 0.012, 0.06, MAT.shell); Cyl(shell, 0.0125, 0.012, MAT.brass, 0, 0, 0.026); shell.visible = false;
  const muzzle = grp(g, 0, 0.065, -1.03), eject = grp(g, 0.04, 0.04, -0.1);
  return { group: g, muzzle, eject, mag: null, pump, pumpTravel: 0.14, shellProp: shell, trim: [trim], ejectType: 'shell', ejectOnFire: false };
}

// Phase 4: compact SMG. Short shroud + stubby barrel, vertical foregrip, folding wire stock, long straight mag, mini red-dot.
// Muzzle sits ~0.72 m ahead of the grip (AR is 1.2) -> well inside the shared 3.2 m shot-origin limit.
function buildSMG() {
  const g = new THREE.Group(), trim = std('#ffffff', 0.3, 0.4, { emissive: '#ffffff', emissiveIntensity: 0.55 });
  B(g, 0.07, 0.1, 0.4, MAT.gun, 0, 0.02, -0.12);                          // receiver
  B(g, 0.072, 0.012, 0.26, trim, 0, 0.076, -0.12);                        // rarity trim line
  B(g, 0.004, 0.035, 0.08, MAT.dark, 0.036, 0.03, -0.1);                  // ejection port
  B(g, 0.056, 0.13, 0.065, MAT.poly, 0, -0.095, 0.04, 0.28);              // pistol grip
  B(g, 0.012, 0.012, 0.09, MAT.poly, 0, -0.048, -0.1);                    // trigger guard
  B(g, 0.01, 0.03, 0.012, MAT.dark, 0, -0.03, -0.075);                    // trigger
  B(g, 0.085, 0.085, 0.2, MAT.poly, 0, 0.03, -0.42);                      // vented shroud
  for (let i = 0; i < 3; i++) for (const sx of [-1, 1]) B(g, 0.004, 0.04, 0.03, MAT.dark, sx * 0.043, 0.03, -0.36 - i * 0.06);   // shroud vents
  Cyl(g, 0.017, 0.14, MAT.steel, 0, 0.03, -0.59);                         // barrel
  Cyl(g, 0.025, 0.07, MAT.dark, 0, 0.03, -0.66);                          // compact muzzle device
  B(g, 0.03, 0.085, 0.034, MAT.poly, 0, -0.035, -0.45);                   // vertical foregrip
  B(g, 0.036, 0.012, 0.3, MAT.steel, 0, 0.083, -0.1);                     // top rail
  const op = grp(g, 0, 0.125, -0.12);                                     // mini red-dot
  B(op, 0.04, 0.01, 0.07, MAT.dark, 0, -0.03, 0); B(op, 0.01, 0.045, 0.06, MAT.dark, -0.02, -0.008, 0); B(op, 0.01, 0.045, 0.06, MAT.dark, 0.02, -0.008, 0);
  B(op, 0.034, 0.04, 0.004, MAT.glass, 0, -0.005, -0.03); B(op, 0.005, 0.005, 0.004, MAT.dot, 0, -0.005, -0.032);
  B(g, 0.02, 0.014, 0.014, MAT.steel, 0, 0.0, 0.17);          // stock hinge
  for (const sx of [-1, 1]) B(g, 0.008, 0.008, 0.22, MAT.steel, sx * 0.02, -0.01, 0.28);   // folding wire stock rails
  B(g, 0.05, 0.1, 0.02, MAT.dark, 0, -0.01, 0.395);                       // stock butt
  const bolt = grp(g, 0.034, 0.03, -0.06); B(bolt, 0.012, 0.025, 0.05, MAT.brass);          // bolt visible in port
  const mag = grp(g, 0, -0.14, -0.1);                                     // long straight magazine
  B(mag, 0.046, 0.2, 0.06, MAT.dark, 0, 0, 0); B(mag, 0.05, 0.012, 0.065, MAT.steel, 0, -0.106, 0); B(mag, 0.05, 0.012, 0.064, trim, 0, 0.0, 0);
  const muzzle = grp(g, 0, 0.03, -0.72), eject = grp(g, 0.042, 0.035, -0.08);
  return { group: g, muzzle, eject, mag, slide: bolt, slideTravel: 0.05, trim: [trim], ejectType: 'small', ejectOnFire: true };
}

// Phase 4: marksman rifle. Long fluted barrel + brake, scope with turrets, thumbhole-style stock with cheek riser, folded bipod,
// side bolt handle (the `pump` group is reused as the bolt: it cycles back ~0.2 s after each shot), detachable box mag.
// Muzzle ~1.42 m ahead of the grip (x1.3 mount scale + 0.66 offset ~= 2.5 m from the eye < 3.2 m shot-origin limit).
function buildSniper() {
  const g = new THREE.Group(), trim = std('#ffffff', 0.3, 0.4, { emissive: '#ffffff', emissiveIntensity: 0.55 });
  B(g, 0.07, 0.1, 0.52, MAT.gun, 0, 0.02, -0.1);                          // receiver
  B(g, 0.072, 0.012, 0.34, trim, 0, 0.076, -0.1);                         // rarity trim line
  B(g, 0.004, 0.04, 0.1, MAT.dark, 0.036, 0.03, -0.08);                   // ejection port
  B(g, 0.056, 0.14, 0.07, MAT.poly, 0, -0.1, 0.04, 0.3);                  // pistol grip
  B(g, 0.012, 0.012, 0.11, MAT.poly, 0, -0.05, -0.1);                     // trigger guard
  B(g, 0.01, 0.03, 0.012, MAT.dark, 0, -0.03, -0.075);                    // trigger
  B(g, 0.074, 0.08, 0.34, MAT.poly, 0, 0.0, -0.56);                       // forend
  for (let i = 0; i < 3; i++) for (const sx of [-1, 1]) B(g, 0.004, 0.03, 0.04, MAT.dark, sx * 0.038, 0.0, -0.46 - i * 0.09);   // forend slots
  Cyl(g, 0.02, 0.62, MAT.steel, 0, 0.03, -1.05);                          // long heavy barrel
  for (let i = 0; i < 4; i++) Cyl(g, 0.0225, 0.02, MAT.dark, 0, 0.03, -0.85 - i * 0.1);   // fluting rings
  Cyl(g, 0.032, 0.11, MAT.dark, 0, 0.03, -1.37);                          // muzzle brake
  for (let i = 0; i < 2; i++) B(g, 0.072, 0.012, 0.014, MAT.steel, 0, 0.03, -1.34 - i * 0.045);   // brake ports
  for (const sx of [-1, 1]) B(g, 0.01, 0.1, 0.012, MAT.steel, sx * 0.028, -0.07, -0.74, sx * 0.0);   // folded bipod legs (rest under the forend)
  B(g, 0.05, 0.016, 0.09, MAT.dark, 0, -0.045, -0.74);                    // bipod mount
  // scope
  const sc = grp(g, 0, 0.145, -0.12);
  Cyl(sc, 0.032, 0.46, MAT.dark);                                         // main tube
  Cyl(sc, 0.046, 0.1, MAT.dark, 0, 0, -0.27);                             // objective bell
  Cyl(sc, 0.04, 0.08, MAT.dark, 0, 0, 0.25);                              // eyepiece
  const lens = Cyl(sc, 0.04, 0.004, MAT.glass, 0, 0, -0.322); lens.name = 'lens';
  B(sc, 0.026, 0.03, 0.04, MAT.steel, 0, 0.045, -0.02);                   // elevation turret
  B(sc, 0.03, 0.026, 0.04, MAT.steel, 0.045, 0, -0.02);                   // windage turret
  for (const z of [-0.12, 0.1]) B(g, 0.03, 0.05, 0.05, MAT.steel, 0, 0.095, z + 0.0);   // scope rings / mounts (relative to g)
  // stock: cheek riser + butt, thumbhole cut-out suggested by two struts
  B(g, 0.052, 0.12, 0.34, MAT.poly, 0, -0.01, 0.4);                       // stock body
  B(g, 0.05, 0.05, 0.22, MAT.poly, 0, 0.065, 0.46);                       // cheek riser
  B(g, 0.06, 0.15, 0.03, MAT.dark, 0, -0.01, 0.585);                      // recoil pad
  B(g, 0.02, 0.09, 0.02, MAT.poly, 0, -0.1, 0.3);                         // under-stock strut
  // bolt handle (reused as `pump`): arm out to the right + round knob
  const bolt = grp(g, 0.03, 0.045, 0.04);
  B(bolt, 0.012, 0.012, 0.06, MAT.steel, 0, 0, 0); B(bolt, 0.06, 0.012, 0.012, MAT.steel, 0.036, 0, 0.02);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 8), MAT.dark); knob.position.set(0.07, -0.012, 0.02); bolt.add(knob);
  const mag = grp(g, 0, -0.1, -0.12);                                     // box magazine
  B(mag, 0.05, 0.12, 0.09, MAT.dark, 0, 0, 0); B(mag, 0.054, 0.012, 0.094, MAT.steel, 0, -0.066, 0); B(mag, 0.054, 0.012, 0.094, trim, 0, -0.01, 0);
  const muzzle = grp(g, 0, 0.03, -1.43), eject = grp(g, 0.045, 0.05, -0.05);
  return { group: g, muzzle, eject, mag, pump: bolt, pumpTravel: 0.09, trim: [trim], ejectType: 'rifle', ejectOnFire: false };
}

// Balance pass 2: Heavy Rifle. Chunky slab receiver, thick fluted barrel + muzzle brake, big holo/red-dot on the top rail, heavy fixed stock.
// Muzzle 1.32 m ahead of the grip (< sniper's 1.43) -> inside the shared shot-origin limit.
function buildHeavyAR() {
  const g = new THREE.Group(), trim = std('#ffffff', 0.3, 0.4, { emissive: '#ffffff', emissiveIntensity: 0.55 });
  B(g, 0.09, 0.11, 0.42, MAT.gun, 0, 0.0, -0.07);                         // lower receiver (chunky)
  B(g, 0.062, 0.15, 0.075, MAT.poly, 0, -0.105, 0.04, 0.3);               // pistol grip
  B(g, 0.014, 0.012, 0.11, MAT.poly, 0, -0.058, -0.1);                    // trigger guard
  B(g, 0.01, 0.03, 0.012, MAT.dark, 0, -0.038, -0.075);                   // trigger
  B(g, 0.07, 0.045, 0.1, MAT.dark, 0, -0.075, -0.17);                     // magwell
  B(g, 0.098, 0.1, 0.5, MAT.gun, 0, 0.1, -0.1);                           // upper receiver
  B(g, 0.1, 0.012, 0.34, trim, 0, 0.152, -0.1);                           // rarity trim line
  B(g, 0.004, 0.04, 0.09, MAT.dark, 0.05, 0.105, -0.05);                  // ejection port
  B(g, 0.046, 0.012, 0.62, MAT.steel, 0, 0.164, -0.3);                    // top rail
  for (let i = 0; i < 9; i++) B(g, 0.05, 0.01, 0.014, MAT.dark, 0, 0.17, -0.02 - i * 0.07);
  B(g, 0.1, 0.1, 0.44, MAT.poly, 0, 0.07, -0.56);                         // handguard
  for (let i = 0; i < 4; i++) for (const sx of [-1, 1]) B(g, 0.004, 0.04, 0.05, MAT.dark, sx * 0.051, 0.07, -0.42 - i * 0.09);   // vents
  B(g, 0.04, 0.1, 0.04, MAT.poly, 0, -0.01, -0.62);                       // foregrip
  Cyl(g, 0.022, 0.5, MAT.steel, 0, 0.07, -1.05);                          // heavy barrel
  for (let i = 0; i < 3; i++) Cyl(g, 0.027, 0.02, MAT.dark, 0, 0.07, -0.88 - i * 0.12);   // barrel rings
  Cyl(g, 0.034, 0.1, MAT.dark, 0, 0.07, -1.27);                           // muzzle brake
  for (let i = 0; i < 2; i++) B(g, 0.078, 0.012, 0.014, MAT.steel, 0, 0.07, -1.25 + i * 0.04);   // brake ports
  Cyl(g, 0.024, 0.2, MAT.steel, 0, 0.07, 0.3);                            // buffer tube
  B(g, 0.07, 0.15, 0.26, MAT.poly, 0, 0.0, 0.44);                         // stock
  B(g, 0.076, 0.17, 0.03, MAT.dark, 0, 0.0, 0.58);                        // butt pad
  // prominent holo / red-dot optic
  const op = grp(g, 0, 0.225, -0.14);
  B(op, 0.06, 0.014, 0.16, MAT.dark, 0, -0.045, 0);
  B(op, 0.014, 0.09, 0.14, MAT.dark, -0.032, 0, 0); B(op, 0.014, 0.09, 0.14, MAT.dark, 0.032, 0, 0);
  B(op, 0.07, 0.016, 0.14, MAT.dark, 0, 0.05, 0);                         // hood
  B(op, 0.05, 0.08, 0.005, MAT.glass, 0, 0, -0.06); B(op, 0.008, 0.008, 0.006, MAT.dot, 0, 0.004, -0.063);
  const bolt = grp(g, 0.05, 0.105, -0.03); B(bolt, 0.012, 0.03, 0.07, MAT.brass);   // bolt carrier in port
  const mag = grp(g, 0, -0.16, -0.17);
  B(mag, 0.06, 0.12, 0.1, MAT.dark, 0, 0.03, 0); B(mag, 0.06, 0.1, 0.1, MAT.dark, 0, -0.07, 0.014, -0.1);
  B(mag, 0.062, 0.012, 0.104, trim, 0, -0.01, 0);
  const muzzle = grp(g, 0, 0.07, -1.32), eject = grp(g, 0.05, 0.105, -0.03);
  return { group: g, muzzle, eject, mag, slide: bolt, slideTravel: 0.07, trim: [trim], ejectType: 'rifle', ejectOnFire: true };
}

// Balance pass 2: Flint-Knock Pistol (gimmick). Wood stock + curved grip, brass bands/lock plate, exposed hammer, long barrel with a flared (trumpet) muzzle.
// Single round, no magazine group. Muzzle only 0.62 m ahead of the grip.
function buildFlintlock() {
  const g = new THREE.Group(), trim = std('#ffffff', 0.3, 0.4, { emissive: '#ffffff', emissiveIntensity: 0.55 });
  B(g, 0.05, 0.09, 0.4, MAT.wood, 0, 0.0, -0.12);                         // wooden body / forestock
  B(g, 0.056, 0.17, 0.085, MAT.wood, 0, -0.1, 0.07, 0.35);                // curved pistol grip
  B(g, 0.062, 0.05, 0.05, MAT.wood, 0, -0.19, 0.1, 0.35);                 // grip pommel (cap)
  B(g, 0.064, 0.03, 0.04, MAT.brass, 0, -0.215, 0.105, 0.35);             // brass butt cap
  B(g, 0.012, 0.012, 0.1, MAT.brass, 0, -0.05, -0.04);                    // trigger guard
  B(g, 0.01, 0.03, 0.012, MAT.dark, 0, -0.03, -0.02);                     // trigger
  B(g, 0.056, 0.05, 0.12, MAT.brass, 0, 0.04, -0.02);                     // brass lock plate
  B(g, 0.058, 0.012, 0.1, trim, 0, 0.068, -0.02);                         // rarity trim on the lock
  B(g, 0.036, 0.02, 0.03, MAT.dark, 0, 0.07, -0.1);                       // frizzen / pan
  Cyl(g, 0.026, 0.46, MAT.steel, 0, 0.055, -0.35);                        // barrel
  for (let i = 0; i < 3; i++) Cyl(g, 0.031, 0.025, MAT.brass, 0, 0.055, -0.22 - i * 0.14);   // brass bands
  const flare = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.048, 0.1, 12), MAT.brass);   // flared muzzle (wide end forward)
  flare.rotation.x = Math.PI / 2; flare.position.set(0, 0.055, -0.62); flare.castShadow = true; g.add(flare);
  B(g, 0.01, 0.02, 0.01, MAT.dark, 0, 0.1, -0.5);                         // front sight
  const hammer = grp(g, 0, 0.1, 0.03);                                    // cocked hammer (kicks back = `slide`)
  B(hammer, 0.016, 0.07, 0.018, MAT.dark, 0, 0.0, 0, -0.5); B(hammer, 0.02, 0.02, 0.03, MAT.steel, 0, 0.04, -0.03);
  const muzzle = grp(g, 0, 0.055, -0.68), eject = grp(g, 0.03, 0.05, -0.02);
  return { group: g, muzzle, eject, mag: null, slide: hammer, slideTravel: 0.05, trim: [trim], ejectType: 'small', ejectOnFire: false };
}

// Balance pass 2: Impulse Railgun (gimmick). Dual parallel rails with glowing cyan core strips (static emissive materials, no lights),
// angular shroud, rarity-coloured trim strips on the rails, capacitor cell as the "magazine". Muzzle 1.22 m ahead of the grip.
function buildRailgun() {
  const g = new THREE.Group(), trim = std('#ffffff', 0.3, 0.4, { emissive: '#ffffff', emissiveIntensity: 0.7 });
  const core = std('#38bdf8', 0.3, 0.3, { emissive: '#38bdf8', emissiveIntensity: 1.0 });
  B(g, 0.08, 0.1, 0.4, MAT.gun, 0, 0.0, -0.1);                            // body
  B(g, 0.056, 0.14, 0.07, MAT.poly, 0, -0.1, 0.04, 0.3);                  // grip
  B(g, 0.012, 0.012, 0.1, MAT.poly, 0, -0.055, -0.1);                     // trigger guard
  B(g, 0.01, 0.03, 0.012, MAT.dark, 0, -0.035, -0.075);                   // trigger
  B(g, 0.084, 0.012, 0.3, trim, 0, 0.056, -0.1);                          // rarity trim line
  B(g, 0.07, 0.07, 0.3, MAT.steel, 0, 0.0, -0.45);                        // central spine
  for (const sx of [-1, 1]) {
    B(g, 0.03, 0.045, 0.78, MAT.dark, sx * 0.05, 0.035, -0.8);            // rail
    B(g, 0.012, 0.014, 0.74, core, sx * 0.05, 0.062, -0.8);               // glowing core strip (top)
    B(g, 0.008, 0.012, 0.6, trim, sx * 0.068, 0.035, -0.8);               // rarity strip (outer side)
    B(g, 0.034, 0.05, 0.03, MAT.steel, sx * 0.05, 0.035, -1.2);           // rail tip
  }
  for (let i = 0; i < 4; i++) B(g, 0.14, 0.02, 0.016, MAT.steel, 0, 0.035, -0.5 - i * 0.18);   // rail braces
  B(g, 0.05, 0.03, 0.16, MAT.dark, 0, 0.1, -0.12);                        // top housing
  B(g, 0.03, 0.012, 0.1, core, 0, 0.12, -0.12);                           // status strip
  B(g, 0.056, 0.12, 0.3, MAT.poly, 0, 0.0, 0.3);                          // stock
  B(g, 0.06, 0.13, 0.025, MAT.dark, 0, 0.0, 0.46);                        // butt pad
  B(g, 0.03, 0.03, 0.2, core, 0, 0.0, 0.3);                               // cyan vent strip
  const mag = grp(g, 0, -0.1, -0.2);                                      // capacitor cell
  B(mag, 0.05, 0.1, 0.1, MAT.dark, 0, 0, 0); B(mag, 0.052, 0.04, 0.102, core, 0, -0.03, 0); B(mag, 0.054, 0.012, 0.104, MAT.steel, 0, -0.056, 0);
  const muzzle = grp(g, 0, 0.035, -1.22), eject = grp(g, 0.04, 0.04, -0.05);
  return { group: g, muzzle, eject, mag, trim: [trim], ejectType: 'small', ejectOnFire: false };
}

// ---------------------------------------------------------------- TTK pass 2: eight new archetypes
// All follow the builder contract (origin = right-hand grip, barrel -Z, muzzle < 1.43 m from the grip). Static emissive materials only:
// no PointLights and no additive glow meshes. Materials come from MAT, casings from the shared SHELL_GEO.

// Burst Rifle: slim precision carbine. Rail-mounted holo, slim handguard, flash hider, angled grip, fixed stock. Muzzle 1.02 m.
function buildBurstAR() {
  const g = new THREE.Group(), trim = std('#ffffff', 0.3, 0.4, { emissive: '#ffffff', emissiveIntensity: 0.55 });
  B(g, 0.07, 0.09, 0.42, MAT.gun, 0, 0.0, -0.08);                         // receiver
  B(g, 0.072, 0.012, 0.28, trim, 0, 0.052, -0.08);                        // rarity trim line
  B(g, 0.004, 0.035, 0.08, MAT.dark, 0.036, 0.012, -0.05);                // ejection port
  B(g, 0.058, 0.14, 0.07, MAT.poly, 0, -0.095, 0.035, 0.3);               // pistol grip
  B(g, 0.014, 0.012, 0.1, MAT.poly, 0, -0.05, -0.1);                      // trigger guard
  B(g, 0.01, 0.03, 0.012, MAT.dark, 0, -0.03, -0.075);                    // trigger
  B(g, 0.062, 0.04, 0.08, MAT.dark, 0, -0.06, -0.15);                     // magwell
  B(g, 0.08, 0.075, 0.36, MAT.poly, 0, 0.012, -0.5);                      // slim handguard
  for (let i = 0; i < 3; i++) for (const sx of [-1, 1]) B(g, 0.004, 0.03, 0.04, MAT.dark, sx * 0.041, 0.012, -0.4 - i * 0.09); // vents
  B(g, 0.036, 0.012, 0.62, MAT.steel, 0, 0.056, -0.34);                   // top rail
  Cyl(g, 0.014, 0.26, MAT.steel, 0, 0.012, -0.8);                         // barrel
  Cyl(g, 0.024, 0.09, MAT.dark, 0, 0.012, -0.97);                         // flash hider
  B(g, 0.01, 0.04, 0.012, MAT.dark, 0, 0.082, -0.84);                     // front sight post
  const op = grp(g, 0, 0.1, -0.12);                                       // compact holo
  B(op, 0.044, 0.012, 0.1, MAT.dark, 0, -0.024, 0); B(op, 0.01, 0.05, 0.09, MAT.dark, -0.02, 0, 0); B(op, 0.01, 0.05, 0.09, MAT.dark, 0.02, 0, 0);
  B(op, 0.036, 0.04, 0.004, MAT.glass, 0, 0, -0.035); B(op, 0.005, 0.005, 0.004, MAT.dot, 0, 0, -0.037);
  Cyl(g, 0.02, 0.2, MAT.steel, 0, 0.02, 0.26);                            // buffer tube
  B(g, 0.056, 0.12, 0.2, MAT.poly, 0, -0.005, 0.36);                      // stock
  B(g, 0.06, 0.13, 0.026, MAT.dark, 0, -0.005, 0.47);                     // butt pad
  const bolt = grp(g, 0.034, 0.012, -0.04); B(bolt, 0.012, 0.025, 0.055, MAT.brass);
  const mag = grp(g, 0, -0.13, -0.15);
  B(mag, 0.048, 0.1, 0.075, MAT.dark, 0, 0.0, 0); B(mag, 0.048, 0.08, 0.075, MAT.dark, 0, -0.08, 0.012, -0.1); B(mag, 0.05, 0.012, 0.08, trim, 0, -0.02, 0);
  const muzzle = grp(g, 0, 0.012, -1.02), eject = grp(g, 0.045, 0.012, -0.04);
  return { group: g, muzzle, eject, mag, slide: bolt, slideTravel: 0.06, trim: [trim], ejectType: 'small', ejectOnFire: true };
}

// Tactical Shotgun: full-auto CQC shotgun. Fat vented shroud over a short barrel, top rail + red-dot, vertical foregrip, big box mag,
// collapsible stock. Casings eject on fire (type 'shell'). Muzzle 0.86 m.
function buildAutoShotgun() {
  const g = new THREE.Group(), trim = std('#ffffff', 0.3, 0.4, { emissive: '#ffffff', emissiveIntensity: 0.55 });
  B(g, 0.08, 0.11, 0.4, MAT.gun, 0, 0.01, -0.08);                         // receiver
  B(g, 0.082, 0.012, 0.26, trim, 0, 0.07, -0.08);                         // rarity trim line
  B(g, 0.004, 0.04, 0.09, MAT.dark, 0.041, 0.02, -0.06);                  // ejection port
  B(g, 0.058, 0.14, 0.07, MAT.poly, 0, -0.1, 0.04, 0.3);                  // pistol grip
  B(g, 0.014, 0.012, 0.1, MAT.poly, 0, -0.055, -0.1);                     // trigger guard
  B(g, 0.01, 0.03, 0.012, MAT.dark, 0, -0.035, -0.075);                   // trigger
  B(g, 0.1, 0.1, 0.34, MAT.poly, 0, 0.03, -0.45);                         // heavy shroud
  for (let i = 0; i < 4; i++) for (const sx of [-1, 1]) B(g, 0.004, 0.05, 0.03, MAT.dark, sx * 0.051, 0.03, -0.35 - i * 0.07); // shroud vents
  Cyl(g, 0.034, 0.3, MAT.gun, 0, 0.03, -0.7);                             // fat barrel
  Cyl(g, 0.04, 0.05, MAT.dark, 0, 0.03, -0.84);                           // muzzle collar
  B(g, 0.036, 0.012, 0.5, MAT.steel, 0, 0.081, -0.3);                     // top rail
  const op = grp(g, 0, 0.115, -0.16);                                     // mini red-dot
  B(op, 0.04, 0.01, 0.07, MAT.dark, 0, -0.025, 0); B(op, 0.01, 0.045, 0.06, MAT.dark, -0.02, 0, 0); B(op, 0.01, 0.045, 0.06, MAT.dark, 0.02, 0, 0);
  B(op, 0.034, 0.04, 0.004, MAT.glass, 0, 0.002, -0.03); B(op, 0.005, 0.005, 0.004, MAT.dot, 0, 0.002, -0.032);
  B(g, 0.032, 0.09, 0.034, MAT.poly, 0, -0.04, -0.5);                     // vertical foregrip
  B(g, 0.06, 0.012, 0.22, MAT.steel, 0, -0.02, 0.2);                      // stock hinge arm
  B(g, 0.052, 0.12, 0.22, MAT.poly, 0, -0.01, 0.38);                      // stock
  B(g, 0.058, 0.13, 0.026, MAT.dark, 0, -0.01, 0.5);                      // butt pad
  const bolt = grp(g, 0.04, 0.02, -0.04); B(bolt, 0.012, 0.03, 0.06, MAT.brass);
  const mag = grp(g, 0, -0.14, -0.14);                                    // box magazine
  B(mag, 0.07, 0.12, 0.12, MAT.dark, 0, 0.0, 0); B(mag, 0.074, 0.014, 0.124, MAT.steel, 0, -0.066, 0); B(mag, 0.074, 0.012, 0.124, trim, 0, 0.01, 0);
  const muzzle = grp(g, 0, 0.03, -0.86), eject = grp(g, 0.046, 0.02, -0.06);
  return { group: g, muzzle, eject, mag, slide: bolt, slideTravel: 0.06, trim: [trim], ejectType: 'shell', ejectOnFire: true };
}

// Double-Barrel: break-action coach gun. Two stacked-side-by-side steel barrels with a rib, brass bead, hinge + lever, walnut forend and
// stock. No magazine: the reload reuses the shotgun shell-loading prop. Muzzle 0.90 m.
function buildDoubleBarrel() {
  const g = new THREE.Group(), trim = std('#ffffff', 0.3, 0.4, { emissive: '#ffffff', emissiveIntensity: 0.55 });
  B(g, 0.08, 0.1, 0.22, MAT.gun, 0, 0.02, -0.06);                         // action / breech block
  B(g, 0.082, 0.012, 0.16, trim, 0, 0.076, -0.06);                        // rarity trim
  B(g, 0.09, 0.012, 0.03, MAT.brass, 0, -0.034, -0.17);                   // hinge pin plate
  for (const sx of [-1, 1]) Cyl(g, 0.026, 0.7, MAT.gun, sx * 0.027, 0.045, -0.55);   // twin barrels
  B(g, 0.016, 0.01, 0.68, MAT.steel, 0, 0.083, -0.55);                    // rib between the barrels
  for (const sx of [-1, 1]) Cyl(g, 0.0285, 0.02, MAT.dark, sx * 0.027, 0.045, -0.9 + 0.06);   // muzzle rings
  const bead = new THREE.Mesh(new THREE.SphereGeometry(0.01, 8, 8), MAT.brass); bead.position.set(0, 0.092, -0.88); g.add(bead);
  B(g, 0.09, 0.06, 0.26, MAT.wood, 0, -0.02, -0.4);                       // forend
  B(g, 0.014, 0.012, 0.07, MAT.steel, 0, 0.078, 0.05);                    // top lever
  B(g, 0.016, 0.025, 0.016, MAT.steel, 0.018, 0.092, 0.07);               // hammer spurs (shown as visible tops)
  B(g, 0.014, 0.012, 0.1, MAT.poly, 0, -0.045, -0.02);                    // trigger guard
  B(g, 0.01, 0.03, 0.012, MAT.dark, -0.008, -0.025, -0.02); B(g, 0.01, 0.03, 0.012, MAT.dark, 0.008, -0.025, -0.045);   // two triggers
  B(g, 0.05, 0.1, 0.14, MAT.wood, 0, 0.0, 0.14);                          // wrist
  B(g, 0.056, 0.13, 0.36, MAT.wood, 0, -0.035, 0.38);                     // stock
  B(g, 0.062, 0.15, 0.03, MAT.dark, 0, -0.035, 0.58);                     // butt pad
  const shell = grp(g, 0, -0.09, -0.1); Cyl(shell, 0.014, 0.06, MAT.shell); Cyl(shell, 0.0145, 0.012, MAT.brass, 0, 0, 0.026); shell.visible = false;
  const muzzle = grp(g, 0, 0.045, -0.9), eject = grp(g, 0.04, 0.04, -0.1);
  return { group: g, muzzle, eject, mag: null, shellProp: shell, trim: [trim], ejectType: 'shell', ejectOnFire: false };
}

// Light Machine Gun: heavy receiver, carry handle with rail, fluted barrel in a perforated heat shroud, folded bipod, big belt box on the
// left-hand side of the receiver as the "mag", fixed stock. Muzzle 1.28 m.
function buildLMG() {
  const g = new THREE.Group(), trim = std('#ffffff', 0.3, 0.4, { emissive: '#ffffff', emissiveIntensity: 0.55 });
  B(g, 0.094, 0.12, 0.5, MAT.gun, 0, 0.01, -0.1);                         // heavy receiver
  B(g, 0.096, 0.012, 0.34, trim, 0, 0.076, -0.1);                         // rarity trim line
  B(g, 0.004, 0.045, 0.1, MAT.dark, 0.048, 0.03, -0.05);                  // ejection port
  B(g, 0.062, 0.15, 0.075, MAT.poly, 0, -0.105, 0.045, 0.3);              // pistol grip
  B(g, 0.014, 0.012, 0.11, MAT.poly, 0, -0.06, -0.1);                     // trigger guard
  B(g, 0.01, 0.03, 0.012, MAT.dark, 0, -0.04, -0.075);                    // trigger
  B(g, 0.1, 0.1, 0.44, MAT.poly, 0, 0.03, -0.58);                         // heat shroud
  for (let i = 0; i < 5; i++) for (const sx of [-1, 1]) B(g, 0.004, 0.05, 0.04, MAT.dark, sx * 0.051, 0.03, -0.42 - i * 0.075);   // perforations
  Cyl(g, 0.022, 0.34, MAT.steel, 0, 0.03, -1.02);                         // barrel
  for (let i = 0; i < 3; i++) Cyl(g, 0.028, 0.02, MAT.dark, 0, 0.03, -0.9 - i * 0.1);   // fluting rings
  Cyl(g, 0.034, 0.1, MAT.dark, 0, 0.03, -1.23);                           // muzzle brake
  B(g, 0.07, 0.012, 0.014, MAT.steel, 0, 0.03, -1.2);                     // brake port
  B(g, 0.03, 0.05, 0.36, MAT.steel, 0, 0.098, -0.14);                     // carry handle (top rail)
  B(g, 0.03, 0.07, 0.03, MAT.steel, 0, 0.074, 0.03); B(g, 0.03, 0.07, 0.03, MAT.steel, 0, 0.074, -0.3);   // handle posts
  for (const sx of [-1, 1]) B(g, 0.01, 0.12, 0.014, MAT.steel, sx * 0.03, -0.06, -0.76);   // folded bipod legs
  B(g, 0.06, 0.016, 0.08, MAT.dark, 0, -0.025, -0.76);                    // bipod mount
  Cyl(g, 0.024, 0.2, MAT.steel, 0, 0.02, 0.3);                            // buffer tube
  B(g, 0.07, 0.15, 0.28, MAT.poly, 0, -0.01, 0.46);                       // stock
  B(g, 0.076, 0.17, 0.03, MAT.dark, 0, -0.01, 0.62);                      // butt pad
  const bolt = grp(g, 0.05, 0.03, -0.03); B(bolt, 0.012, 0.03, 0.07, MAT.brass);
  const mag = grp(g, 0, -0.17, -0.15);                                    // belt box
  B(mag, 0.1, 0.16, 0.16, MAT.dark, 0, 0.0, 0); B(mag, 0.104, 0.014, 0.164, MAT.steel, 0, -0.088, 0); B(mag, 0.104, 0.012, 0.164, trim, 0, 0.02, 0);
  const muzzle = grp(g, 0, 0.03, -1.28), eject = grp(g, 0.052, 0.03, -0.03);
  return { group: g, muzzle, eject, mag, slide: bolt, slideTravel: 0.06, trim: [trim], ejectType: 'rifle', ejectOnFire: true };
}

// Hand Cannon: chunky revolver. Solid frame, fluted cylinder (the `mag`: it swings away on reload), full under-lug barrel with a rib,
// walnut grip, exposed hammer that kicks back (`slide`). Casings stay in the cylinder. Muzzle 0.66 m.
function buildRevolver() {
  const g = new THREE.Group(), trim = std('#ffffff', 0.3, 0.4, { emissive: '#ffffff', emissiveIntensity: 0.55 });
  B(g, 0.05, 0.09, 0.22, MAT.gun, 0, 0.02, -0.06);                        // frame
  B(g, 0.052, 0.012, 0.16, trim, 0, 0.068, -0.06);                        // rarity trim line
  B(g, 0.056, 0.17, 0.085, MAT.wood, 0, -0.1, 0.07, 0.3);                 // grip
  B(g, 0.058, 0.03, 0.05, MAT.dark, 0, -0.19, 0.1, 0.3);                  // grip cap
  B(g, 0.012, 0.012, 0.1, MAT.poly, 0, -0.04, -0.06);                     // trigger guard (bottom)
  B(g, 0.012, 0.04, 0.012, MAT.poly, 0, -0.02, -0.11);                    // trigger guard (front)
  B(g, 0.01, 0.03, 0.012, MAT.dark, 0, -0.01, -0.03);                     // trigger
  Cyl(g, 0.024, 0.34, MAT.steel, 0, 0.055, -0.4);                         // barrel
  B(g, 0.02, 0.012, 0.34, MAT.dark, 0, 0.085, -0.4);                      // top rib
  B(g, 0.04, 0.04, 0.3, MAT.steel, 0, 0.02, -0.38);                       // under-lug
  Cyl(g, 0.03, 0.03, MAT.dark, 0, 0.055, -0.58);                          // muzzle crown
  B(g, 0.01, 0.025, 0.012, MAT.dark, 0, 0.1, -0.58);                      // front sight
  B(g, 0.02, 0.016, 0.03, MAT.dark, 0, 0.094, 0.03);                      // rear sight
  const hammer = grp(g, 0, 0.09, 0.07); B(hammer, 0.014, 0.05, 0.018, MAT.dark, 0, 0.0, 0, -0.5); B(hammer, 0.018, 0.016, 0.03, MAT.steel, 0, 0.03, 0.01);
  const mag = grp(g, 0, 0.055, -0.14);                                    // cylinder (swings away on reload)
  Cyl(mag, 0.046, 0.09, MAT.steel);
  for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; B(mag, 0.012, 0.012, 0.092, MAT.dark, Math.cos(a) * 0.034, Math.sin(a) * 0.034, 0); }   // chamber flutes
  Cyl(mag, 0.047, 0.012, trim, 0, 0, 0.044);                              // rarity band at the rear
  const muzzle = grp(g, 0, 0.055, -0.66), eject = grp(g, 0.03, 0.05, -0.1);
  return { group: g, muzzle, eject, mag, slide: hammer, slideTravel: 0.045, trim: [trim], ejectType: 'small', ejectOnFire: false };
}

// Drum Gun: hybrid SMG / AR. Short vented shroud, top rail + red-dot, vertical grip, wire stock and a big round 45-round drum (the `mag`).
// The drum is one cylinder with its axis along X. Muzzle 0.94 m.
function buildDrumGun() {
  const g = new THREE.Group(), trim = std('#ffffff', 0.3, 0.4, { emissive: '#ffffff', emissiveIntensity: 0.55 });
  B(g, 0.072, 0.1, 0.4, MAT.gun, 0, 0.015, -0.1);                         // receiver
  B(g, 0.074, 0.012, 0.26, trim, 0, 0.071, -0.1);                         // rarity trim line
  B(g, 0.004, 0.036, 0.08, MAT.dark, 0.037, 0.03, -0.08);                 // ejection port
  B(g, 0.058, 0.14, 0.07, MAT.poly, 0, -0.095, 0.04, 0.3);                // pistol grip
  B(g, 0.014, 0.012, 0.1, MAT.poly, 0, -0.05, -0.1);                      // trigger guard
  B(g, 0.01, 0.03, 0.012, MAT.dark, 0, -0.03, -0.075);                    // trigger
  B(g, 0.09, 0.09, 0.3, MAT.poly, 0, 0.025, -0.5);                        // handguard
  for (let i = 0; i < 3; i++) for (const sx of [-1, 1]) B(g, 0.004, 0.04, 0.035, MAT.dark, sx * 0.046, 0.025, -0.4 - i * 0.075);
  B(g, 0.03, 0.085, 0.034, MAT.poly, 0, -0.04, -0.52);                    // vertical foregrip
  Cyl(g, 0.016, 0.22, MAT.steel, 0, 0.025, -0.78);                        // barrel
  Cyl(g, 0.026, 0.1, MAT.dark, 0, 0.025, -0.89);                          // muzzle device
  B(g, 0.036, 0.012, 0.44, MAT.steel, 0, 0.083, -0.2);                    // top rail
  const op = grp(g, 0, 0.125, -0.12);                                     // mini red-dot
  B(op, 0.04, 0.01, 0.07, MAT.dark, 0, -0.03, 0); B(op, 0.01, 0.045, 0.06, MAT.dark, -0.02, -0.008, 0); B(op, 0.01, 0.045, 0.06, MAT.dark, 0.02, -0.008, 0);
  B(op, 0.034, 0.04, 0.004, MAT.glass, 0, -0.005, -0.03); B(op, 0.005, 0.005, 0.004, MAT.dot, 0, -0.005, -0.032);
  B(g, 0.02, 0.014, 0.014, MAT.steel, 0, 0.0, 0.17);                      // stock hinge
  for (const sx of [-1, 1]) B(g, 0.008, 0.008, 0.22, MAT.steel, sx * 0.02, -0.01, 0.28);   // wire stock rails
  B(g, 0.05, 0.1, 0.02, MAT.dark, 0, -0.01, 0.395);                       // stock butt
  const bolt = grp(g, 0.036, 0.03, -0.06); B(bolt, 0.012, 0.025, 0.05, MAT.brass);
  const mag = grp(g, 0, -0.16, -0.12);                                    // drum
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.07, 18), MAT.dark); drum.rotation.z = Math.PI / 2; drum.castShadow = true; mag.add(drum);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.103, 0.103, 0.014, 18), trim); rim.rotation.z = Math.PI / 2; mag.add(rim);   // rarity band around the drum
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.076, 10), MAT.steel); hub.rotation.z = Math.PI / 2; mag.add(hub);
  B(mag, 0.05, 0.07, 0.06, MAT.dark, 0, 0.1, 0);                          // feed neck
  const muzzle = grp(g, 0, 0.025, -0.94), eject = grp(g, 0.042, 0.03, -0.06);
  return { group: g, muzzle, eject, mag, slide: bolt, slideTravel: 0.055, trim: [trim], ejectType: 'small', ejectOnFire: true };
}

// Scout DMR: slim semi-auto marksman rifle. Skeletal stock with cheek riser, long free-floated barrel + brake, low-profile 4x optic
// (no scope overlay: the glass is a plain lens), side charging handle that cycles (`slide`), 10-round box mag. Muzzle 1.32 m.
function buildDMR() {
  const g = new THREE.Group(), trim = std('#ffffff', 0.3, 0.4, { emissive: '#ffffff', emissiveIntensity: 0.55 });
  B(g, 0.066, 0.09, 0.46, MAT.gun, 0, 0.01, -0.1);                        // receiver
  B(g, 0.068, 0.012, 0.3, trim, 0, 0.061, -0.1);                          // rarity trim line
  B(g, 0.004, 0.035, 0.09, MAT.dark, 0.034, 0.015, -0.06);                // ejection port
  B(g, 0.056, 0.14, 0.07, MAT.poly, 0, -0.095, 0.04, 0.3);                // pistol grip
  B(g, 0.012, 0.012, 0.1, MAT.poly, 0, -0.05, -0.1);                      // trigger guard
  B(g, 0.01, 0.03, 0.012, MAT.dark, 0, -0.03, -0.075);                    // trigger
  B(g, 0.07, 0.07, 0.4, MAT.poly, 0, 0.012, -0.58);                       // slim forend
  for (let i = 0; i < 3; i++) for (const sx of [-1, 1]) B(g, 0.004, 0.028, 0.04, MAT.dark, sx * 0.036, 0.012, -0.46 - i * 0.1);
  B(g, 0.036, 0.012, 0.8, MAT.steel, 0, 0.066, -0.4);                     // top rail
  Cyl(g, 0.016, 0.3, MAT.steel, 0, 0.012, -1.0);                          // free-floated barrel
  Cyl(g, 0.026, 0.1, MAT.dark, 0, 0.012, -1.26);                          // muzzle brake
  for (let i = 0; i < 2; i++) B(g, 0.056, 0.01, 0.014, MAT.steel, 0, 0.012, -1.24 - i * 0.03);
  const sc = grp(g, 0, 0.115, -0.1);                                      // low optic
  Cyl(sc, 0.026, 0.3, MAT.dark); Cyl(sc, 0.036, 0.07, MAT.dark, 0, 0, -0.17); Cyl(sc, 0.03, 0.05, MAT.dark, 0, 0, 0.16);
  Cyl(sc, 0.034, 0.004, MAT.glass, 0, 0, -0.208);
  B(sc, 0.022, 0.024, 0.03, MAT.steel, 0, 0.034, -0.02);                  // elevation turret
  B(g, 0.03, 0.04, 0.04, MAT.steel, 0, 0.08, -0.2); B(g, 0.03, 0.04, 0.04, MAT.steel, 0, 0.08, 0.0);   // rings
  B(g, 0.05, 0.13, 0.26, MAT.poly, 0, -0.01, 0.34);                       // stock body
  B(g, 0.046, 0.05, 0.2, MAT.poly, 0, 0.06, 0.38);                        // cheek riser
  B(g, 0.058, 0.14, 0.03, MAT.dark, 0, -0.01, 0.48);                      // recoil pad
  B(g, 0.02, 0.08, 0.02, MAT.poly, 0, -0.09, 0.28);                       // strut
  const bolt = grp(g, 0.04, 0.03, -0.0); B(bolt, 0.03, 0.012, 0.014, MAT.steel, 0.012, 0, 0); B(bolt, 0.016, 0.016, 0.016, MAT.dark, 0.034, 0, 0);   // charging handle
  const mag = grp(g, 0, -0.13, -0.12);
  B(mag, 0.046, 0.1, 0.075, MAT.dark, 0, 0.0, 0); B(mag, 0.05, 0.012, 0.08, MAT.steel, 0, -0.056, 0); B(mag, 0.05, 0.012, 0.08, trim, 0, -0.01, 0);
  const muzzle = grp(g, 0, 0.012, -1.32), eject = grp(g, 0.042, 0.02, -0.06);
  return { group: g, muzzle, eject, mag, slide: bolt, slideTravel: 0.07, trim: [trim], ejectType: 'rifle', ejectOnFire: true };
}

// Shockwave Launcher: bulky energy launcher. Wide flared emitter bell, three coil rings with static emissive cores (no lights, no additive),
// twin capacitor cells (the `mag`), top status strip, fixed stock. Muzzle 1.08 m.
function buildShockCannon() {
  const g = new THREE.Group(), trim = std('#ffffff', 0.3, 0.4, { emissive: '#ffffff', emissiveIntensity: 0.55 });
  const core = std('#7dd3fc', 0.3, 0.3, { emissive: '#7dd3fc', emissiveIntensity: 1.0 });
  B(g, 0.1, 0.13, 0.44, MAT.gun, 0, 0.02, -0.08);                         // body
  B(g, 0.102, 0.012, 0.3, trim, 0, 0.086, -0.08);                         // rarity trim line
  B(g, 0.058, 0.14, 0.07, MAT.poly, 0, -0.1, 0.04, 0.3);                  // grip
  B(g, 0.014, 0.012, 0.1, MAT.poly, 0, -0.058, -0.1);                     // trigger guard
  B(g, 0.01, 0.03, 0.012, MAT.dark, 0, -0.038, -0.075);                   // trigger
  Cyl(g, 0.05, 0.4, MAT.steel, 0, 0.03, -0.5);                            // barrel housing
  for (let i = 0; i < 3; i++) {
    Cyl(g, 0.064, 0.04, MAT.dark, 0, 0.03, -0.4 - i * 0.14);              // coil ring
    Cyl(g, 0.066, 0.012, core, 0, 0.03, -0.4 - i * 0.14);                 // glowing coil core
  }
  const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.098, 0.2, 14), MAT.dark);   // flared emitter (wide end forward)
  bell.rotation.x = Math.PI / 2; bell.position.set(0, 0.03, -0.96); bell.castShadow = true; g.add(bell);
  Cyl(g, 0.07, 0.012, core, 0, 0.03, -1.07);                              // emitter lip
  B(g, 0.04, 0.012, 0.12, core, 0, 0.1, -0.12);                           // status strip
  B(g, 0.05, 0.03, 0.2, MAT.dark, 0, 0.115, -0.3);                        // top housing
  B(g, 0.06, 0.14, 0.26, MAT.poly, 0, 0.01, 0.34);                        // stock
  B(g, 0.066, 0.15, 0.03, MAT.dark, 0, 0.01, 0.48);                       // butt pad
  B(g, 0.03, 0.03, 0.18, core, 0, 0.01, 0.34);                            // vent strip
  const mag = grp(g, 0, -0.14, -0.2);                                     // twin capacitor cells
  for (const sx of [-1, 1]) { B(mag, 0.04, 0.1, 0.1, MAT.dark, sx * 0.03, 0, 0); B(mag, 0.042, 0.03, 0.102, core, sx * 0.03, -0.03, 0); }
  B(mag, 0.1, 0.012, 0.104, MAT.steel, 0, -0.056, 0);
  const muzzle = grp(g, 0, 0.03, -1.08), eject = grp(g, 0.05, 0.04, -0.05);
  return { group: g, muzzle, eject, mag, trim: [trim], ejectType: 'small', ejectOnFire: false };
}

// Minigun: six-barrel rotary cluster (the `spinner` group, spun by WeaponRig on every shot and spooling down after), fixed outer shroud ring,
// boxy gearbox + rear motor housing, top carry handle, pistol grip with guard, big underslung ammo drum (the `mag`) with a feed chute. Muzzle 1.25 m.
function buildMinigun() {
  const g = new THREE.Group(), trim = std('#ffffff', 0.3, 0.4, { emissive: '#ffffff', emissiveIntensity: 0.55 });
  B(g, 0.13, 0.15, 0.36, MAT.gun, 0, 0.02, -0.12);                         // gearbox
  B(g, 0.132, 0.012, 0.26, trim, 0, 0.098, -0.12);                         // rarity trim line
  Cyl(g, 0.065, 0.24, MAT.dark, 0, 0.03, 0.2);                             // rear motor housing
  Cyl(g, 0.072, 0.03, MAT.steel, 0, 0.03, 0.33);                           // motor cap
  const spin = grp(g, 0, 0.03, 0);                                         // rotating barrel cluster (axis = Z)
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; Cyl(spin, 0.015, 0.8, MAT.steel, Math.cos(a) * 0.036, Math.sin(a) * 0.036, -0.75); }
  Cyl(spin, 0.012, 0.8, MAT.dark, 0, 0, -0.75);                            // centre spindle
  for (const z of [-0.45, -0.85, -1.14]) Cyl(spin, 0.056, 0.024, MAT.dark, 0, 0, z);   // clamp rings (they spin with the cluster)
  Cyl(g, 0.066, 0.06, MAT.steel, 0, 0.03, -0.38);                          // fixed front bearing ring
  Cyl(g, 0.062, 0.05, MAT.gun, 0, 0.03, -1.2);                             // fixed outer muzzle shroud
  B(g, 0.034, 0.04, 0.34, MAT.steel, 0, 0.145, -0.12);                     // carry handle (top rail)
  B(g, 0.03, 0.06, 0.03, MAT.steel, 0, 0.115, 0.03); B(g, 0.03, 0.06, 0.03, MAT.steel, 0, 0.115, -0.26);   // handle posts
  B(g, 0.06, 0.15, 0.075, MAT.poly, 0, -0.11, 0.03, 0.3);                  // pistol grip
  B(g, 0.014, 0.012, 0.11, MAT.poly, 0, -0.07, -0.1);                      // trigger guard
  B(g, 0.01, 0.03, 0.012, MAT.dark, 0, -0.05, -0.075);                     // trigger
  const mag = grp(g, 0, -0.17, -0.14);                                     // underslung ammo drum
  Cyl(mag, 0.105, 0.15, MAT.dark, 0, 0, 0); Cyl(mag, 0.108, 0.016, MAT.steel, 0, 0, 0.082); Cyl(mag, 0.108, 0.016, MAT.steel, 0, 0, -0.082);
  Cyl(mag, 0.11, 0.012, trim, 0, 0, 0.0);                                  // rarity band round the drum
  B(g, 0.05, 0.07, 0.08, MAT.steel, 0, -0.08, -0.14);                      // feed chute
  const muzzle = grp(g, 0, 0.03, -1.25), eject = grp(g, 0.07, 0.03, -0.1);
  return { group: g, muzzle, eject, mag, spinner: spin, trim: [trim], ejectType: 'rifle', ejectOnFire: false };   // belt-fed: links are not ejected (also keeps the debris pool calm at 22 rounds/s)
}

// RPG-7: olive launch tube with steel bands, rocket warhead (the `mag`: a cone + bulb, drops and re-seats on reload) poking out of the muzzle,
// flared rear venturi, pistol grip + side grip, offset side optic. Muzzle 1.30 m (the warhead tip).
function buildRPG() {
  const g = new THREE.Group(), trim = std('#ffffff', 0.3, 0.4, { emissive: '#ffffff', emissiveIntensity: 0.55 });
  const olive = std('#4f5a2e', 0.25, 0.65);
  Cyl(g, 0.055, 1.0, olive, 0, 0.03, -0.5);                                // launch tube
  for (const z of [-0.15, -0.55, -0.9]) Cyl(g, 0.06, 0.03, MAT.steel, 0, 0.03, z);   // steel bands
  Cyl(g, 0.062, 0.05, trim, 0, 0.03, -0.35);                               // rarity band
  const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.055, 0.2, 14), MAT.steel);   // rear venturi: wide end at the back (+Z)
  vent.rotation.x = Math.PI / 2; vent.position.set(0, 0.03, 0.1); vent.castShadow = true; g.add(vent);
  Cyl(g, 0.06, 0.04, MAT.dark, 0, 0.03, 0.2);                              // venturi lip
  B(g, 0.06, 0.15, 0.075, MAT.poly, 0, -0.1, -0.1, 0.25);                  // pistol grip
  B(g, 0.014, 0.012, 0.1, MAT.poly, 0, -0.065, -0.2);                      // trigger guard
  B(g, 0.01, 0.03, 0.012, MAT.dark, 0, -0.045, -0.17);                     // trigger
  B(g, 0.045, 0.12, 0.045, MAT.poly, -0.07, -0.04, -0.55, 0.1);            // side grip
  B(g, 0.03, 0.03, 0.04, MAT.steel, 0.06, 0.07, -0.3);                     // optic bracket
  B(g, 0.045, 0.055, 0.16, MAT.dark, 0.075, 0.1, -0.3);                    // side optic body
  B(g, 0.036, 0.04, 0.004, MAT.glass, 0.075, 0.1, -0.385);                 // optic lens
  const mag = grp(g, 0, 0.03, -1.03);                                      // warhead
  Cyl(mag, 0.075, 0.08, olive, 0, 0, 0.01);                                // warhead body (wider than the tube)
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(0, 0.075, 0.24, 14), MAT.shell);
  cone.rotation.x = -Math.PI / 2; cone.position.set(0, 0, -0.15); cone.castShadow = true; mag.add(cone);   // nose cone, tip at z = -1.30
  Cyl(mag, 0.077, 0.014, MAT.brass, 0, 0, -0.03);                          // brass driving band
  const muzzle = grp(g, 0, 0.03, -1.3), eject = grp(g, 0, 0.03, 0.1);
  return { group: g, muzzle, eject, mag, trim: [trim], ejectType: 'small', ejectOnFire: false };
}

// ---------------------------------------------------------------- Phase 9D: Zombies arsenal
// All six follow the contract above (origin = right-hand grip, barrel -Z). Muzzle distances from the grip (limit 1.43): raygun 0.72, wunderwaffe 1.18,
// thompson 0.9, galil 1.14, ppsh 0.9, hk21 1.3. Zero lights / additive meshes: glow = static emissive materials created once per model.
const CylY = (parent, r, h, mat, x = 0, y = 0, z = 0, seg = 10) => {            // cylinder along Y (vacuum tubes, drum hubs)
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), mat);
  m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
};
const CylX = (parent, r, w, mat, x = 0, y = 0, z = 0, seg = 18) => {            // cylinder along X (round drums)
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, seg), mat);
  m.rotation.z = Math.PI / 2; m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
};

// Ray Gun: retro atomic-age raygun. Chrome streamlined body, swept rust-orange fins, glowing green coil rings + emitter, power cell under the barrel.
function buildRaygun() {
  const g = new THREE.Group(), trim = std('#ffffff', 0.3, 0.4, { emissive: '#ffffff', emissiveIntensity: 0.55 });
  const chrome = std('#c9d1d9', 0.95, 0.2), fin = std('#b4492a', 0.5, 0.45), glow = std('#39ff14', 0.2, 0.4, { emissive: '#39ff14', emissiveIntensity: 1.1 });
  B(g, 0.075, 0.1, 0.34, chrome, 0, 0.03, -0.1);                          // streamlined body
  B(g, 0.077, 0.012, 0.22, trim, 0, 0.086, -0.1);                         // rarity trim line
  B(g, 0.06, 0.14, 0.075, MAT.poly, 0, -0.085, 0.06, 0.28);               // grip
  B(g, 0.012, 0.012, 0.1, MAT.poly, 0, -0.04, -0.1);                      // trigger guard
  B(g, 0.01, 0.03, 0.012, MAT.dark, 0, -0.022, -0.075);                   // trigger
  Cyl(g, 0.032, 0.3, chrome, 0, 0.035, -0.42);                            // barrel
  for (let i = 0; i < 4; i++) Cyl(g, 0.045, 0.02, glow, 0, 0.035, -0.3 - i * 0.075);   // glowing coil rings
  Cyl(g, 0.022, 0.1, glow, 0, 0.035, -0.66);                              // emitter
  for (let i = 0; i < 3; i++) {                                           // swept atomic fins (top + both sides)
    B(g, 0.012, 0.09 - i * 0.015, 0.1, fin, 0, 0.12 - i * 0.008, -0.12 - i * 0.12, -0.25);
    for (const sx of [-1, 1]) B(g, 0.07 - i * 0.012, 0.012, 0.09, fin, sx * 0.07, 0.035, -0.2 - i * 0.12);
  }
  B(g, 0.014, 0.1, 0.14, fin, 0, 0.1, 0.12, 0.35);                        // rear tail fin
  const mag = grp(g, 0, -0.1, -0.2);                                      // power cell
  B(mag, 0.05, 0.09, 0.08, MAT.dark, 0, 0, 0); B(mag, 0.054, 0.02, 0.084, glow, 0, 0.0, 0); B(mag, 0.054, 0.012, 0.084, trim, 0, 0.05, 0);
  const muzzle = grp(g, 0, 0.035, -0.72), eject = grp(g, 0.04, 0.05, -0.02);
  return { group: g, muzzle, eject, mag, trim: [trim], metals: [chrome], ejectType: 'small', ejectOnFire: false };
}

// Wunderwaffe DG-2: walnut stock, bakelite receiver with a rack of glowing vacuum tubes on top, copper coil sleeve, and three tesla prongs at the muzzle.
function buildWunderwaffe() {
  const g = new THREE.Group(), trim = std('#ffffff', 0.3, 0.4, { emissive: '#ffffff', emissiveIntensity: 0.55 });
  const bake = std('#1b1d22', 0.3, 0.5), copper = std('#b87333', 0.9, 0.3), tube = std('#00f5ff', 0.2, 0.3, { emissive: '#00f5ff', emissiveIntensity: 1.0 });
  B(g, 0.09, 0.12, 0.5, bake, 0, 0.02, -0.12);                            // receiver
  B(g, 0.092, 0.012, 0.3, trim, 0, 0.086, -0.12);                         // rarity trim line
  B(g, 0.06, 0.14, 0.075, MAT.wood, 0, -0.1, 0.06, 0.28);                 // grip
  B(g, 0.014, 0.012, 0.1, MAT.poly, 0, -0.058, -0.1);                     // trigger guard
  B(g, 0.01, 0.03, 0.012, MAT.dark, 0, -0.038, -0.075);                   // trigger
  B(g, 0.07, 0.13, 0.3, MAT.wood, 0, -0.02, 0.42, 0.06);                  // stock
  B(g, 0.074, 0.15, 0.025, MAT.dark, 0, -0.02, 0.58);                     // butt plate
  for (let i = 0; i < 4; i++) {                                           // vacuum tube rack
    CylY(g, 0.016, 0.1, tube, -0.027 + (i % 2) * 0.054, 0.15, -0.02 - Math.floor(i / 2) * 0.16);
    CylY(g, 0.02, 0.012, MAT.steel, -0.027 + (i % 2) * 0.054, 0.098, -0.02 - Math.floor(i / 2) * 0.16);
  }
  Cyl(g, 0.045, 0.4, copper, 0, 0.025, -0.58);                            // copper coil sleeve
  for (let i = 0; i < 6; i++) Cyl(g, 0.052, 0.014, MAT.steel, 0, 0.025, -0.42 - i * 0.07);   // coil rings
  Cyl(g, 0.026, 0.2, MAT.steel, 0, 0.025, -0.98);                         // barrel
  for (const [px, py, rz] of [[0, 0.06, 0], [-0.05, -0.02, 0.5], [0.05, -0.02, -0.5]]) {   // tesla prongs
    const pr = B(g, 0.012, 0.012, 0.16, MAT.steel, px, py, -1.1); pr.rotation.z = rz;
    B(g, 0.02, 0.02, 0.02, tube, px * 1.2, py * 1.2, -1.19);              // prong tip
  }
  const mag = grp(g, 0, -0.1, -0.22);                                     // capacitor can
  B(mag, 0.07, 0.09, 0.1, MAT.dark, 0, 0, 0); B(mag, 0.074, 0.012, 0.104, tube, 0, 0.0, 0); B(mag, 0.074, 0.012, 0.104, trim, 0, 0.03, 0);
  const muzzle = grp(g, 0, 0.025, -1.18), eject = grp(g, 0.046, 0.03, -0.05);
  return { group: g, muzzle, eject, mag, trim: [trim], ejectType: 'small', ejectOnFire: false };
}

// M1A1 Thompson: walnut stock + foregrip, finned barrel with Cutts compensator, vertical foregrip, 50-round drum. Muzzle 0.9 m.
function buildThompson() {
  const g = new THREE.Group(), trim = std('#ffffff', 0.3, 0.4, { emissive: '#ffffff', emissiveIntensity: 0.55 });
  B(g, 0.075, 0.1, 0.42, MAT.gun, 0, 0.02, -0.12);                        // receiver
  B(g, 0.077, 0.012, 0.28, trim, 0, 0.076, -0.12);                        // rarity trim line
  B(g, 0.004, 0.035, 0.08, MAT.dark, 0.038, 0.03, -0.1);                  // ejection port
  B(g, 0.056, 0.13, 0.065, MAT.wood, 0, -0.095, 0.04, 0.26);              // pistol grip
  B(g, 0.012, 0.012, 0.09, MAT.poly, 0, -0.048, -0.1);                    // trigger guard
  B(g, 0.01, 0.03, 0.012, MAT.dark, 0, -0.03, -0.075);                    // trigger
  B(g, 0.08, 0.075, 0.22, MAT.wood, 0, 0.0, -0.44);                       // wooden fore-end
  B(g, 0.03, 0.09, 0.04, MAT.wood, 0, -0.07, -0.42);                      // vertical foregrip
  Cyl(g, 0.02, 0.25, MAT.steel, 0, 0.025, -0.7);                          // barrel
  for (let i = 0; i < 6; i++) Cyl(g, 0.03, 0.012, MAT.steel, 0, 0.025, -0.6 - i * 0.03);   // cooling fins
  B(g, 0.036, 0.036, 0.07, MAT.dark, 0, 0.025, -0.86);                    // Cutts compensator
  B(g, 0.03, 0.02, 0.014, MAT.dark, 0, 0.07, 0.1);                        // rear sight
  B(g, 0.014, 0.02, 0.014, MAT.dark, 0, 0.07, -0.78);                     // front sight
  B(g, 0.07, 0.11, 0.3, MAT.wood, 0, -0.03, 0.3, 0.08);                   // stock
  B(g, 0.076, 0.13, 0.02, MAT.dark, 0, -0.035, 0.46);                     // butt plate
  const bolt = grp(g, 0.04, 0.035, -0.06); B(bolt, 0.012, 0.025, 0.05, MAT.brass);   // charging handle
  const mag = grp(g, 0, -0.15, -0.14);                                    // 50-round drum
  CylX(mag, 0.095, 0.07, MAT.dark); CylX(mag, 0.098, 0.014, trim); CylX(mag, 0.04, 0.076, MAT.steel); B(mag, 0.05, 0.07, 0.06, MAT.dark, 0, 0.1, 0);
  const muzzle = grp(g, 0, 0.025, -0.9), eject = grp(g, 0.042, 0.035, -0.08);
  return { group: g, muzzle, eject, mag, slide: bolt, slideTravel: 0.05, trim: [trim], ejectType: 'small', ejectOnFire: true };
}

// Galil: stamped receiver with carry handle, short polymer handguard, birdcage flash hider, side-folding tubular stock (folded flat along the right side). Muzzle 1.14 m.
function buildGalil() {
  const g = new THREE.Group(), trim = std('#ffffff', 0.3, 0.4, { emissive: '#ffffff', emissiveIntensity: 0.55 });
  B(g, 0.07, 0.1, 0.5, MAT.gun, 0, 0.02, -0.1);                           // receiver
  B(g, 0.072, 0.012, 0.3, trim, 0, 0.076, -0.1);                          // rarity trim line
  B(g, 0.004, 0.04, 0.1, MAT.dark, 0.036, 0.03, -0.05);                   // ejection port
  B(g, 0.056, 0.14, 0.07, MAT.poly, 0, -0.095, 0.05, 0.3);                // pistol grip
  B(g, 0.012, 0.012, 0.1, MAT.poly, 0, -0.05, -0.1);                      // trigger guard
  B(g, 0.01, 0.03, 0.012, MAT.dark, 0, -0.03, -0.075);                    // trigger
  B(g, 0.08, 0.085, 0.26, MAT.poly, 0, 0.02, -0.48);                      // polymer handguard
  for (let i = 0; i < 3; i++) for (const sx of [-1, 1]) B(g, 0.004, 0.035, 0.03, MAT.dark, sx * 0.041, 0.02, -0.4 - i * 0.07);   // vents
  Cyl(g, 0.017, 0.3, MAT.steel, 0, 0.03, -0.85);                          // barrel
  Cyl(g, 0.026, 0.1, MAT.dark, 0, 0.03, -1.05);                           // birdcage flash hider
  B(g, 0.02, 0.04, 0.02, MAT.dark, 0, 0.06, -0.97);                       // front sight post
  B(g, 0.03, 0.05, 0.3, MAT.steel, 0, 0.098, -0.1);                       // carry handle
  B(g, 0.03, 0.06, 0.03, MAT.steel, 0, 0.074, 0.04); B(g, 0.03, 0.06, 0.03, MAT.steel, 0, 0.074, -0.24);   // handle posts
  B(g, 0.03, 0.03, 0.03, MAT.steel, 0.045, 0.02, 0.18);                   // stock hinge
  Cyl(g, 0.009, 0.3, MAT.steel, 0.055, 0.04, 0.33);                       // folded stock tube (right side)
  Cyl(g, 0.009, 0.3, MAT.steel, 0.055, -0.03, 0.33);
  B(g, 0.016, 0.1, 0.03, MAT.dark, 0.055, 0.005, 0.49);                   // butt plate
  const bolt = grp(g, 0.04, 0.035, -0.02); B(bolt, 0.012, 0.03, 0.06, MAT.brass);   // charging handle
  const mag = grp(g, 0, -0.14, -0.14);                                    // curved box mag
  B(mag, 0.046, 0.2, 0.07, MAT.dark, 0, 0, 0, 0.1); B(mag, 0.05, 0.012, 0.075, MAT.steel, 0, -0.105, 0.01); B(mag, 0.05, 0.012, 0.072, trim, 0, 0.0, 0);
  const muzzle = grp(g, 0, 0.03, -1.14), eject = grp(g, 0.04, 0.035, -0.05);
  return { group: g, muzzle, eject, mag, slide: bolt, slideTravel: 0.055, trim: [trim], ejectType: 'rifle', ejectOnFire: true };
}

// PPSh-41: perforated barrel jacket (a row of dark slots), stamped receiver, wooden stock, big 71-round drum. Muzzle 0.9 m.
function buildPPSh() {
  const g = new THREE.Group(), trim = std('#ffffff', 0.3, 0.4, { emissive: '#ffffff', emissiveIntensity: 0.55 });
  B(g, 0.07, 0.095, 0.36, MAT.gun, 0, 0.02, -0.1);                        // receiver
  B(g, 0.072, 0.012, 0.24, trim, 0, 0.072, -0.1);                         // rarity trim line
  B(g, 0.004, 0.035, 0.07, MAT.dark, 0.036, 0.03, -0.08);                 // ejection port
  B(g, 0.055, 0.13, 0.065, MAT.wood, 0, -0.09, 0.04, 0.25);               // pistol grip
  B(g, 0.012, 0.012, 0.09, MAT.poly, 0, -0.045, -0.08);                   // trigger guard
  B(g, 0.01, 0.03, 0.012, MAT.dark, 0, -0.028, -0.055);                   // trigger
  Cyl(g, 0.05, 0.36, MAT.steel, 0, 0.03, -0.46);                          // barrel jacket
  for (let i = 0; i < 6; i++) for (const sx of [-1, 1]) B(g, 0.006, 0.05, 0.025, MAT.dark, sx * 0.049, 0.03, -0.34 - i * 0.055);   // perforations
  for (let i = 0; i < 5; i++) B(g, 0.03, 0.006, 0.025, MAT.dark, 0, 0.081, -0.36 - i * 0.055);   // top perforations
  B(g, 0.06, 0.07, 0.08, MAT.dark, 0, 0.03, -0.68);                       // slanted muzzle compensator
  B(g, 0.02, 0.02, 0.02, MAT.dark, 0, 0.085, -0.7);                       // front sight
  B(g, 0.036, 0.02, 0.016, MAT.dark, 0, 0.078, 0.02);                     // flip sight
  B(g, 0.06, 0.12, 0.34, MAT.wood, 0, -0.03, 0.3, 0.05);                  // full-length wooden stock
  B(g, 0.066, 0.13, 0.02, MAT.dark, 0, -0.03, 0.48);                      // butt plate
  const bolt = grp(g, 0.036, 0.035, -0.05); B(bolt, 0.012, 0.025, 0.05, MAT.brass);   // cocking handle
  const mag = grp(g, 0, -0.14, -0.12);                                    // 71-round drum
  CylX(mag, 0.1, 0.065, MAT.dark); CylX(mag, 0.103, 0.014, trim); CylX(mag, 0.04, 0.07, MAT.steel); B(mag, 0.05, 0.07, 0.06, MAT.dark, 0, 0.1, 0);
  const muzzle = grp(g, 0, 0.03, -0.9), eject = grp(g, 0.04, 0.035, -0.06);
  return { group: g, muzzle, eject, mag, slide: bolt, slideTravel: 0.05, trim: [trim], ejectType: 'small', ejectOnFire: true };
}

// HK21: heavy belt-fed LMG. Boxy receiver with a feed tray + visible brass belt hanging to a belt box, fluted heavy barrel, carry handle, folded bipod, solid polymer stock. Muzzle 1.3 m.
function buildHK21() {
  const g = new THREE.Group(), trim = std('#ffffff', 0.3, 0.4, { emissive: '#ffffff', emissiveIntensity: 0.55 });
  B(g, 0.1, 0.13, 0.52, MAT.gun, 0, 0.015, -0.1);                         // heavy receiver
  B(g, 0.102, 0.012, 0.34, trim, 0, 0.08, -0.1);                          // rarity trim line
  B(g, 0.09, 0.03, 0.16, MAT.steel, 0, 0.095, -0.05);                     // feed tray cover
  B(g, 0.004, 0.045, 0.1, MAT.dark, 0.05, 0.03, 0.0);                     // ejection port
  B(g, 0.062, 0.15, 0.075, MAT.poly, 0, -0.105, 0.05, 0.3);               // pistol grip
  B(g, 0.014, 0.012, 0.11, MAT.poly, 0, -0.065, -0.1);                    // trigger guard
  B(g, 0.01, 0.03, 0.012, MAT.dark, 0, -0.045, -0.075);                   // trigger
  B(g, 0.1, 0.1, 0.34, MAT.poly, 0, 0.025, -0.55);                        // fore-end
  for (let i = 0; i < 4; i++) for (const sx of [-1, 1]) B(g, 0.004, 0.05, 0.04, MAT.dark, sx * 0.051, 0.025, -0.44 - i * 0.075);   // perforations
  Cyl(g, 0.024, 0.34, MAT.steel, 0, 0.025, -0.98);                        // heavy barrel
  for (let i = 0; i < 3; i++) Cyl(g, 0.03, 0.02, MAT.dark, 0, 0.025, -0.88 - i * 0.1);   // fluting rings
  Cyl(g, 0.034, 0.1, MAT.dark, 0, 0.025, -1.25);                          // flash hider
  B(g, 0.03, 0.05, 0.3, MAT.steel, 0, 0.12, -0.28);                       // carry handle
  for (const sx of [-1, 1]) B(g, 0.01, 0.12, 0.014, MAT.steel, sx * 0.03, -0.06, -0.78);   // folded bipod legs
  B(g, 0.06, 0.016, 0.08, MAT.dark, 0, -0.025, -0.78);                    // bipod mount
  B(g, 0.072, 0.15, 0.3, MAT.poly, 0, -0.01, 0.43);                       // stock
  B(g, 0.078, 0.17, 0.03, MAT.dark, 0, -0.01, 0.6);                       // butt pad
  for (let i = 0; i < 6; i++) { const b = B(g, 0.016, 0.016, 0.03, MAT.brass, -0.065, -0.01 - i * 0.026, -0.04); b.rotation.z = 0; }   // brass belt hanging off the left of the tray
  const bolt = grp(g, 0.054, 0.03, -0.03); B(bolt, 0.012, 0.03, 0.07, MAT.brass);   // charging handle
  const mag = grp(g, 0, -0.17, -0.16);                                    // belt box
  B(mag, 0.1, 0.16, 0.18, MAT.dark, 0, 0, 0); B(mag, 0.104, 0.014, 0.184, MAT.steel, 0, -0.088, 0); B(mag, 0.104, 0.012, 0.184, trim, 0, 0.02, 0);
  const muzzle = grp(g, 0, 0.025, -1.3), eject = grp(g, 0.055, 0.03, 0.0);
  return { group: g, muzzle, eject, mag, slide: bolt, slideTravel: 0.06, trim: [trim], ejectType: 'rifle', ejectOnFire: true };
}

export const BUILDERS = {
  pistol: buildPistol, ar: buildAR, shotgun: buildShotgun, smg: buildSMG, sniper: buildSniper, heavy_ar: buildHeavyAR, flintlock: buildFlintlock, railgun: buildRailgun,
  burst_ar: buildBurstAR, auto_shotgun: buildAutoShotgun, double_barrel: buildDoubleBarrel, lmg: buildLMG, revolver: buildRevolver, drum_gun: buildDrumGun, dmr: buildDMR, shock_cannon: buildShockCannon,
  minigun: buildMinigun, rpg: buildRPG,
  raygun: buildRaygun, wunderwaffe: buildWunderwaffe, thompson: buildThompson, galil: buildGalil, ppsh: buildPPSh, hk21: buildHK21,
};
const FLASH_SCALE = {
  pistol: 0.4, ar: 0.55, shotgun: 0.75, smg: 0.42, sniper: 0.85, heavy_ar: 0.7, flintlock: 1.05, railgun: 0.6,
  burst_ar: 0.5, auto_shotgun: 0.7, double_barrel: 0.95, lmg: 0.65, revolver: 0.8, drum_gun: 0.55, dmr: 0.6, shock_cannon: 1.0,
  minigun: 0.6, rpg: 1.3,
  raygun: 0.7, wunderwaffe: 0.95, thompson: 0.5, galil: 0.55, ppsh: 0.45, hk21: 0.7,
};
const FLASH_COLOR = { railgun: '#38bdf8', shock_cannon: '#7dd3fc', raygun: '#39ff14', wunderwaffe: '#00f5ff' };   // everything else uses the warm default
const PAP_TRIM = '#ff3df7', PAP_GLOW = '#ffb347';                       // Pack-a-Punch trim: magenta with a warm gold glow
let _papMats = null;                                                   // two static finishes shared by every PaP rig (created on first use)
const papMats = () => _papMats || (_papMats = {
  gun: std('#8a1f86', 0.9, 0.28, { emissive: '#4a0d48', emissiveIntensity: 0.35 }),
  steel: std('#e0b04a', 0.95, 0.22, { emissive: '#5a3d08', emissiveIntensity: 0.3 }),
});
const ease = (x) => x * x * (3 - 2 * x);

// ---------------------------------------------------------------- animation rig
export class WeaponRig {
  constructor(id, fx) {
    this.id = id; this.fx = fx;
    Object.assign(this, BUILDERS[id]());
    this.flash = flashSprite(); this.flash.scale.setScalar(FLASH_SCALE[id] ?? 0.4);
    this.muzzle.add(this.flash);
    this.magBase = this.mag ? this.mag.position.clone() : null;
    this.slideBase = this.slide ? this.slide.position.z : 0;
    this.pumpBase = this.pump ? this.pump.position.z : 0;
    this.kick = 0; this.slideK = 0; this.flashT = 0; this.spinV = 0;
    this.pumpT = -1; this.reloadT = -1; this.reloadDur = 1; this.drawT = 1; this.drawDur = 0.3; this.magDropped = false;
    this.flashColor = FLASH_COLOR[id] ?? '#ffb347';
  }
  // Rarity trim colour. A Pack-a-Punched gun keeps its magenta-gold trim whatever the rarity (the rarity colour is remembered for when PaP is off).
  setRarityColor(hex) {
    this.rarityHex = hex;
    for (const m of this.trim) { if (this.pap) { m.color.set(PAP_TRIM); m.emissive.set(PAP_GLOW); } else { m.color.set(hex); m.emissive.set(hex); } }
  }
  // Phase 9D: Pack-a-Punch finish. STATIC material swap only: the shared gunmetal / steel materials (and this model's own `metals`) are replaced on this rig's
  // meshes by two cached magenta / gold materials, and the trim goes magenta. No lights, no additive meshes, nothing is added to the scene.
  setPap(on) {
    on = !!on; if (on === !!this.pap) return;
    this.pap = on;
    const pm = papMats(), map = new Map([[MAT.gun, pm.gun], [MAT.steel, pm.steel], ...(this.metals || []).map((m) => [m, pm.steel])]);
    if (!this._papBase) this._papBase = new Map();
    this.group.traverse((o) => {
      const m = o.material; if (!m || o.isSprite) return;
      if (on) { const t = map.get(m); if (t) { this._papBase.set(o, m); o.material = t; } }
      else { const b = this._papBase.get(o); if (b) o.material = b; }
    });
    if (!on) this._papBase.clear();
    if (this.rarityHex) this.setRarityColor(this.rarityHex);
    else for (const m of this.trim) { if (on) { m.color.set(PAP_TRIM); m.emissive.set(PAP_GLOW); } }
  }
  fire() {
    this.kick = 1; this.slideK = 1; this.flashT = 0.05; if (this.spinner) this.spinV = 38;   // rotary barrels spool up on every shot
    this.flash.visible = true; this.flash.material.rotation = Math.random() * 6.28;
    this.flash.scale.setScalar((FLASH_SCALE[this.id] ?? 0.4) * (0.8 + Math.random() * 0.5));
    this.fx.flashLight(this.muzzle, this.flashColor);
    if (this.ejectOnFire) this.fx.ejectShell(this.eject, this.ejectType);
    if (this.pump) this.pumpT = -0.22;                                    // pump cycles shortly after the shot
  }
  setRev(k) { if (this.spinner && k > 0) this.spinV = Math.max(this.spinV, 38 * k); }   // minigun wind-up: barrels spool up with the held trigger (k 0..1) before the first round
  reload(dur) { this.reloadT = 0; this.reloadDur = dur; this.magDropped = false; this.pumpT = -1; }
  cancelReload() {
    this.reloadT = -1;
    if (this.mag) { this.mag.visible = true; this.mag.position.copy(this.magBase); }
    if (this.shellProp) this.shellProp.visible = false;
  }
  draw(dur) { this.drawT = 0; this.drawDur = Math.max(0.1, dur); this.cancelReload(); }
  update(dt) {
    const g = this.group;
    this.kick *= Math.exp(-13 * dt); this.slideK *= Math.exp(-24 * dt);
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) this.flash.visible = false; }
    let tiltX = 0, tiltZ = 0, offY = 0;

    if (this.drawT < 1) { this.drawT = Math.min(1, this.drawT + dt / this.drawDur); const k = 1 - ease(this.drawT); tiltX -= 0.9 * k; offY -= 0.12 * k; }

    if (this.slide) this.slide.position.z = this.slideBase + this.slideK * this.slideTravel;
    if (this.spinner) { this.spinV *= Math.exp(-2.4 * dt); this.spinner.rotation.z += this.spinV * dt; }   // minigun: barrels spin down after the last shot

    if (this.pump && this.pumpT > -1) {
      const was = this.pumpT; this.pumpT += dt;
      const t = this.pumpT; let o = 0;
      if (t > 0 && t < 0.4) o = t < 0.17 ? t / 0.17 : 1 - (t - 0.17) / 0.23;
      this.pump.position.z = this.pumpBase + o * this.pumpTravel;
      if (was < 0.17 && t >= 0.17) this.fx.ejectShell(this.eject, this.ejectType === 'rifle' ? 'rifle' : 'shell');
      if (t >= 0.4) { this.pumpT = -1; this.pump.position.z = this.pumpBase; }
    }

    if (this.reloadT >= 0) {
      this.reloadT += dt;
      const t = Math.min(1, this.reloadT / this.reloadDur);
      if (this.mag) {
        const tilt = t < 0.15 ? ease(t / 0.15) : t > 0.85 ? ease((1 - t) / 0.15) : 1;
        tiltX += 0.3 * tilt; tiltZ -= 0.4 * tilt;
        if (t < 0.15) this.mag.position.y = this.magBase.y - 0.06 * (t / 0.15);
        else if (t < 0.55) {
          if (!this.magDropped) { this.magDropped = true; this.fx.dropMag(this.mag); this.mag.visible = false; }
        } else if (t < 0.8) {
          this.mag.visible = true;
          this.mag.position.set(this.magBase.x, this.magBase.y - 0.28 * (1 - ease((t - 0.55) / 0.25)), this.magBase.z);
        } else this.mag.position.copy(this.magBase);
      } else if (this.shellProp) {
        tiltX += 0.35; tiltZ -= 0.5;
        const ph = (this.reloadT % 0.38) / 0.38;
        this.shellProp.visible = true;
        this.shellProp.position.set(0, -0.2 + 0.17 * ease(Math.min(1, ph * 1.4)), -0.1);
      }
      if (this.reloadT >= this.reloadDur) this.cancelReload();
    }

    g.position.set(0, offY, this.kick * 0.055);
    g.rotation.set(this.kick * 0.1 + tiltX, 0, tiltZ);
  }
}

// ---------------------------------------------------------------- FX
class Particles {
  constructor(scene, color, size, cap, gravity) {
    this.cap = cap; this.g = gravity; this.i = 0;
    this.pos = new Float32Array(cap * 3).fill(-9999); this.vel = new Float32Array(cap * 3); this.life = new Float32Array(cap);
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.pts = new THREE.Points(geo, new THREE.PointsMaterial({ color, size, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    this.pts.frustumCulled = false; scene.add(this.pts);
  }
  emit(p, n, count, speed, life = 0.35) {
    for (let k = 0; k < count; k++) {
      const i = this.i; this.i = (this.i + 1) % this.cap;
      this.pos.set([p.x, p.y, p.z], i * 3);
      this.vel.set([(n.x + (Math.random() - 0.5) * 1.4) * speed * Math.random(), (n.y + (Math.random() - 0.3) * 1.2) * speed * Math.random(), (n.z + (Math.random() - 0.5) * 1.4) * speed * Math.random()], i * 3);
      this.life[i] = life * (0.5 + Math.random() * 0.5);
    }
  }
  update(dt) {
    for (let i = 0; i < this.cap; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.pos[i * 3 + 1] = -9999; continue; }
      this.vel[i * 3 + 1] -= this.g * dt;
      for (let a = 0; a < 3; a++) this.pos[i * 3 + a] += this.vel[i * 3 + a] * dt;
    }
    this.pts.geometry.attributes.position.needsUpdate = true;
  }
}

// Shared shell geometries (the SMG ejects ~16 casings/s: never allocate a geometry per shot).
const SHELL_GEO = {
  shell: new THREE.CylinderGeometry(0.016, 0.016, 0.07, 8),
  small: new THREE.CylinderGeometry(0.007, 0.007, 0.035, 6),
  rifle: new THREE.CylinderGeometry(0.011, 0.011, 0.06, 6),
};
const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _z = new THREE.Vector3(0, 0, 1);

// Shared projectile / explosion assets (plain standard / basic materials: no lights, no additive blending).
const PROJ = {
  gBody: new THREE.SphereGeometry(0.1, 10, 8), gCap: new THREE.CylinderGeometry(0.03, 0.03, 0.05, 8), gLever: new THREE.BoxGeometry(0.014, 0.012, 0.1),
  gMat: std('#4b5a2a', 0.3, 0.6), gMetal: std('#8a8f98', 0.8, 0.3),
  rBody: new THREE.CylinderGeometry(0.055, 0.055, 0.5, 10), rNose: new THREE.CylinderGeometry(0, 0.055, 0.2, 10), rFin: new THREE.BoxGeometry(0.01, 0.12, 0.1),
  rMat: std('#4f5a2e', 0.25, 0.65), rRed: std('#b3261e', 0.1, 0.6),
  sphere: new THREE.SphereGeometry(1, 14, 10),
  bCore: new THREE.SphereGeometry(0.11, 10, 8), bTail: new THREE.CylinderGeometry(0.0, 0.07, 0.45, 8),
  bMat: std('#39ff14', 0.1, 0.4, { emissive: '#39ff14', emissiveIntensity: 1.2 }), bMatHot: std('#eaffd9', 0.1, 0.4, { emissive: '#eaffd9', emissiveIntensity: 1.0 }),
};
const BOOM_N = 6, _N0 = new THREE.Vector3();   // _N0: zero 'normal' for the rocket exhaust spark emitter (never mutated)

export class FX {
  constructor(scene) {
    this.scene = scene;
    // Light pool is fixed-size (never added/removed at runtime) so materials never recompile.
    this.lights = Array.from({ length: 3 }, () => { const l = new THREE.PointLight('#ffb347', 0, 14, 2); scene.add(l); return { l, t: 0 }; });
    this.lightI = 0;
    this.tracers = Array.from({ length: 48 }, () => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.visible = false; m.frustumCulled = false; scene.add(m); return { m, on: false };
    });
    this.tI = 0;
    this.sparks = new Particles(scene, '#ffc060', 0.13, 300, 14);
    this.blood = new Particles(scene, '#ff4a3a', 0.16, 200, 9);
    this.decals = Array.from({ length: 48 }, () => {
      const m = new THREE.Mesh(new THREE.CircleGeometry(0.07, 8), new THREE.MeshBasicMaterial({ color: '#0c0c0c', transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
      m.visible = false; scene.add(m); return { m, life: 0 };
    });
    this.dI = 0;
    this.debris = []; this.drops = [];
    // Explosives: in-flight grenades / rockets (server-authoritative; positions streamed in `projPos`) and a fixed pool of fireball + smoke spheres.
    this.projs = new Map();
    this.booms = Array.from({ length: BOOM_N }, () => {
      const fire = new THREE.Mesh(PROJ.sphere, new THREE.MeshBasicMaterial({ color: '#ff9a3c', transparent: true, depthWrite: false }));
      const smoke = new THREE.Mesh(PROJ.sphere, new THREE.MeshBasicMaterial({ color: '#2d2d2d', transparent: true, depthWrite: false }));
      fire.visible = smoke.visible = false; fire.frustumCulled = smoke.frustumCulled = false; scene.add(fire, smoke);
      return { fire, smoke, t: -1, r: 1 };
    });
    this.boomI = 0;
  }

  // One-shot flash through the existing fixed light pool (no lights are ever added at runtime).
  flashAt(pos, color, intensity = 14, dur = 0.12) {
    const s = this.lights[this.lightI]; this.lightI = (this.lightI + 1) % this.lights.length;
    s.l.position.copy(pos); s.l.color.set(color); s.l.intensity = intensity; s.t = dur;
  }

  _grenadeMesh() {
    const g = new THREE.Group();
    const b = new THREE.Mesh(PROJ.gBody, PROJ.gMat); b.castShadow = true; g.add(b);
    const cap = new THREE.Mesh(PROJ.gCap, PROJ.gMetal); cap.position.y = 0.11; g.add(cap);
    const lever = new THREE.Mesh(PROJ.gLever, PROJ.gMetal); lever.position.set(0.03, 0.12, 0); lever.rotation.z = 0.2; g.add(lever);   // spoon
    return g;
  }
  _boltMesh() {              // Ray Gun plasma bolt: glowing core + a tapered tail behind it (built along +Z like the rocket). Static emissive, opaque, no light.
    const g = new THREE.Group();
    const core = new THREE.Mesh(PROJ.bCore, PROJ.bMatHot); g.add(core);
    const tail = new THREE.Mesh(PROJ.bTail, PROJ.bMat); tail.rotation.x = -Math.PI / 2; tail.position.z = -0.28; g.add(tail);   // tip toward the core, wide end trailing
    return g;
  }
  _rocketMesh() {            // built along +Z so lookAt() points the nose where it is flying
    const g = new THREE.Group();
    const body = new THREE.Mesh(PROJ.rBody, PROJ.rMat); body.rotation.x = Math.PI / 2; body.castShadow = true; g.add(body);
    const nose = new THREE.Mesh(PROJ.rNose, PROJ.rRed); nose.rotation.x = Math.PI / 2; nose.position.z = 0.35; g.add(nose);
    for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(PROJ.rFin, PROJ.gMetal); f.position.z = -0.2; f.rotation.z = i * Math.PI / 2; f.position.x = Math.sin(i * Math.PI / 2) * 0.07; f.position.y = Math.cos(i * Math.PI / 2) * 0.07; g.add(f); }
    return g;
  }
  spawnProj(d) {
    this.removeProj(d.id);
    const mesh = d.kind === 'rocket' ? (d.w === 'raygun' ? this._boltMesh() : this._rocketMesh()) : this._grenadeMesh();
    mesh.position.set(d.x, d.y, d.z); this.scene.add(mesh);
    this.projs.set(d.id, { mesh, kind: d.kind, pos: new THREE.Vector3(d.x, d.y, d.z), vel: new THREE.Vector3(d.vx, d.vy, d.vz), g: d.g || 0, srv: null, tSrv: 0, spin: (Math.random() - 0.5) * 12 });
  }
  removeProj(id) { const p = this.projs.get(id); if (p) { this.scene.remove(p.mesh); this.projs.delete(id); } }
  clearProjs() { for (const p of this.projs.values()) this.scene.remove(p.mesh); this.projs.clear(); }
  projPos(list) {            // [[id, x, y, z], ...] authoritative positions (~20 Hz): re-estimate velocity, the per-frame update extrapolates from them
    const t = performance.now();
    for (const [id, x, y, z] of list) {
      const p = this.projs.get(id); if (!p) continue;
      if (p.srv) {
        const dt = (t - p.tSrv) / 1000;
        if (dt > 0.02) p.vel.set((x - p.srv.x) / dt, (y - p.srv.y) / dt, (z - p.srv.z) / dt);
      } else p.srv = new THREE.Vector3();
      p.srv.set(x, y, z); p.tSrv = t;
    }
  }
  explodeProj(d) {           // radius 0 = silent removal (owner left the match)
    this.removeProj(d.id);
    if (!(d.radius > 0)) return;
    _p.set(d.x, d.y, d.z);
    const b = this.booms[this.boomI]; this.boomI = (this.boomI + 1) % BOOM_N;
    b.t = 0; b.r = d.radius; b.fire.position.copy(_p); b.smoke.position.copy(_p).y += d.radius * 0.15;
    b.fire.visible = b.smoke.visible = true;
    this.sparks.emit(_p, _v.set(0, 1, 0), 70, 16, 0.7);
    this.sparks.emit(_p, _v.set(0, 0.4, 0), 40, 9, 0.5);
    this.impact(_p, [0, 1, 0], 'world');
    this.flashAt(_p, '#ffb347', 16, 0.14);
  }

  flashLight(obj, color) {
    const s = this.lights[this.lightI]; this.lightI = (this.lightI + 1) % this.lights.length;
    obj.getWorldPosition(_p); s.l.position.copy(_p); s.l.color.set(color); s.l.intensity = 6; s.t = 0.06;
  }

  tracer(from, to, color = '#ffe08a', speed = 420, thick = 0.028) {
    const t = this.tracers[this.tI]; this.tI = (this.tI + 1) % this.tracers.length;
    t.from = from.clone(); t.to = to.clone(); t.dist = from.distanceTo(to); t.age = 0; t.speed = speed;
    t.len = Math.min(9, Math.max(1.5, t.dist * 0.25)); t.thick = thick; t.on = true;
    t.m.material.color.set(color); t.m.visible = t.dist > 0.2;
  }

  // Phase 9D: Wunderwaffe chain arcs. Each segment [x0,y0,z0,x1,y1,z1] becomes 3 short jagged pooled tracers (no new meshes / lights).
  arcs(segs, color = '#00f5ff') {
    for (const s of segs) {
      const a = new THREE.Vector3(s[0], s[1], s[2]), b = new THREE.Vector3(s[3], s[4], s[5]), len = a.distanceTo(b);
      let prev = a;
      for (let i = 1; i <= 3; i++) {
        const k = i / 3, nx = a.x + (b.x - a.x) * k, ny = a.y + (b.y - a.y) * k, nz = a.z + (b.z - a.z) * k, j = i < 3 ? 0.18 * Math.min(1, len / 4) : 0;
        const nxt = new THREE.Vector3(nx + (Math.random() - 0.5) * j * 2, ny + (Math.random() - 0.5) * j * 2, nz + (Math.random() - 0.5) * j * 2);
        this.tracer(prev, nxt, color, 900, 0.05); prev = nxt;
      }
      this.impact(b, [0, 0.4, 0], 'player');
    }
  }

  impact(p, n, kind) {
    const nn = _v.set(n[0], n[1], n[2]).clone();
    if (kind === 'player') { this.blood.emit(p, nn, 10, 4, 0.4); return; }
    this.sparks.emit(p, nn, 9, 6, 0.3);
    const d = this.decals[this.dI]; this.dI = (this.dI + 1) % this.decals.length;
    d.m.position.copy(p).addScaledVector(nn, 0.012);
    _q.setFromUnitVectors(_z, nn); d.m.quaternion.copy(_q);
    d.m.visible = true; d.life = 25; d.m.material.opacity = 0.85;
  }

  _debris(mesh, pos, vel, life) {
    mesh.position.copy(pos); this.scene.add(mesh);
    this.debris.push({ mesh, vel, av: new THREE.Vector3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14), life, rest: false });
    if (this.debris.length > 60) { const o = this.debris.shift(); this.scene.remove(o.mesh); }
  }
  ejectShell(obj, type) {
    obj.getWorldPosition(_p); obj.getWorldQuaternion(_q);
    const v = new THREE.Vector3(1.2 + Math.random(), 1.4 + Math.random() * 1.2, 0.4 + Math.random() * 0.6).applyQuaternion(_q);
    const m = new THREE.Mesh(SHELL_GEO[type] || SHELL_GEO.small, type === 'shell' ? MAT.shell : MAT.brass);
    this._debris(m, _p, v, 4);
  }
  dropMag(magObj) {   // detaches a copy of the mag and lets it fall
    magObj.updateWorldMatrix(true, false);
    const c = magObj.clone(true);
    magObj.matrixWorld.decompose(c.position, c.quaternion, c.scale);
    c.traverse((o) => { o.castShadow = true; });
    const v = new THREE.Vector3(0.2, -0.5, 0.3).applyQuaternion(c.quaternion);
    this._debris(c, c.position.clone(), v, 8);
  }
  addDrop(rig, x, y, z, color) {
    rig.group.position.set(x, y + 0.25, z); rig.group.rotation.set(0, Math.random() * 6, Math.PI / 2 * 0.2);
    rig.group.scale.setScalar(1.3);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 3, 8, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    beam.position.set(x, y + 1.5, z);
    this.scene.add(rig.group, beam);
    this.drops.push({ rig, beam, life: 20, base: y + 0.25 });
  }

  update(dt, t) {
    for (const s of this.lights) { if (s.t > 0) { s.t -= dt; if (s.t <= 0) s.l.intensity = 0; } }
    for (const tr of this.tracers) {
      if (!tr.on) continue;
      tr.age += dt;
      // The streak travels from the muzzle to the impact point: head leads, tail trails `len` behind and keeps moving
      // until it also reaches the end (then the tracer is retired).
      const trav = tr.age * tr.speed;
      const head = Math.min(tr.dist, trav), tail = Math.max(0, trav - tr.len);
      if (tail >= tr.dist - 0.01) { tr.on = false; tr.m.visible = false; continue; }
      const len = Math.max(0.05, head - tail), mid = (head + tail) / 2 / tr.dist;
      tr.m.position.lerpVectors(tr.from, tr.to, mid);
      tr.m.lookAt(tr.to);
      tr.m.scale.set(tr.thick, tr.thick, len);
      tr.m.material.opacity = 0.95;
    }
    this.sparks.update(dt); this.blood.update(dt);
    const now = performance.now();
    for (const p of this.projs.values()) {
      if (p.g) p.vel.y -= p.g * dt;
      p.pos.addScaledVector(p.vel, dt);
      if (p.srv) { _p.copy(p.vel).multiplyScalar((now - p.tSrv) / 1000).add(p.srv); p.pos.lerp(_p, Math.min(1, dt * 10)); }   // converge on the server track
      p.mesh.position.copy(p.pos);
      if (p.kind === 'rocket') {
        _p.copy(p.pos).add(p.vel); p.mesh.lookAt(_p);
        this.sparks.emit(_v.copy(p.pos).addScaledVector(p.vel, -0.012), _N0, 2, 1.2, 0.35);   // exhaust trail (existing spark pool)
      } else { p.mesh.rotation.x += p.spin * dt; p.mesh.rotation.z += p.spin * 0.7 * dt; }
    }
    for (const b of this.booms) {
      if (b.t < 0) continue;
      b.t += dt; const k = b.t / 0.7;
      if (k >= 1) { b.t = -1; b.fire.visible = b.smoke.visible = false; continue; }
      b.fire.scale.setScalar(b.r * (0.2 + 0.8 * ease(Math.min(1, k * 2.4))) * 0.9); b.fire.material.opacity = Math.max(0, 1 - k * 1.6) * 0.9;
      b.smoke.scale.setScalar(b.r * (0.35 + 0.5 * k)); b.smoke.material.opacity = 0.5 * (1 - k);
    }
    for (const d of this.decals) if (d.m.visible) { d.life -= dt; if (d.life < 3) d.m.material.opacity = Math.max(0, d.life / 3 * 0.85); if (d.life <= 0) d.m.visible = false; }
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i]; d.life -= dt;
      if (d.life <= 0) { this.scene.remove(d.mesh); this.debris.splice(i, 1); continue; }
      if (d.rest) continue;
      d.vel.y -= 22 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.av.x * dt; d.mesh.rotation.y += d.av.y * dt; d.mesh.rotation.z += d.av.z * dt;
      const floor = surfaceHeight(d.mesh.position.x, d.mesh.position.z, d.mesh.position.y + 0.4) + 0.02;
      if (d.mesh.position.y < floor) {
        d.mesh.position.y = floor;
        if (Math.abs(d.vel.y) > 1.2) { d.vel.y *= -0.35; d.vel.x *= 0.6; d.vel.z *= 0.6; d.av.multiplyScalar(0.5); }
        else { d.rest = true; }
      }
    }
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i]; d.life -= dt;
      d.rig.group.rotation.y += dt * 1.2; d.rig.group.position.y = d.base + Math.sin(t * 2 + i) * 0.06;
      if (d.life <= 0) { this.scene.remove(d.rig.group, d.beam); this.drops.splice(i, 1); }
    }
  }
}
