# MOLES — Architecture

*2026-11-10 — accompanies the first playable slice.*

---

## ADR-001: Engine choice — custom TypeScript + Canvas2D + Vite

**Decision**: Build the game as a dependency-free TypeScript application
rendered with Canvas2D, bundled by Vite, deployed as static files.

**Context**: The project brief preferred Godot 4 + GDScript for fresh
repos, unless a substantially better alternative existed for the terrain
requirements. Hard constraints: browser-only, GitHub Pages hosting,
zero backend.

**Alternatives considered**:
- **Godot 4 web export** — full engine, but the WASM payload is ~30 MB+
  for a jam-scale game, Pages can't serve the cross-origin headers its
  threaded mode needs, and pixel-fine destructible terrain fights Godot's
  collision-shape workflow (bitmap → polygon rebuilds) rather than
  benefiting from it.
- **Phaser / PixiJS** — excellent 2D frameworks, but this game needs no
  scene graph, no physics engine, no asset loader beyond code: the whole
  render is one blitted bitmap + a few dozen sprites. A framework would
  add churn, not leverage.
- **Custom TS + Canvas2D** — pixel terrain is *native* here: the world is
  a `Uint8Array`, destruction is array writes, rendering is
  `putImageData` of dirty chunks. Payload: 33.6 kB (12 kB gzip) vs 30 MB.

**Consequences**: We own the loop, input, and audio plumbing (boilerplate
we'd get free from an engine). In exchange: microscopic payload, instant
Pages deploys, zero engine churn, and every system is unit-testable in
plain Node (`vitest`). **Revisit trigger**: if we need shaders, physics,
or audio scheduling beyond Web Audio basics.**

## System Map

```
src/
  data/defs.ts        # ALL tuning: materials, unit defs, weapon, economy
  terrain/world.ts    # World: texel grid, edits, damage, fog reveal, dirty flags
  terrain/worldgen.ts # Seeded procedural generation
  nav/nav.ts          # NavGrid (5-texel cells) + binary-heap A* + nearestPassable
  sim/unit.ts         # Unit entity, order state machine, dig brush, trail gate
  sim/structure.ts    # Steel-wall entity, footprint snapping, placement rules
  sim/sim.ts          # Sim: units, structures, projectiles, ammo, charges, effects
  render/renderer.ts  # Terrain bitmap + camera + units + HUD + minimap + debug
  input.ts            # InputController: camera, selection, contextual orders
  main.ts             # Wiring + fixed-timestep loop
tests/                # vitest: terrain, fog, nav, worldgen, sim integration
```

Layering rule: `terrain` knows nothing about units; `nav` reads terrain
only; `sim` owns all gameplay state and is renderer-free; `render`/`input`
read sim. All numbers live in `data/defs.ts`.

---

## ADR-002: Terrain representation — flat texel array + dirty chunks

**Decision**: One flat `Uint8Array` (640×360) of material ids at *texel*
resolution, not tiles. Edits go exclusively through `World` methods
(`digDisk`, `explode`, `carveEllipse`) that atomically:
1. mutate texels,
2. mark 32×32 render chunks dirty,
3. mark 5×5 nav cells dirty,
4. run fog reveal (BFS through air from the edit point),
5. report mineral yields via callback (digging only).

**Performance model**: an edit costs O(texels touched) + O(reveal BFS).
Rendering redraws only dirty chunks into an `ImageData` and blits a camera
window of a 640×360 offscreen canvas scaled by zoom. No full-map
recalculation ever happens.

**Fog of war is baked into the terrain bitmap**: unseen texels render
near-black regardless of material; seen air renders as cave interior. The
minimap is the same canvas scaled down — there is no separate fog system,
which is both the core design idea (dirt IS the fog) and a rendering
simplification.

## ADR-003: Excavation — per-texel damage accumulation

**Decision**: Careful digging accumulates `damage[i] += effort / hardness`
per brush tick; a texel is removed at damage ≥ 1.0.

**Rejected alternative**: per-tick Bernoulli removal (`p = effort/hardness`)
— mathematically similar in expectation, but the "all texels in the step
circle cleared" condition behaves like a coupon collector and stalls badly
on hard materials (observed in testing: diggers frozen in stone for 3+
sim-minutes). The damage model is deterministic, tunable, and composes with
the trail gate below.

**Dig brush geometry** (the subtle part): a digger carves with 7 disks —
head disk ahead, two perpendicular offsets (±4.2) at the head, a self-disk
keeping the unit's own space clear, and a mirrored "polish" trio behind.
Advance is gated on `trailClear` (no solid texels in the box longitudinal
[-6,+1] × perpendicular ±7 around the unit). **Why**: the brush union must
fully contain every 5×5 nav cell its centerline passes through (cell
diagonal 7.07 ≤ brush half-width 8.7), so *any corridor a digger carves is
guaranteed walkable by every other unit*. The polish pass + trail gate
close the coverage gap at disk-union corners (an early bug left 1-damage
texels at swath edges that deadlocked the gate — see REPORT).

## ADR-004: Pathfinding — monotonic opening invariant

**Decision**: Terrain only ever loses material in this slice (no falling
dirt). Passability is therefore monotonic (blocked → open, never reverse),
so **existing paths can never be invalidated** — A* runs once per order
over the 128×72 nav grid (binary heap, 8-directional, no corner cutting),
and `NavGrid.refresh()` recomputes only cells the world marked dirty.

**Cost**: n/a. **Consequence**: adding settling/falling terrain later
requires path revalidation — a deliberate future decision, not an
oversight.

**Amendment (steel walls, 2026-11-23)**: a scaffolding site is a temporary
non-monotonic blocker while it is being built. `Sim.placeStructure()`
re-plans any active order whose remaining path crosses the site footprint;
`Unit.followPath()` guards each step against site collision. Once the site
completes, its footprint is stamped as `Mat.STEEL` — solid terrain — and the
monotonic-opening invariant applies again: steel only ever disappears, never
appears. `NavGrid.refresh()` therefore needs no special wall handling for
finished walls.

**Passability rule**: a nav cell is passable iff all 25 of its texels are
air. Units (radius 2.2 < half-cell 2.5) move center-to-center, so
path-following is collision-safe by construction; `followPath` still
checks the center texel as a belt-and-suspenders guard.

## ADR-005: Fixed-timestep sim, event-queue feedback

`Sim.update(dt)` runs at 60 Hz (accumulator in `main.ts`, max 5 catch-up
steps). All one-shot feedback (toasts, floaters) flows through
`sim.events`, drained per frame by the HUD — the sim never touches the
DOM. This keeps the entire game logic headless-testable (see
`tests/sim.test.ts`, which plays ~3 sim-minutes of the real game loop).

---

## ADR-006: Data-driven tuning

Every gameplay constant lives in `src/data/defs.ts`: material hardness /
blast and shot resistance / yield / colors, unit stats, charge ballistics,
economy prices, and site cost/build time (`STRUCTURES`). Finished-wall
toughness is part of `MATERIALS[Mat.STEEL]`, not a second entity stat block.
The sim never hardcodes numbers. Future rifle/cannon/railgun definitions
extend this table and call `World.damageDisk(..., 'shot')`.

---

## ADR-007: Finished fortifications are terrain, sites are temporary entities

**Decision**: A wall *site* is a short-lived `Structure` entity (progress,
footprint, refund). On completion `Sim.completeStructure()` stamps
`Mat.STEEL` into the texel grid and retires the entity. Finished walls have
no HP bar, no separate collision, and no dig interaction — they are terrain.

**Context**: An earlier iteration gave walls their own HP and let diggers
grind them down. That introduced a parallel damage/collision system, a HP
overlay that broke the "readable terrain" visual language, and a digger that
could nibble through fortifications. Painting the finished wall into the
existing material grid reuses the per-texel damage accumulator, fog,
navigation, renderer, and minimap with no new subsystems.

**Consequences**:
- Placement snaps to 5-texel nav cells; walls only go in revealed, fully
  excavated AIR. The site blocks nav while under construction and is
  refundable via `Sim.cancelStructure()`.
- `Mat.STEEL` has `hardness: Infinity` and `diggable: false`; `World.digDisk()`
  skips it entirely, so claws cannot scratch it.
- All weapon damage flows through `World.applyWeaponDamage()` and its public
  wrapper `World.damageDisk(cx, cy, radius, power, kind)`. Resistance is
  data-driven per material and per damage kind (`blastResistance`,
  `shotResistance`). `explode()` uses the `blast` channel for steel; future
  rifles/cannons/railguns call `damageDisk(..., 'shot')` with their own radius
  and power. Point-blank steel needs ~3.5 blast hits or ~2.5 rifle-power hits
  per texel; cannons with higher power punch holes in one shot.
- Partial scorch is baked into the terrain bitmap via the existing dirty-chunk
  path. There is no HP readout. Bedrock has `Infinity` resistance in both
  channels and stays immune.
- Charge flight lands on steel because `World.solidAt()` sees it; the old
  entity collision check now only matters for scaffolding sites.
- Blast damage, nav unblocking, and fog reveal all flow through the existing
  `World` mechanisms. Tests live in `tests/structure.test.ts`.

**Revisit trigger**: if walls need repair, upgrades, or ownership state, add
that data to the world (e.g. a parallel owner/strength array) rather than
reintroducing a second collision and damage system for finished walls.

---

## ADR-008: Unified projectiles and shared ammunition pools

**Decision**: Rifle bullets and cannon shells are the same `Projectile` type
in `Sim`, differing only by `WeaponDef` tuning. Both draw from shared
stockpiles (`Sim.ammo.light` / `Sim.ammo.shell`) and use the existing
`World.damageDisk()` / `World.explode()` terrain hooks.

**Context**: A separate projectile/damage implementation per weapon would
duplicate collision stepping, range checks, impact effects, and future
resupply logic. The terrain damage model added for steel already provides
the per-material, per-damage-kind resistance needed by every gun.

**Consequences**:
- `WEAPONS` in `defs.ts` owns range, rate of fire, speed, unit/structure
  damage, crater/blast params, and recoil. Rifle `terrainShotPower` (0.12)
  accumulates in the shared per-texel damage array, so sustained fire can
  eventually bore a one-texel hole in dirt or scratch steel — theoretically
  excavatable with enough rifles, never practical. Cannon shells call
  `detonate()` with their own crater/blast parameters.
- Rifle moles are a third `UnitKind` with an `attack` order; they move by
  right-clicking open ground and fire by right-clicking units, structures, or
  solid ground. Unit aim is stored as `u.aim` (radians) so the rifle sprite
  rotates independently of the body facing.
- Cannon emplacements are persistent HP-bearing `Structure`s (unlike steel
  walls, which become terrain). They reuse site placement, construction,
  nav blocking, and cleanup paths. Their barrel angle and cooldown live on
  the structure; right-click orders attack-ground or attack-unit.
- Projectile stepping is substepped to avoid tunnelling; it checks terrain,
  units (except the shooter), and structures in one pass. Hits call a single
  `impactProjectile()` funnel.
- Ammunition is finite and shared colony-wide for V1; factories/resupply are
  deferred but the stockpile fields are the integration point.

**Revisit trigger**: if weapons need distinct ammo inventories per unit or
penetration models that depend on projectile energy over distance, extend
`Projectile` and `AmmoKind` rather than adding per-weapon sims.

## Known Limitations (slice)

- No factions yet — all moles are friendly, and bullets can hit allies
- No unit-vs-unit collision (moles pass through each other)
- Charges purchase teleports to the sapper (logistics deferred)
- One wall type, player-owned only; no repair or enemy fortifications yet
- No audio, no persistence (localStorage later)
- Auto-prospect only reacts to *revealed* minerals within 25 texels
- Falling/settling dirt unsupported (see ADR-004)
- Blast yields nothing from minerals (deliberate: blasting pulverizes)

## Debug Tools

- `F1` nav-grid overlay (passable cells, grid lines)
- `F2` collider debug (unit collision circles, vision radii)
- `F3` reveal-all cheat (toggles; restores true fog when toggled off)
- `R` regenerate world with a new seed
- HUD hover readout: texel coords + material + seen/unseen
