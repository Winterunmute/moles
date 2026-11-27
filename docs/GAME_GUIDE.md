# MOLES — game guide

This is the authoritative gameplay reference for the currently implemented version of MOLES. It is derived from the mission data, unit/building definitions, input handling, command bar, and simulation code. Planned features are explicitly excluded.

- **Play in the browser:** <https://winterunmute.github.io/moles/>
- **Repository:** <https://github.com/Winterunmute/moles>

## Overview

MOLES is a singleplayer underground real-time strategy game inspired by *Dune II* and Worms-style destructible terrain. You lead the Lamplight Colony against Redclaw beneath the roots: explore a seeded cavern, dig new routes, mine green ore, construct facilities and fortifications, manufacture ammunition, and destroy the enemy headquarters. The game has a three-mission campaign and standalone Skirmish/Sandbox modes.

The core loop is:

1. Select diggers and excavate toward mineral seams or objectives.
2. Return ore to the Colony HQ to bank minerals.
3. Spend minerals on construction, recruitment, and ammunition.
4. Use rifles, cannons, and sappers to break through terrain and enemy defenses.
5. Complete campaign objectives, defeat the rival HQ in Skirmish, or experiment freely in Sandbox while keeping your own HQ alive.

The battlefield is a destructible texel grid. Dirt and stone are excavated by diggers; mineral texels yield ore only when carefully dug by a digger. Bedrock is indestructible. Finished steel plating cannot be hand-dug and must be worn down by repeated shots, shells, or charges. Diggers stop when they are blocked by steel, bedrock, or a building.

Both factions have independent mineral and ammunition stockpiles, separate production queues, population limits, and faction-owned units and structures.

> **Progress:** Cleared campaign missions unlock the next mission. Progress is stored in browser local storage under `moles-campaign-v1`. Cleared missions can be replayed. Skirmish and Sandbox do not read or write that progress.

## Campaign

Three missions are implemented. All are available from the campaign menu only after the previous mission is cleared.

| Mission | Sector | New mechanics | Main objectives |
| --- | --- | --- | --- |
| 1. Beneath the Surface | The Rootline | Mining, construction, recruitment, dirt plugs | Bank 30 minerals, build a Barracks, recruit a Rifle Mole, destroy the Redclaw outpost |
| 2. Tunnel Warfare | The Silt Narrows | Ammunition manufacture, live rival colony | Produce light ammunition, destroy the Redclaw headquarters |
| 3. The Deep Offensive | The Ironroot Vault | Sappers, shells, cannons, steel barricade, multi-route siege | Destroy the Redclaw headquarters |

Global rules: `POPULATION_CAP = 24`, `PRODUCTION_QUEUE_CAP = 5`. Queued recruits reserve population slots. Production waits for a free exit cell beside its building. Canceling a job refunds its mineral cost. Canceling an unfinished construction site refunds its cost.

### 1. Beneath the Surface

**Description.** The Lamplight Colony has struck green ore beneath the old roots. Establish a mine, build a barracks, and destroy a Redclaw lookout across the eastern seam.

**Starting conditions**

- Seed `3641`, battlefield boundary `[30,102,270,255]`.
- Player HQ at `[95,180]`; enemy outpost HQ at `[222,180]` with **135 HP**.
- Player supplies: **45 minerals**, **55 light rounds**, **0 shells**, **0 charges**.
- Enemy supplies: **0 minerals**, **12 light rounds**, **0 shells**, **0 charges**.
- Three mineral seams and two dirt plugs block the central route.
- Both starting diggers begin on `hold`; they will not auto-prospect until ordered.

**Starting units and buildings**

- Player: **2 Digger Moles**, **1 Rifle Mole**. No buildings beyond the HQ.
- Enemy: **1 Rifle Mole**. No AI economy or reinforcement plan.

**Available construction**

- Barracks — 55 minerals.
- Steel Wall — 25 minerals.

**Available recruitment and ammunition**

- Colony HQ: Digger Mole — 20 minerals.
- Barracks, once built: Rifle Mole — 40 minerals.
- Sapper Mole is not available in this mission.
- No Ammo Workshop is unlockable. You start with 55 light rounds and cannot manufacture more. Shells and charges are unavailable.

**Mission-specific mechanics**

- A hint marker at `[148,171]` highlights the first ore seam until 30 minerals have been deposited.
- Dirt plugs at `[158,180,171,190]` and `[155,169,171,179]` must be excavated or blasted to open the route east.
- The enemy has no `ColonyAI` plan: the single rifle defends the outpost and engages targets within visibility.

**Victory / defeat**

- **Victory:** deposit at least 30 minerals, build a Barracks, produce at least one Rifle Mole, and destroy the enemy HQ.
- **Defeat:** your Colony HQ is destroyed. Defeat is evaluated before victory.

**New compared with previous mission:** first mission.

### 2. Tunnel Warfare

**Description.** Redclaw crews are cutting through the old freight tunnel. Recruit rifles, keep the workshop fed, and break the rival command post in the east.

**Starting conditions**

- Seed `5973`, battlefield boundary `[20,64,520,306]`.
- Player HQ at `[95,180]`; enemy HQ at `[432,180]` with **260 HP**.
- Player supplies: **118 minerals**, **28 light rounds**, **0 shells**, **0 charges**.
- Enemy supplies: **75 minerals**, **40 light rounds**, **0 shells**, **0 charges**.
- Five ore seams, three dirt plugs, and a northern side tunnel.

**Starting units and buildings**

- Player: **2 Digger Moles**, **2 Rifle Moles**, **1 Barracks**.
- Enemy: **2 Digger Moles**, **2 Rifle Moles**, **1 Barracks**.

**Available construction**

- Barracks — 55 minerals.
- Ammo Workshop — 45 minerals.
- Steel Wall — 25 minerals.

**Available recruitment and ammunition**

- Colony HQ: Digger Mole — 20 minerals.
- Barracks: Rifle Mole — 40 minerals.
- Sapper Mole is not available in this mission.
- Ammo Workshop: **36 light rounds** — 12 minerals. Shells and explosive charges are not exposed in this mission.

**Enemy behavior**

The rival colony uses a live AI plan:

- Keeps up to two diggers; queues replacements when needed.
- Sends the first digger to mine the seam at `[465,160]`.
- Builds an Ammo Workshop at `[457,201]` if absent.
- Keeps light rounds above 22; queues light ammunition when low.
- Recruits rifles while rifle count is below 4, light stock is above 12, and minerals permit.
- After a 46-second retaliation delay, the second digger and rifles advance along `[319,180] → [245,180] → [182,180] → [145,180] → [116,168]`, with raids every 13 seconds.

**Victory / defeat**

- **Victory:** produce at least one batch of light ammunition and destroy the enemy HQ.
- **Defeat:** your Colony HQ is destroyed.

**New compared with mission 1:** persistent rival economy, ammunition manufacture, larger map, multiple approach routes, an enemy barracks, and timed raids.

### 3. The Deep Offensive

**Description.** Redclaw has plated the central approach and trained a cannon on it. Shell the barricade, tunnel around through the north ridge or southern ore fields, and bring down their deep headquarters.

**Starting conditions**

- Seed `6637`, battlefield boundary `[15,14,614,344]`.
- Player HQ at `[95,180]`; enemy HQ at `[530,178]` with **260 HP**.
- Player supplies: **160 minerals**, **78 light rounds**, **6 shells**, **0 charges**.
- Enemy supplies: **108 minerals**, **63 light rounds**, **5 shells**, **0 charges**.
- Three broad approach routes: central, north, and south.
- Two enemy steel wall plates at `[449,174]` and `[449,189]` block the central approach.

**Starting units and buildings**

- Player: **3 Digger Moles**, **3 Rifle Moles**, **1 Sapper Mole**; **1 Barracks**, **1 Ammo Workshop**.
- Enemy: **2 Digger Moles**, **3 Rifle Moles**; **1 Barracks**, **1 Ammo Workshop**, **1 Cannon Emplacement**, and the two steel walls.

**Available construction**

- Barracks — 55 minerals.
- Ammo Workshop — 45 minerals.
- Steel Wall — 25 minerals.
- Cannon Emplacement — 60 minerals.

**Available recruitment and ammunition**

- Colony HQ: Digger Mole — 20 minerals.
- Barracks: Rifle Mole — 40 minerals; Sapper Mole — 35 minerals.
- Ammo Workshop: **36 light rounds** — 12 minerals; **8 shells** — 20 minerals; **3 explosive charges** — 24 minerals.

**Enemy behavior**

The rival uses the same economy loop as mission 2 with a stronger plan:

- Retaliation delay 70 seconds, raids every 17 seconds, target rifle strength 5.
- Mines `[560,153]` and builds its workshop at `[563,194]`.
- Raids along `[479,218] → [425,263] → [317,273] → [223,262] → [171,232] → [129,205]`.
- Queues shells when it has a cannon and fewer than 3 shells.
- The pre-placed cannon auto-acquires visible player targets within range 110 and fires shells; it also accepts explicit attack and attack-ground orders.

**Victory / defeat**

- **Victory:** destroy the enemy HQ. There are no prerequisite objectives.
- **Defeat:** your Colony HQ is destroyed.

**New compared with mission 2:** sappers with carried explosive charges, shell ammunition, player and enemy cannons, steel fortifications, and north/south bypass tunnels.

## Skirmish

Skirmish is available immediately from the main menu. It uses the same simulation, factions, AI, production, command bar and renderer as the campaign, but it is generated as its own `Mission` with `mode: 'skirmish'` and `allTechnology: true`. Campaign unlocks and saved completion state are never changed.

### Setup

| Option | Values | Effect |
| --- | --- | --- |
| Opponent | `None · peaceful sandbox` / `One AI colony` | Adds or omits the Redclaw faction, AI plan and victory objective. |
| Starting resources | Standard / Generous / Sandbox | Sets player minerals, light rounds, shells and carried/stockpiled charges. Normal costs remain in force. |
| Map seed | Blank or a number | Blank chooses a random seed; a number reproduces the same cavern. |

Resource presets (minerals / light / shells / charges):

| Preset | Player | AI opponent |
| --- | --- | ---: |
| Standard | 260 / 90 / 8 / 3 | 220 / 70 / 6 / 0 |
| Generous | 600 / 180 / 24 / 10 | 360 / 110 / 12 / 0 |
| Sandbox | 3000 / 500 / 100 / 60 | 360 / 110 / 12 / 0 |

### Battlefield and starting conditions

- Boundary `[24,24,616,336]`; player HQ at `[94,180]`, rival HQ at `[546,180]` when an opponent is enabled.
- Three main approaches: a central tunnel, a northern mineral route and a southern mineral route, with dirt plugs to excavate.
- Twelve mineral deposits, stone geology from seeded world generation, and clear chambers for both colonies.
- Player starts with **3 Digger Moles, 2 Rifle Moles, 1 Sapper Mole**, a **Colony HQ**, **Barracks** and **Ammo Workshop**.
- With AI enabled, Redclaw starts with **2 Digger Moles, 3 Rifle Moles**, a **Colony HQ**, **Barracks**, **Ammo Workshop** and **Cannon Emplacement**. Its AI mines, produces ammunition and rifles, and raids along the central approach after a delay.
- With no opponent, no rival HQ, rival units, AI or objectives are created.

### Technology and victory

Skirmish derives its construction list from `STRUCTURES` (excluding the non-constructible HQ) and its production list from `JOBS`. Every implemented unit, structure, weapon and ammunition job is therefore exposed without a separate hand-maintained unlock list: Digger, Rifle and Sapper moles; Barracks, Ammo Workshop, Steel Wall and Cannon Emplacement; light rounds, shells and explosive charges. Costs, construction time, production time, ammunition consumption, population limits and queue limits all remain active.

- **AI opponent:** destroy the Redclaw headquarters to win; losing your Colony HQ is defeat. The result screen offers replay, a fresh setup or the main menu.
- **No opponent:** free play with no objectives, time limit or automatic victory. Your HQ can still be lost to friendly fire, but nothing is working toward that outcome.

## Campaign and skirmish progression

| Mode | Recruitable units | Constructible structures | Exposed ammunition jobs | Notable mechanics |
| --- | --- | --- | --- | --- |
| 1. Beneath the Surface | Digger, Rifle | Barracks, Steel Wall | None | Manual mining, dirt plugs, outpost assault |
| 2. Tunnel Warfare | Digger, Rifle | Barracks, Ammo Workshop, Steel Wall | Light rounds | Rival economy, light ammunition production, timed raids |
| 3. The Deep Offensive | Digger, Rifle, Sapper | Barracks, Ammo Workshop, Steel Wall, Cannon | Light rounds, shells, explosive charges | Cannons, steel barricade, sappers, multi-route siege |
| Skirmish / Sandbox | Digger, Rifle, Sapper | Barracks, Ammo Workshop, Steel Wall, Cannon | Light rounds, shells, explosive charges | All implemented technology from the start; AI or peaceful sandbox; seeded map |

Unit and building definitions may exist in source even when the command bar hides them. Sapper recruitment, shell production, and charge production are exposed only in campaign mission 3, but are available from the start in Skirmish and Sandbox.

## Unit roster

| Unit | Role | Cost / time | Facility | Weapon / ammo | Main abilities | Campaign availability | Skirmish availability |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Digger Mole** | Excavation and construction | 20 minerals / 5 s | Colony HQ | None | Careful excavation, mineral gathering, automatic deposit at HQ, auto-prospecting nearby revealed seams, placing and finishing construction sites | Starts all three missions; recruitable from HQ in all missions | Starts every match; recruitable from HQ |
| **Rifle Mole** | Ranged infantry | 40 minerals / 8 s | Barracks | Rifle / light rounds | Move through open terrain, attack units and structures, attack ground, Advance with engagement en route, auto-engage with light ammo; cannot dig or gather | Starts all three missions; recruitable wherever a Barracks exists | Starts every match; recruitable from Barracks |
| **Sapper Mole** | Demolitions | 35 minerals / 7 s | Barracks | Thrown charge / carried charges, then explosive stock | Throw charge at a point within 55 texels; cannot dig, gather, or build | Starts mission 3 only; recruitment exposed only in mission 3 | Starts both modes; recruitable from Barracks at no extra unlock cost |

Notes:

- Diggers carry up to 30 ore. Each mineral texel dug yields 2 minerals. A full digger returns to the HQ automatically; right-clicking the depot also deposits early.
- Diggers can dig toward a point through dirt, stone, and ore. They cannot dig steel or bedrock. If blocked for three seconds with no chewable progress, they stop with a warning.
- Rifle fire consumes one light round per shot and applies slight shot erosion to terrain. It is not an efficient excavation tool.
- Sappers start with 3 carried charges in campaign mission 3 and in both Skirmish modes. Carried charges are consumed before workshop-produced stock. Charges have a 1.4-second fuse and are stopped by the first solid texel or construction site they hit.
- All units use one shared order model: idle, move, dig, gather/deposit, attack, advance, or charge. Friendly fire from explosions affects all factions, including your own units.

## Building roster

Starting structures are placed by the mission and cannot be constructed by the player. Constructible structures require a selected digger to place an approved site on revealed, clear cavern floor.

| Building | Cost / time | Starting or constructible | Purpose and production | Special behavior | Campaign availability | Skirmish availability |
| --- | --- | --- | --- | --- | --- | --- |
| **Colony HQ** | 0 / 0 | Starting only for both factions | Mineral depot; recruits Digger Moles | Cannot be constructed; losing it ends the match | Every mission | Starting structure; rival HQ only when AI is enabled |
| **Barracks** | 55 / 7 s | Starting in missions 2–3; constructible from mission 1 | Recruits Rifle Moles and, from mission 3, Sapper Moles | HP structure; production queues are faction-owned | Constructible in all missions; Sapper job only in mission 3 | Starting and constructible; Rifle and Sapper jobs available |
| **Ammo Workshop** | 45 / 6 s | Starting for the player in mission 3; constructible from mission 2 | Manufactures ammunition | Exposed jobs expand by mission: light in mission 2; light, shells, charges in mission 3 | Constructible in missions 2–3 | Starting and constructible; all three jobs available |
| **Steel Wall** | 25 / 6 s | Constructible; enemy pre-places two in mission 3 | No production | On completion it stamps a steel plate into the terrain and the site entity disappears. It cannot be hand-dug and must be eroded by shots, shells, or charges. The site blocks navigation while under construction and is refundable on cancel. | Constructible in all missions | Constructible from the start |
| **Cannon Emplacement** | 60 / 9 s | Enemy starts one in mission 3; player constructible in mission 3 | Fires shells at visible enemies or explicit ground targets | HP-bearing structure with range 110; consumes shell stock; can be selectively held fire; no repair | Mission 3 only | Starting and constructible |

Placement rules: the footprint must be inside mission bounds, on revealed AIR floor, away from the depot zone, and clear of other structures and units. The mineral cost is charged when the site is ordered and refunded if canceled before completion.

## Weapons and ammunition

### Materials

| Material | Diggable | Hardness | Shot resistance | Blast resistance | Yield |
| --- | --- | ---: | ---: | ---: | ---: |
| Air | — | — | — | — | — |
| Dirt | Yes | 1.0 | 0 | 0 | 0 |
| Stone | Yes | 2.0 | 0.8 | 0 | 0 |
| Mineral | Yes | 1.6 | 0 | 0 | 2 when dug by a digger |
| Bedrock | No | Infinite | Infinite | Infinite | 0 |
| Steel | No | Infinite | 2.5 | 3.5 | 0 |

Careful digging accumulates effort divided by hardness. Blasts do not yield minerals. Steel accumulates distance-scaled blast and shot damage despite being indestructible to digging.

### Ammunition and production

| Stock type | Produced by | Job cost / output / time | Consumed by | Availability |
| --- | --- | --- | --- | --- |
| **Light rounds** | Ammo Workshop | 12 minerals → 36 rounds / 5 s | Rifle Moles | Starts in all missions; manufacturable from mission 2 and from the start in Skirmish |
| **Shells** | Ammo Workshop | 20 minerals → 8 shells / 7 s | Cannon Emplacements | Campaign mission 3; available from the start in Skirmish |
| **Explosive charges** | Ammo Workshop | 24 minerals → 3 charges / 6 s | Sapper Moles | Campaign mission 3; available from the start in Skirmish |

HUD totals show workshop-produced charges plus charges carried by player sappers. The shell and charge counters are hidden outside campaign mission 3, but are visible whenever all technology is unlocked.

### Weapons

| Weapon | User | Range / rate | Direct damage | Terrain effect |
| --- | --- | --- | --- | --- |
| **Rifle** | Rifle Mole | 70 texels / 0.55 s | 14 to units, 6 to structures | Small shot erosion; dirt eventually clears, stone resists, steel requires many repeated hits |
| **Cannon** | Cannon Emplacement | 110 texels / 3.2 s | 10 to units, 20 to structures; 55 blast damage in radius 17 | Crater radius 15 with core 6; clears soft terrain, erodes edges, and gradually damages steel |
| **Explosive charge** | Sapper Mole | Throw range 55, 1.4 s fuse | Up to 60 with falloff | Blast radius 13 with core 6; same crater behavior as shells; no mineral yield |

Projectiles use substepped collision against terrain, structures, units, and maximum range. Explosions apply indiscriminate friendly fire. A Rifle Mole with no light rounds cannot fire and reports shortage periodically.

**Implemented categories:** `light` rounds, shells, and explosive charges. **Not implemented:** heavy ammunition, railgun penetration, seismic sensors, per-unit ammunition inventories, and falling terrain. Those appear only as future ideas in older design documents.

## Controls

### Selection and orders

| Input | Action |
| --- | --- |
| Left click | Select a unit or player structure |
| Left drag | Box-select player units |
| Shift + left click | Add or remove a unit from the current selection |
| Right click | Contextual order: move, dig, gather, deposit, build, attack, throw charge, or set rally point when a production building is selected |
| `X` | Stop selected units or hold selected cannon fire |
| `Esc` | Cancel targeting or placement, or step back one command page |
| `H` | Open the field manual and sound settings |
| Main menu → Skirmish | Open opponent, starting resource and seed setup |

Right-click context resolution:

- **Diggers:** friendly HQ → deposit; own unfinished construction site → build; mineral or terrain otherwise → dig toward the location. The command bar also offers an explicit Gather target action.
- **Armed units:** visible enemy unit or structure → attack; solid terrain → attack it; explicit Attack ground fires at coordinates; Advance moves and engages along the route.
- **Sappers:** Throw charge targets a point within range.
- **Production buildings:** right-click sets a rally point. See [Rally points](#rally-points).

### Construction and production

| Input / UI | Action |
| --- | --- |
| Command bar → Build | Open the mission's construction page |
| Build page buttons | Choose Barracks, Ammo Workshop, Steel Wall, or Cannon (subject to mode unlocks and minerals) |
| `F` | Start Steel Wall placement |
| `R` | Rotate a steel wall while placing |
| `C` | Start Cannon placement (campaign mission 3 or Skirmish) |
| Left click while placing | Place the construction site |
| Right click / `Esc` | Cancel targeting or placement |
| Select HQ / Barracks / Workshop | Open its Recruit or Manufacture command page |
| `E` | Throw charge if a sapper is selected |
| Command bar → Cancel queued… | Refund and remove a queued job |

### Camera and minimap

| Input | Action |
| --- | --- |
| WASD / arrow keys | Pan |
| Middle drag | Pan |
| Mouse wheel | Zoom |
| `+` / `=` / `-` | Zoom in / out |
| Survey map click or drag | Pan to the mapped point |
| `Space` | Center on the current selection, or the HQ if nothing is selected |
| `Ctrl` + `1`–`9` | Save the current selection as a control group |
| `1`–`9` | Recall a control group |
| Top bar → Colony HQ | Select and center on your headquarters |
| Top bar → `−` / `+` | Zoom out / in |
| `?debug` + `F1` / `F2` / `F3` | Nav overlay / colliders / reveal-all (debug mode only) |

### Rally points

Rally point controls are available on every building that can produce units: the Colony HQ and the Barracks.

- Select the production building.
- Right-click a battlefield location to set its rally point, or use **Set Rally Point** in the bottom command bar and then click the destination.
- The command bar also offers **Clear Rally Point** while a rally is set. Clearing restores default spawn behavior.
- A flag and a line from the selected building to the rally point are shown only while that building is selected.

Newly produced units receive a contextual order toward their building's rally point. Diggers gather on a mineral seam or dig toward unexcavated terrain; other units move to open ground or an accessible spot near friendly buildings. Changing or clearing a rally point affects only units produced afterward.

### Help and sound

The field manual opened with `H` contains mute and volume controls. Audio is synthesized with Web Audio and unlocks after the first user interaction.

## Technical information

- **Stack:** TypeScript, Canvas2D, Vite 5, Vitest 2. No backend, external service, account, or runtime asset download is required.
- **Source layout:** `src/sim` (simulation, orders, combat, AI), `src/terrain` (destructible world and generation), `src/render` (Canvas2D rendering and sprites), `src/nav` (navigation grid), `src/data/defs.ts` (balance definitions), `src/input.ts` (input), `src/hud*` (command bar and UI), `src/campaign.ts` (missions and progression), `src/skirmish.ts` (generated Skirmish/Sandbox missions).
- **Local development**

  ```sh
  npm ci
  npm run dev
  ```

  Open the address printed by Vite.

- **Automated tests**

  ```sh
  npm test
  ```

- **Production build and preview**

  ```sh
  npm run build
  npm run preview
  ```

  `npm run build` type-checks with TypeScript and writes the site to `dist/`. Generated output and `node_modules` are not committed.

- **GitHub Pages deployment:** `.github/workflows/deploy.yml` runs on every push to `main` and can be started manually from **Actions → Deploy to GitHub Pages → Run workflow**. It runs `npm ci`, `npm test`, and `npm run build`, uploads `dist/` as a Pages artifact, and deploys it. The Pages source is GitHub Actions. Failed tests or build prevent publication.
- **Diagnostics:** append `?debug` to the URL, then use `F1`, `F2`, and `F3` for navigation, collider, and reveal-all overlays.

Historical design reports under `docs/` describe earlier milestones and are not authoritative for current gameplay. This guide and the source files take precedence.
