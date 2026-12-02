// Shared map definitions (Phase 7: multi-map). Used by the client (rendering + prediction) and the server (spawns/bounds/loot).
// A map is plain data: { id, name, BOUNDS, boxes, ramps, pads, spawns, lootCrates, corridor, symmetric, theme }.
// Boxes are solid AABBs (center x,z; size w,d; vertical range y0..y1).
// Ramps are wedges starting at y=0. dir = direction the ramp RISES: 0:+x  1:-x  2:+z  3:-z
//
// Every physics / raycast function in shared/movement.js + shared/combat.js takes an optional trailing `mapId`; when it is omitted
// they use the ACTIVE map (setActiveMap). The server passes the id explicitly; the client calls setActiveMap() on init / roundStart
// so prediction, tracers and debris follow whichever arena the round is played on.
//
// Both maps keep the invariant that the base floor is y = 0 (the ground plane in rayWorld / surfaceHeight); "sunken" areas are
// built as a raised deck with a hole, never as negative floor.

// ---------------------------------------------------------------------------------------------------------------------
// Builder kit: wall / house / tower helpers that emit through the supplied box() and ramp() sinks (so a map can mirror them).
// ---------------------------------------------------------------------------------------------------------------------
function kit(box, ramp) {
  const T = 0.4;                    // outer wall thickness
  const DOOR_W = 3.6, DOOR_H = 3.4; // doorways: >= 3.5 wide, >= 3.2 tall so the third-person camera never clips
  const SLAB = '#6f7782', PARA = '#8a919b', INNER = '#a39b90';

  // Straight wall made of boxes. axis 'x' runs along x, 'z' along z; (x, z) is the wall centre, len its length.
  // openings: [{ c: offset from centre along the wall, w: width, a: opening bottom y, b: opening top y }]
  function wall(x, z, len, axis, y0, y1, openings = [], color = '#9aa0a6', tex = 'concrete', th = T) {
    const seg = (s0, s1, a, b) => {
      if (s1 - s0 < 0.01 || b - a < 0.01) return;
      const c = (s0 + s1) / 2, l = s1 - s0;
      if (axis === 'x') box(x + c, z, l, th, a, b, color, tex); else box(x, z + c, th, l, a, b, color, tex);
    };
    let cur = -len / 2;
    for (const o of [...openings].sort((p, q) => p.c - q.c)) {
      const l = o.c - o.w / 2, r = o.c + o.w / 2;
      seg(cur, l, y0, y1); seg(l, r, y0, o.a); seg(l, r, o.b, y1);
      cur = Math.max(cur, r);
    }
    seg(cur, len / 2, y0, y1);
  }

  // Door (optional) + two window openings (sill y0+1.1, header y0+2.5) for one wall side of a storey starting at y0.
  function openingsFor(len, y0, kind) {
    const out = [], wx = len / 2 - 2.6;
    if (kind === 'door') out.push({ c: 0, w: DOOR_W, a: y0, b: y0 + DOOR_H });
    for (const s of [-1, 1]) out.push({ c: s * wx, w: 2.2, a: y0 + 1.1, b: y0 + 2.5 });
    return out;
  }

  // Four outer walls of one storey. kinds = { n, s, e, w } each 'door' | 'win' | 'solid'. n = -z, s = +z, e = +x, w = -x.
  function shell(cx, cz, w, d, y0, y1, kinds, color) {
    const o = (side, len) => (kinds[side] === 'solid' ? [] : openingsFor(len, y0, kinds[side]));
    wall(cx, cz - d / 2, w, 'x', y0, y1, o('n', w), color);
    wall(cx, cz + d / 2, w, 'x', y0, y1, o('s', w), color);
    wall(cx - w / 2, cz, d - T, 'z', y0, y1, o('w', d - T), color);
    wall(cx + w / 2, cz, d - T, 'z', y0, y1, o('e', d - T), color);
  }

  // Waist-high rooftop wall around a slab (W x D). gapSide leaves a 5.4 m opening where the ramp arrives.
  function parapet(cx, cz, W, D, y, gapSide, h = 1.1) {
    const th = 0.3, ops = (s) => (s === gapSide ? [{ c: 0, w: 5.4, a: y, b: y + h }] : []);
    wall(cx, cz - D / 2 + th / 2, W, 'x', y, y + h, ops('n'), PARA, 'concrete', th);
    wall(cx, cz + D / 2 - th / 2, W, 'x', y, y + h, ops('s'), PARA, 'concrete', th);
    wall(cx - W / 2 + th / 2, cz, D - 2 * th, 'z', y, y + h, ops('w'), PARA, 'concrete', th);
    wall(cx + W / 2 - th / 2, cz, D - 2 * th, 'z', y, y + h, ops('e'), PARA, 'concrete', th);
  }

  // Exterior ramp on one side of a building, rising toward the wall until it meets the slab top (height h, slope 0.5).
  function sideRamp(cx, cz, w, d, side, h, width = 5) {
    const L = h * 2, W = w + T, D = d + T;
    if (side === 'e') ramp(cx + W / 2 + L / 2, cz, L, width, h, 1);
    else if (side === 'w') ramp(cx - W / 2 - L / 2, cz, L, width, h, 0);
    else if (side === 's') ramp(cx, cz + D / 2 + L / 2, width, L, h, 3);
    else ramp(cx, cz - D / 2 - L / 2, width, L, h, 2);
  }

  // Interior partition (with a doorway) + two corner crates for cover.
  function interior(cx, cz, w, d, top) {
    wall(cx + 0.18 * w, cz, d - T, 'z', 0, top, [{ c: 2.5, w: DOOR_W, a: 0, b: DOOR_H }], INNER, 'concrete', 0.3);
    box(cx - w / 2 + 1.6, cz + d / 2 - 1.6, 2, 2, 0, 2, '#b07d4f', 'crate');
    box(cx + w / 2 - 1.6, cz - d / 2 + 1.6, 2, 2, 0, 2, '#b07d4f', 'crate');
  }

  // Single-storey house: hollow, doorway(s), windows, flat roof at y 4.7 reached by an exterior ramp.
  function house(cx, cz, w, d, { doors = [], ramp: rs = 's', color = '#b9b2a6' } = {}) {
    const kinds = { n: 'win', s: 'win', e: 'win', w: 'win' };
    for (const s of doors) kinds[s] = 'door';
    shell(cx, cz, w, d, 0, 4.2, kinds, color);
    interior(cx, cz, w, d, 4.2);
    box(cx, cz, w + T, d + T, 4.2, 4.7, SLAB);
    parapet(cx, cz, w + T, d + T, 4.7, rs);
    sideRamp(cx, cz, w, d, rs, 4.7);
  }

  // Two-storey compound: ground floor, 2nd floor at y 4.5 (ramp through an upper doorway), roof at y 9.0 (long ramp).
  function twoStoryHouse(cx, cz, w, d, { door = 's', floorRamp = 'w', roofRamp = 'n', color = '#b3aca0' } = {}) {
    const low = { n: 'win', s: 'win', e: 'win', w: 'win' }, up = { n: 'win', s: 'win', e: 'win', w: 'win' };
    low[door] = 'door'; up[floorRamp] = 'door';
    shell(cx, cz, w, d, 0, 4.0, low, color);
    interior(cx, cz, w, d, 4.0);
    box(cx, cz, w + T, d + T, 4.0, 4.5, SLAB);                         // 2nd floor slab
    shell(cx, cz, w, d, 4.5, 8.5, up, '#a89f92');
    box(cx - 4, cz + 3, 2, 2, 4.5, 6.5, '#b07d4f', 'crate');           // upstairs cover
    box(cx + 4, cz - 3, 2, 2, 4.5, 6.5, '#b07d4f', 'crate');
    box(cx, cz, w + T, d + T, 8.5, 9.0, SLAB);                         // roof slab
    parapet(cx, cz, w + T, d + T, 9.0, roofRamp);
    sideRamp(cx, cz, w, d, floorRamp, 4.5);
    sideRamp(cx, cz, w, d, roofRamp, 9.0);
  }

  // Sniper watchtower: square deck on four pillars at height `top`, waist-high wall, long ramp up from `side`.
  function tower(cx, cz, size, top, side) {
    box(cx, cz, size, size, top - 0.5, top, '#6b7280', 'metal');
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(cx + sx * (size / 2 - 1), cz + sz * (size / 2 - 1), 1.5, 1.5, 0, top - 0.5, '#4b5563');
    parapet(cx, cz, size, size, top, side);
    sideRamp(cx, cz, size - T, size - T, side, top);
  }

  return { T, DOOR_W, DOOR_H, SLAB, PARA, INNER, wall, openingsFor, shell, parapet, sideRamp, interior, house, twoStoryHouse, tower };
}

// ---------------------------------------------------------------------------------------------------------------------
// Map 1: "compound" (the original 270 m arena, unchanged geometry)
// ---------------------------------------------------------------------------------------------------------------------
function buildCompound() {
  const BOUNDS = 135;   // 270 m x 270 m arena
  const boxes = [];
  const ramps = [];
  const box = (x, z, w, d, y0, y1, color = '#8d99a6', tex = 'concrete') => boxes.push({ x, z, w, d, y0, y1, color, tex });
  const ramp = (x, z, w, d, h, dir, color = '#c9a66b') => ramps.push({ x, z, w, d, h, dir, color });
  const { wall, house, twoStoryHouse, tower } = kit(box, ramp);

  // Boundary walls
  const W = BOUNDS;
  box(0, -W - 1, 2 * W + 4, 2, 0, 16, '#4a525c');
  box(0, W + 1, 2 * W + 4, 2, 0, 16, '#4a525c');
  box(-W - 1, 0, 2, 2 * W, 0, 16, '#4a525c');
  box(W + 1, 0, 2, 2 * W, 0, 16, '#4a525c');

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


  // Houses (4 single-storey, 4 two-storey compounds)
  house(85, 35, 14, 12, { doors: ['w'], ramp: 's' });
  house(-85, -35, 14, 12, { doors: ['e'], ramp: 'n' });
  house(35, -95, 14, 12, { doors: ['s'], ramp: 'e' });
  house(-35, 95, 14, 12, { doors: ['n'], ramp: 'w' });
  twoStoryHouse(95, -85, 16, 14, { door: 's', floorRamp: 'w', roofRamp: 'n' });
  twoStoryHouse(-95, 85, 16, 14, { door: 'n', floorRamp: 'e', roofRamp: 's' });
  twoStoryHouse(-100, -95, 16, 14, { door: 'n', floorRamp: 's', roofRamp: 'e' });
  twoStoryHouse(100, 95, 16, 14, { door: 'e', floorRamp: 'n', roofRamp: 'w' });

  // Sniper watchtowers (deck at 8.5 m)
  tower(-115, -10, 10, 8.5, 'e');
  tower(20, 118, 10, 8.5, 'n');
  tower(-15, -118, 10, 8.5, 's');

  // Tall concrete compound walls (4.5-7 m high, 14-24 m long): break the long sightlines
  const cwall = (x, z, len, axis, h, color = '#8f98a3') => (axis === 'x' ? box(x, z, len, 1, 0, h, color) : box(x, z, 1, len, 0, h, color));
  cwall(70, -45, 20, 'z', 6.5);   cwall(-70, 45, 20, 'z', 6.5);
  cwall(60, 100, 24, 'x', 5);     cwall(-60, -100, 24, 'x', 5);
  cwall(0, 70, 18, 'x', 4.5);     cwall(0, -70, 18, 'x', 4.5);
  cwall(-70, -5, 14, 'z', 5.5);   cwall(80, -10, 16, 'z', 5.5);
  cwall(112, 60, 16, 'x', 7);     cwall(-112, -55, 16, 'x', 7);
  cwall(35, 60, 14, 'x', 4.5);    cwall(-35, -60, 14, 'x', 4.5);

  // Shipping containers (12 x 2.6 x 2.6), stacked 1-2 high
  const container = (x, z, axis, levels, color) => {
    for (let i = 0; i < levels; i++) box(x, z, axis === 'x' ? 12 : 2.6, axis === 'x' ? 2.6 : 12, i * 2.6, (i + 1) * 2.6, color, 'metal');
  };
  container(108, 20, 'z', 2, '#b5533c');   container(111.5, 20, 'z', 1, '#3c6eb5');   ramp(115.4, 20, 5.2, 4, 2.6, 1);
  container(-108, -32, 'z', 2, '#3c8f6a'); container(-111.5, -32, 'z', 1, '#c9a23a'); ramp(-115.4, -32, 5.2, 4, 2.6, 0);
  container(65, 25, 'x', 1, '#3c6eb5');    ramp(56.4, 25, 5.2, 4, 2.6, 0);
  container(-65, -25, 'x', 2, '#b5533c');
  container(45, 75, 'z', 2, '#c9a23a');    container(-45, -75, 'z', 2, '#3c8f6a');
  container(0, 100, 'x', 1, '#b5533c');    container(0, -100, 'x', 2, '#3c6eb5');
  container(100, -45, 'x', 2, '#3c8f6a');  container(-100, 45, 'x', 2, '#c9a23a');

  // Large crate clusters (3 crates + 1 stacked)
  const cluster = (x, z) => {
    for (const [dx, dz] of [[0, 0], [2.2, 0], [1.1, 2.2]]) box(x + dx, z + dz, 2, 2, 0, 2, '#b07d4f', 'crate');
    box(x + 1.1, z + 2.2, 1.4, 1.4, 2, 3.2, '#c18f5e', 'crate');
  };
  for (const [x, z] of [[75, -70], [-75, 70], [60, -110], [-60, 110], [118, -110], [-118, 110], [30, -45], [-30, 45]]) cluster(x, z);


  // Loot crates (server-synced). tier 1 = better rarity odds. y = floor/platform height under the crate.
  // Keep every crate >= 3 m from roof / platform edges so spawned loot never falls off.
  const lootCrates = [
    { x: 0, y: 6, z: 0, tier: 1 },                                                       // central tower rooftop
    { x: -42, y: 4, z: -42, tier: 1 }, { x: 42, y: 4, z: 42, tier: 1 },                  // 2 opposite corner platforms
    { x: -7, y: 8, z: -48, tier: 1 },                                                    // end of the sky bridge
    { x: 0, y: 0, z: -40, tier: 0 }, { x: 0, y: 0, z: 40, tier: 0 },                     // 2 ground level
    { x: 80.8, y: 0, z: 32, tier: 0 },                                                   // house (85, 35) interior
    { x: -89.2, y: 0, z: -38, tier: 0 },                                                 // house (-85, -35) interior
    { x: 35, y: 4.7, z: -95, tier: 1 },                                                  // house (35, -95) rooftop
    { x: -35, y: 4.7, z: 95, tier: 0 },                                                  // house (-35, 95) rooftop
    { x: 95, y: 4.5, z: -85, tier: 1 },                                                  // compound (95, -85) 2nd floor
    { x: -95, y: 9, z: 85, tier: 1 },                                                    // compound (-95, 85) rooftop
    { x: -104.8, y: 0, z: -98, tier: 0 },                                                // compound (-100, -95) ground floor
    { x: -115, y: 8.5, z: -10, tier: 1 },                                                // west watchtower deck
  ].map((c, id) => ({ id, ...c }));


  // Jump pads: launch velocity vy (m/s). 4 inner pads + 4 outer pads for fast traversal of the big map.
  const pads = [[24, 24], [-24, -24], [24, -24], [-24, 24], [65, 65], [-65, -65], [65, -65], [-65, 65]]
    .map(([x, z]) => ({ x, z, r: 2.2, vy: 17 }));

  const spawns = [[-50, 0], [50, 0], [0, -52], [0, 52], [-30, -12], [30, 12], [12, -34], [-12, 34],
    [72, 22], [-72, -22], [22, 78], [-22, -78], [95, 60], [-95, -60], [62, -88], [-62, 88],
    [120, -58], [-120, 58], [0, -90], [0, 90]]
    .map(([x, z]) => ({ x, y: 0, z }));


  return {
    id: 'compound', name: 'Compound', BOUNDS, boxes, ramps, pads, spawns, lootCrates,
    corridor: { x: 50, z0: -20, z1: 0 },     // always-empty strip used by the scripted tests (stand at x = 50, z in [-20, 0])
    symmetric: false, theme: { ground: '#ffffff' },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Map 2: "symmetry" (Twin Bridges). 160 m x 160 m, mirrored on BOTH axes: author the (+x, +z) quadrant once, box()/ramp()/pad()/
// spawn()/crate() mirror it into all four quadrants (ramp directions + red/blue accent colours are flipped for you; objects that sit
// on an axis are de-duplicated). Blue base = +z (south), Red base = -z (north).
//   * two base "hangars" (roof slab on pillars at y 4.5, team spawn clusters underneath, ramps + side ramps up to the roof)
//   * two catwalks ("twin bridges", x = +-32, y 4.5) joining the two roofs across the whole map, with a mid-bridge ramp
//   * central sunken pit: 24 x 24 m floor at y 0 inside a 3 m deck ring; two ground-level lanes (x in [-2.5, 2.5]) lead in from the
//     bases, 4 jump pads at the pit walls throw you out onto the deck / bridges
//   * sniper perches on the two flanks (x = +-66, deck 7.5 m, a long ramp from each end)
//   * 9 loot crates: 5 hot (2 perches, 2 bridge midpoints, pit centre) + 4 normal (2 roofs, 2 flank ground)
// Open test corridor: x = 50, z in [-20, 20] (nothing solid within +-4 m of it).
// ---------------------------------------------------------------------------------------------------------------------
function buildSymmetry() {
  const BOUNDS = 80;
  const RED = '#b5533c', BLUE = '#3c6eb5';
  const boxes = [], ramps = [], pads = [], spawns = [], lootCrates = [];
  const seen = new Set();
  const once = (k) => (seen.has(k) ? false : (seen.add(k), true));
  const nz = (v) => (v === 0 ? 0 : v);                                   // no -0 in the data
  const flipC = (c, b) => (b < 0 ? (c === BLUE ? RED : c === RED ? BLUE : c) : c);
  const flipDir = (d, a, b) => { if (a < 0) d = d === 0 ? 1 : d === 1 ? 0 : d; if (b < 0) d = d === 2 ? 3 : d === 3 ? 2 : d; return d; };
  const Q = [[1, 1], [-1, 1], [1, -1], [-1, -1]];

  const box = (x, z, w, d, y0, y1, color = '#8d99a6', tex = 'concrete') => {
    for (const [a, b] of Q) {
      const e = { x: nz(a * x), z: nz(b * z), w, d, y0, y1, color: flipC(color, b), tex };
      if (once(`b|${e.x}|${e.z}|${w}|${d}|${y0}|${y1}`)) boxes.push(e);
    }
  };
  const ramp = (x, z, w, d, h, dir, color = '#c9a66b') => {
    for (const [a, b] of Q) {
      const e = { x: nz(a * x), z: nz(b * z), w, d, h, dir: flipDir(dir, a, b), color: flipC(color, b) };
      if (once(`r|${e.x}|${e.z}|${w}|${d}|${h}|${e.dir}`)) ramps.push(e);
    }
  };
  const pad = (x, z) => { for (const [a, b] of Q) { const e = { x: nz(a * x), z: nz(b * z), r: 2.2, vy: 17 }; if (once(`p|${e.x}|${e.z}`)) pads.push(e); } };
  const spawn = (x, z) => { for (const [a, b] of Q) { const e = { x: nz(a * x), y: 0, z: nz(b * z) }; if (once(`s|${e.x}|${e.z}`)) spawns.push({ ...e, team: e.z > 0 ? 'blue' : 'red' }); } };
  const crate = (x, y, z, tier) => { for (const [a, b] of Q) { const e = { x: nz(a * x), y, z: nz(b * z), tier }; if (once(`c|${e.x}|${e.z}`)) lootCrates.push(e); } };
  const { wall } = kit(box, ramp);

  const DECK = '#7b838c', SLAB = '#6f7782', PARA = '#8a919b', PILL = '#4b5563', CRATE = '#b07d4f', WALLC = '#9aa0a6';

  // Boundary walls (each is mirrored onto its opposite side)
  box(0, BOUNDS + 1, 2 * BOUNDS + 4, 2, 0, 16, '#4a525c');
  box(BOUNDS + 1, 0, 2, 2 * BOUNDS, 0, 16, '#4a525c');

  // ---- central sunken pit: deck ring (3 m) around a 24 x 24 m pit floor at y = 0 ----
  box(12.25, 17, 19.5, 10, 0, 3, DECK);                 // N / S strips, leaving a 5 m ground-level lane at x in [-2.5, 2.5]
  box(17, 0, 10, 24, 0, 3, DECK);                       // E / W strips
  ramp(25, 6, 6, 4, 3, 1);                              // deck ramps from the flanks (E / W)
  ramp(12, 25, 4, 6, 3, 3);                             // deck ramps from the bases (N / S)
  box(17, 17, 2, 2, 3, 5, CRATE, 'crate'); box(17, 0, 2, 2, 3, 5, CRATE, 'crate');   // deck cover
  pad(9.6, 5);                                          // 4 pads against the pit walls: air-strafe out onto the deck / bridges

  // ---- the twin bridges: catwalks at x = +-32, deck y 4.5, joining the two roofs ----
  box(32, 0, 4, 112, 4.0, 4.5, SLAB, 'metal');
  for (const z of [14, 34]) box(32, z, 1.5, 1.5, 0, 4.0, PILL);
  for (const [a, b] of [[3, 12], [16, 28], [32, 44], [48, 54]]) for (const x of [30.15, 33.85]) wall(x, (a + b) / 2, b - a, 'z', 4.5, 5.6, [], PARA, 'concrete', 0.3);   // low rails with jump-through gaps
  ramp(38.5, 0, 9, 4, 4.5, 1);                          // mid-bridge access ramp from the flank

  // ---- base hangar (blue = +z): roof z 56..80 / x -38..38 at y 4.5 on pillars, spawns + cover underneath ----
  box(0, 68, 76, 24, 4.0, 4.5, SLAB);
  for (const [x, z] of [[12, 60], [24, 60], [36, 60], [12, 76], [24, 76], [36, 76], [24, 68]]) box(x, z, 1.5, 1.5, 0, 4.0, PILL);
  const gap = (c, w) => ({ c, w, a: 4.5, b: 5.6 });
  wall(0, 56.15, 76, 'x', 4.5, 5.6, [gap(-32, 4.6), gap(-20, 5.4), gap(-8, 5.4), gap(8, 5.4), gap(20, 5.4), gap(32, 4.6)], PARA, 'concrete', 0.3);   // front parapet (gaps at ramps + bridges)
  wall(0, 79.85, 76, 'x', 4.5, 5.6, [], PARA, 'concrete', 0.3);                                         // back parapet
  wall(37.85, 68, 24, 'z', 4.5, 5.6, [gap(0, 5.4)], PARA, 'concrete', 0.3);                              // side parapet (gap at the side ramp)
  ramp(8, 51.5, 5, 9, 4.5, 2, BLUE); ramp(20, 51.5, 5, 9, 4.5, 2, BLUE);                              // front ramps up to the roof
  ramp(42.5, 68, 9, 5, 4.5, 1, BLUE);                                                                   // side ramp up to the roof
  box(0, 78.8, 12, 1, 4.5, 10, BLUE, 'metal');                                                          // team banner wall (cover + readability)
  box(14, 74, 2, 2, 4.5, 6.5, CRATE, 'crate'); box(28, 62, 2, 2, 4.5, 6.5, CRATE, 'crate');            // roof cover
  box(0, 73, 6, 0.6, 4.5, 5.9, PARA); box(0, 63, 6, 0.6, 4.5, 5.9, PARA);
  box(16, 66, 2, 2, 0, 2, CRATE, 'crate'); box(30, 68, 2, 2, 0, 2, CRATE, 'crate');                    // ground-floor cover under the roof
  spawn(0, 66); spawn(10, 72); spawn(10, 62); spawn(22, 66);                                            // team spawn cluster: 7 per base

  // ---- sniper perches on the flanks (deck 7.5 m, ramp from both ends) ----
  {
    const cx = 66, top = 7.5, size = 8;
    box(cx, 0, size, size, top - 0.5, top, '#6b7280', 'metal');
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(cx + sx * (size / 2 - 1), sz * (size / 2 - 1), 1.5, 1.5, 0, top - 0.5, PILL);
    wall(cx, size / 2 - 0.15, size, 'x', top, top + 1.1, [{ c: 0, w: 5.4, a: top, b: top + 1.1 }], PARA, 'concrete', 0.3);   // N / S parapets with a ramp gap
    for (const sx of [-1, 1]) wall(cx + sx * (size / 2 - 0.15), 0, size - 0.6, 'z', top, top + 1.1, [], PARA, 'concrete', 0.3);
    ramp(cx, size / 2 + top, 5, top * 2, top, 3);       // long ramp (slope 0.5) rising toward the deck from both ends
  }

  // ---- ground cover / sightline breakers (all >= 4 m away from the test corridor) ----
  box(0, 40, 6, 0.8, 0, 3, WALLC);                      // lane divider in front of each base
  box(10, 34, 2, 2, 0, 2, CRATE, 'crate'); box(12.2, 34, 2, 2, 0, 2, CRATE, 'crate');
  box(22, 38, 8, 0.6, 0, 1.4, PARA);
  box(40, 30, 2, 2, 0, 2, CRATE, 'crate'); box(42.2, 30, 2, 2, 0, 2, CRATE, 'crate'); box(41.1, 30, 1.4, 1.4, 2, 3.2, '#c18f5e', 'crate');
  box(58, 24, 0.8, 10, 0, 4, WALLC);
  box(40, 14, 2.6, 12, 0, 2.6, '#c9a23a', 'metal');     // shipping container

  // ---- loot (9 crates; every pair is a mirror image, the pit crate is the only unique one) ----
  crate(66, 7.5, 0, 1);                                 // perch decks (hot)
  crate(32, 4.5, 0, 1);                                 // bridge midpoints (hot)
  crate(0, 0, 0, 1);                                    // pit centre (hot)
  crate(0, 4.5, 68, 0);                                 // roofs
  crate(46, 0, 0, 0);                                   // flank ground

  // ---- jump pads / spawns are mirrored by pad() / spawn() above ----
  return {
    id: 'symmetry', name: 'Twin Bridges', BOUNDS, boxes, ramps, pads, spawns,
    lootCrates: lootCrates.map((c, id) => ({ id, ...c })),
    corridor: { x: 50, z0: -20, z1: 20 },
    symmetric: true, theme: { ground: '#c4ccd4' },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Registry + active map
// ---------------------------------------------------------------------------------------------------------------------
export const MAPS = { compound: buildCompound(), symmetry: buildSymmetry() };
export const MAP_ORDER = Object.keys(MAPS);                 // rotation order
export const DEFAULT_MAP_ID = 'compound';
export const MAP_LIST = MAP_ORDER.map((id) => ({ id, name: MAPS[id].name }));
export const isMapId = (id) => typeof id === 'string' && Object.prototype.hasOwnProperty.call(MAPS, id);

let activeId = DEFAULT_MAP_ID;
export let MAP = MAPS[activeId];                            // live binding: always the active map
export const getActiveMapId = () => activeId;
export function setActiveMap(id) {
  if (!isMapId(id)) return false;
  activeId = id; MAP = MAPS[id];
  return true;
}
// Resolve an optional map id (undefined / unknown -> the active map). Used by every shared physics function.
export const getMap = (id) => (isMapId(id) ? MAPS[id] : MAP);
