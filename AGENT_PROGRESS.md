# Agent Progress

## Current Status
- Working in `/Users/noname/projects/domoguess` on `main`.
- Base commit `1d9c5d2` shipped as `v1.1.3`; current working changes target `v1.1.4` (Android versionCode `10104`).
- No repository-level `AGENTS.md` is present; follow the user's persistent checkpoint instructions in the conversation.
- Vercel project/account deployment has not been linked. The repository is configured for zero-env import; the user must connect the GitHub repo in Vercel once.

## Completed & Verified
- Constructor supports floors, series, countries, regions and optional floor-plan/blueprint photos; filters are enforced server-side. JSON-array query encoding preserves comma-containing region names.
- Vercel uses a root Express export (`index.js`) with static frontend assets built to root `public/`; `/api/*` remains on the Express Function. No database, API key or external app server is required.
- Added per-instance in-flight city-catalogue request deduplication so concurrent `/api/catalogue` and `/api/round` requests share one upstream fetch.
- Isolated every Vercel round's filter config and 42s deadline per request instead of sharing the local background worker's mutable mode/deadline. Concurrent visitors can use different constructor filters in one warm Function. In-flight building IDs are reserved until the selected round is persisted, avoiding same-instance duplicates.
- Vercel UI stats polling is reduced from 3s to 15s. Initial round failure now offers a retry button and no longer tells website users to inspect a local API.
- Added `scripts/smoke-vercel.mjs` and `npm run smoke:vercel` to exercise the root Express entry's stats, guess-validation and API-404 routes without live scraper requests.
- Added a release workflow job that builds the Vercel static output, checks index/favicon/ambient audio assets, smoke-tests Express and gates publication. Desktop, Android and web jobs use Node 24, matching `engines.node`.
- `npm ci --no-audit` succeeds on the repaired lockfile. A lockfile-only re-resolution removed bundled optional Tailwind WASM entries; restored the previously verified `v1.1.3` lock structure and updated only its root version to `1.1.4`.
- Final verification: `npm ci --no-audit` succeeds from the committed-style lockfile; `npm test` 26/26; `npm run build:vercel`; `npm run smoke:vercel`; GitHub Actions YAML parse; static `index.html`, favicon and ambient audio checks; `npm run android:prepare`; `git diff --check` all pass.
- Added fixture tests for cold Vercel round creation (no background worker) and concurrent requests with distinct floor filters; both pass.
- `v1.1.3` GitHub Release previously published Android, Linux, Windows and both macOS installers. Workflow run 49253605890 completed successfully.

## Bugs/Hypotheses
- Vercel's live scraper/cache/status are per warm Function instance and reset on scale-down/redeploy; there is no shared durable queue/database. This is documented as an intentional zero-service trade-off. Encrypted round tokens allow a guess to be checked by another instance.
- First cold rounds still depend on Domofoto response time; Vercel request budget is bounded to 42s with Function max duration 60s. Upstream availability can delay/reject a round.
- Floor-plan recognition relies on source photo captions/alt/title; images without descriptive metadata may be classified as exterior.
- Vite reports a >500kB MapLibre chunk (about 1.1MB minified / 305kB gzip); it is an existing warning, not a build failure.
- `npm audit --omit=dev` reports four moderate `css-what` findings under Cheerio. npm's proposed fix downgrades Cheerio to incompatible 0.22.0; no unsafe forced dependency override was applied. Full audit also reports Electron/tooling findings requiring a separately planned major upgrade.

## Next Steps
1. Review final diff, commit and push the `v1.1.4` source/checkpoint changes to `main`.
2. Push annotated tag `v1.1.4`; verify the new web job plus Windows/Linux/macOS/Android builds and GitHub Release assets.
3. Hand the user the Vercel import link/instructions. Actual Vercel deployment remains unverified until the repository is connected to the user's Vercel account.

## Files Touched
- `AGENT_PROGRESS.md`
- `.github/workflows/desktop-release.yml`
- `package.json`, `package-lock.json`, `android/app/build.gradle`
- `client/src/App.jsx`, `client/src/index.css`
- `scripts/build-vercel.mjs`, `scripts/smoke-vercel.mjs`
- `server/live-scraper.js`, `server/live-scraper.test.js`
