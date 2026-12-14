# Agent Progress

## Current Status
- Working in `/Users/noname/projects/domoguess` on `main`.
- Code commit `cafaf0b` and annotated tag `v1.1.4` are pushed; GitHub Release is published.
- `v1.1.4` contains the constructor, Vercel serverless hardening and refreshed builds for Windows, Linux, macOS and Android.
- Repository is configured for a no-environment-variable Vercel import. The user's Vercel account is not connected from this session, so a production URL has not yet been created.

## Completed & Verified
- Constructor supports floors, series, countries, regions and optional floor-plan/blueprint photos; filters are enforced server-side. JSON-array query encoding preserves comma-containing region names.
- Vercel uses root Express export (`index.js`) with frontend assets in root `public/`; `/api/*` remains on the Express Function. No database, API key or external app server is needed for the initial deployment.
- City-catalogue refreshes are deduplicated per warm Function instance.
- Vercel round requests own their filter config and 42s deadline; they do not share the local background worker's mutable mode/deadline. Concurrent visitors can use different constructor filters in one warm Function. In-flight building IDs are reserved until persisted.
- Vercel stats polling is 15s rather than 3s. Failed initial round loads show a retry button and no longer mention a local API.
- `scripts/smoke-vercel.mjs` and `npm run smoke:vercel` validate the root Express entry's stats, guess-validation and API-404 routes without touching the live scraper.
- Release CI has a required Vercel job: Node 24, `npm ci`, tests, `build:vercel`, CDN asset checks and Express smoke. Desktop/Android jobs also use Node 24 to match `engines.node`.
- Clean install and local checks passed: `npm ci --no-audit`; `npm test` 26/26; `npm run build:vercel`; `npm run smoke:vercel`; YAML parse; static `index.html`, favicon and ambient-audio checks; `npm run android:prepare`; `git diff --check`.
- `@vercel/nft print index.js` traced 1,234 files / 15.13 MiB locally, including ignored Android staging output; this is below Vercel's documented 250 MiB standard Function bundle limit.
- GitHub Actions run `49258301617` completed successfully: Linux AppImage, Windows EXE, macOS arm64/x64 DMGs, Android APK and Vercel web verification. APK signature and package metadata were verified.
- Release `https://github.com/ollxel/domoguess/releases/tag/v1.1.4` is published (not draft) with five assets:
  - `DomoGuess-1.1.4-android-universal.apk` (380,509,041 bytes)
  - `DomoGuess-1.1.4-linux-x86_64.AppImage` (134,990,643 bytes)
  - `DomoGuess-1.1.4-mac-arm64.dmg` (208,807,099 bytes)
  - `DomoGuess-1.1.4-mac-x64.dmg` (213,547,702 bytes)
  - `DomoGuess-1.1.4-win-x64.exe` (113,574,210 bytes)
- The README includes a Deploy with Vercel button targeting `ollxel/domoguess` and states no env variables are required.

## Bugs/Hypotheses
- Vercel cache/catalogue/status remain per warm Function instance and reset on scale-down/redeploy; `/tmp` is not durable shared storage. Cross-instance round validation is handled by authenticated encrypted tokens, but the live scraper cache is intentionally not globally shared.
- First cold rounds depend on Domofoto response time; per-request budget is 42s and Function max duration is 60s. Upstream availability can delay/reject a round.
- Floor-plan recognition relies on source captions/alt/title; images without descriptive metadata may be classified as exterior.
- Vite reports a >500kB MapLibre chunk (about 1.1MB minified / 305kB gzip); it is an existing warning, not a build failure.
- `npm audit --omit=dev` reports four moderate `css-what` findings under Cheerio. npm's proposed fix downgrades Cheerio to incompatible 0.22.0; no unsafe forced override was applied. Full audit also reports Electron/tooling findings requiring a separately planned major upgrade.

## Next Steps
1. Import `ollxel/domoguess` using the README's Deploy with Vercel button (or `https://vercel.com/new`); keep detected settings and click Deploy. No environment variables or database setup are required.
2. Confirm the first production deployment URL in the Vercel dashboard. Subsequent pushes to `main` will trigger Vercel deployments once Git integration is connected.
3. If first-round latency is excessive for the chosen Vercel plan/region, review Function logs and Domofoto response times before adding persistent storage or a separate worker.

## Files Touched
- `AGENT_PROGRESS.md`
- `.github/workflows/desktop-release.yml`
- `package.json`, `package-lock.json`, `android/app/build.gradle`
- `client/src/App.jsx`, `client/src/index.css`
- `scripts/build-vercel.mjs`, `scripts/smoke-vercel.mjs`
- `server/live-scraper.js`, `server/live-scraper.test.js`
