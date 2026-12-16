// Source-engine-style movement: ground friction, air strafing, SKILL-BASED manual bhop, uncapped speed.
// Pure functions, no dependencies, so the same code can run on the client (prediction)
// and later on the server (authoritative validation).
import { getMap, isDoorOpen } from './map.js';

export const C = {
  TICK: 1 / 60,
  RADIUS: 0.4,
  STAND_H: 1.8,
  CROUCH_H: 1.1,
  STEP: 0.55,             // max step-up (also lets us walk up ramps)
  RAMP_GLIDE: 0.75,       // extra depth below a ramp surface we still glide up (instead of treating the slope as a wall)
  SLIDE_DOWNHILL_FRICTION: 0.3, // slide friction while sliding down a ramp
  RUN_SPEED: 8,
  CROUCH_SPEED: 4,
  GROUND_ACCEL: 10,
  FRICTION: 6,
  STOP_SPEED: 2,
  AIR_ACCEL: 18,
  AIR_CAP: 1.4,           // Source "30 units" wish-speed cap in air: the heart of air strafing
  GRAVITY: 25,
  JUMP_SPEED: 8.5,
  BHOP_BOOST: 1.06,       // small boost per successful bhop
  SOFT_CAP: 50,     // uncapped bhop speed
  JUMP_BUFFER: 0.11,      // base grace window (s) at normal run speed
  JUMP_BUFFER_MIN: 0.05, // minimum grace window (s) at extreme speeds
  SPRINT_MULT: 1.35,
  SPRINT_MAX: 1.8,
  SPRINT_RECHARGE: 0.6,
  SLIDE_BOOST: 1.15,
  SLIDE_FRICTION: 1.8,
  SLIDE_MIN_SPEED: 4.5,
};

export function createPlayerState(x = 0, y = 0, z = 0) {
  return { x, y, z, vx: 0, vy: 0, vz: 0, grounded: false, crouch: false, jumpBuf: 0, groundTicks: 0, hops: 0, sprint: 1.0, sliding: false };
}

function rampHeight(rp, x, z) {
  const R = C.RADIUS;
  if (Math.abs(x - rp.x) > rp.w / 2 + R || Math.abs(z - rp.z) > rp.d / 2 + R) return -1;
  let t;
  switch (rp.dir) {
    case 0: t = (x - (rp.x - rp.w / 2)) / rp.w; break;
    case 1: t = (rp.x + rp.w / 2 - x) / rp.w; break;
    case 2: t = (z - (rp.z - rp.d / 2)) / rp.d; break;
    default: t = (rp.z + rp.d / 2 - z) / rp.d;
  }
  return rp.h * Math.min(1, Math.max(0, t));
}

// Unclamped position along a ramp's uphill axis: 0 at the low edge, 1 at the top edge.
function rampT(rp, x, z) {
  switch (rp.dir) {
    case 0: return (x - (rp.x - rp.w / 2)) / rp.w;
    case 1: return (rp.x + rp.w / 2 - x) / rp.w;
    case 2: return (z - (rp.z - rp.d / 2)) / rp.d;
    default: return (rp.z + rp.d / 2 - z) / rp.d;
  }
}
const SLOPE_DIR = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// The active ramp under (x,z) (same selection as surfaceHeight: highest surface not above maxY).
// Returns { h: surface height here, dir, slopeX, slopeZ (unit uphill vector), grade (rise/run), t (0..1+ along the slope), rp } or null.
export function rampAt(x, z, maxY, mapId) {
  const M = getMap(mapId);
  let best = null, bh = -1;
  for (const r of M.ramps) {
    const h = rampHeight(r, x, z);
    if (h >= 0 && h <= maxY && h > bh) { bh = h; best = r; }
  }
  if (!best) return null;
  const [slopeX, slopeZ] = SLOPE_DIR[best.dir] || SLOPE_DIR[3];
  return { h: bh, dir: best.dir, slopeX, slopeZ, grade: best.h / (best.dir < 2 ? best.w : best.d), t: rampT(best, x, z), rp: best };
}

function overlapsXZ(b, x, z) {
  return Math.abs(x - b.x) < b.w / 2 + C.RADIUS && Math.abs(z - b.z) < b.d / 2 + C.RADIUS;
}

// Highest walkable surface at (x,z) that is not above maxY. mapId is optional (default = the active map, see shared/map.js).
export function surfaceHeight(x, z, maxY, mapId) {
  const M = getMap(mapId);
  let g = 0;
  for (const b of M.boxes) if (b.y1 <= maxY && b.y1 > g && overlapsXZ(b, x, z)) g = b.y1;
  for (const b of M.doors) if (b.y1 <= maxY && b.y1 > g && overlapsXZ(b, x, z) && !isDoorOpen(b.id)) g = b.y1;
  for (const r of M.ramps) { const h = rampHeight(r, x, z); if (h >= 0 && h <= maxY && h > g) g = h; }
  return g;
}

// Would a player with feet at y and given height be inside a wall at (x,z)? (exported for map validation tests)
// Optional fromX/fromZ = where the move starts. A ramp surface above step height is only a wall when entered from
// outside its footprint (side / back faces); a player already on the slope glides up it (see stepPlayer) instead of
// being stopped dead, so airborne b-hops keep their horizontal speed.
export function blocked(x, z, y, height, mapId, fromX, fromZ) {
  const M = getMap(mapId);
  const top = y + C.STEP;
  for (const b of M.boxes) if (b.y1 > top && b.y0 < y + height && overlapsXZ(b, x, z)) return true;
  for (const b of M.doors) if (b.y1 > top && b.y0 < y + height && overlapsXZ(b, x, z) && !isDoorOpen(b.id)) return true;
  for (const r of M.ramps) {
    const rh = rampHeight(r, x, z);
    if (rh <= top) continue;
    if (fromX !== undefined && rh <= top + C.RAMP_GLIDE && rampHeight(r, fromX, fromZ) >= 0) continue;
    return true;
  }
  return false;
}

function accelerate(p, wx, wz, wishSpeed, accel, cap, dt) {
  const capped = Math.min(wishSpeed, cap);
  const add = capped - (p.vx * wx + p.vz * wz);
  if (add <= 0) return;
  const a = Math.min(accel * wishSpeed * dt, add);
  p.vx += wx * a;
  p.vz += wz * a;
}

export function stepPlayer(p, inp, dt = C.TICK, mapId) {
  const M = getMap(mapId);
  const curSp = Math.hypot(p.vx, p.vz);
  if (inp.crouch && !p.crouch && p.grounded && !p.sliding) {
    if (curSp > C.RUN_SPEED * 1.05) {
      p.sliding = true;
      const k = Math.min(C.SOFT_CAP, curSp * C.SLIDE_BOOST) / curSp;
      p.vx *= k; p.vz *= k;
    }
  }
  if (p.sliding && (!inp.crouch || !p.grounded || Math.hypot(p.vx, p.vz) < C.SLIDE_MIN_SPEED)) p.sliding = false;
  if (inp.crouch) p.crouch = true;
  else if (p.crouch && !blocked(p.x, p.z, p.y, C.STAND_H, mapId)) p.crouch = false;
  const h = p.crouch ? C.CROUCH_H : C.STAND_H;

  // Wish direction (yaw 0 faces -Z)
  const sy = Math.sin(inp.yaw), cy = Math.cos(inp.yaw);
  let wx = -sy * inp.fwd + cy * inp.right;
  let wz = -cy * inp.fwd - sy * inp.right;
  const wl = Math.hypot(wx, wz);
  if (wl > 0) { wx /= wl; wz /= wl; }
  const sprinting = !!inp.sprint && inp.fwd > 0 && p.grounded && !p.crouch && !p.sliding && p.sprint > 0.1;
  if (sprinting) p.sprint = Math.max(0, p.sprint - dt / C.SPRINT_MAX);
  else p.sprint = Math.min(1, p.sprint + C.SPRINT_RECHARGE * dt);
  const wishSpeed = wl > 0 ? (p.crouch ? C.CROUCH_SPEED : C.RUN_SPEED * (sprinting ? C.SPRINT_MULT : 1)) : 0;

  if (inp.jump) {
    const speedFactor = Math.max(0, (curSp - C.RUN_SPEED) / 24);
    p.jumpBuf = Math.max(C.JUMP_BUFFER_MIN, C.JUMP_BUFFER * (1 - speedFactor));
  }

  if (p.grounded) {
    if (p.jumpBuf > 1e-4) {
      const timedHop = p.groundTicks === 0;
      p.vy = C.JUMP_SPEED;
      p.grounded = false;
      p.jumpBuf = 0;
      const sp = Math.hypot(p.vx, p.vz);
      if (timedHop) {
        p.hops++;
        if (sp > 0.1 && sp < C.SOFT_CAP) {
          const k = Math.min(C.SOFT_CAP, sp * C.BHOP_BOOST) / sp;
          p.vx *= k; p.vz *= k;
        }
      } else p.hops = 0;
      p.groundTicks = 0;
    } else {
      p.groundTicks++;
      p.hops = 0;
      const sp = Math.hypot(p.vx, p.vz);
      // Sliding down a ramp: low friction + gravity along the slope
      let slope = null, fr = p.sliding ? C.SLIDE_FRICTION : C.FRICTION;
      if (p.sliding) {
        const ra = rampAt(p.x, p.z, p.y + C.STEP, mapId);
        if (ra && ra.t > 0 && ra.t < 1 && -(p.vx * ra.slopeX + p.vz * ra.slopeZ) > 0) { slope = ra; fr = C.SLIDE_DOWNHILL_FRICTION; }
      }
      if (sp > 0) {
        const ns = Math.max(0, sp - Math.max(sp, C.STOP_SPEED) * fr * dt);
        const k = ns / sp;
        p.vx *= k; p.vz *= k;
      }
      if (slope) {
        const before = Math.hypot(p.vx, p.vz);
        const add = C.GRAVITY * slope.grade * 1.15 * dt;
        p.vx -= slope.slopeX * add; p.vz -= slope.slopeZ * add;
        const after = Math.hypot(p.vx, p.vz);
        const lim = Math.max(C.SOFT_CAP, before);
        if (after > lim) { const k = lim / after; p.vx *= k; p.vz *= k; }
      }
      accelerate(p, wx, wz, wishSpeed, C.GROUND_ACCEL, Infinity, dt);
    }
  }
  if (!p.grounded) {
    p.groundTicks = 0;
    accelerate(p, wx, wz, wishSpeed, C.AIR_ACCEL, C.AIR_CAP, dt);
    p.vy -= C.GRAVITY * dt;
    const sp = Math.hypot(p.vx, p.vz);
    if (sp > C.SOFT_CAP) { const k = (sp - (sp - C.SOFT_CAP) * 1.5 * dt) / sp; p.vx *= k; p.vz *= k; }
  }

  // Horizontal move, per axis so we slide along walls
  // Ramp the player is climbing at the start of the move (feet near its surface, on the sloped part)
  const prev = rampAt(p.x, p.z, p.y + C.STEP + C.RAMP_GLIDE, mapId);
  const prevRamp = prev && prev.t > 0 && prev.t < 1 && p.y - prev.h <= C.STEP ? prev : null;
  const nx = p.x + p.vx * dt;
  if (blocked(nx, p.z, p.y, h, mapId, p.x, p.z)) p.vx = 0; else p.x = nx;
  const nz = p.z + p.vz * dt;
  if (blocked(p.x, nz, p.y, h, mapId, p.x, p.z)) p.vz = 0; else p.z = nz;

  // Cresting the top of a ramp fast: carry the slope's upward velocity off the edge instead of snapping flat
  let launched = false;
  if (prevRamp && rampT(prevRamp.rp, p.x, p.z) >= 1) {
    const up = p.vx * prevRamp.slopeX + p.vz * prevRamp.slopeZ;
    if (up > C.RUN_SPEED + 0.05) {
      p.vy = Math.max(p.vy, up * prevRamp.grade * 0.85);
      p.grounded = false;
      launched = true;
    }
  }

  // Jump pads
  if (p.y < 0.4) for (const pad of M.pads) {
    if (Math.hypot(p.x - pad.x, p.z - pad.z) < pad.r) { p.vy = pad.vy; p.grounded = false; }
  }

  // Vertical move
  let ny = p.y + p.vy * dt;
  if (p.vy > 0) {
    for (const b of M.boxes) {
      if (overlapsXZ(b, p.x, p.z) && b.y0 >= p.y + h - 0.05 && b.y0 < ny + h) { ny = b.y0 - h; p.vy = 0; }
    }
  }
  const g = surfaceHeight(p.x, p.z, p.y + C.STEP, mapId);
  // Ramp surface rose above step height under us (fast uphill / b-hop): ride it instead of clipping through
  const rg = launched ? null : rampAt(p.x, p.z, p.y + C.STEP + C.RAMP_GLIDE, mapId);
  if (rg && rg.h > g && ny < rg.h) {
    p.y = rg.h;
    if (p.vy <= 0) { p.vy = 0; p.grounded = true; }   // groundTicks untouched: a buffered jump still counts as a timed bhop
    else {
      p.vy = Math.max(p.vy, Math.max(0, p.vx * rg.slopeX + p.vz * rg.slopeZ) * rg.grade);
      p.grounded = false;
    }
  } else if (p.vy <= 0 && ny <= g + (p.grounded ? 0.35 : 0)) {
    p.y = g; p.vy = 0; p.grounded = true;
  } else {
    p.y = ny; p.grounded = false;
  }
  if (!p.grounded) p.sliding = false;
  p.jumpBuf = Math.max(0, p.jumpBuf - dt);
  return p;
}
