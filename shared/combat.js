// Shared hitscan math: ray vs map solids (boxes + ramp wedges + ground) and ray vs player hitboxes.
// Pure functions on plain arrays [x,y,z]; used by the server (authoritative) and the client (tracer prediction).
import { getMap, getActiveMapId, isMapId, isDoorOpen } from './map.js';

export const HIT = { H_STAND: 1.85, H_CROUCH: 1.5, HALF: 0.42, HEAD_HALF: 0.3, HEAD_H: 0.42 };
export const playerHeight = (crouch) => (crouch ? HIT.H_CROUCH : HIT.H_STAND);

// ---- static solids as convex plane sets: n.p <= d means "inside" ----
const boxPlanes = (b) => [
  [1, 0, 0, b.x + b.w / 2], [-1, 0, 0, -(b.x - b.w / 2)],
  [0, 1, 0, b.y1], [0, -1, 0, -b.y0],
  [0, 0, 1, b.z + b.d / 2], [0, 0, -1, -(b.z - b.d / 2)],
];
function rampPlanes(r) {
  const x0 = r.x - r.w / 2, x1 = r.x + r.w / 2, z0 = r.z - r.d / 2, z1 = r.z + r.d / 2;
  const p = [[1, 0, 0, x1], [-1, 0, 0, -x0], [0, 0, 1, z1], [0, 0, -1, -z0], [0, -1, 0, 0]];
  const sx = r.h / r.w, sz = r.h / r.d;
  if (r.dir === 0) p.push([-sx, 1, 0, -sx * x0]);       // rises +x
  else if (r.dir === 1) p.push([sx, 1, 0, sx * x1]);    // rises -x
  else if (r.dir === 2) p.push([0, 1, -sz, -sz * z0]);  // rises +z
  else p.push([0, 1, sz, sz * z1]);                     // rises -z
  return p;
}
// Solid plane sets are built lazily per map and cached, so switching maps (round rotation) never recomputes a map twice and the
// old map's data is never read by mistake: every ray function takes an optional mapId (default = active map, shared/map.js).
const SOLID_CACHE = new Map();
export function getSolids(mapId) {
  const id = isMapId(mapId) ? mapId : getActiveMapId();
  let s = SOLID_CACHE.get(id);
  if (!s) { const M = getMap(id); s = [...M.boxes.map(boxPlanes), ...M.ramps.map(rampPlanes)]; SOLID_CACHE.set(id, s); }
  return s;
}

// Doors change at runtime, so they are NOT part of the cached static solids: only their plane sets are memoised per door object.
const DOOR_PLANES = new WeakMap();
function doorPlanes(door) {
  let p = DOOR_PLANES.get(door);
  if (!p) DOOR_PLANES.set(door, (p = boxPlanes(door)));
  return p;
}

function clip(planes, o, d, maxT) {
  let t0 = 0, t1 = maxT, hit = null;
  for (const pl of planes) {
    const denom = pl[0] * d[0] + pl[1] * d[1] + pl[2] * d[2];
    const dist = pl[3] - (pl[0] * o[0] + pl[1] * o[1] + pl[2] * o[2]);
    if (Math.abs(denom) < 1e-9) { if (dist < 0) return null; continue; }
    const t = dist / denom;
    if (denom < 0) { if (t > t0) { t0 = t; hit = pl; } } else if (t < t1) t1 = t;
    if (t0 > t1) return null;
  }
  if (!hit) return { t: 0, n: [-d[0], -d[1], -d[2]] };   // origin inside a solid
  const l = Math.hypot(hit[0], hit[1], hit[2]);
  return { t: t0, n: [hit[0] / l, hit[1] / l, hit[2] / l] };
}

// First map hit along the ray, or null. Returns { t, n }.
export function rayWorld(o, d, maxT, mapId) {
  let best = null;
  for (const s of getSolids(mapId)) { const h = clip(s, o, d, maxT); if (h && (!best || h.t < best.t)) best = h; }
  for (const door of getMap(mapId).doors) {
    if (isDoorOpen(door.id)) continue;
    const h = clip(doorPlanes(door), o, d, maxT);
    if (h && (!best || h.t < best.t)) best = h;
  }
  if (d[1] < -1e-6 && o[1] > 0) {
    const t = -o[1] / d[1];
    if (t <= maxT && (!best || t < best.t)) best = { t, n: [0, 1, 0] };
  }
  return best;
}

function rayBox(o, d, min, max) {
  let t0 = 0, t1 = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) { if (o[i] < min[i] || o[i] > max[i]) return null; continue; }
    let a = (min[i] - o[i]) / d[i], b = (max[i] - o[i]) / d[i];
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    if (t0 > t1) return null;
  }
  return t0;
}

// target: { x, y, z (feet), crouch }. Returns { t, head } or null.
export function rayPlayer(o, d, target) {
  const H = playerHeight(target.crouch), B = HIT.HALF, Hh = HIT.HEAD_HALF;
  const tb = rayBox(o, d, [target.x - B, target.y, target.z - B], [target.x + B, target.y + H, target.z + B]);
  if (tb === null) return null;
  const th = rayBox(o, d, [target.x - Hh, target.y + H - HIT.HEAD_H, target.z - Hh], [target.x + Hh, target.y + H, target.z + Hh]);
  return th !== null ? { t: th, head: true } : { t: tb, head: false };
}

// Full trace. targets: [{id,x,y,z,crouch}]. -> { kind:'miss'|'world'|'player', t, n?, id?, head? }
export function traceShot(o, d, range, targets, mapId) {
  const w = rayWorld(o, d, range, mapId);
  let best = w ? { kind: 'world', t: w.t, n: w.n } : { kind: 'miss', t: range };
  for (const tg of targets) {
    const h = rayPlayer(o, d, tg);
    if (h && h.t < best.t && h.t <= range) best = { kind: 'player', t: h.t, id: tg.id, head: h.head };
  }
  return best;
}

// Shot origin validation, shared by client AND server so prediction can never disagree with authority.
// A long gun's muzzle can sit ~2.3 m ahead of the eye. Origins farther than MAX_ORIGIN_DIST, or behind a wall
// (relative to the eye), fall back to the eye itself.
export const MAX_ORIGIN_DIST = 3.2;
export function resolveOrigin(o, eye, mapId) {
  const od = Math.hypot(o[0] - eye[0], o[1] - eye[1], o[2] - eye[2]);
  if (od > MAX_ORIGIN_DIST) return eye;
  if (od > 0.05) {
    const dir = [(o[0] - eye[0]) / od, (o[1] - eye[1]) / od, (o[2] - eye[2]) / od];
    const w = rayWorld(eye, dir, od, mapId);
    if (w && w.t < od - 0.05) return eye;
  }
  return o;
}
