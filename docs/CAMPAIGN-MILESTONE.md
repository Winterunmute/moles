# MOLES campaign milestone

## Baseline

The supplied workspace contained the TypeScript prototype, dependencies, original design documents, and reports from November 10, 23, and 24. No Git metadata was present in the project or its parent, so the source history and uncommitted state could not be verified. The working files were used as the baseline.

The baseline had 45 passing tests across seven files and a passing TypeScript and Vite build. The prototype had working excavation, mineral delivery, steel walls, rifle and cannon ballistics, and sapper charges. It used one stockpile, a mineral milestone toast, and a Canvas developer HUD. Found issues included stale navigation references after structure cleanup, unsafe first waypoints from irregular tunnels, one weapon pool for all units, and no distinct structure or enemy visibility state.

## Implemented

- Three seeded campaign maps reuse the procedural geology and layer in reliable starting caves, resources, tunnels, and obstacles. The playable sectors expand from the Rootline outpost to the Ironroot Vault.
- `src/campaign.ts` owns deterministic mission setup, objective checks, result precedence, and sequential unlocks. Each restart creates a new world, navigation grid, simulation, and AI. Browser state persists completed missions.
- `src/sim/sim.ts` owns faction economics and job queues. Workers place and construct buildings, factories charge minerals on queue entry, population is reserved until deployment, and recruits wait for an open exit. Cancelling a live site or job refunds its cost. Destroyed facilities lose their jobs.
- `src/sim/colony-ai.ts` gives Redclaw a 2.5-second strategy interval. It mines real terrain, deposits ore, builds its workshop, buys units and ammo, and sends crews along mission-specific approaches. The same combat and terrain rules apply to both sides.
- Terrain stays authoritative for soil, ore, and finished steel. Its renderer updates dirty 32-texel chunks, including the final partial row. Survey memory records the last observed terrain and damage. Units, structures, and combat effects use current observation checks.
- Moving units walk to a reachable first waypoint before following A*. Construction replans paths that cross new sites. Units can route around a building before excavating, and rifle squads resume their advance after combat.
- The DOM game interface handles resource counters, production, orders, health, the survey map, and the campaign. The Canvas renderer handles the battlefield and preserves the original four-limbed mole sprites. Original procedural cover art and Web Audio cues require no network downloads.

## Verification and follow-up

- `npm test` passed all 55 tests across eight files, including ten new campaign and colony tests. The playthrough tests reached victory in all three missions from stock starting conditions. The final siege used workshops and two forward cannons to destroy the Redclaw gun, widen a steel breach until it opened for navigation, and take the headquarters.
- `npm run build` passed. The HTML, CSS, and JavaScript total approximately 40 kB gzipped. The Windows sandbox required a temporary path alias to run npm's Windows command shims. The build outputs are in the workspace's `dist/`.
- Chromium loaded the production build at `/portfolio/moles/` with no script errors or failed asset requests. Browser automation won Mission 1 through canvas and panel actions, checked that the unlock persisted, and entered Mission 2. It used a storage fixture to open Mission 3, made shells in a workshop, and used the minimap. The run also checked the field manual, placement cancellation, restart, queue cancellation, and narrow layout.
- Desktop and phone-width screenshots were inspected. Full browser victories were exercised for Mission 1. Missions 2 and 3 reached victory in the headless simulation. Independent balance and accessibility playtesting across browsers and devices remain release follow-up.

Rival strategy uses authored approach lanes, one local mining program, and bounded production. The campaign saves completed missions. Active missions restart from their original layout. The vault's central assault was verified through victory. Its northern and southern bypasses still need independent playthroughs, alongside a longer low-end-device performance pass.

