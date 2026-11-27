# MOLES — GitHub Pages publication report

## Task

Prepare, verify, commit, and publish the current MOLES browser game at <https://winterunmute.github.io/moles/>.

## Repository and naming

- Local project directory remains `C:\Users\Ricka\Desktop\Dev\WormsRTS\WormRTS`; it was not renamed.
- The local directory initially had no `.git` metadata, no remote, and no working tree to preserve.
- GitHub CLI was authenticated as `Winterunmute` with `repo` and `workflow` scopes.
- A targeted account search found no existing `moles` repository and no other remote repository containing this MOLES project. The similarly named private `Winterunmute/digging` repository is a separate Godot project and was not touched.
- Created the public repository `Winterunmute/moles` at <https://github.com/Winterunmute/moles>.
- No rename was performed because there was no existing MOLES repository to rename. No private-to-public visibility change was needed; the new repository was created public as required for the requested public Pages URL.
- Default branch: `main`. Local remote: `https://github.com/Winterunmute/moles.git`.
- Repository description and homepage were set to the game and playable URL.

## Changes published

- `.github/workflows/deploy.yml`
  - Runs on push to `main` and via `workflow_dispatch`.
  - Performs `npm ci`, `npm test`, and `npm run build` before upload.
  - Uploads `dist/` with `actions/upload-pages-artifact@v3`.
  - Deploys with `actions/deploy-pages@v4`.
  - Uses minimal permissions: `contents: read`, `pages: write`, `id-token: write`.
  - Uses Node 24 for the build job.
- `index.html`
  - Browser tab title is now exactly `MOLES`.
  - Added favicon link and updated the meta description.
- `public/favicon.svg`
  - New mole-themed SVG favicon based on the existing sprite palette and geometry.
- `vite.config.ts`
  - Kept the relative `base: './'`, which emits asset URLs that work under `/moles/` and during normal local development.
- `README.md`
  - Prominent playable link, game description, local development, test/build, and Pages deployment instructions.
- `.gitignore`
  - Excludes `node_modules/`, `dist/`, logs, `.DS_Store`, the internal `prompt.md`, and local `production/` status files.
- Initial commit: `3c5e4dc` (`Publish MOLES to GitHub Pages`).
- Workflow follow-up commit: `8d22b03` (`Use Node 24 in Pages workflow`).
- Generated build output and `node_modules` were not committed.

## Verification before publication

- `npm test`: 11 test files, 75 tests passed (including the rally-point and Skirmish suites).
- `npm run build`: TypeScript check and Vite production build succeeded.
- Built output: `index.html`, CSS, JS, and `favicon.svg`; all asset URLs are relative.
- Served `dist/` from a local `/moles/` subdirectory. HTTP checks returned 200 for the page, favicon, JS, and CSS.
- Playwright/Chromium production build verification: 16/16 checks passed, covering menu load, campaign start, terrain rendering, unit selection, right-click orders, construction placement and mineral spending, GUI buttons, audio context unlock after user interaction, and campaign progress persistence after refresh. No console, page, or request errors were observed.

## GitHub Actions deployment

- GitHub Pages was enabled through the API with `build_type: workflow`, source branch `main`, path `/`.
- First deployment: run `46009763655`, status `success`.
- Latest game-code deployment after the Node 24 update: run `46009931282`, status `success`.
- Run URL: <https://github.com/Winterunmute/moles/actions/runs/46009931282>
- A later documentation-only commit also triggers the workflow, but does not change the published game bundle.

## Production verification

- Public URL returned HTTP 200 and the expected MOLES menu markup.
- Playwright/Chromium verification against <https://winterunmute.github.io/moles/> passed 16/16 checks with no console, page, or request errors.

## Remaining notes

- GitHub emits an informational annotation that the pinned major versions of some official Actions still target Node.js 20 and are forced to run on Node.js 24. The workflow completes successfully; this is not a deployment blocker.
- No manual steps remain for publication.
