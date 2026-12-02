// Minimal three.js stand-in for tests/world.test.mjs: just enough scene graph for public/js/world.js, plus a registry of every
// geometry / material / texture that has been created and not yet dispose()d (globalThis.__live) and every light (__lights).
const live = (globalThis.__live = new Set());
const lights = (globalThis.__lights = new Set());
const track = (o) => { live.add(o); o.dispose = function () { live.delete(this); this.disposed = true; }; return o; };

class V3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  copy(o) { return this.set(o.x, o.y, o.z); }
  setScalar(s) { return this.set(s, s, s); }
  normalize() { const l = Math.hypot(this.x, this.y, this.z) || 1; return this.set(this.x / l, this.y / l, this.z / l); }
}
class Obj {
  constructor() { this.position = new V3(); this.rotation = new V3(); this.scale = new V3(1, 1, 1); this.children = []; this.parent = null; this.name = ''; this.visible = true; }
  add(...c) { for (const x of c) { x.parent = this; this.children.push(x); } return this; }
  remove(...c) { for (const x of c) { const i = this.children.indexOf(x); if (i >= 0) { this.children.splice(i, 1); x.parent = null; } } return this; }
  traverse(f) { f(this); for (const c of [...this.children]) c.traverse(f); }
  updateMatrixWorld() {}
}
export const Group = Obj;
export class Scene extends Obj { constructor() { super(); this.fog = null; } }
export class Mesh extends Obj { constructor(g, m) { super(); this.geometry = g; this.material = m; } }
export class LineSegments extends Mesh {}
class Geo {
  constructor(...a) { track(this); this.parameters = {}; const n = 24 * 4; const u = new Float32Array(n * 2);
    this.attributes = { uv: { setXY(i, x, y) { u[i * 2] = x; u[i * 2 + 1] = y; }, getX: (i) => u[i * 2], getY: (i) => u[i * 2 + 1] } }; }
  translate() { return this; }
}
export const BoxGeometry = Geo, SphereGeometry = Geo, CircleGeometry = Geo, PlaneGeometry = Geo, CylinderGeometry = Geo, TorusGeometry = Geo, ExtrudeGeometry = Geo, EdgesGeometry = Geo;
export class Shape { moveTo() {} lineTo() {} closePath() {} }
class Mat { constructor(o = {}) { track(this); Object.assign(this, o); } }
export const MeshLambertMaterial = Mat, MeshStandardMaterial = Mat, MeshBasicMaterial = Mat, LineBasicMaterial = Mat, ShaderMaterial = Mat;
export class CanvasTexture { constructor() { track(this); this.repeat = new V3(); this.offset = new V3(); } }
export class Color { constructor(c) { this.c = c; } }
export class Vector3 extends V3 {}
export class Fog { constructor(c, n, f) { Object.assign(this, { c, n, f }); } }
class Light extends Obj { constructor() { super(); lights.add(this); this.shadow = { mapSize: new V3(), camera: { left: 0, right: 0, top: 0, bottom: 0, near: 0, far: 0, updated: 0, updateProjectionMatrix() { this.updated++; } } }; } }
export const HemisphereLight = Light, DirectionalLight = Light, PointLight = Light;
export const RepeatWrapping = 1000, SRGBColorSpace = 'srgb', BackSide = 1;
