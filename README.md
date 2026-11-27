# Blockfire (Phase 4)

3D third-person PvP looter shooter. Three.js client, Node + Express + Socket.io server. PvP only, no AI.

## Run locally
```
npm install
npm start
```
Open http://localhost:3000 in two windows, click Play in each. `npm test` runs the dependency-free test suite (no install needed).

## Controls
WASD move · Mouse aim · LMB fire · RMB aim (hold RMB with the Marksman Rifle to scope) · R reload · Space / Wheel-down jump (manual bhop, no auto-bhop)
1/2/3 or Wheel-up swap weapon · E open crate / pick up weapon · G drop weapon · Tab scoreboard
Shift/C crouch · K/Backspace unstuck · Esc free mouse

## Weapons
Sidearm (pistol) · Assault Rifle · Pump Shotgun · **Submachine Gun** (very fast, tight spread while moving, strong up close, steep falloff) · **Marksman Rifle** (one-shot headshots, slow bolt, deep scope zoom).
Rarity: Common (white), Rare (blue), Epic (purple), Legendary (gold, gold tracers).

## Match flow
Rounds last 5 minutes or until someone reaches 15 kills. A winner / podium screen (top 3) shows for 8 s, then scores reset, everyone respawns, floor loot is cleared and all crates refill.
Kill-streak banners: Double Kill, Triple Kill (kills within 4 s), Rampage (5 streak), Unstoppable (8, 11, 14 streak).
Top-edge compass shows closed loot crates (cyan = normal, gold = hot tier-1). A soft chime plays when an Epic/Legendary weapon appears nearby.

## Loot
- 6 server-synced loot crates (rooftop, corner platforms, sky bridge = "hot" tier; ground = normal tier).
- Walk over a crate (or press E) to open it. It respawns 30-45 s later.
- Weapons need E to pick up (swaps with the weapon in hand when all 3 slots are full). Shield cells, medkits and ammo packs are picked up automatically when useful.
- On death you drop everything except the starter Common pistol.

## Deploy (Render / Railway)
Build `npm install`, start `npm start`. The server listens on `process.env.PORT || 3000`. Three.js is served from `node_modules`, no CDN.

See HANDOFF.md for architecture, protocol, testing notes and what comes next.
