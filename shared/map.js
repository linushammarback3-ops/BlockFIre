// Shared map definition. Used by the client (rendering + prediction) and the server (spawns/bounds).
// Boxes are solid AABBs (center x,z; size w,d; vertical range y0..y1).
// Ramps are wedges starting at y=0. dir = direction the ramp RISES: 0:+x  1:-x  2:+z  3:-z

export const BOUNDS = 60;

const boxes = [];
const ramps = [];
const box = (x, z, w, d, y0, y1, color = '#8d99a6', tex = 'concrete') => boxes.push({ x, z, w, d, y0, y1, color, tex });
const ramp = (x, z, w, d, h, dir, color = '#c9a66b') => ramps.push({ x, z, w, d, h, dir, color });

// Boundary walls
const W = BOUNDS;
box(0, -W - 1, 2 * W + 4, 2, 0, 12, '#4a525c');
box(0, W + 1, 2 * W + 4, 2, 0, 12, '#4a525c');
box(-W - 1, 0, 2, 2 * W, 0, 12, '#4a525c');
box(W + 1, 0, 2, 2 * W, 0, 12, '#4a525c');

// Central tower: rooftop slab on pillars, ramps up from all four sides
box(0, 0, 18, 18, 5.5, 6, '#6b7280');
for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(sx * 8, sz * 8, 1.5, 1.5, 0, 5.5, '#4b5563');
ramp(15, 0, 12, 5, 6, 1);
ramp(-15, 0, 12, 5, 6, 0);
ramp(0, 15, 5, 12, 6, 3);
ramp(0, -15, 5, 12, 6, 2);
// Rooftop cover
box(-4, -3, 2, 2, 6, 8, '#b07d4f', 'crate');
box(4, 3, 2, 2, 6, 8, '#b07d4f', 'crate');
box(0, 5, 6, 0.6, 6, 8.5, '#9aa0a6');
box(0, -5, 6, 0.6, 6, 8.5, '#9aa0a6');

// Corner platforms (4 m high) with ramps
box(-42, -42, 14, 14, 0, 4, '#7c6f64'); ramp(-30, -42, 10, 5, 4, 1);
box(42, 42, 14, 14, 0, 4, '#7c6f64');   ramp(30, 42, 10, 5, 4, 0);
box(42, -42, 14, 14, 0, 4, '#7c6f64');  ramp(42, -30, 5, 10, 4, 3);
box(-42, 42, 14, 14, 0, 4, '#7c6f64');  ramp(-42, 30, 5, 10, 4, 2);

// Crates (some stacked)
for (const [x, z] of [[-20, 10], [20, -10], [10, 22], [-10, -22], [30, 5], [-30, -5], [5, 35], [-5, -35],
  [35, -20], [-35, 20], [18, -30], [-18, 30], [-12, 12], [12, -12]]) box(x, z, 2, 2, 0, 2, '#b07d4f', 'crate');
box(-20, 10, 1.4, 1.4, 2, 3.2, '#c18f5e', 'crate');
box(30, 5, 1.4, 1.4, 2, 3.2, '#c18f5e', 'crate');
// Concrete walls
box(0, 26, 10, 0.8, 0, 3, '#9aa0a6');
box(0, -26, 10, 0.8, 0, 3, '#9aa0a6');
box(26, 0, 0.8, 10, 0, 3, '#9aa0a6');
box(-26, 0, 0.8, 10, 0, 3, '#9aa0a6');

// Sky bridge (bhop chain): from the SW corner platform (top 4 m) four 4x4 stepping stones rising 1 m each.
// Gaps are 3 m, reachable with a normal run-jump and trivial with a chained bhop. Last stone holds a hot loot crate.
[[-28, 5], [-21, 6], [-14, 7], [-7, 8]].forEach(([x, top]) => box(x, -48, 4, 4, top - 1, top, '#5b6f8a', 'metal'));

// Loot crates (server-synced). tier 1 = better rarity odds. y = floor/platform height under the crate.
// Loot crates (server-synced). tier 1 = better rarity odds. y = floor/platform height under the crate.
const lootCrates = [
  { x: 0, y: 6, z: 0, tier: 1 },                                                       // central tower rooftop
  { x: -42, y: 4, z: -42, tier: 1 }, { x: 42, y: 4, z: 42, tier: 1 },                  // 2 opposite corner platforms
  { x: -7, y: 8, z: -48, tier: 1 },                                                    // end of the sky bridge
  { x: 0, y: 0, z: -40, tier: 0 }, { x: 0, y: 0, z: 40, tier: 0 },                     // 2 ground level
].map((c, id) => ({ id, ...c }));


// Jump pads: launch velocity vy (m/s)
const pads = [[24, 24], [-24, -24], [24, -24], [-24, 24]].map(([x, z]) => ({ x, z, r: 2.2, vy: 17 }));

const spawns = [[-50, 0], [50, 0], [0, -52], [0, 52], [-30, -12], [30, 12], [12, -34], [-12, 34]]
  .map(([x, z]) => ({ x, y: 0, z }));

export const MAP = { BOUNDS, boxes, ramps, pads, spawns, lootCrates };
