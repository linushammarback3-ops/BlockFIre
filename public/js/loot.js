// Client-side visuals for server-synced loot: pulsing loot crates (with opening lid) and floor items.
// The server owns all state; this module only renders what it is told and answers "what is near me?".
import * as THREE from 'three';
import { WeaponRig } from './weapons.js';
import { RARITY, CONSUMABLES } from '/shared/weapons.js';

const std = (color, metal = 0.6, rough = 0.45, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough, ...extra });
const glow = (color, op = 0.25) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const box = (p, w, h, d, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = true; p.add(o); return o; };
const ease = (x) => x * x * (3 - 2 * x);

function buildConsumable(type) {
  const c = CONSUMABLES[type], g = new THREE.Group();
  const em = std(c.color, 0.2, 0.4, { emissive: c.color, emissiveIntensity: 0.6 });
  if (type === 'medkit') {
    box(g, 0.5, 0.34, 0.36, std('#f1f5f9', 0.1, 0.6));
    box(g, 0.34, 0.07, 0.38, em, 0, 0.0, 0); box(g, 0.1, 0.07, 0.38, em, 0, 0.0, 0);
    box(g, 0.1, 0.36, 0.1, em, 0, 0, 0.19); box(g, 0.34, 0.1, 0.1, em, 0, 0, 0.19);
  } else if (type === 'grenade') {                                       // frag grenade: olive body, steel neck + fuse cap, pull-ring, safety spoon
    const olive = std('#4b5a2a', 0.3, 0.6), steel = std('#8a8f98', 0.8, 0.3);
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 10), olive); body.scale.y = 1.12; body.castShadow = true; g.add(body);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.07, 10), steel); neck.position.y = 0.21; g.add(neck);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.176, 0.176, 0.03, 14), em); band.position.y = 0.0; g.add(band);          // lime marker band
    const spoon = box(g, 0.03, 0.2, 0.05, steel, 0.09, 0.12, 0); spoon.rotation.z = -0.35;                                              // safety lever (spoon)
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.012, 12), steel); ring.position.set(-0.07, 0.25, 0); ring.rotation.z = Math.PI / 2; g.add(ring);   // pull ring (flat disc)
  } else if (type === 'ammo') {
    box(g, 0.55, 0.3, 0.35, std('#4b5320', 0.3, 0.7));
    box(g, 0.57, 0.06, 0.37, em, 0, 0.1, 0);
    for (let i = 0; i < 3; i++) box(g, 0.08, 0.2, 0.08, std('#d2a63a', 0.9, 0.3), -0.15 + i * 0.15, 0.25, 0);
  } else {
    const r = type === 'shield50' ? 0.2 : 0.15, h = type === 'shield50' ? 0.5 : 0.36;
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 14), em); cyl.castShadow = true; g.add(cyl);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.55, r * 0.55, 0.08, 10), std('#222a33', 0.8, 0.3)); cap.position.y = h / 2 + 0.04; g.add(cap);
  }
  g.scale.setScalar(1.25);
  return g;
}

export class Loot {
  constructor(scene, fx) {
    this.scene = scene; this.fx = fx;
    this.crates = new Map();   // id -> { data, group, lid, beam, ring, openK, open }
    this.items = new Map();    // id -> { data, group, beam, ring, color, age, from, to, base }
  }

  // ---- crates ----
  addCrate(c) {
    const hot = c.tier > 0, color = hot ? '#ffcc33' : '#35e0ff';
    const group = new THREE.Group(); group.position.set(c.x, c.y, c.z);
    const shell = std('#2a3340', 0.7, 0.4), trim = std(color, 0.3, 0.3, { emissive: color, emissiveIntensity: 0.8 });
    box(group, 1.3, 0.7, 1.0, shell, 0, 0.35, 0);
    for (const sx of [-0.6, 0.6]) box(group, 0.1, 0.72, 1.04, trim, sx, 0.36, 0);
    box(group, 1.34, 0.06, 1.04, trim, 0, 0.05, 0);
    const lid = new THREE.Group(); lid.position.set(0, 0.7, -0.5); group.add(lid);   // hinge at the back edge
    box(lid, 1.3, 0.16, 1.0, shell, 0, 0.08, 0.5);
    box(lid, 1.1, 0.04, 0.8, trim, 0, 0.17, 0.5);
    const inner = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.8), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0 }));
    inner.rotation.x = -Math.PI / 2; inner.position.set(0, 0.68, 0); group.add(inner);

    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.5, 26, 14, 1, true), glow(color, 0.22));
    beam.position.y = 13; group.add(beam);
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.3, 32), glow(color, 0.5));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05; group.add(ring);
    const light = null; // never add lights at runtime (avoids shader recompiles)
    this.scene.add(group);
    const rec = { data: c, group, lid, beam, ring, inner, openK: c.open ? 1 : 0, open: !!c.open, light };
    this.crates.set(c.id, rec);
    this._applyCrate(rec, 0);
  }
  // Phase 7: a map change replaces the whole crate list. Remove every crate + floor item and free their GPU resources.
  reset() {
    for (const rec of [...this.crates.values(), ...this.items.values()]) {
      for (const o of [rec.group, rec.beam, rec.ring].filter(Boolean)) {
        this.scene.remove(o);
        o.traverse?.((n) => { n.geometry?.dispose?.(); for (const m of [].concat(n.material || [])) m.dispose?.(); });
      }
    }
    this.crates.clear(); this.items.clear();
  }
  setCrateOpen(id, open) { const c = this.crates.get(id); if (c) { c.open = open; c.data.open = open; } }
  _applyCrate(c, t) {
    c.lid.rotation.x = -ease(c.openK) * 2.0;
    c.beam.visible = c.openK < 0.5; c.ring.visible = c.openK < 0.5;
    c.inner.material.opacity = c.openK * 0.5 * (0.7 + 0.3 * Math.sin(t * 8));
    const pulse = 0.18 + 0.1 * Math.sin(t * 3 + c.data.id);
    c.beam.material.opacity = pulse * (1 - c.openK);
    c.ring.scale.setScalar(1 + 0.08 * Math.sin(t * 3 + c.data.id));
  }

  // ---- floor items ----
  addItem(d) {
    if (this.items.has(d.id)) return;
    const group = new THREE.Group();
    let color, height = 3;
    if (d.kind === 'weapon') {
      color = RARITY[d.w.rarity].color;
      const rig = new WeaponRig(d.w.id, this.fx);
      rig.setRarityColor(color);
      rig.group.scale.setScalar(1.3);
      rig.group.rotation.set(0, 0, Math.PI / 2 * 0.2);
      group.add(rig.group);
    } else {
      color = CONSUMABLES[d.type].color; height = 2;
      group.add(buildConsumable(d.type));
    }
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, height, 8, 1, true), glow(color, d.kind === 'weapon' ? 0.3 : 0.2));
    beam.position.y = height / 2; this.scene.add(beam);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.5, 20), glow(color, 0.55));
    ring.rotation.x = -Math.PI / 2; this.scene.add(ring);
    this.scene.add(group);
    const to = new THREE.Vector3(d.x, d.y, d.z);
    const rec = { data: d, group, beam, ring, age: d.from ? 0 : 9, from: d.from ? new THREE.Vector3(...d.from) : to.clone(), to, hover: d.kind === 'weapon' ? 0.38 : 0.3 };
    this.items.set(d.id, rec);
    this._placeItem(rec, 0);
  }
  removeItem(id) {
    const it = this.items.get(id); if (!it) return;
    this.scene.remove(it.group, it.beam, it.ring); this.items.delete(id);
  }
  _placeItem(it, t) {
    const k = Math.min(1, it.age / 0.5);
    const p = it.group.position.lerpVectors(it.from, it.to, ease(k));
    p.y += Math.sin(Math.PI * k) * 1.3 + it.hover + (k >= 1 ? Math.sin(t * 2.2 + it.data.id) * 0.07 : 0);
    it.group.rotation.y = t * 1.2 + it.data.id;
    it.beam.position.set(it.to.x, it.to.y + it.beam.geometry.parameters.height / 2, it.to.z);
    it.ring.position.set(it.to.x, it.to.y + 0.04, it.to.z);
    it.ring.scale.setScalar(1 + 0.1 * Math.sin(t * 3 + it.data.id));
  }

  // The thing the player would interact with right now, or null. Crates, weapons, heals and frag grenades (ammo packs are auto-picked up).
  nearest(px, py, pz, reachCrate = 3.0, reachItem = 2.6) {
    let best = null, bd = Infinity;
    for (const c of this.crates.values()) {
      if (c.open) continue;
      const d = Math.hypot(px - c.data.x, pz - c.data.z);
      if (d < reachCrate && Math.abs(py - c.data.y) < 2.5 && d < bd) { bd = d; best = { k: 'crate', id: c.data.id, data: c.data }; }
    }
    for (const it of this.items.values()) {
      if (it.data.kind === 'item' && it.data.type === 'ammo') continue;      // ammo packs are auto-picked up; everything else (weapons, heals, frag grenades) gets the E prompt
      const d = Math.hypot(px - it.data.x, pz - it.data.z);
      if (d < reachItem && Math.abs(py - it.data.y) < 2.5 && d < bd - 0.01) { bd = d; best = { k: 'loot', id: it.data.id, data: it.data }; }
    }
    return best;
  }

  update(dt, t) {
    for (const c of this.crates.values()) {
      c.openK += ((c.open ? 1 : 0) - c.openK) * (1 - Math.exp(-7 * dt));
      this._applyCrate(c, t);
    }
    for (const it of this.items.values()) { it.age += dt; this._placeItem(it, t); }
  }
}
