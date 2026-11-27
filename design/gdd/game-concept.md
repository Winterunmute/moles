# Game Concept: MOLES — Underground RTS

*Created: 2026-11-10*
*Status: Approved (first playable slice implemented)*

---

## Elevator Pitch

> A real-time strategy game fought entirely underground in destructible,
> Worms-style terrain: your economy, your fog of war, and your battlefield
> are the same dirt. Dig to discover and profit; blast to breach and kill.
> **Digging costs time. Blasting costs resources.**

---

## Core Identity

| Aspect | Detail |
| ---- | ---- |
| **Genre** | RTS (classic economy + unit command) × artillery/terrain-destruction |
| **Perspective** | 2D side-view (classic Worms cross-section) |
| **Platform** | Web browser, static hosting (GitHub Pages), zero backend |
| **Target Audience** | Classic-RTS players (Dune 2 / C&C / WC3 lineage), Worms/Liero nostalgics |
| **Player Count** | Single-player vs environment (slice); AI / local 2P later |
| **Session Length** | 10–20 min skirmishes |
| **Monetization** | None (free web game) |
| **Estimated Scope** | Small (4–8 weeks part-time, solo) — vertical slice done |
| **Comparable Titles** | Dune 2 (economy/shroud), Worms/Liero (terrain), Dome Keeper (dig tension) |

---

## Core Fantasy

You are the commander of a mole colony eating its way to war. The ground
itself is your map, your treasury, and your fortification — every decision
about *where to dig* is simultaneously an economic, intelligence, and
military decision. Nobody has played this map before, not even you: the
world only exists where you've chewed through it.

## Unique Hook

It's a classic RTS, **AND ALSO** the unexcavated ground is literally the
fog of war — revealing the world requires physically destroying it, and
every explosion permanently reshapes the battlefield the war is fought in.

---

## Player Experience Analysis (MDA)

| Aesthetic | Priority | How We Deliver It |
| ---- | ---- | ---- |
| **Discovery** | 1 | Veins, caves, and enemy positions exist only where you've dug |
| **Challenge** | 2 | Prospecting efficiency, dig-vs-blast economy tradeoffs, tunnel micro |
| **Expression** | 3 | Every match ends with a unique excavated map that records the war |
| **Sensation** | 3 | Chewing drills, blast shockwaves, glinting spoil |
| **Fantasy** | 3 | Colony-commander power fantasy (eat the world, wage the war) |
| **Narrative** | n/a | Emergent only — no scripted story |
| **Fellowship** | n/a | Local 2P later; no online (no backend) |
| **Submission** | n/a | — |

### Key Dynamics (wanted emergent behaviors)
- Greedy "one more nugget" decisions under seismic-ping paranoia (later milestone)
- Players sculpting deliberate fortresses out of their own excavation patterns
- Blasting tunnels for speed, then regretting the pulverized vein
- Tunnel-collision surprise encounters between opposing diggers

### Core Mechanics
1. Pixel-destructible material terrain (dirt / stone / mineral / bedrock) with per-texel damage
2. Excavation-as-revelation: digging and breaching are the only ways to lift the fog
3. Classic RTS control shell: selection, contextual orders, economy, depot
4. Diggers (slow, free, precise) vs explosives (fast, costly, pulverizing)
5. Shared ammunition pools (light / heavy / shells / explosives) — later milestones

## Player Motivation Profile (SDT)

| Need | How | Strength |
| ---- | ---- | ---- |
| **Autonomy** | Tunnel layouts are player-authored geography | Core |
| **Competence** | Prospecting instincts, dig-vs-blast efficiency, encounter micro | Core |
| **Relatedness** | Shared-screen duels, "look at my map" moments | Supporting |

### Bartle Types
- [x] **Explorers** — the entire game is discovering a map you're creating
- [x] **Achievers** — economy optimization, objective completion
- [ ] Socializers / Killers — served later by local duel mode

### Flow State Design
- **Onboarding**: start chamber + one guaranteed vein within reach; auto-prospecting diggers behave like classic harvesters
- **Difficulty scaling**: vein distance and stone density; later AI opponents
- **Feedback clarity**: cargo belly fill, floaters, mineral counter toward objective
- **Recovery from failure**: lost moles are cheap; R regenerates a fresh underground

---

## Core Loop

### Moment-to-Moment (30 seconds)
Order moles (click/drag-select, right-click context: dig/move/deposit), watch
cargo glint upward tick by tick, decide whether one more nugget is worth the
exposure — or throw a charge into the wall and take the shortcut.

### Short-Term (5–15 minutes)
Prospect (dig exploratory tunnels) → strike a vein → extend the lane → fill
cargo → return and bank → spend (charges now; production later) → push
deeper. Blasting opens shortcuts at the cost of pulverized spoil.

### Session-Level (30–120 minutes)
One skirmish: dig out an economy, find and destroy the enemy colony (enemy
AI is a later milestone; the slice's session is economy-building with a
100-mineral objective). The end-map is the match's story.

### Long-Term Progression
localStorage-persisted records/unlocks later. Real progression = player
knowledge: prospecting instincts and tunnel-design taste.

---

## Game Pillars

### Pillar 1: THE DIRT TRINITY
Dirt is resource, fog, and terrain in one material.
*Design test*: if a feature reveals, enriches, or reshapes the map through
anything other than digging or blasting dirt, cut it.

### Pillar 2: GREED PAYS THE PIPER
The richest rewards sit in the riskiest ground; the safe play is viable but
never optimal.
*Design test*: when tuning, if blasting or turtling strictly dominates
careful digging, retune.

### Pillar 3: EVERY MAP TELLS ITS WAR
The end-state excavation is a legible record of the whole match.
*Design test*: if a mechanic makes every match's map look the same, redesign it.

### Pillar 4: READABLE CHAOS
Full Worms spectacle, but the visual language stays binary — dark soil is
unknown, open space is known.
*Design test*: if a juicier effect muddies the known/unknown distinction, tone it down.

### Anti-Pillars (What This Game Is NOT)
- **NOT a base-building sim** — dirt remains the primary fortification (Pillar 1); the one exception is a small, expensive steel wall segment that is raised by a mole and then becomes blast-resistant terrain. It cannot be dug by hand and has no health bar — sustained explosives open a hole, and future rifles/cannons can chip through via the shared shot-damage path. No tech trees, barracks grids, or wall networks.
- **NOT online multiplayer** — no backend exists; P2P netcode is a scope trap at this size
- **NOT a story campaign** — expression comes from emergent moments
- **NOT a unit-roster bloat** — small, readable unit set; tunnel encounters must stay legible

---

## Inspiration and References

| Reference | What We Take | What We Do Differently | Why It Matters |
| ---- | ---- | ---- | ---- |
| Dune 2 | Harvest economy, permanent shroud, harvester greed | The spice is IN the fog — harvesting reveals | Proves the economy loop |
| Worms / Liero | Side-view destructible terrain, absurd weapons, real-time (Liero) | RTS command shell on top | Proves terrain chaos reads in real time |
| Dome Keeper | Dig-under-pressure tension | Multi-unit command, war economy | Proves dig tension carries games |

**Non-game inspirations**: ant-farm cross-sections (visual identity),
mining-cinema claustrophilia (*The Wages of Fear*, tunneling docs).

## Target Player Profile

| Attribute | Detail |
| ---- | ---- |
| **Age range** | 25–45 (grew up on 90s RTS) |
| **Gaming experience** | Mid-core / hardcore |
| **Time availability** | 15–45 min sessions, shareable via link |
| **Platform preference** | Browser (works, school, home) |
| **Current games** | AoE2/4, Barotrauma, Dome Keeper, AAA-strategy lulls |
| **What they're looking for** | The 90s RTS loop in a body nobody has shipped before |
| **What would turn them away** | Sluggish digging, unreadable action, install friction |

## Visual Identity Anchor

**Terrarium Cross-Section** — cozy, readable pixel-materials: strata-banded
soil, glinting green mineral veins, warm dark open space, chunky moles.
One-line rule: *every texel's material and seen/unseen state must be
readable at a glance at 100% zoom.* Supporting principles: (1) binary
fog/materials language, (2) destruction reads as subtraction (dark voids),
(3) units are the brightest organic things in frame.

---

## Technical Considerations

| Consideration | Assessment |
| ---- | ---- |
| **Engine** | Custom TypeScript + Canvas2D + Vite (ADR-001 in docs/ARCHITECTURE.md) |
| **Key Technical Challenges** | Pixel terrain with incremental collision/nav updates (solved in slice); RTS pathfinding in player-made tunnels (solved via monotonic-opening invariant); railgun penetration model (future) |
| **Art Style** | 2D texel materials + procedural dithering; placeholder mole sprites |
| **Art Pipeline Complexity** | Low — procedural colors, no asset files yet |
| **Audio Needs** | Minimal (later: chew/blast/ambient) |
| **Networking** | None. localStorage persistence only |
| **Content Volume** | 1 procedural map (endless via seeds); 2 unit types; 1 weapon |
| **Procedural Systems** | Seeded strata/vein/cave worldgen |

## Risks and Open Questions

### Design Risks
- Dig pacing must stay satisfying, not chore-like (mitigated: digRate tuning, auto-prospect)
- Blasting must beat digging *often enough* to create the tradeoff, without obsoleting diggers

### Technical Risks
- Falling/settling dirt would break the monotonic-opening pathfinding invariant — must be a deliberate later decision
- Many simultaneous diggers × brush cost is untested beyond a handful of units
- Railgun multi-layer penetration needs a swept-ray vs terrain model (future)

### Market Risks
- Niche genre mashup; browser discovery depends on shareability

### Open Questions
- Should explosions yield partial salvage (e.g. 25%) instead of pulverizing 100%? — playtest
- Enemy AI digger behavior (mirror-player heuristic vs scripted prospector)?
- Charge resupply: teleport-buy (current) vs depot walk (later logistics)?

## MVP Definition (this slice — IMPLEMENTED)

**Core hypothesis**: "Ordering moles to dig through unknown terrain for
profitable veins, then spending that profit on blasting, is fun in
isolation."

1. Procedural underground: dirt, stone blobs, mineral veins, hidden caves, bedrock border ✓
2. Starting chamber + depot ✓
3. Digger with RTS selection + contextual orders ✓
4. Tunnel carving through terrain ✓
5. Movement/collision through carved tunnels (A* on nav grid) ✓
6. Hidden deposits discovered by excavation (fog baked into terrain bitmap) ✓
7. Sapper explosive charges that permanently deform terrain ✓
8. Mineral collection: cargo, auto-return, depot banking, objective counter ✓
9. HUD: selection panel, cargo/charges, buy-charge economy, minimap, help ✓

**Explicitly NOT in MVP** (next milestones): buildings & production,
unit manufacturing, enemy AI, light/heavy/shell ammo pools, railgun,
seismic sensors, falling terrain.

### Scope Tiers

| Tier | Content | Features | Timeline |
| ---- | ---- | ---- | ---- |
| **MVP** | 1 map gen, 2 units, 1 weapon | Core loop (this slice) | done |
| **Vertical Slice+** | + enemy colony, basic AI | buildings, production, light ammo | +1–2 wk |
| **Alpha** | full ammo economy, railgun | combat depth, sensor pings | +2–4 wk |
| **Full Vision** | local duel, persistence | polish, audio, juice | +4–8 wk |

---

## Next Steps

- [x] Engine decision + slice architecture (docs/ARCHITECTURE.md)
- [x] First playable slice (this build)
- [ ] Playtest tuning pass (dig pacing, blast economy)
- [ ] Buildings + unit production milestone
- [ ] Enemy AI colony + win/lose conditions
- [ ] Ammunition economy (light/heavy/shells/explosives)
- [ ] Railgun architecture spike (penetration model)
