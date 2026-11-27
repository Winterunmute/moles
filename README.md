# MOLES

[**▶ Play MOLES in your browser**](https://winterunmute.github.io/moles/)

MOLES is a classic underground real-time strategy game inspired by *Dune II*, with Worms-style destructible terrain. Dig your own routes, excavate ore, gather resources, build a colony, and fight the Redclaw Colony across a three-mission campaign. The game runs entirely in the browser — no backend, account, or external service is required.

The campaign menu unlocks each mission after you clear the previous one, and cleared missions can be replayed. Progress is stored in your browser's local storage.

| Mission | Objective |
| --- | --- |
| Beneath the Surface | Mine your first seam, establish a barracks, recruit a rifle mole, and take the Redclaw outpost. |
| Tunnel Warfare | Make ammunition, defend the Narrows, and destroy an active rival colony. |
| The Deep Offensive | Breach the Ironroot Vault with cannons or dig around its defenses via the north or south routes. |

## Play locally

```sh
npm ci
npm run dev
```

Open the address printed by Vite. Vite uses a relative base path, so local development behaves normally and the same build can be served from `https://winterunmute.github.io/moles/`.

## Field controls

| Input | Action |
| --- | --- |
| Left click / drag | Select a mole, building, or squad |
| Shift + select | Modify the current unit selection |
| Right click | Move, dig, attack, return cargo to HQ, or assign work to a construction site |
| Advance | Move a rifle squad and engage enemies along the route |
| WASD / arrow keys / middle-drag | Pan |
| Mouse wheel / + / − | Zoom |
| Survey map / Space | Pan to a map point / center on the current selection |
| Ctrl + 1–9 / 1–9 | Save / recall a control group |
| X / Esc | Stop / cancel targeting or placement |
| F / R / C / E | Place a steel wall / rotate it / place a cannon / target a sapper charge |
| H | Open the field manual and sound settings |

A full digger brings ore to headquarters and returns to the seam. Select the HQ to recruit diggers, a barracks to recruit combat moles, or a workshop to order ammunition. Rifles and cannons draw from the colony stockpile. Sappers use carried charges, then draw from the stockpile. Blasts can hurt friendly moles and pulverize ore.

## Test and build

```sh
npm test
npm run build
npm run preview
```

`npm test` runs the Vitest suite. `npm run build` type-checks with TypeScript and writes the production site to `dist/`. Generated output and `node_modules/` are never committed; they are recreated by CI.

Diagnostics are available with `?debug` in the URL. Use F1 for navigation, F2 for colliders, and F3 for the full terrain view.

## GitHub Pages deployment

The site is published from the `main` branch by [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml). The workflow:

1. Installs dependencies from `package-lock.json` with `npm ci`.
2. Runs `npm test` and `npm run build`.
3. Uploads `dist/` as a GitHub Pages artifact.
4. Deploys the artifact to GitHub Pages.

Any push to `main` triggers a deployment. You can also run it manually from the repository's **Actions → Deploy to GitHub Pages → Run workflow** page. The repository's Pages source is set to **GitHub Actions**; failed tests or a failed build prevent publication.

To reproduce the setup for a fork:

1. Create a public repository named `moles` under the target GitHub account.
2. Push the source to its default branch, `main`.
3. In **Settings → Pages → Build and deployment**, choose **GitHub Actions** as the source.
4. Push to `main` or run the workflow manually, then check the **Actions** tab for deployment status.

See [the campaign milestone](docs/CAMPAIGN-MILESTONE.md) for architecture, verification, and release follow-up. The [original architecture notes](docs/ARCHITECTURE.md) document the prototype that the campaign extends.
