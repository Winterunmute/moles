# Documentation accuracy audit

Prepared during the rally-point and Skirmish milestones. `docs/GAME_GUIDE.md` and source files are now authoritative; older reports remain historical.

## Authoritative sources

- `src/campaign.ts` — missions, objectives, progression, victory/defeat.
- `src/data/defs.ts` — units, structures, jobs, weapons, materials, caps.
- `src/sim/*.ts` — orders, production, factions, combat, rival AI.
- `src/skirmish.ts` — generated Skirmish/Sandbox missions and resource presets.
- `src/input.ts`, `src/hud-commands.ts`, `src/hud.ts`, `src/main.ts` — controls and UI exposure.

## Inconsistencies found

1. `design/gdd/game-concept.md` describes an older MVP: two units, one weapon, no buildings, production, AI, ammunition economy, or persistence. The shipped game has three units, rifles/cannons/charges, five structure types, faction production, rival AI, three objective-driven missions, and localStorage progress. Its “NOT a story campaign” note is obsolete.
2. `docs/ARCHITECTURE.md` lists stale limitations: no factions, no audio, no persistence, and player-owned walls only. All are contradicted by current source and mission 3.
3. `docs/ARCHITECTURE.md` says `R` regenerates the world. Current `R` rotates a Steel Wall during placement; F1–F3 require `?debug`.
4. Older architecture notes describe a generic cannon hit; the shipped cannon uses `World.explode()` through `detonate()` and requires repeated shells against steel.
5. `src/data/defs.ts` has a stale comment claiming roughly three rifle hits per steel texel. Actual tuning is `terrainShotPower = 0.12` against `shotResistance = 2.5`, roughly twenty point-blank hits.
6. Historical reports under `docs/` describe superseded controls (`G`, `B`, `Tab` rotation), old wall HP, and pre-production systems. They should not be used as gameplay documentation.
7. `docs/CAMPAIGN-MILESTONE.md` cites a `/portfolio/moles/` path and an older test count. The live path is `/moles/`; current suites have 11 files and 75 tests after the Skirmish work.
8. The previous README said mission 2 involved defending the Narrows and that right-click always returned cargo. Mission 2 objectives are light ammunition production and destroying the rival HQ; right-click is contextual and now also sets rally points when a producer is selected.
9. Older design documents describe only a campaign and no standalone Skirmish or Sandbox. Both modes are now implemented from the main menu, with all technology unlocked and no campaign persistence.

No balance, cost, or availability values were changed to reconcile these documents.
