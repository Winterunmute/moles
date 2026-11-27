# MOLES

[**▶ Play MOLES in your browser**](https://winterunmute.github.io/moles/)

MOLES is a classic underground real-time strategy game inspired by *Dune II* and Worms-style destructible terrain. Dig tunnels, mine ore, gather resources, build a base, manufacture ammunition, and fight the Redclaw Colony. It offers a three-mission singleplayer campaign plus standalone Skirmish and peaceful Sandbox modes, and runs entirely in the browser with no backend or external service.

For the complete mission, unit, building, weapon, and control reference, see **[docs/GAME_GUIDE.md](docs/GAME_GUIDE.md)**.

## Campaign

| Mission | Main objective |
| --- | --- |
| **1. Beneath the Surface** | Bank 30 minerals, build a Barracks, recruit a Rifle Mole, and destroy the Redclaw outpost. |
| **2. Tunnel Warfare** | Produce light ammunition and destroy the rival headquarters while a live Redclaw colony mines, builds, and raids. |
| **3. The Deep Offensive** | Breach the steel barricade by shell, charge, or the north/south tunnels, then destroy the Redclaw headquarters. |

Missions unlock in sequence. Progress is stored in browser local storage, and cleared missions can be replayed.

## Skirmish

Choose **Skirmish** on the main menu; no campaign progress is required. The compact setup offers:

- **Opponent:** one AI colony, or none for a peaceful sandbox.
- **Starting resources:** Standard, Generous, or Sandbox.
- **Map seed:** blank for a random cavern, or a number to reproduce the same battlefield.

Every implemented unit, constructible building, fortification, weapon and ammunition job is available immediately, with normal costs and production times. Against AI, destroying the rival HQ wins and losing your HQ defeats you. With no opponent, there are no objectives or time limits. Skirmish never changes campaign unlocks or saved progress.

## Content at a glance

- **Units:** Digger Mole (excavation, mining, construction), Rifle Mole (light-round ranged combat), Sapper Mole (explosive charges; mission 3 only).
- **Buildings:** Colony HQ (depot and digger production), Barracks (rifles and sappers), Ammo Workshop (ammunition), Steel Wall (terrain fortification), Cannon Emplacement (shell artillery; mission 3).
- **Weapons:** rifles with light rounds, cannons with shells, and sapper explosive charges. Steel cannot be hand-dug and must be worn down by repeated shots, shells, or charges.
- **Rally points:** Colony HQ and Barracks hold independent rally points for future recruits, set by right-click or the command bar.

Campaign availability is mission-specific: shells, explosive charges, sappers, and cannons are exposed only in mission 3. Skirmish removes those restrictions. The game guide documents exact starting conditions and unlocks for every mode.

## Play locally

```sh
npm ci
npm run dev
```

Open the address printed by Vite. Progress is stored in the browser, so local play and the published site use separate saves.

## Test and build

```sh
npm test
npm run build
npm run preview
```

`npm test` runs the Vitest suite. `npm run build` type-checks with TypeScript and writes the production site to `dist/`. Generated output and `node_modules/` are not committed.

## GitHub Pages

Pushes to `main` run [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml), which installs from `package-lock.json`, runs tests and the production build, uploads `dist/`, and deploys it with GitHub Actions. The workflow can also be started manually from **Actions → Deploy to GitHub Pages → Run workflow**. Failed tests or a failed build prevent publication.

Historical reports and design documents under `docs/` describe earlier milestones; `docs/GAME_GUIDE.md` and the source files are authoritative for current gameplay.
