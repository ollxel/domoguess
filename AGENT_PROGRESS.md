# Agent Progress

## Current Status
- Working in `/Users/noname/projects/domoguess` on `main`, starting from `77a3aaf`.
- No `AGENTS.md` is present in this repository; the similarly named file in sibling `simplat` is unrelated.
- Target release version is `1.1.3` (Android versionCode `10103`).

## Completed & Verified
- Added `server/game-config.js` to normalize constructor filters and match building/city metadata.
- Added constructor UI for floor counts (1–30), known series, countries, regions, and optional floor-plan/blueprint photos.
- Added `/api/catalogue`; live smoke test returned 3,477 localities, 9 countries, 154 regions and 20 initial series choices.
- Added plan-photo classification based on photo captions/alt/title; default excludes plans, opt-in includes them. Photo viewer labels recognized plan images.
- Preserved existing all-residential / 2+ floors excluding private houses / series quiz modes.
- `npm test`: 23/23 pass. `npm run build`, `npm run build:vercel`, and `npm run android:prepare` pass; Android staging includes `server/game-config.js`. `npm ci` now passes after regenerating missing optional WASI dependency lock entries.
- `npm run dist:mac` succeeded for Apple Silicon; generated `release/DomoGuess-1.1.3-mac-arm64.dmg` (~199 MiB).

## Bugs/Hypotheses
- Region names include commas (e.g. `Россия, Астраханская область`); UI now sends JSON arrays in query params to avoid lossy comma splitting.
- Constructor queues are keyed by normalized config; new configs get independent queues. Persistent state only restores legacy named queues, so custom queues are rebuilt after process restart (intended).
- Plan recognition is metadata/caption heuristic; images with no descriptive metadata may be classified as exterior.
- Final web/Vercel and Android staging runs pass; macOS DMG exists and `hdiutil verify` reports a valid checksum. A repeated local electron-builder invocation returned exit 1 after producing a valid DMG; GitHub release workflow will build all target platforms from the committed source.

## Next Steps
1. Commit and push corrected lockfile.
2. Delete and recreate remote `v1.1.3` tag at corrected commit to rerun release workflow.
3. Verify GitHub Actions builds Windows/Linux/macOS/Android and publishes release assets.

## Files Touched
- `AGENT_PROGRESS.md`
- `README.md`, `package.json`, `package-lock.json`, `android/app/build.gradle`
- `client/src/App.jsx`, `client/src/components/PhotoViewer.jsx`, `client/src/index.css`
- `server/game-config.js`, `server/game-config.test.js`, `server/index.js`, `server/live-scraper.js`, `server/live-scraper.test.js`
