# Blockfire: Handoff Notes (state after Phase 9C wall buys / perks / Mystery Box, Phase 9B Outpost map + doors, Phase 9A Zombies foundation + Phase 8 + TTK pass 2 / 16 weapons)

Written so another dev/AI can continue with only this file and the code. Read sections 1-2 first, 4 for what Phase 4 added, **4b for Phase 6 (champion cosmetics)**, **4c for Phase 7 (multi-map)**, **4d for Phase 8 (Team Deathmatch)**, **4e for the TTK rebalance + 8 new weapon archetypes (current weapon numbers live there)**, **4f for Phase 9A (Zombies PvE mode foundation: first-person camera, points, passive regen)**, **4g for Phase 9B (Outpost arena, purchasable doors)**, **4h for Phase 9C (wall buys, perk machines, Mystery Box)**, 9 before touching anything.
NOTE: the code also contains Gun Game (`MODES.gungame`, `gg()`), frag grenades (`grenades`, `throwGrenade`, `projSpawn/projPos/projExplode`) and extra weapons (minigun, rpg) that older sections of this file do not describe; read the code for those.

## 1. What the project is
Web-based 3D third-person **PvP-only** looter shooter. Blocky low-poly characters, detailed procedural weapons, medium-detail arena.
Stack: Node + Express + Socket.io server (server/index.js), vanilla ES-module client with Three.js served from /vendor/three (= node_modules/three, no CDN).
shared/ is imported by both sides (client reaches it at /shared/...). Server listens on process.env.PORT || 3000. No build step, no bundler, no assets (everything procedural: meshes, textures, audio).

### Layout
- server/index.js        Authoritative combat + loot + **match rounds/streaks** + 20 Hz snapshots
- shared/map.js          **Phase 7: `MAPS = { compound, symmetry }`** (boxes, ramps (dir 0..3), pads, spawns, lootCrates per map), `setActiveMap`, `getMap`, `MAP_ORDER`
- shared/movement.js     Manual-bhop physics (client-predicted; server only sanity-checks movement)
- shared/combat.js       Ray vs map/players, traceShot, resolveOrigin (shot-origin validation)
- shared/weapons.js      WEAPONS (**16**), RARITY, getStats, spread/recoil, loadout, LOOT tables, CONSUMABLES, **MATCH constants, STREAK_LABELS**
- public/index.html      HUD + overlay + importmap (all CSS inline)
- public/js/main.js      Client loop, input, camera, networking, HUD, prediction of shots, **round HUD / podium / compass / scope overlay**
- public/js/world.js     Procedural textures, sky, animated jump pads
- public/js/loot.js      Crate + floor-item visuals, nearest-interactable query (reads BUILDERS automatically -> new weapons appear as floor items with no change)
- public/js/weapons.js   WeaponRig (meshes/anim) + FX (tracers, impacts, debris, pooled muzzle lights); **buildSMG, buildSniper**
- public/js/character.js Blocky rig, weapon mount, animations (lazy-creates one WeaponRig per weapon id); **Phase 6: `setChampion()` gold crown**
- public/js/audio.js     Procedural WebAudio (no asset files); **new: smg/sniper shots, bolt, scope, rare chime, streak sting, round start/end**
- tests/                 Dependency-free suites + stub modules (see section 7). `npm test`

Two files are named weapons.js: shared/weapons.js (stats/logic) and public/js/weapons.js (meshes/FX).
Naming trap: on the **server** `round()` is a number-rounding helper and the match state is the `match` object; on the **client** the variable `round` IS the match state.

## 2. History (short)
- **Phase 1**: Express + Socket.io, blocky characters, ramped arena, third-person camera, Source-style bhop physics, client-side prediction.
- **Task 1**: Skill-based **manual** bhop. inp.jump is an edge (one press = one jump), 0.11 s jump buffer, a timed hop on the landing tick gets x1.03 up to SOFT_CAP 16, otherwise friction applies immediately. Space and wheel-down both jump.
- **Phase 2**: Server-authoritative hitscan (lag-compensated), 3 archetypes (pistol/AR/shotgun), ADS, recoil, tracers, hit markers, damage numbers, kill feed, scoreboard, death cam, procedural audio.
- **Phase 3 + cleanup**: server-synced loot crates, rarity, hotbar, pickups, point-blank/corner-peek fix, performance cleanup (section 3).
- **Phase 4**: SMG + marksman rifle, 5-min / 15-kill rounds with podium + full reset, kill-streak banners, rare-weapon chime, top-edge loot compass (section 4).
- **Phase 7 (this state)**: multi-map architecture, map rotation + vote, second arena `symmetry` "Twin Bridges" (section 4c).
- **Phase 6**: round-winner cosmetics: the previous round's winner wears a gold crown + `CHAMPION` badge until another player wins a round, a round is a draw, or they leave (section 4b). (Phase 5 is not described in this file; the Phase 3-5 invariants in section 3.4 and the task brief still apply.)

## 3. Phase 3 behaviour that MUST stay intact (unchanged in Phase 4)
### 3.1 Point-blank / corner-peek fix
Bullets start at the weapon muzzle; long guns put it ~2.2 m ahead of the player. If the aim point is not clearly ahead of the muzzle (aimHit.t <= muzzleAhead + 0.25) the client fires straight down the crosshair ray from the eye-depth camera point. Both sides call shared `resolveOrigin(o, eye)` (max 3.2 m from the eye and reachable through the world, else the eye) so prediction and authority can never disagree. The client never predicts blood on players: blood comes from the server `hit` event. Tracers and world impacts are predicted.
**Constraint for new weapons: muzzle must stay < ~2.5 m from the eye (mount scale 1.3 + 0.66 offset). Sniper muzzle is 1.43 m from the grip = ~2.5 m. Do not make a longer gun without raising MAX_ORIGIN_DIST in shared/combat.js.**
### 3.2 Loadout / hotbar
startingLoadout() = [Common pistol, null, null]; slots may be null (empty hands, "Unarmed"). 1/2/3 swap, wheel-up cycles, E interact, G drop, wheel-down = jump.
### 3.3 Loot (server/index.js "loot" section)
- **6 crates** (tower roof (0,6,0), corner platforms (-42,4,-42) & (42,4,42), sky-bridge end (-7,8,-48) = tier 1 "hot"; ground (0,0,-40) & (0,0,40) = tier 0). Open by walking within 1.7 m or E within 3 m. Respawn 30-45 s.
- Contents: 1 weapon always + 1 consumable (guaranteed tier 1, 45 % tier 0). **MAX_LOOT = 35** (oldest evicted), **CRATE_TTL_MS = 35000**, **DROP_TTL_MS = 25000**. Rarity weights per tier unchanged (tier 0 = 55/28/13/4, tier 1 = 25/38/26/11).
- Weapons need E (reach 2.6 m); full inventory swaps with the weapon in hand. Consumables auto-pickup within 1.4 m only if useful. On death everything except the Common pistol drops (+35 % shield/medkit).
### 3.4 Performance rules (do not regress)
**Zero additive glow meshes** on crates/loot/pads (no beams, rings, trims, launch columns) and **zero runtime Three.js lights** (muzzle flashes use a fixed pool of 3 PointLights created once in FX). Phase 4 adds **no meshes to the scene and no lights**: the compass is a 2D canvas, the scope/podium/streak/timer are DOM. The only additive things in weapon code are the pre-existing muzzle flash sprite and tracers. SMG/sniper shell casings use shared cached geometries (SHELL_GEO) instead of allocating per shot.

## 4. Phase 4: what was built and how it works

### 4.1 Weapons (shared/weapons.js + public/js/weapons.js)
**NOTE: the damage / rarity numbers in this Phase 4 table are historical. The TTK pass in section 4e lowered every base damage and compressed the rarity multipliers; use 4e for current stats.**
| | dmg | head x | cooldown | mag/reserve | reload | spread base/move/air | falloff start-end (min) | range | ADS fov | notes |
|---|---|---|---|---|---|---|---|---|---|---|
| pistol | 24 | 2.0 | 0.16 | 12/60 | 1.0 | .12/.9/1.6 | 25-70 (.6) | 220 | 62 | unchanged |
| ar | 19 | 1.8 | 0.092 | 30/120 | 2.0 | .45/1.8/3.0 | 30-90 (.65) | 260 | 54 | unchanged |
| shotgun | 11 x8 | 1.5 | 0.85 | 6/30 | .45+.38/shell | 3.2/1.0/2.0 | 8-30 (.25) | 80 | 66 | unchanged |
| **smg** | 15 | 1.4 | **0.06** (~1000 RPM, 250 DPS vs AR 207) | 30/120 | **1.35** | **.30 / .55 / .90** (perShot .12, max 1.2) | **14-48 (.30)** steep | 160 | 62 | auto, tracer #9be7ff. Air spread at 16 m/s is only ~2.0 deg (AR 6.2) = made for b-hopping. 15 -> 10 -> 5 dmg at 10/30/100 m |
| **sniper** | **72** | **2.5** (head 180, kills through full 100 HP + 50 shield on every rarity) | **1.3** | 5/20 | 2.6 | .25 / 3.5 / 5.0 | 80-220 (.85) | **400** | **22** | semi-auto bolt, `scope: true`, `pump: true`, tracer #a8f0ff. Scoped+still ~0.13 deg; moving at 8 m/s unscoped ~3.5 deg |
Names: "Submachine Gun", "Marksman Rifle". Rarity multipliers apply as before (Rare sniper body 83, Epic 94, Legendary 108).
**LOOT.weaponWeights**: the Phase 4 table (pistol 22, ar 28, shotgun 22, smg 18, sniper 10) is historical; see 4e for the current 16-weapon table (sum 100).
**Stat flags used by client:** `scope` (sniper only) -> scope camera/overlay; `pump` -> plays a cycle sound after each shot (shotgun pump, sniper bolt via `cycleSfx` in main.js, local and remote).
**Models** (public/js/weapons.js `buildSMG`, `buildSniper`, registered in `BUILDERS`): same builder contract as the old three, origin = right-hand grip, barrel -Z, returns `{ group, muzzle, eject, mag, slide|pump, slideTravel|pumpTravel, trim:[mats], ejectType, ejectOnFire }`. SMG: vented shroud, vertical foregrip, folding wire stock, long straight mag, mini red-dot, visible bolt. Sniper: long fluted barrel + brake, scope (tube/bell/eyepiece/turrets/rings/glass lens), cheek-riser stock, folded bipod, side bolt handle (**reuses the shotgun `pump` animation slot as the bolt**; ejects a brass 'rifle' casing mid-cycle), box mag. Rarity trim strips are in `trim[]` as before. Flash size per weapon is in `FLASH_SCALE`.

### 4.2 Scope system (sniper RMB)
- main.js `scopeK` eases toward `adsK` only when the held weapon's stats have `scope`. In `updateCamera` the shoulder offset and follow distance are multiplied by `(1 - scopeK*0.97)`, so the camera slides to the eye (never exactly 0 to avoid divide-by-zero) and the character hides itself (existing `camDist > 1.1` rule).
- `updateScopeOverlay()` shows `#scope` when `scopeK > 0.82 && !dead && roundLive()`: black mask with circular lens, fine reticle, thick posts, mil ticks, red centre dot; hides the normal crosshair (`#cross` visibility) and plays a tick. Opacity fades in over scopeK 0.82-0.94.
- Mouse sensitivity already scales by `camera.fov / 75` (so 22 deg fov = ~0.29x). Shots still go through `tryFire`'s existing camera-ray logic, so no combat code changed; the server only sees `ads: true` (adsK > 0.6) and applies the existing ADS spread multiplier (0.5).

### 4.3 Match rounds (server/index.js, "match rounds" + "round flow" sections)
State: `match = { n, phase: 'live'|'ended', endsAt, intermissionEnds, result }`; constants in shared `MATCH` = `{ roundMs 300000, killLimit 15, intermissionMs 8000, multiWindowMs 4000 }`.
- **Live**: ends when `now >= endsAt` (checked in the 20 Hz main loop) or a kill makes `killer.kills >= killLimit` (checked at the end of `eliminate`, after kill/died/scores/streak events are emitted).
- **endRound(reason 'kills'|'time')**: ranks players by kills desc, deaths asc; `podium` = top 3 `{id,name,color,kills,deaths}`; `draw = nobody has a kill` (no winner); stores `match.result = { n, reason, draw, winnerId, podium }`; emits `roundEnd` (= roundInfo()) + `scores`.
- **Intermission (8 s)**: server **blocks** handleFire, interact (crate/pickup), dropWeapon, crate walk-open and consumable auto-pickup. Movement, reload, weapon switching and normal respawn timers still work. Client mirrors this: `tryFire` and the E prompt are gated on `roundLive()`, scope overlay hides.
- **startRound()** (automatic at `intermissionEnds`): n++, new `endsAt`; removes **all** floor loot (one `lootGone` each); closes **all 6 crates** (`crateState {open:false}` for those that were open, `respawnAt = 0`); for every player zeroes kills/deaths/streak/multi/lastCombat, `resetLife` (starter pistol, 100 HP, 50 shield) and `respawnPlayer` onto **distinct shuffled spawn points** (round-robin over the 8 spawns); emits `roundStart` + `scores`. `respawnPlayer()` is the shared helper that also does normal 3 s respawns.
- **Empty server** holds the clock (`endsAt` is pushed forward every tick while no players), so the first joiner always gets a full 5:00. A player joining during intermission gets `init.round` with `phase:'ended'` + `result`, so their client shows the podium with the live countdown.
- Ties: broken by fewer deaths, then insertion order. Time-limit rounds with equal kills+deaths therefore pick the earlier-joined player (no shared-win logic).

### 4.4 Kill streaks (server decides, client styles)
Tracked per player: `streak` (kills since last death) and `multi` (kills chained within `multiWindowMs` = 4 s). `streakTier()`: streak 5 -> `rampage`; streak 8, 11, 14 -> `unstoppable`; else multi 2 -> `double`, multi 3 -> `triple` (4th+ chained kill has no banner by design). Streak tiers win over multi tiers when both apply. Death zeroes both. Event `streak {id,name,tier,label,streak,multi}` is broadcast to **everyone**: own banner is large with a coloured tier + "N kill streak" sub-line for rampage/unstoppable + a WebAudio sting; other players' streaks show as a small "Name - Label" line. Max 3 banners stacked. Labels live in shared `STREAK_LABELS`.

### 4.5 Rare-weapon chime
`lootSpawn` handler in main.js: if the item is a weapon of rarity epic/legendary, we are alive, within 45 m (3D), not our own drop (`!d.from && dist < 1.6`) and >= 400 ms since the last chime -> `SFX.rare(rarity, volume by distance)`. Epic = 2 soft sine notes, Legendary = 4-note rising shimmer, deliberately quiet (gain 0.11). Includes other players' death drops. The initial `init` loot list never chimes.

### 4.6 Compass (public/js/main.js `drawCompass`, canvas `#compass`)
- 440 px (max) x 36 px canvas, hi-dpi aware (`sizeCompass()` on join and resize), drawn every frame (tiny).
- Conventions: **North = world -Z, East = +X** (matches yaw 0 looking down -Z; turning right lowers yaw). Heading (deg clockwise from N) = `-yaw`. Bearing to a point = `atan2(dx, -dz)`. Visible window is +-90 deg; letters N/E/S/W (N red), ticks every 15 deg, longer at 45 deg.
- Markers = **closed crates only** (`loot.crates` where `!open`): cyan diamond for tier 0, gold (#ffcc33) for tier 1. Outside the window the marker pins to the edge as a half-transparent chevron. The nearest closed crate also shows distance in metres with a height hint (up/down triangle when > 2.5 m above/below you). Opened crates vanish from the compass and reappear when `crateState{open:false}` arrives (respawn or round reset).
- Gold = tier-1 hot crates: the colour comes from `c.data.tier`, so new crates in shared/map.js automatically show.

### 4.7 HUD layout (index.html)
`#top` stack (top centre): `#roundhud` (Round N, mm:ss timer that turns red + pulses in the last 30 s, leader line "★ Name 7 / 15 · You 4", or "First to 15 kills" when nobody scored) over `#compass`. `#msg` toast moved down to top:104px to clear it. `#streak` banners at 19 % height. `#scope` below the HUD widgets; `#roundend` overlay is **after** `#death` in DOM so it paints above the death screen. Player names are always inserted with `textContent` (never innerHTML).

## 4b. Phase 6: round-winner cosmetics (champion)
Purely cosmetic: no combat, loot, movement or balance change.
### Server (server/index.js)
- Module state `currentChampionId` (socket id, or null), declared next to `match`. **Set in `endRound()`** to `match.result.winnerId` (so a new winner replaces the old champion = "loses the next round"; a draw gives `winnerId = null` and therefore clears it). **Cleared in the `disconnect` handler** when the champion leaves. It is *not* touched by `startRound()`: the champion keeps the crown through the whole next round until that round's `endRound`.
- Broadcast: `roundInfo()` now has `champion` (so `init.round`, `roundStart`, `roundEnd` all carry it); `init` also has a top-level `champion`; `publicInfo(p)` has `champ: bool` (so `init.players[]` and `playerJoined`); `scoreboard()` rows have `champ: bool`; `snapshot` has top-level `champion` (only sent while >= 2 players). `playerLeft` is unchanged (still just the id); the clear reaches clients through the `scores` + next `snapshot`, and the client also clears its own `championId` when that id leaves.
### Client
- `public/js/character.js`: `createCharacter().setChampion(bool)`, plus read-only `isChampion` and `crown`. The crown is built **lazily on the first `setChampion(true)`** and parented to the head group: one group, 6 low-poly meshes (8-sided gold band + 5 four-sided spikes, `CylinderGeometry(0, r, h, 4)` cones), geometries + one `MeshLambertMaterial` (gold, small emissive tint) cached at module level and shared by every character. Opaque, no lights, no additive blending. `setDead(true)` hides it, `setDead(false)` restores it if still champion; `update()` gives it a slow spin + 1 cm bob while visible.
- `public/js/main.js`: `championId` + `applyChampion(id)` (sets the crown on `myChar` / each remote, `undefined` = field absent -> ignored). Called from `init`, `roundEnd`, `roundStart`, and `snapshot` (only when the value changed); `addRemote` uses `p.champ`; `playerLeft` clears `championId` if it was that player. `renderScores()` appends a `.champ` badge span to the champion's name cell in `#score`; `showRoundEnd()` shows `#rchamp` (new element after `#rwinner`) unless the round was a draw, and puts the badge under the 1st-place podium name. Debug: `__bf.championId`.
- `public/index.html`: `.champ` / `#rchamp` badge CSS (gold pill, `CHAMPION`) and the `#rchamp` span.
- Not done (brief title mentioned them as examples, task list did not): particle trail / aura / kill-effect tint. Add them inside `character.js` if wanted, but keep the Phase 3-5 rules (no new lights, no additive meshes; reuse FX pools).

## 4c. Phase 7: multi-map architecture + Map 2 "symmetry" (Twin Bridges)
### Shared
- **shared/map.js** now exports `MAPS = { compound, symmetry }`, `MAP_ORDER` (rotation), `MAP_LIST` (`[{id,name}]`), `DEFAULT_MAP_ID`, `isMapId`, `getMap(id)` (unknown/undefined -> active map), `setActiveMap(id)`, `getActiveMapId()` and a **live-binding** `MAP` (= active map). Each map is `{ id, name, BOUNDS, boxes, ramps, pads, spawns, lootCrates, corridor, symmetric, theme }`. Builder helpers (`wall/shell/parapet/house/twoStoryHouse/tower`) moved into `kit(box, ramp)`; `compound` data is byte-identical to the old MAP (tests pin 595 boxes / 26 ramps / 14 crates / 8 pads / 20 spawns).
- **shared/movement.js**: `surfaceHeight(x,z,maxY,mapId?)`, exported `blocked(x,z,y,h,mapId?)`, `stepPlayer(p,inp,dt,mapId?)`. **shared/combat.js**: `rayWorld(o,d,max,mapId?)`, `traceShot(o,d,range,targets,mapId?)`, `resolveOrigin(o,eye,mapId?)`, `getSolids(mapId)`. **Omitting `mapId` = the active map**, so client prediction needs no changes; the server always passes `match.mapId` explicitly. SOLIDS are built lazily per map and cached (`SOLID_CACHE`), i.e. "rebuilt" on first use after a switch, never recomputed twice.
- Both maps keep the base floor at y = 0 (ground plane in `rayWorld`/`surfaceHeight`). The symmetry "sunken pit" is a 3 m deck ring around a y = 0 hole, not negative floor.
### Map 2: symmetry (160 x 160 m, BOUNDS 80, mirrored on both axes)
Authored for the (+x,+z) quadrant only: `box/ramp/pad/spawn/crate` mirror into 4 quadrants (ramp dirs flipped, `#3c6eb5`/`#b5533c` swapped on the z flip, on-axis duplicates dropped). **Blue base = +z, Red base = -z.** Contents: two hangar roofs (y 4.5 on pillars, spawns + cover underneath, 2 front ramps + 1 side ramp each); two catwalks at x = +-32 (y 4.5, low rails with jump-through gaps, mid-bridge ramp at z = 0) joining the roofs; central pit 24 x 24 m with ground lanes at x in [-2.5, 2.5] and 4 jump pads (+-9.6, +-5) that air-strafe you out onto the deck; sniper perches at (+-66, 0) deck 7.5 m with ramps from both ends; **9 loot crates** (5 hot: 2 perches, 2 bridge midpoints, pit; 4 normal: 2 roofs, 2 flank ground); **14 spawns** with `team: 'red'|'blue'` (7 per base) ready for Phase 8 TDM. `symmetric: true` (for the Phase 9 CTF lock). Open test corridor: **x = 50, z in [-20, 20]** (`map.corridor`; compound keeps x = 50, z in [-20, 0]).
### Server (server/index.js)
- `match.mapId`; helpers `curMap()`, `makeCrates(id)`, `crateList()`, `mapVotes()`, `nextMapId()`, `voteInfo()`. `crates` is now a `let`, rebuilt when the map changes.
- **Rotation**: `startRound()` picks `nextMapId()` = most votes cast during the podium; ties and "no votes" fall back to rotation order starting after the current map (compound -> symmetry -> compound ...). On a change: `setActiveMap`, new crate list (no per-crate `crateState` needed), spawns come from the new map. **`roundStart` is emitted BEFORE the per-player `respawn` events** (placePlayer/sendRespawn split) so the client has already switched arenas when it is teleported.
- Payloads: `roundInfo()` (so `init.round`, `roundStart`, `roundEnd`) gains `mapId, mapName, maps[]`, and while `phase:'ended'` also `mapVotes{id:n}, nextMapId, nextMapName`. `init` has top-level `mapId`. `roundStart` additionally carries `crates[]` (the full current list). New events: client->server `voteMap{id}` (only during the podium, validated with `isMapId`, one vote per player, cleared every `startRound`); server->client `mapVotes{votes,next,nextName}` (broadcast; also when a voter leaves) and `myMapVote(id)` (echo to the voter).
### Client
- **public/js/world.js**: `buildWorld(scene, mapId?)` builds the map-independent scenery once (sky, skyline, 3 lights, outer plain) and the arena (ground, boxes, ramps, pads) into one `THREE.Group`. Returns `{ colliders, mapId, setMap(id), update(t), dispose() }`. `setMap` removes the group and **disposes every geometry, material and texture** before building the next; `colliders` is cleared/refilled **in place** so main.js's reference stays valid. The sun shadow frustum is fitted to `BOUNDS + 10` (compound unchanged at 145). Ground tint comes from `map.theme.ground`.
- **public/js/main.js**: `applyMap(id)` (setActiveMap + world.setMap + `loot.reset()`), called from `init` (before remotes are added) and `roundStart` (+ re-adds `info.crates`). `#rmap` shows the map name under the round number. Podium vote UI (`renderMapVote`, `voteMap`, `mapVoteKey`): buttons in `#mapvote` inside `#roundend`, **keys 1/2 vote while the podium is up** (instead of switching weapons; other slot keys still switch). Votes are optimistic, the server echo wins. `public/js/loot.js`: `Loot.reset()` removes + disposes all crates and floor items.
- Phase 3-5 invariants held: no new lights, no additive meshes; world test asserts exactly 2 scene lights before and after rebuilds.
### Tests added (suites 6 + 7; 1 and 2 extended)
**maps** (pure shared code): registry/active-map binding, compound unchanged, per-map spawns/crates sit on free floor, corridor open, boundary rays, explicit `mapId` vs active map for `rayWorld/traceShot/resolveOrigin/stepPlayer`, symmetry mirror property (boxes, ramps, crates, spawns), a 1 m-grid **walk flood fill** (every spawn and every crate reachable on foot, perches/pit/bridges included) and `stepPlayer` simulations (mid-bridge ramp, pit pad + strafe lands on deck, lane into the pit, perch ramp, roof ramp). **world** (`tests/stubs/three-world` installed as `three`): arena swap, in-place colliders, everything disposed, live resource count flat over 7 extra switches, no extra lights. **server-rounds**: init map info, round 2 auto-rotates to symmetry with its 9 crates and symmetry spawns, `roundStart` before `respawn`, votes (broadcast, echo, tie -> rotation, invalid ids, leaving voter, ignored while live, vote keeps the map, cleared per round), rotation back to compound, late-join init. **hud**: map label, vote buttons/counts/selection, key voting, hidden on live rounds. NOTE: the old server test walked to a compound crate in round 2; it now uses a ground crate from `roundStart.crates`.

## 4d. Phase 8: Team Deathmatch (TDM)
### Shared (shared/weapons.js)
`MODES {ffa,tdm}`, `MODE_ORDER`, `MODE_LIST`, `DEFAULT_MODE`, `isModeId`, `TEAMS {red '#b5533c', blue '#3c6eb5'}`, `TEAM_IDS`, `modeKillLimit(mode)`, and `MATCH.tdmKillLimit = 30` (round time limit is shared with FFA). Spawns tagged `team` on `symmetry` (7 per base, blue z>0 / red z<0); `compound` has none.
### Server (server/index.js)
- `match.mode` ('ffa'|'tdm') + `match.teamScore {red,blue}`. First round = env `BF_MODE` (default `ffa`; tests use `BF_MODE=tdm`). `p.team` = 'red'|'blue' in TDM, `null` in FFA. Helpers `tdm()`, `sameTeam(a,b)`.
- **Mode vote** (podium, like maps): client `voteMode{id}` (only while `phase:'ended'`, validated), server echoes `myModeVote(id)` and broadcasts the existing `mapVotes` event, now also carrying `modeVotes, nextMode, nextModeName`. `nextModeId()`: most votes wins; no votes or a tie that includes the current mode keeps it. Votes cleared every `startRound`.
- **Teams**: `pickTeam()` on join = smaller team, tie -> team behind on score, tie -> coin flip. `rebalanceTeams()` keeps |red-blue| <= 1 (moves a dead player of the bigger team first, else the latest joiner; mover gets a toast); runs on disconnect (in TDM) and at round start. `setupTeams()` at `startRound`: FFA clears teams; TDM keeps teams; when teams do not exist yet (FFA -> TDM) players are **snake-drafted R,B,B,R,R.. by last round's ranking**. Scoreboard rows, `publicInfo`, `kill` (`kteam`,`vteam`) carry `team`.
- **Friendly fire off**: in `handleFire` teammates are not in the target list (bullets pass through them, tracer ends are never 'player') and the victim loop skips them again (no damage, `hit`, `hurt`, knockback, kill). Self-knockback is client-only and unchanged.
- **Team score** = every kill (and assist-credited kill) by a player on the other team, counted in `match.teamScore` (so it survives players leaving). `teamScores{red,blue}` event after each kill and at round start; also `roundInfo.teamScores`. Round ends when a team reaches `tdmKillLimit` or at the time limit: higher team score wins, equal = draw. `result` gains `mode, winnerTeam, teamScores`; **TDM podium = the winning team's top 3**, `winnerId` = that team's top player (gets the Phase 6 crown); a draw lists the top 3 overall, no champion. `roundInfo.killLimit` is mode-aware; also `mode, modeName, modes[], teamScores` (+ `modeVotes, nextModeId, nextModeName` while ended).
- **Spawns**: `safeSpawn(p, {exclude, enemies})`: pool = own team's spawns on a `symmetric` map in TDM, else every spawn; picks (random of best 3) the spawn farthest from the nearest living ENEMY (teammates ignored; FFA = everybody). TDM round start places players alternating teams, each on a free spawn farthest from enemies already placed. FFA round start is unchanged.
### Client
- character.js `setTeam('red'|'blue'|null)` recolours the existing torso/arm + leg/cap materials and repaints the nameplate with a team-coloured plate (`sprite.userData.paint(tint)`); `team` getter. No new meshes/lights/additive.
- main.js: `teamById` (fed by `init.players`, `playerJoined`, every `scores` row via `syncTeams`), `teamScores`, `isTdm()`, `myTeam()`, `isTeammate(id)` (in the marked "Phase 8 team helpers" region), `applyTeams()` (called on init / playerJoined / roundStart / roundEnd / team changes). `tryFire` leaves teammates out of its targets so prediction matches the server. `updateLeader()` shows `#rteams` (Red vs Blue strip, my team outlined) + "You are RED · first to 30" in TDM and the old leader line in FFA. `renderScores()` groups by team (header row with team score, badges). `showRoundEnd()` shows "Red Team wins", `#rscore` ("RED 30 - 22 BLUE") and team-coloured podium bars. `renderMapVote()` adds the mode buttons under the map buttons; **keys 1-2 vote maps, 3-4 vote modes** (`mapVoteKey(i)`; 4 is also the heal key, which only votes while the podium is up).
- Debug: `__bf.team`, `__bf.teamScores`, `__bf.teamById`.
### Tests (suites 8 + 9; 2 and 5 extended)
**tdm-server** (real server, `BF_MODE=tdm`, `MATCH.tdmKillLimit` lowered to 3): balance on join/leave, tie-break by score, friendly fire (pass-through, no hit/hurt/knockback), compound farthest-from-enemies spawns (teammate on the best spawn ignored), team win by kills / time / draw, podium + champion, mode vote (tie keeps mode, invalid ids), symmetry team bases, FFA round restores friendly fire, snake draft, disconnect rebalance. **tdm-hud** (vm + fake DOM running the real main.js regions): team strip, leader line, Tab grouping, podium, map+mode vote + keys, `applyTeams/syncTeams`, no-light/additive invariant. **hud** now also loads the Phase 8 team helpers (`teamById, teamScores, isTdm, myTeam, isTeammate`) and `TEAMS`. **character**: `setTeam`. The three stub's materials now track `color.hex/k` and Sprite has `isSprite`.

## 4e. TTK pass 2: ~40 % longer time-to-kill + 8 new weapon archetypes (16 weapons total)
Only `shared/weapons.js`, `public/js/weapons.js`, `public/js/audio.js` (+ two assertions in tests/combat-inventory.test.mjs, see Tests) changed. No server / main.js / loot.js / character.js edit was needed: new weapons are picked up through `WEAPONS`, `BUILDERS`, `LOOT.weaponWeights` and the `SFX.shot` branch.
### Rarity (compressed)
`RARITY` dmg multipliers are now **common 1.0, rare 1.07, epic 1.14, legendary 1.22** (rate / recoil / mag multipliers unchanged: rate 1.0/1.10/1.15/1.20, recoil 1.0/0.9/0.8/0.7, mag 1.0/1.0/1.25/1.4). Players still have 100 HP + 50 shield = **150 EHP**.
### Rebalanced existing weapons (Common base values)
| | old dmg | **new dmg** | head x | cooldown | body shots to kill | notes |
|---|---|---|---|---|---|---|
| pistol | 24 | **19** | 2.0 | 0.16 -> **0.21** | 8 | headshot **38** (4 headshots = 152 >= 150, server tests rely on this) |
| ar | 19 | **14** | 1.8 | 0.125 | 11 | |
| shotgun | 11 x8 | **9 x8** | 1.5 | 0.85 | 3 (2 at point blank = 144, falls just short) | |
| smg | 15 | **11** | 1.4 | 0.06 | 14 | |
| sniper | 72 | **56.5** | 2.5 | 1.3 | 3 | Common headshot **141** (does not one-tap); **Rare+ headshot 151 / 161 / 172** (one-tap on a full 150 EHP target) |
| heavy_ar | 34 | **26** | 2.0 | 0.24 -> **0.26** | 6 | |
| flintlock | 65 | **48** | 2.0 | 0.4 | 4 | selfKnockback 18 unchanged |
| railgun | 55 | **42** | 1.8 | 1.1 | 4 | targetKnockback 22 unchanged |
### New archetypes (Common base values; all use the existing schema, none needs `pump`)
| id | name | auto | dmg (x pellets) | head x | cooldown | mag/reserve | reload | spread base/move/air (perShot, max) | falloff start-end (min) | range | ADS fov | extras |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| burst_ar | Burst Rifle | no | 17 | 1.9 | 0.14 | 24/96 | 1.9 | **.22** / 2.0 / 3.2 (.3, 2.0) | 35-100 (.7) | 280 | **50** | tap-fire precision rifle, tracer #c4f542 |
| auto_shotgun | Tactical Shotgun | **yes** | 5.5 x8 | 1.4 | 0.32 | 8/40 | 2.4 (box mag, no `reloadPerShell`) | **4.2** / 1.0 / 2.0 (.15, .8) | 6-24 (.2) | 70 | 66 | full-auto CQC |
| double_barrel | Double-Barrel | no | 9 x**10** | 1.5 | **0.25** | **2**/20 | **2.3** | **5.2** / 1.2 / 2.2 | **6-18** (.15) | 60 | 68 | `selfKnockback: 6`, recoil 7 deg |
| lmg | Light Machine Gun | **yes** | 13 | 1.5 | 0.1 | **70**/140 | **3.4** | .9 / **4.0** / 5.0 (.28, 3.5) | 28-95 (.6) | 280 | 56 | `draw` **0.65**, `lmgPattern` steady vertical climb |
| revolver | Hand Cannon | no | 38 | **2.2** (head 84) | **0.48** | 6/36 | 2.2 | **.08** / 1.6 / 2.4 (.9, 2.5) | 30-80 (.65) | 240 | 60 | recoil 3.6 deg |
| drum_gun | Drum Gun | **yes** | 11 | **1.35** | **0.09** | **45**/135 | 2.7 | 1.0 / 2.2 / 3.4 (.4, **4.5**) | 18-60 (.45) | 200 | 58 | `drumPattern` |
| dmr | Scout DMR | no | 38 | 2.0 (head 76) | **0.34** | **10**/40 | 2.2 | .3 / 4.2 / 5.5 (1.1, 3.0): blooms fast, poor hipfire | 70-200 (.9) | 380 | **38** | `scope: false` (no scope overlay), 4 body / 2 head shots |
| shock_cannon | Shockwave Launcher | no | 30 | 1.3 | **0.9** | **2**/12 | 2.4 | .3 / 1.0 / 1.6 | 25-90 (.6) | 180 | 58 | **`targetKnockback: 28`, `selfKnockback: 14`** |
### Loot table (sum = 100, 16 weapons)
`LOOT.weaponWeights = { pistol 9, ar 11, shotgun 7, smg 8, sniper 4, heavy_ar 5, flintlock 4, railgun 3, burst_ar 8, auto_shotgun 6, double_barrel 5, lmg 6, revolver 7, drum_gun 7, dmr 6, shock_cannon 4 }`. Rarest: railgun, then sniper / flintlock / shock_cannon.
### Models (public/js/weapons.js, `buildBurstAR` .. `buildShockCannon`, all registered in `BUILDERS` + `FLASH_SCALE`)
Same contract as 4.1: origin = right-hand grip, barrel -Z, return `{ group, muzzle, eject, mag, slide?, slideTravel?, trim:[trimMat], ejectType, ejectOnFire }`. Muzzle distance from the grip (limit 1.43): burst_ar 1.02, auto_shotgun 0.86, double_barrel 0.90, lmg 1.28, revolver 0.66, drum_gun 0.94, dmr 1.32, shock_cannon 1.08. **Zero new PointLights, zero additive meshes**; only `MAT` + per-weapon static emissive materials (shock_cannon core) and the shared `SHELL_GEO` casings. Rig quirks: double_barrel has `mag: null` + `shellProp` (reload reuses the shotgun shell-loading animation; no casing on fire); revolver's `mag` is the cylinder (it swings away on reload) and its hammer is the `slide`; drum_gun's `mag` is a round drum (cylinder with its axis along X). New `FLASH_COLOR` map (railgun + shock_cannon cyan, everything else warm).
### Audio (public/js/audio.js)
New `SFX.shot` branches (procedural, `noise` + `tone`): burst_ar crisp crack, auto_shotgun boxy blast, double_barrel huge boom, lmg thumping chug, revolver crack + rolling boom, drum_gun mid rattle, dmr firm report, shock_cannon descending energy whump.
### Tests
`npm test` passes (rig suite iterates all 16 `WEAPONS` / `BUILDERS`). **tests/combat-inventory.test.mjs** had hardcoded 48-dmg pistol headshots (3 headshots = 144): updated to the new 38-dmg headshots (3 headshots = 114, B left at 36 HP, assist share 76 %, 2 + 2 shots = 76 / 76, medkit test expects hp < 40). server-rounds and tdm-server needed no edit (4 pistol headshots = 152 still kill).

## 4f. Phase 9A: Zombies PvE mode foundation, first-person camera, points economy, passive healing
Foundation only: **there are no zombies yet** (no enemy AI, waves, spawning, barricades, wall-buys or perks to buy). Phase 9B+ adds those on top of what is described here. Zombies is co-op: every player is on the same side.
### Shared (shared/weapons.js)
- `MODES.zombies = { id:'zombies', name:'Zombies' }` (joins `MODE_ORDER` / `MODE_LIST` automatically, so it is in the podium mode vote and `roundInfo.modes`; `isModeId('zombies')` is true). `modeKillLimit('zombies') === 0` (= no kill limit).
- `ZOMBIES = { startPoints 500, hitPoints 10, killPoints 60, headKillPoints 100, regenDelayMs 4000, regenRate 25, baseSlots 2, muleKickSlots 3 }`. `hitPoints / killPoints / headKillPoints` are defined but not awarded by anything yet (9B: zombie hit / kill). Nothing else in shared changed.
### Server (server/index.js)
- `const zm = () => match.mode === 'zombies'`. First round = `BF_MODE=zombies npm start` (or win the mode vote on a podium).
- **Player fields**: `p.points` (500 at join and at every `startRound`, 0 in other modes), `p.lastHurtAt` (set by `applyDamage` whenever damage > 0 is dealt; 0 after `resetLife`), `p.maxHp` (`MAX_HP`), `p.maxSlots` (`ZOMBIES.baseSlots`; `applyPerks(p)` sets 3 when `p.perks.has('mulekick')`), `p.perks` (a `Set`, emptied by every `resetLife`, i.e. perks never survive a life reset / round start). `resetLife` in Zombies: `p.hp = p.maxHp`, `p.shield = 0`, `p.heal = null`, `p.grenades = 0`, `p.weapons = [pistol, null]` (`maxSlots` long; 3 entries after a Mule Kick purchase in 9B: call `applyPerks(p)`, then grow `p.weapons` + `sendInventory(p)`).
- **No PvP**: `sameTeam(a,b)` is now `zm() || (tdm() && same team)`, so the existing friendly-fire plumbing (target list, victim loop, hit / hurt / knockback / kill) skips every player; rocket and grenade splash on other players is skipped too (the owner can still hurt themselves). `lootTick` returns early (no crate walk-open, no ammo auto-pickup), `interact{k:'crate'}` is ignored, `dropCurrent` is ignored, `eliminate` drops nothing, and `crateList()` returns `[]` (so `init.crates` / `roundStart.crates` are empty and the client shows no crates / compass markers). Floor loot can only exist through the `give` admin command; picking it up still works and respects `p.weapons.length`. `switch` is bounded by `p.weapons.length` (slot 2 does not exist with 2 slots).
- **Passive healing** (first loop of the 20 Hz tick, before the `players.size < 2` snapshot early-return): `zm() && !p.dead && p.hp < p.maxHp && now - p.lastHurtAt >= regenDelayMs` -> `p.hp = min(maxHp, hp + regenRate / TICK_RATE)` (+1.25 per tick = 25 HP/s). `vitals {hp:floor(hp), shield}` is sent to that player only when the integer HP changes (at most +2 per tick). HP is a float on the server while regenerating; the client treats it as a number and displays `ceil`.
- **Points**: `addPoints(p, n)` (Zombies only, clamps at 0, rounds, no-op in other modes) and `sendPoints(p)`. Event `points { id, points }` is broadcast with `io.emit` on join (after `init`), for every player on `roundStart` (after the respawns) and on every `addPoints`. Only emitted in Zombies. `scoreboard()` rows and `publicInfo()` (so `init.players[]`, `playerJoined`) carry `points` while in Zombies. `init` adds `points, maxHp, maxSlots`; `respawn` adds `points, maxHp, maxSlots` (Zombies only).
- **Round flow**: `match.wave` (always 1 for now, reset by `startRound`; 9B increments it). `roundInfo()` in Zombies: `endsAt: 0`, `timeLimit: 0`, `killLimit: 0`, `wave`. The main loop does NOT end a Zombies round on the clock and `eliminate` never ends it on kills; the round ends only when `players.size > 0` and every player is dead -> `endRound('wiped')` (checked each tick). An empty server pauses (nothing happens while `!players.size`, same branch as the old clock hold). **Dead players do not respawn in Zombies** (the 3 s respawn timer is skipped, `died.respawnIn` is 0): a downed player spectates the death camera until the round ends and `startRound` resets everybody (points 500, fresh pistol loadout, new spawn). `endRound` in Zombies: `result = { n, reason:'wiped', draw:true, winnerId:null, podium (top 3 by points, entries carry points), mode:'zombies', wave, ... }`, so no champion is crowned (the old champion is cleared).
- **Test hook**: with `BF_TEST=1` the server sets `globalThis.__bfTest = { players, match, applyDamage, eliminate, addPoints, sendPoints, applyPerks, resetLife }`. Used only by tests/zombies-core.test.mjs (nothing in the game can hurt / down a player or award points yet). Never set in production.
### Client (public/js/main.js + public/index.html)
- `isZm = () => round.mode === 'zombies'`, `pointsById` (Map, fed by `init`, `points`, `scores` rows, `respawn`) and `myPoints()` live in the "Phase 8 team helpers" region (self-contained, uses only `round` / `myId`, so hud tests can slice it).
- **First-person lock** (`updateCamera`): `const fp = isZm() && !dead`; when `fp`: shoulder `sh = 0`, distance `cd = 0.03`, no lift, `myChar.group.visible = false` (frame() then sets `visible = !isFirstPerson() && camDist > 1.1`). Dead = the normal death cam. Scope / ADS logic is unchanged (a scoped weapon's overlay takes over: the viewmodel hides at `scopeK >= 0.3`).
- **Viewmodel** ("Phase 9A: first-person viewmodel" block above the camera code): `vm = { root, rigs, cur, id, rar, on }`. `camera.add(vm.root)` + `scene.add(camera)`. One camera-local `WeaponRig` per weapon id, created lazily the first time it is held in first person. `vmSync(dt)` (called every frame after the camera update) swaps the rig to match `inv[slot]` (plays `draw`), applies the rarity colour, places the gun at the right hip (camera space (0.24, -0.22, -0.42), scale 0.75, eased to the centre line by `adsK`) and runs `rig.update(dt)`. `hookViewmodel(myChar)` (called in `init`) wraps `myChar.fire / reload / cancelReload / setRev` so every weapon animation, shell eject and pooled muzzle flash is mirrored onto the viewmodel; the `respawn` handler also calls `vm.cur.draw(0.4)`. `tryFire` takes the muzzle from `vmMuzzle()` (camera matrices refreshed) while `vm.on`, so the shot origin / tracer start at the viewmodel barrel; the point-blank rule and `resolveOrigin` are unchanged. **No new lights, no additive meshes** (the rig reuses the pooled FX flash light and the one flash sprite WeaponRig already has).
- **HUD** (Zombies only): `#shwrap` (the `.bar` that holds `#shbar`, new id in index.html) is hidden in `updateHud`; `#rtime` is hidden and never written (`applyRound` / `updateRoundHud`); `#rnum` shows `Wave N` (`round.wave`); `#rlead` shows `$<points>` (CSS class `.pts`, gold, set by `updateLeader`); `#rmap` shows `Map · Zombies`; the hotbar is rebuilt from `inv.length` (2 slots, 3 with Mule Kick) and has no heal slot; the E prompt is off; `cycleWeapon` wraps over `inv.length`; the death screen says "You are down - wait for the next round". `buildHotbar(); updateHud();` run after `applyRound` in the `init` and `roundStart` handlers so a mode change re-lays out the HUD. The round-end card for Zombies shows `Wave N - team down`, "Everybody went down", the podium shows `$points`, no CHAMPION badge. Debug: `__bf.points`, `__bf.pointsById`, `__bf.vm`.
### Protocol additions (Phase 9A)
Server -> client: `points { id, points }` (Zombies only; join, roundStart, every change). `init`, `respawn` (+ `maxHp`, `maxSlots`, `points`, Zombies only), `scores` rows / `init.players[]` / `playerJoined` (+ `points`, Zombies only), `roundInfo` (`wave`, and `endsAt/timeLimit/killLimit = 0` in Zombies), round `result` (`wave`, podium `points`, `reason:'wiped'`). `died.respawnIn = 0` in Zombies. `vitals` is now also sent by passive regeneration. No new client -> server events.
### Tests (suite 10, tests/zombies-core.test.mjs; suite 8 had two assertions updated)
Real server with `BF_MODE=zombies BF_TEST=1`, fake clock, fake clients: mode registry / constants, mode selection (`init.round`), 2-slot loadout (+ Mule Kick 3 slots, perks cleared on reset, pickups / drops / switch bounds, no crates, no drops), no PvP (6 headshot-height shots hit nothing, no hit / hurt / knockback, tracers pass through; control round in FFA proves the same shots hurt), passive regen (delay, +25/s, integer `vitals`, strictly increasing, restart on damage, `maxHp` cap, no regen while dead), points broadcast (join, change, clamp, scoreboard, roundStart re-broadcast, silent outside Zombies), no 5:00 clock / no kill limit, wipe -> `roundEnd` `wiped` (a downed player is not respawned, podium by points, no champion), podium mode vote with `zombies`, FFA restores 3 slots / 50 shield / crates, empty-server pause, plus the Zombies HUD in a vm (real Phase 4 HUD block + helper region) and source checks of the first-person camera / viewmodel wiring and the no-lights invariant. tests/tdm-server.test.mjs: `MODE_LIST` is now `ffa,tdm,gungame,zombies` (4 modes).
### Notes / not done
- **No browser playtest of 9A.** Unverified by eye: viewmodel position / scale per weapon (long guns such as the sniper / LMG / railgun may poke through nearby walls: there is no wall push-back), muzzle flash look at the camera, ADS pull-in, shell ejection from the viewmodel, death-cam transition, `$points` styling. Tune the numbers in `vmSync` (position / scale / ADS blend).
- The podium vote keys are bound to 1-4 only (maps 1-2, modes 3-4 + heal key); with 4 modes the 5th / 6th mode (Gun Game / Zombies) can only be voted by clicking. Pre-existing for Gun Game; Zombies makes it a bit more visible.
- Phase 9B hooks: award `ZOMBIES.hitPoints / killPoints / headKillPoints` through `addPoints`, spend points (negative `addPoints`), buy Mule Kick (`p.perks.add('mulekick'); applyPerks(p)` then extend `p.weapons`), raise `match.wave`, zombie damage must call `applyDamage` (which stamps `lastHurtAt`) and downed players are handled by `eliminate` / the wipe check. Revive / respawn-in-round logic would have to replace the "no respawn in Zombies" rule in the main loop.

## 4g. Phase 9B: Zombies arena "Outpost" (training loops) + purchasable doors
Still **no zombies / waves**: points are not awarded by anything yet, so with the 500 start nobody can afford a door in normal play until hit / kill points are wired up.

### Map (shared/map.js, `buildOutpost`)
- `MAPS.outpost`: name "Outpost", `BOUNDS 75`, `zombiesOnly: true`, `lootCrates: []`, `pads: []`, 4 spawns (x = -9/-3/3/9, z = 64), `corridor { x: 20, z0: 10, z1: 35 }`.
- `ZOMBIES_MAP_ID = 'outpost'`. `MAP_ORDER` / `MAP_LIST` now **skip `zombiesOnly` maps** (FFA / TDM / Gun Game rotation + vote are unchanged); `isMapId('outpost')` is still true. Every other map has `doors: []`.
- North = -z. Dividing walls x = +-28 (2 m thick) and z = 0 (between them), 12 m high with a solid lintel over each door.

| zone | area | loop |
|---|---|---|
| 0 Spawn Courtyard | x -27..27, z 1..75 | around the 8 x 8 monument at (0, 38), 4 low crates |
| 1 East Wing | x 29..75 | two 10 x 32 decks (3 m) + 6 m catwalk bridge (y 2.6..3, walk under) = figure-8; ramps at z = +-43 |
| 2 West Wing | x -75..-29 | mirror of zone 1 |
| 3 Vault Hall | x -27..27, z -75..-1 | around the 14 x 14 vault core at (0, -38), 4 pillars, 2 low walls |

| door | at (x, z) | cost | zones |
|---|---|---|---|
| A | (28, 38) | 750 | 0 - 1 |
| B | (-28, 38) | 750 | 0 - 2 |
| C | (28, -38) | 1250 | 1 - 3 |
| D | (-28, -38) | 1250 | 2 - 3 |

All four open = one outer ring 0 - 1 - 3 - 2 - 0 on top of the per-zone loops. **Layout rule (tested):** two ground-level solids either touch or are >= 6 m apart. Keep it when adding cover.

### Door system
- Data: `doors: [{ id, x, z, w, d, y0: 0, y1: 4.2, cost, zones: [from, to], color }]`, 1.2 m thick, 8 m wide.
- shared/map.js: `setOpenDoors(ids)`, `getOpenDoors()` (array copy), `isDoorOpen(id)`, `doorDistance(door, x, z)` (XZ distance to the footprint). **One active set**, so door ids must stay unique if a second map ever gets doors.
- `blocked()`, `surfaceHeight()` (movement.js) and `rayWorld()` (combat.js) test closed doors separately; `SOLID_CACHE` holds static solids only. `traceShot` / `resolveOrigin` / grenades inherit this through `rayWorld`.
- Server: `match.openDoors` (Set), pushed to shared with `setOpenDoors` on every change, cleared in `startRound()`. `buyDoor()` checks Zombies, alive, live round, door on the current map, not open, `doorDistance < 3.5` and feet below `y1`, `points >= cost` (else toast "Not enough points").
- Forced map: `nextMapId()` returns `outpost` whenever the next mode is Zombies (map votes ignored; `nextMapName` shows Outpost), and `BF_MODE=zombies` starts there. Leaving Zombies restarts the normal rotation at compound. `voteMap` rejects `outpost`.
- Client: world.js builds gate meshes inside `arena` (`world.doorMeshes`: id -> `{ mesh, edges }`, `world.setDoorOpen(id, open)` toggles visibility + camera collider, disposes nothing). main.js `syncDoors(ids)` (after `applyMap`) on `init`, `roundStart`, `doorOpened`; `updatePrompt` shows `[E] Open Door ($cost)` within 3.2 m, red if unaffordable; `E` sends `buyDoor`. `SFX.buy()` plays on `doorOpened` (quieter with distance for other buyers). No new lights, no additive meshes.
- Movement stays client-trusted (as with walls): the server does not reject a modified client that walks through a closed door.

### Protocol additions (Phase 9B)
Client -> server: `buyDoor { id }`. Server -> client: `doorOpened { id, by }`; `openDoors: [ids]` on `init` and `roundStart`.

### Tests
Suite 11, **zombies-doors** (registry, 6 m lane rule, per-door flood fill, collision / raycast / movement closed vs open, catwalk run, real-server purchase validation, late join, relock, forced map, client prompt). **world** also checks the door meshes. No existing assertion changed. **No browser playtest yet:** check gate look, lintels, deck ramps and lane feel by eye.

## 4h. Phase 9C: wall buys, perk machines, Mystery Box (Zombies, Outpost only)
Still **no zombies / waves**: points are only spent here, nothing awards them yet (500 start points buy exactly the $500 shotgun). Test with `adminCmd` / the `__bfTest.addPoints` hook.

### Shared
- `shared/weapons.js`: `PERKS = { jugg {cost 2500, maxHp 250}, speed {cost 3000, reloadMul 0.5}, mule {cost 4000, slots 3} }` (each with `id, name, color`), `MYSTERY_BOX = { cost 950, rollMs 3200, claimWindowMs 8000, movesAfterRolls [5, 9] }` and `STATION_REACH = 3.2`. **`movesAfterRolls` is reserved / unused**: the server relocates the box after `box.maxRolls` (= 6) claimed rolls. `ZOMBIES.muleKickSlots` (9A) still exists; `applyPerks` treats both `'mule'` and the 9A spelling `'mulekick'` as Mule Kick.
- `shared/map.js`: every map has `wallBuys / perkMachines / boxSpots` (`[]` except `outpost`). `yaw` = three.js `rotation.y` of the station: its front normal is (sin yaw, cos yaw) in (x, z) (0 faces +z, PI/2 faces +x, PI faces -z, -PI/2 faces -x). `y` = floor height. No colliders, so the 9B layout rules / flood fills are unaffected.

| station | id | where | data |
|---|---|---|---|
| wall buy | W0 / W1 | courtyard, south face of the z = 0 wall (x -14 / 14) | shotgun $500 / ammo $250, smg $750 / $375 |
| wall buy | W2 / W3 | East Wing: x = 29 wall face (z 20) / east boundary wall (z 0) | burst_ar $1000 / $500, ar $1250 / $625 |
| wall buy | W4 | West Wing, x = -29 wall face (z 20) | auto_shotgun $1400 / $700 |
| perk | P0 / P1 / P2 | against the boundary wall: (74.45, 20) East Wing, (-74.45, 20) West Wing, (0, -74.45) Vault Hall | jugg / speed / mule |
| box spot | 0 / 1 / 2 / 3 | (-26.4, 60) courtyard, (29.6, 56) East, (-29.6, -56) West, (26.4, -66) Vault | spot 0 active at round start |
Tested: the spot 1.6 m in front of each station is free and reachable on foot with all doors open, plaques hang flush on a wall, cabinets / chests (1.5 x 0.9 m) intersect no box or ramp.

### Server (server/index.js, section "Phase 9C")
All four handlers require `zm() && !p.dead && isLive()` and `dist2 < STATION_REACH` (XZ, plus |dy| < 3).
- `buyWall { id }`: holds `wb.weaponId` in any slot -> `ammoCost`, mag + reserve back to full (`inv { keepState: true }`; "Ammo already full" toast, not charged, when nothing to refill); else `cost` and a Common weapon into the first empty slot, or over `p.slot` when all `p.maxSlots` are full (`giveWeapon`, switches to it, `sendInventory` = `inv` + broadcast `weapon`). Always `points` (via `addPoints`), `scores`, `toast`. Not enough points -> toast "Not enough points".
- `buyPerk { id }`: perk of that machine, not owned, `points >= cost`. `p.perks.add`, `applyPerks(p)` (now sets BOTH `maxSlots` and `maxHp` from the perk set), jugg fills HP, mule pushes `null` into `p.weapons`. Emits `perks { perks, maxHp, maxSlots }` (to the buyer), `inv`, `vitals`, `points`, `scores`, `toast`. Speed Cola: the `reload` handler multiplies the reload time by `PERKS.speed.reloadMul` (the client does the same locally, `reloadMul()`).
- Loss: `eliminate()` calls `clearPerks(victim)` in Zombies (perks cleared, `maxHp` / `maxSlots` reset, weapons trimmed to 2, `perks` + `inv` sent); `startRound()` -> `resetLife` already cleared them, and now also sends every player a `perks` event after the respawns.
- Mystery Box: module state `box = { spotId, state: 'idle'|'rolling'|'ready', ownerId, weaponId, readyAt, expiresAt, rolls, maxRolls: 6 }` (`'moving'` from the brief is not used: a relocation happens inside the claim). Mutated in place; reset by `resetBox()` in `startRound()`. `useBox` (idle, in reach of the ACTIVE spot, $950): rolling, random weapon of `WEAPON_IDS` minus `pistol`, `boxState` broadcast **with `weaponId: null`** (the weapon is only revealed when ready). `boxTick(t)` (20 Hz loop, next to `lootTick`): rolling and `t >= readyAt` -> ready (+ `expiresAt`); ready and expired -> idle, no refund; the owner leaving (rolling or ready) or going down (ready) also closes it. `claimBox` (ready, owner, in reach): `giveWeapon`, `rolls++`; `rolls >= maxRolls` -> `spotId` = a random OTHER spot, `rolls = 0`, broadcast toast "Mystery Box moved!"; then idle + `boxState`.
- `init` (Zombies): `perks: []`, `box`; `roundStart` (Zombies): `box`. Test hook now also exposes `box`.

### Client
- `public/js/world.js`: `buildWorld(scene, mapId?, opts?)`; `opts.weaponModel(id)` supplies the rig model for the wall-buy silhouette (main.js passes `BUILDERS[id]().group`; world.js stays free of weapons.js so tests/world can load it alone). Returns `stations { wallBuys, perkMachines, boxes }` (id -> Group; boxes: `{ chest, lid, outline }`) and `updateBox({ spotId, state })` (chest at the active spot, base outline elsewhere, lid open while rolling / ready; the last state is re-applied after `setMap`). Wall plaque = wooden board + painted weapon silhouette (ONE flat dark material) + name / price canvas strip; perk machine = colour-coded cabinet with a static emissive sign (`MeshLambertMaterial.emissive`); chest = wood + bands + hinged lid. **Zero lights, zero additive meshes, no colliders**; everything is owned by the arena and disposed with it. Side fix: the pad texture / materials are now only created for maps that have pads (the Outpost leaked 4 never-attached resources per rebuild).
- `public/js/main.js`: `myPerks`, `boxSt`, `reloadMul()`, `setPerks / renderPerks / setBox`, handlers `perks` and `boxState`, `init` / `roundStart` apply `box`, `respawn` clears perks. `nearestStation()` + the E prompts live INSIDE the `let promptTarget .. function switchTo` region (tests/zombies-doors slices it): `Buy <Weapon> ($500)` / `Refill Ammo ($250)`, `Buy <Perk> ($cost)` (none once owned), `Buy Mystery Box $950` / `Rolling...` / `Take <Weapon>` / `Mystery Box in use`; red tint when unaffordable. `E` sends `buyWall { id }`, `buyPerk { id }`, `useBox`, `claimBox` (`promptTarget.k` = `wall | perk | box`; `mode` buy / take / wait). Sounds: the first `points` drop within 1 s of my E press plays `SFX.buy()` (wall / perk) or `SFX.crate()` (box roll); `SFX.crate()` also when my box becomes ready. `inv { keepState }` cancels a moot local reload after a refill.
- `public/index.html`: `#perks` badge row above the bars (`.perk` pills tinted with the perk colour).

### Protocol additions (Phase 9C)
Client -> server: `buyWall { id }`, `buyPerk { id }`, `useBox`, `claimBox`. Server -> client: `perks { perks[], maxHp, maxSlots }` (buyer / death / round start), `boxState { spotId, state, ownerId, weaponId (only when ready), readyAt, expiresAt, rolls }` (broadcast), `box` on `init` + `roundStart`, `perks` on `init` (Zombies only).

### Tests
Suite 12 **zombies-stations** (real server + vm): data / layout, wall buy + ammo refill + slot replacement + validation, jugg / speed (reload 1000 -> 500 ms) / mule, loss on death and on round start, box roll -> ready -> claim, ownership, expiry without refund, relocation after 6 claims, reset on round start, late-join init, ignored outside Zombies, client prompts / badges / source invariants. **world** gained the station mesh checks (counts, no colliders, no lights, one silhouette material, `updateBox`, flat resource count over map switches). No existing assertion changed. **No browser playtest yet**: check plaque / silhouette scale and orientation, cabinet + chest proportions and facing, lid angle, badge placement, and the Speed Cola reload bar by eye.
Gotcha: the Phase 4 HUD block and the doors prompt region are sliced into vm tests; new code in them must only touch globals that exist in those contexts before a station is in reach (see `nearestStation`).

## 4i. Phase 9D: Pack-a-Punch + the 6 new Zombies weapons
### Shared (`shared/weapons.js`, `shared/map.js`)
- `PAP = { cost 5000, ammoCost 2500, dmgMul 2, magMul 1.5, reserveMul 1.5, rateMul 1.15, tracer '#ff3df7' }`, `PAP_REACH = 3.5` (both re-exported from map.js).
- `getStats(id, rarity, pap=false)`: pap => damage x2, mag x1.5 (stacks with rarity), `reserve` x1.5, cooldown / 1.15, tracer magenta, `name` = `papName` (`baseName` keeps the original). Stats now also expose `reserve` and `pap`. `newWeaponInstance(id, rarity, pap)` fills the upgraded mag / reserve and adds `pap: true` only when upgraded (normal instance shape unchanged). Every weapon has a `papName`. `tracerColor` keeps magenta over legendary gold.
- 24 weapons. New: `raygun` + `wunderwaffe` (`zombiesOnly`, NOT in `LOOT.weaponWeights`; Mystery Box pool is every id but pistol so they roll there), `thompson`, `galil`, `ppsh`, `hk21` (weight 2 each in PvP loot; others trimmed, sum still 100). Ray Gun = `projectile:'rocket'` with `projSpeed: 85` and `selfDamageMul: 0.15` (reduced self splash). Wunderwaffe = hitscan with `chainCount 5`, `chainRadius 6`.
- `outpost.papMachine { id:'pap', x:0, y:0, z:-1.45, yaw:PI, zone:3 }` on the Vault Hall face of the z=0 wall (other maps: `null`).
### Server
- `buyPap` (socket event, no payload): needs Zombies, alive, live round, < 3.5 m (and same floor) from the machine, a held weapon. Base weapon: -$5000, `W.pap = true`, mag + reserve refilled to the upgraded max. Already upgraded: -$2500 refill (no "already full" guard). Emits `inv{keepState}`, `points`, `scores`, `toast`, and `weapon{pap:true}` to everybody. Upgrades live on the weapon instance, so they vanish with the weapons at round start.
- `getStats(..., W.pap === true)` in handleFire, reload, switch, pickup, wall-buy refill and ammo pack. Projectile damage is fixed at spawn, so `explodeProj` needs no change. `weapon`, `shot`, snapshot and join info carry `pap:true` only when upgraded.
- Chain lightning: `chainArcs(firstId, pool, max, radius)` in handleFire, greedy nearest target within `chainRadius` of the CURRENT link, line of sight required (`rayWorld`), full damage per link, no headshots. Arcs go out inside `shot.chain` (others) and a `chain{id,w,segs}` event (shooter); segments are `[x0,y0,z0,x1,y1,z1]`. NOT done: there are still no zombie entities, so in Zombies the chain has nothing to hit; it chains over the same `targets` list as bullets (players in PvP modes). Phase 9E should add zombies to that list.
### Client
- `weapons.js`: 6 procedural builders (+ FLASH_SCALE), `WeaponRig.setPap(bool)` swaps shared gunmetal / steel (and a model's own `metals`) for two cached magenta / gold materials on that rig only, trim goes magenta; `setRarityColor` respects it. `FX.arcs(segs)` draws jagged pooled tracers; Ray Gun bolt mesh (static emissive, no light).
- `character.js` `setWeapon(id, rarity, draw, pap)`; `main.js`: `wstats` keys on pap, prompt `E Pack-a-Punch ($5000)` / `E Upgraded Ammo ($2500)` (magenta, red if short), HUD shows papName in `#ff3df7`, viewmodel + remotes re-finish on pap changes, `SFX.pap()` on purchase, `SFX.zap` on arcs. `world.js` builds `stations.pap` (opaque Lambert + unlit MeshBasicMaterial sign: no lights, no emissive, no additive).
### Tests
Suite 13 **zombies-pap** (real server + vm); rig test now checks muzzle < 1.43 m and setPap on all 24 weapons; world test checks the machine.
Gotcha: `near()` in `nearestStation` takes a reach argument, so never pass it bare to `Array.find`.
NOT done: no browser playtest (model proportions, magenta finish look, arc visuals unseen).

## 5. Protocol (server <-> client)
Phase 9D additions: client->server `buyPap`; server->client `chain{id,w,segs}`, `pap` flag on `weapon` / `shot` / snapshot players (see 4i).
Phase 9C additions: client->server `buyWall{id}`, `buyPerk{id}`, `useBox`, `claimBox`; server->client `perks{perks,maxHp,maxSlots}`, `boxState{...}`, `box` on init / roundStart (see 4h).
Phase 9B additions: client->server `buyDoor{id}`; server->client `doorOpened{id,by}`, `openDoors[]` on init / roundStart (see 4g).
Phase 9A additions: server->client `points{id,points}` and Zombies fields on init / respawn / scores / roundInfo (see 4f).
Phase 8 additions: client->server `voteMode{id}`; server->client `teamScores{red,blue}`, `myModeVote(id)`, `team` on init.players/playerJoined/scores rows, `mapVotes` carries mode fields (see 4d).
Client -> server: join, state(30 Hz), fire{o,d,seed,t,ads}, reload, switch{slot}, interact{k:'crate'|'loot', id}, dropWeapon, unstuck, timeSync(ack), ping. (unchanged)
Server -> client: init{..., crates[], loot[], **round**}, playerJoined, playerLeft, snapshot(20 Hz), correct, shot, hit, hurt, kill, died, respawn, ammo, reloadStart, weapon{id,w,r}, inv{weapons,slot,keepState?}, vitals{hp,shield}, crateState{id,open}, lootSpawn{...,from}, lootGone{id}, scores, toast, plus **new**:
- `roundEnd` / `roundStart` payload = roundInfo: `{ n, phase, endsAt, intermissionEnds, timeLimit, killLimit, result }` (`result` only when ended: `{ n, reason, draw, winnerId, podium[] }`). `endsAt` / `intermissionEnds` are **server-clock ms**; the client compares with `serverNow()` (offset kept by timeSync).
- `streak { id, name, tier, label, streak, multi }`.
- **Phase 6**: `champion` (socket id | null) on `init`, `init.round`/`roundStart`/`roundEnd` (roundInfo) and `snapshot`; `champ: bool` on `init.players[]`, `playerJoined` and every `scores` row.
Round reset also reuses existing events: one `respawn` per player, `lootGone` per floor item, `crateState{open:false}`.
Movement is still client-predicted with speed/bounds sanity checks; only combat, loot and match flow are authoritative.

## 6. Tuning cheat sheet
- Maps: add one in shared/map.js (`MAPS`), it joins rotation/voting automatically (MAP_ORDER = key order). Symmetry layout numbers are in `buildSymmetry`; keep crates >= 3 m from edges and re-run `npm test` (walk-connectivity + spawn/crate validity tests).
- Round length / kill limit / intermission / multi window: shared/weapons.js `MATCH`.
- Streak thresholds: server `streakTier()`; labels: shared `STREAK_LABELS`; banner CSS: `#streak` in index.html.
- Weapon stats: shared/weapons.js `WEAPONS` (+ `smgPattern` / `lmgPattern` / `drumPattern` recoil); spawn odds: `LOOT.weaponWeights` (must sum to 100) / `rarityWeights`; rarity damage: `RARITY` (see 4e).
- Scope look: `#scope` CSS (lens radius = 33 vmin); scope threshold `0.82` in `updateScopeOverlay`; camera blend `0.97` in `updateCamera`.
- Chime range/cooldown: `lootSpawn` handler (45 m, 400 ms); sounds: audio.js `rare`.
- Compass window `half = 90` in `drawCompass`.
- Loot caps/TTLs (Phase 3, keep): server MAX_LOOT 35, CRATE_TTL_MS 35000, DROP_TTL_MS 25000, crates 6.

## 7. Testing
Run `npm test` (no install needed; uses tests/stubs). Suites:
1. **server-rounds**: the real server/index.js against stub express/socket.io, fake clock, fake clients. Verifies: init carries round info; headshot kills; Double -> Triple on quick kills; slow kills never chain; Rampage@5, Unstoppable@8/11/14; round ends at 15 kills with a correct top-3 podium and 8 s intermission; no damage/shots during intermission; reset (2nd round): fresh 5:00 clock, every player respawned on 4 distinct spawns with pistol + full vitals, scores zeroed; crate opens by walking, then floor loot cleared (lootGone) and crate closed again on reset; round ends by time limit with correct winner; zero-kill round = draw; empty server holds the clock.
2. **hud**: extracts the "Phase 4 HUD" block and streak handler from main.js and runs them in a `vm` with a fake DOM. Verifies timer text/low-time class, leader line, podium order/winner text/countdown, overlay hide on new round, streak banners (own/other, cap 3), scope overlay show/hide incl. intermission, compass geometry (N/E labels, 90 deg window, nearest-crate distance + height hint, a crate due East is centred when facing East, hi-dpi backing store).
4. **combat-inventory**: loot / heal / inventory flow on the real server.
5. **character** (Phase 6): `createCharacter` against stub three: crown absent until needed, 6 meshes / 1 group, no PointLight, no additive/transparent material, `setDead` hides + respawn restores, `setChampion(false)` hides, reuse instead of re-allocation, shared geometry/material, spin.
Phase 6 additions to existing suites: **server-rounds** asserts champion null at start, set to the round-1 winner in roundEnd / scores / snapshot / late-join init / playerJoined, kept into round 2, transferred to the round-2 winner, cleared when the champion leaves, and null after a draw (the stub socket.io now stores the latest volatile snapshot in `io.lastSnapshot`); **hud** asserts the `#rchamp` badge (shown on a win, hidden on a draw), the podium badge only on 1st place, and `applyChampion` logic (extracted from main.js into a vm).
3. **rig**: builds all 24 WeaponRigs against stub three, runs draw/fire/reload animation ticks and checks muzzle/eject/trim/mag and casing type (sniper = 'rifle').
10. **zombies-core** (Phase 9A, see 4f): Zombies foundation on the real server (`BF_TEST=1` hook) + Zombies HUD vm + first-person wiring source checks.
11. **zombies-doors** (Phase 9B, see 4g) and 12. **zombies-stations** (Phase 9C, see 4h) and 13. **zombies-pap** (Phase 9D, see 4i).
Also: `node --check` on every .js file in server/, shared/, public/js/, tests/.
**NOT done (no browser/GPU in the build environment): a real browser playtest of Phase 4.** Unverified by eye: SMG/sniper model proportions and how they sit in the character's hands, scope overlay look, scoped camera feel, compass legibility, podium styling, banner animation. Do this first (section 8).

## 8. Next steps
Immediate (first thing next session): browser playtest with 2 windows and `/?nolock` available for headless (see gotchas). Check: SMG/sniper in hand + as floor items + on remote players; RMB scope with the sniper (camera at eye, body hidden, reticle centred on the real hit point); compass markers pointing at the correct crates (walk toward one; rotate 360 deg); chime when a crate opens near you; end a round with `MATCH.killLimit` temporarily set to 2 and `roundMs` to 30000; confirm reset leaves exactly 6 closed crates and no loot.
Phase 5 candidates:
- Server-authoritative movement (input replay + reconciliation) so speed hacks are impossible (clients are still trusted within limits).
- Match flow extras: lobby / name persistence, warm-up, map vote, per-round MVP stats, shared-win handling for exact ties, scoreboard column for streak.
- Sniper polish: scope sway/breath hold, scope glint warning for other players, thicker/longer tracer, penetration.
- More consumables, armor regen, throwables, more archetypes via the recipe below (DMR / LMG already exist, see 4e).
- Crate respawn timers / open state on the compass (currently only closed crates are shown).
- Angled surf ramps and verticality (needs collision work, gotcha 5). Snapshot-buffer interpolation, bandwidth reduction, anti-cheat on fire.

### Recipe: add a weapon archetype
1. shared/weapons.js: add an entry to `WEAPONS` (copy the field set of an existing one) and a weight in `LOOT.weaponWeights`. 2. public/js/weapons.js: write `buildX()` returning the contract in 4.1, register in `BUILDERS`, add a `FLASH_SCALE` entry. 3. audio.js `SFX.shot` branch (falls back to the shotgun sound otherwise). 4. If it has a pump/bolt cycle set `pump: true` (+ `cycleSfx` mapping in main.js if it needs a custom sound). 5. Keep the muzzle < ~2.5 m from the grip x1.3. 6. Add it to tests/rig.test.mjs automatically (it iterates WEAPONS). Loot visuals, hotbar names, kill feed, rarity trim and remote rendering need no further changes.

## 9. Gotchas
1. Headless Chromium + pointer lock collapses frame rate: use /?nolock (TEST_MODE). Then call __bf.setView(0,0) first. Debug handle: window.__bf (me, remotes, inv, slot, hp, loot, crates, socket, camera, scene, fx, **round, scopeK**).
2. Camera is 0.7 m right of the player (0.9 when ADS). In tests stand 0.7 m left of the target's centre line. When scoped the camera is at the eye.
3. Start the server detached in sandboxes (setsid), or it dies with the shell.
4. Wheel-down = jump, wheel-up = swap weapon (throttled 160 ms).
5. Ramps must stay axis-aligned (dir 0..3). Angled/surf ramps need new collision in BOTH shared/movement.js and shared/combat.js.
6. Items scattered around a crate use radius 1.1 m; keep crates >= 3 m from platform edges.
7. Server lag-comp history is recorded on state messages (1 s window, rewind clamped to 400 ms).
8. Shield/HP do not regenerate in the PvP modes; only consumables restore them. **(Phase 9A)** In Zombies HP regenerates passively (4f) and there is no shield.
9. FX.addDrop in public/js/weapons.js is unused (kept for reference).
10. Remote-player interpolation is exponential smoothing, not a snapshot buffer.
11. **(Phase 4)** The map has solid geometry in unexpected places for tests: (0,0,10) is inside the tower's south ramp. The open corridor x=50, z in [-20, 0] is clear (used by the server test).
12. **(Phase 4)** Match/round state is server clock time. If you add a new HUD clock use `serverNow()`, not `Date.now()`.
13. **(Phase 4)** During intermission players can still move and respawn; only shooting, looting and dropping are blocked. A player who is dead when the round ends is respawned by the reset.
14. **(Phase 4)** `wstats()` in main.js is memoised per `id:rarity`; never mutate the returned object.
15. **(Phase 4)** Pistol mag is 12: scripted tests need `reload` between kills.
21. **(TTK pass)** Common pistol headshot is 38 (19 x 2.0): scripted tests need 4 headshots to kill 150 EHP (152). Keep pistol damage x headMult >= 37.5 or server-rounds / tdm-server break. Sniper Common headshot is 141 on purpose; Rare+ must stay > 150.

19. **(Phase 8)** Anything new the Phase 4 HUD block of main.js uses must be mocked in tests/hud.test.mjs AND tests/tdm-hud.test.mjs; both now slice the "Phase 8 team helpers" region out of main.js, so keep that region self-contained (it may only use `round`, `myId`).
20. **(Phase 8)** Teams are decided server-side only; the client derives them from `scores` rows (1 Hz + every kill), so a rebalance shows up within a second. There is no browser playtest of TDM yet: check team tint on torso/arms/legs/nameplate, the HUD strip, Tab grouping and podium by eye (two windows, `BF_MODE=tdm npm start`).
16. **(Phase 6)** tests/hud.test.mjs runs the `// ---------- Phase 4 HUD` .. `// ---------- Main loop` block of main.js in a vm with a hand-written set of globals. Anything new you reference from inside that block (variables, functions, DOM ids) must also exist in that test's context, or the suite throws a ReferenceError. `applyChampion` sits outside the block and is tested by slicing it out separately.
17. **(Phase 6)** The champion is a socket id, not a persistent identity: reconnecting = new id = no crown. A player who is champion and is alone on the server keeps the crown (no snapshots are sent with < 2 players, but `roundEnd`/`scores`/`init` still carry it).
18. **(Phase 6)** The crown rides the head group, so it also follows head pitch; `character.setDead()` hides it because the whole rig tips over on death.

## 10. Original spec (condensed)
- Rarity: Common 1.0x; Rare #3b82f6 1.15x dmg +10 % rate -10 % recoil; Epic #a855f7 1.30x +15 % -20 % +25 % mag; Legendary #eab308 1.50x +20 % -30 % +40 % mag + gold trim/tracer tint.
- Crates: 6 pads, E or walk-through opens with lid animation, drops 1 weapon + optional consumable, respawn 30-45 s server timer.
- Hotbar: spawn with Common pistol in slot 1; up to 3 weapons; 1/2/3 or scroll to swap; E pick up/swap; G drop current.
- Arena: procedural textures, emissive jump-pad chevrons, better sky/fog, angled bhop/surf ramps chaining platforms (only axis-aligned chaining + sky bridge done so far).
- Phase 4 brief: SMG (fast, tight hipfire for b-hopping, steep falloff), Marksman rifle (high damage/headshot, slow, deep ADS scope overlay); 5 min / 15 kill rounds with timer, leader, 8 s podium then full reset; streak banners; WebAudio chime for Epic/Legendary nearby; top-edge compass with cyan (normal) / gold (hot) crate markers.
