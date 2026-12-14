# DomoGuess

DomoGuess is a GeoGuessr-style architecture guessing game. Inspect real photographs of residential buildings from Russia and other CIS countries, place a guess on the map, and see how close you were.

The game retrieves buildings and photographs from [Domofoto](https://domophoto.ru/) while you play. It does not rely on a prebuilt seven-building sample or a paid maps API.

![DomoGuess gameplay](docs/screenshots/gameplay.png)

## Download and play

You do not need Node.js, Python, Docker, a terminal, or any developer tools to play the desktop version. Download the installer for your operating system from the [latest GitHub release](https://github.com/ollxel/domoguess/releases/latest).

| Operating system | Download | Installation |
| --- | --- | --- |
| Windows 10 or later | `DomoGuess-...-win-x64.exe` | Run the installer. DomoGuess will be added to the Start menu and desktop. |
| macOS (Apple Silicon or Intel) | `DomoGuess-...-mac-...dmg` | Open the DMG and drag DomoGuess to Applications. |
| Linux (x64) | `DomoGuess-...-linux-x64.AppImage` | Make the file executable, then double-click it or launch it from your file manager. |

### Windows

1. Open the [latest release](https://github.com/ollxel/domoguess/releases/latest).
2. Download the Windows `.exe` installer.
3. Double-click the downloaded file and wait for installation to finish.
4. Start **DomoGuess** from the desktop shortcut or Start menu.

If Windows SmartScreen displays an unknown-app warning, check that the installer came from this project's GitHub Releases page. The current builds are not code-signed.

### macOS

1. Open the [latest release](https://github.com/ollxel/domoguess/releases/latest).
2. Download the `.dmg` file matching your Mac: `arm64` for Apple Silicon (M1/M2/M3/M4 and later), or `x64` for Intel.
3. Open the DMG and drag **DomoGuess** into **Applications**.
4. Open Applications and launch DomoGuess.

The app is currently distributed without an Apple Developer ID signature or notarization. On the first launch, macOS may say that it cannot verify the developer. If you trust the download, Control-click DomoGuess in Applications, choose **Open**, and confirm. If macOS still blocks it, open **System Settings → Privacy & Security**, scroll to the security message, and choose **Open Anyway**.

### Linux

1. Open the [latest release](https://github.com/ollxel/domoguess/releases/latest).
2. Download the `.AppImage` file.
3. In your file manager, open the file's Properties and enable **Allow executing file as a program** (the wording varies by desktop environment).
4. Double-click the AppImage to start DomoGuess.

If your desktop environment does not offer that option, run this one-time command in the download folder:

```bash
chmod +x DomoGuess-*.AppImage
```

AppImage requires FUSE 2 compatibility on some distributions. If it does not start, install the distribution's `libfuse2` compatibility package or use your distribution's AppImage support instructions.

## Screenshots

### Inspect a building and place your guess

![Gameplay view](docs/screenshots/gameplay.png)

### Round results

![Round results](docs/screenshots/round-result.png)

## How the game works

1. A locality is selected from the Domofoto catalogue of Russia and CIS countries.
2. A residential building with an available photograph is selected from that locality.
3. While you inspect the current building, the scraper prepares upcoming rounds in the background.
4. Place a pin on the map and submit your guess.
5. The result shows your location, the actual building location, the distance, score, building details, photo attribution, and the Domofoto source page.

The city catalogue is shuffled as a cycle: a locality is not selected again until the current cycle has been exhausted. A new random order is generated for the next cycle. Each selected city is sampled for residential buildings with photographs; missing photos and non-residential buildings are skipped.

The game supports multiple eligible photographs per building. Use the photo controls at the bottom of the viewer to inspect the other images of the same building.

The game constructor is available in Settings. It combines exact floor counts (1–30), one or more building series, countries, and regions. Empty multi-select lists leave that dimension unrestricted; selecting countries narrows the region list. The filters are applied by the live server-side sampler, not just in the interface.

Domofoto photo captions are checked for floor plans and drawings. These images are excluded by default; enable **Floor plans and blueprints** in the constructor to include them. Plan images are labeled in the photo viewer. Classification depends on the source photo title, alt text, or description, so an image with no descriptive metadata may not be recognized as a plan.

## Game modes

### Building selection

- **All residential houses** includes every residential building type available in the selected locality, including private and low-rise homes when Domofoto identifies them as residential.
- **Two or more storeys, excluding private houses** accepts residential buildings with at least two floors and rejects individual homes, cottages, detached private houses, and similar records. This filter is applied by the server before a round enters the queue.

### What to guess

- **Location mode** is the standard map round: inspect the photograph, place a pin, and score based on the distance to the building.
- **Building-series mode** shows four series/project codes. Choose the code that matches the photographed building. The correct answer stays on the server until you submit. After the answer, the result explains what a building series means and links to the Domofoto project/building page. No prior knowledge is required; compare the floor count, window rhythm, balconies, entrances, and facade layout.

The building filter and game mode can be combined. For example, choose multi-storey houses and then play either location rounds or series rounds.

## Settings and controls

- Zoom and pan the building photograph to inspect architectural details.
- Click the map to place or move your guess.
- Expand or pin the map when you need more room to choose a location.
- Change the map style, color theme, accent color, music volume, and round auto-advance delay in Settings.
- The original ambient soundtrack is optional and disabled by default.

## Data, privacy, and network access

DomoGuess runs its game server locally on your computer. The desktop app stores its working building cache and scraper state in the operating system's application-data directory. These files are not included in the installer and are not shared between users.

An internet connection is required to retrieve Domofoto pages and photographs and to load OpenFreeMap map tiles. The game uses OpenStreetMap-based map data and does not require a paid API key. Photo authorship and licence information are shown in the round result when available.

The scraper makes requests at a controlled pace and keeps a rolling queue of upcoming rounds. The local cache is a performance and deduplication aid, not a fixed-size game catalogue or an API quota.

## Android app (APK)

The Android build is a native Capacitor application. It contains the same React UI plus an embedded Node.js runtime that starts the existing Express API and live Domofoto scraper on the device loopback interface. The APK does not depend on a Vercel deployment or an externally hosted game server. Internet access is still required for Domofoto photos/pages and OpenFreeMap tiles.

The Android runtime stores its live building cache and scraper state in the app's private data directory. Uninstalling the app removes this local cache. The current APK is a universal sideload build for `armeabi-v7a`, `arm64-v8a`, and `x86_64`, and supports Android 7.0 (API 24) and later. It is signed with the standard Android debug signing key for direct installation; it is not a Google Play upload/AAB release.

### Build the APK locally

Requirements:

- Node.js 24 LTS or later and npm
- JDK 21
- Android SDK Platform 36 and Build Tools 36.0.0
- Android NDK 27.2.12479018 and CMake 3.22.1

Install the Android components with Android Studio's SDK Manager, then from the repository root run:

```bash
npm ci
npm test
npm run android:build
```

The APK is written to:

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

On Windows, the same `npm run android:build` command uses `gradlew.bat` automatically. The Android Gradle project can be opened in Android Studio with:

```bash
npm run android:prepare
npm run android:open
```

### Download the Android APK

The latest APK is attached to the [DomoGuess GitHub Releases](https://github.com/ollxel/domoguess/releases). Download `DomoGuess-*-android-universal.apk`, copy it to the phone, open it, and approve installation from that source when Android asks. The APK is built and attached automatically by GitHub Actions whenever a `v*` version tag is pushed.

## Building the desktop app from source

These instructions are for developers or contributors. Players should use the installers above instead.

### Requirements

- Node.js 22 LTS or later
- npm (included with Node.js)
- Git

### Windows, macOS, and Linux

1. Install Node.js from [nodejs.org](https://nodejs.org/) and Git from [git-scm.com](https://git-scm.com/downloads).
2. Clone the repository and enter its folder:

   ```bash
   git clone https://github.com/ollxel/domoguess.git
   cd domoguess
   ```

3. Install dependencies and run the checks:

   ```bash
   npm ci
   npm test
   ```

4. Build and launch the desktop app:

   ```bash
   npm run desktop:dev
   ```

### Create an installer

Build an installer for the current operating system:

```bash
npm run dist
```

Or choose a specific target:

```bash
npm run dist:mac
npm run dist:win
npm run dist:linux
```

The generated installers are written to `release/`.

## Automated desktop releases

GitHub Actions builds Windows, macOS, and Linux installers independently. To publish a release, push a version tag:

```bash
git tag v1.0.1
git push origin v1.0.1
```

The workflow runs the test suite, builds the web client, packages the desktop application on each operating system, and attaches the installers to a GitHub Release.

The macOS build workflow produces both Apple Silicon (`arm64`) and Intel (`x64`) installers. The Windows build produces an x64 installer. The Linux build produces an x64 AppImage.

## Development commands

Run the web client and API separately for browser-based development:

```bash
npm run dev
```

Open `http://127.0.0.1:5173`. The API listens on `http://127.0.0.1:4179`.

Useful API endpoints:

- `GET /api/health` — server and scraper status
- `GET /api/stats` — cache and stream statistics
- `GET /api/catalogue` — constructor options (countries, regions, series)
- `GET /api/round` — next building round; accepts `houseFilter`, `gameMode`, `floors`, `series`, `countries`, `regions`, and `includePlans`
- `POST /api/guess` — submit coordinates and calculate the score

Run tests with `npm test`, build the local/desktop client with `npm run build`, or prepare the Vercel CDN output with `npm run build:vercel`.

## Project structure

```text
domoguess/
├── .github/workflows/desktop-release.yml
├── index.js                 # Vercel Express backend entry point
├── vercel.json              # Vercel build and Function config
├── client/
│   ├── public/audio/ambient-loop.mp3
│   └── src/
│       ├── App.jsx
│       └── components/
├── desktop/main.js          # Electron desktop entry point
├── docs/screenshots/        # README screenshots
├── server/
│   ├── index.js             # Express API and map proxy
│   ├── live-scraper.js      # Domofoto city and building sampler
│   ├── scoring.js            # Distance and score calculation
│   ├── round-token.js        # Encrypted stateless round payloads
│   └── storage.js            # Local/ephemeral JSON cache
├── package.json
└── README.md
```

## Deploy the web version to Vercel

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/ollxel/domoguess)

The repository is configured for a no-environment-variable Vercel deployment. Import `ollxel/domoguess` at [vercel.com/new](https://vercel.com/new) and deploy with the detected Express settings; `vercel.json` supplies the frontend build command and Function duration. No database, API key, rewrite rules, or external server are required for the initial deployment.

The root `index.js` imports `express` directly and exports the application from `server/index.js`; keep that direct import in the Vercel entrypoint because the Express adapter uses it to detect the backend. The Vercel build places the React/Vite frontend in `public/` for the CDN and exports the Express API as a Node.js Function. The Function also bundles `public/**` and has a guarded `sendFile` fallback for the SPA and built assets, so the web UI is not dependent on CDN routing being available. Live rounds are requested on demand rather than relying on a permanently running worker. A per-install secret is generated during dependency installation/build, and each round carries an authenticated encrypted token so the answer can be checked even when Vercel routes the guess to another Function instance. Writable cache/state is kept under `/tmp`; it is an optimization, not durable shared storage.

**Serverless trade-offs:** cold starts can make the first round slower; the live catalogue/cache and scraper status are local to each warm Function instance and may reset when Vercel scales down or redeploys. This is intentionally a zero-service setup. A persistent shared catalogue, global statistics, or scheduled prewarming would require a shared database/queue integration. The desktop and Android versions keep their existing persistent local scraper behavior.

After importing the repository, Vercel automatically deploys pushes to the connected production branch and creates previews for other branches/PRs. The only manual step is connecting the repository to your Vercel account.

## Maps and attribution

The map uses MapLibre GL JS with OpenFreeMap styles and OpenStreetMap-based data. No paid map API key is required. Map and photo availability depend on the upstream providers.
