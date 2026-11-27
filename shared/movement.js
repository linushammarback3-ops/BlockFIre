// Source-engine-style movement: ground friction, air strafing, SKILL-BASED manual bhop, soft speed cap.
// Pure functions, no dependencies, so the same code can run on the client (prediction)
// and later on the server (authoritative validation).
import { MAP } from './map.js';

export const C = {
  TICK: 1 / 60,
  RADIUS: 0.4,
  STAND_H: 1.8,
  CROUCH_H: 1.1,
  STEP: 0.55,          // max step-up (also lets us walk up ramps)
  RUN_SPEED: 8,
  CROUCH_SPEED: 4,
  GROUND_ACCEL: 10,
  FRICTION: 6,
  STOP_SPEED: 2,
  AIR_ACCEL: 14,
  AIR_CAP: 0.9,        // Source "30 units" wish-speed cap in air: the heart of air strafing
  GRAVITY: 25,
  JUMP_SPEED: 8.5,
  BHOP_BOOST: 1.03,    // small boost per successful bhop...
  SOFT_CAP: 16,        // ...until this speed; above it we bleed speed slowly
  JUMP_BUFFER: 0.11,   // grace window (s): a jump press this long BEFORE touchdown still counts
  SPRINT_MULT: 1.35,
  SPRINT_MAX: 1.8,
  SPRINT_RECHARGE: 0.6,
  SLIDE_BOOST: 1.15,
  SLIDE_FRICTION: 1.8,
  SLIDE_MIN_SPEED: 4.5,
};

export function createPlayerState(x = 0, y = 0, z = 0) {
  // jumpBuf: seconds left on a buffered jump press. groundTicks: consecutive ticks spent on the ground
  // (0 = we only just landed). hops: current successful-bhop streak (HUD feedback only).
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

function overlapsXZ(b, x, z) {
  return Math.abs(x - b.x) < b.w / 2 + C.RADIUS && Math.abs(z - b.z) < b.d / 2 + C.RADIUS;
}

// Highest walkable surface at (x,z) that is not above maxY.
export function surfaceHeight(x, z, maxY) {
  let g = 0;
  for (const b of MAP.boxes) if (b.y1 <= maxY && b.y1 > g && overlapsXZ(b, x, z)) g = b.y1;
  for (const r of MAP.ramps) { const h = rampHeight(r, x, z); if (h >= 0 && h <= maxY && h > g) g = h; }
  return g;
}

// Would a player with feet at y and given height be inside a wall at (x,z)?
function blocked(x, z, y, height) {
  const top = y + C.STEP;
  for (const b of MAP.boxes) if (b.y1 > top && b.y0 < y + height && overlapsXZ(b, x, z)) return true;
  for (const r of MAP.ramps) if (rampHeight(r, x, z) > top) return true;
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

// input: { fwd: -1..1, right: -1..1, jump: bool, crouch: bool, yaw: radians }
// jump is an EDGE: true only for the single tick in which Space / wheel-down was pressed. Holding the
// key must NOT keep it true (the client is responsible for that). Each press is buffered for
// C.JUMP_BUFFER seconds, so pressing slightly before touchdown still jumps on the first grounded tick.
export function stepPlayer(p, inp, dt = C.TICK) {
  if (inp.crouch && !p.crouch && p.grounded && !p.sliding) {
    const sp0 = Math.hypot(p.vx, p.vz);
    if (sp0 > C.RUN_SPEED * 1.05) {
      p.sliding = true;
      const k = Math.min(C.SOFT_CAP, sp0 * C.SLIDE_BOOST) / sp0;
      p.vx *= k; p.vz *= k;
    }
  }
  if (p.sliding && (!inp.crouch || !p.grounded || Math.hypot(p.vx, p.vz) < C.SLIDE_MIN_SPEED)) p.sliding = false;
  if (inp.crouch) p.crouch = true;
  else if (p.crouch && !blocked(p.x, p.z, p.y, C.STAND_H)) p.crouch = false;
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

  if (inp.jump) p.jumpBuf = C.JUMP_BUFFER;            // discrete press -> (re)arm the grace window

  if (p.grounded) {
    if (p.jumpBuf > 1e-4) {
      // Jump executes BEFORE friction, so no friction is applied on this tick.
      // groundTicks === 0 means we jumped on the very first grounded tick = a timed bhop.
      const timedHop = p.groundTicks === 0;
      p.vy = C.JUMP_SPEED;
      p.grounded = false;
      p.jumpBuf = 0;
      const sp = Math.hypot(p.vx, p.vz);
      if (timedHop) {
        p.hops++;
        if (sp > 0.1 && sp < C.SOFT_CAP) {            // BHOP_BOOST only on a successful hop, up to SOFT_CAP
          const k = Math.min(C.SOFT_CAP, sp * C.BHOP_BOOST) / sp;
          p.vx *= k; p.vz *= k;
        }
      } else p.hops = 0;                               // plain jump from a standstill / after friction: no boost
      p.groundTicks = 0;
    } else {
      // Missed the window (or just walking): normal ground friction right away -> speed decays to run speed.
      p.groundTicks++;
      p.hops = 0;
      const sp = Math.hypot(p.vx, p.vz);
      if (sp > 0) {
        const ns = Math.max(0, sp - Math.max(sp, C.STOP_SPEED) * (p.sliding ? C.SLIDE_FRICTION : C.FRICTION) * dt);
        const k = ns / sp;
        p.vx *= k; p.vz *= k;
      }
      accelerate(p, wx, wz, wishSpeed, C.GROUND_ACCEL, Infinity, dt);
    }
  }
  if (!p.grounded) {
    p.groundTicks = 0;
    accelerate(p, wx, wz, wishSpeed, C.AIR_ACCEL, C.AIR_CAP, dt); // air strafing
    p.vy -= C.GRAVITY * dt;
    const sp = Math.hypot(p.vx, p.vz);
    if (sp > C.SOFT_CAP) { const k = (sp - (sp - C.SOFT_CAP) * 1.5 * dt) / sp; p.vx *= k; p.vz *= k; }
  }

  // Horizontal move, per axis so we slide along walls
  const nx = p.x + p.vx * dt;
  if (blocked(nx, p.z, p.y, h)) p.vx = 0; else p.x = nx;
  const nz = p.z + p.vz * dt;
  if (blocked(p.x, nz, p.y, h)) p.vz = 0; else p.z = nz;

  // Jump pads
  if (p.y < 0.4) for (const pad of MAP.pads) {
    if (Math.hypot(p.x - pad.x, p.z - pad.z) < pad.r) { p.vy = pad.vy; p.grounded = false; }
  }

  // Vertical move
  let ny = p.y + p.vy * dt;
  if (p.vy > 0) {
    for (const b of MAP.boxes) {
      if (overlapsXZ(b, p.x, p.z) && b.y0 >= p.y + h - 0.05 && b.y0 < ny + h) { ny = b.y0 - h; p.vy = 0; }
    }
  }
  const g = surfaceHeight(p.x, p.z, p.y + C.STEP);
  if (p.vy <= 0 && ny <= g + (p.grounded ? 0.35 : 0)) { // snap to ground / down ramps
    p.y = g; p.vy = 0; p.grounded = true;
  } else {
    p.y = ny; p.grounded = false;
  }
  if (!p.grounded) p.sliding = false;
  p.jumpBuf = Math.max(0, p.jumpBuf - dt);              // grace window runs down every tick
  return p;
}
