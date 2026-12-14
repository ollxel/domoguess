import express from 'express';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { getBuildings } from './storage.js';
import { liveDomofotoStream } from './live-scraper.js';
import { haversineKm, scoreForDistance } from './scoring.js';
import { createRoundToken, readRoundToken } from './round-token.js';

const app = express();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const allowedOrigins = new Set([
    'http://localhost', 'https://localhost',
    'http://127.0.0.1', 'https://127.0.0.1',
    'capacitor://localhost'
  ]);
  if (origin && allowedOrigins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

const MAP_STYLE_NAMES = new Set(['liberty', 'bright', 'positron', 'dark']);
const MAP_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const mapResourceCache = new Map();
const MAP_SPRITE_BASE = 'https://tiles.openfreemap.org/sprites/ofm_f384/ofm';

async function fetchMapResource(cacheKey, url, { json = true } = {}) {
  const cached = mapResourceCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  let lastError;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { Accept: json ? 'application/json' : 'image/png,application/octet-stream;q=0.9,*/*;q=0.8', 'User-Agent': 'DomoGuess-local-map-proxy/1.0' },
        signal: AbortSignal.timeout(15_000)
      });
      if (!response.ok) throw new Error(`OpenFreeMap HTTP ${response.status}`);
      if (json) {
        const body = await response.text();
        if (!body.trim()) throw new Error('OpenFreeMap вернул пустой JSON-ответ.');
        const value = JSON.parse(body);
        if (!value || typeof value !== 'object') throw new Error('Некорректный JSON OpenFreeMap.');
        mapResourceCache.set(cacheKey, { value, expiresAt: Date.now() + MAP_CACHE_TTL_MS });
        return value;
      }
      const value = Buffer.from(await response.arrayBuffer());
      if (!value.length) throw new Error('OpenFreeMap вернул пустой файл спрайта.');
      mapResourceCache.set(cacheKey, { value, expiresAt: Date.now() + MAP_CACHE_TTL_MS });
      return value;
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 350 * (2 ** attempt)));
    }
  }
  throw new Error(`Не удалось загрузить ресурс карты после повторных попыток: ${lastError?.message || 'unknown error'}`);
}

app.get('/api/map/style/:name', async (req, res) => {
  const name = String(req.params.name || '').toLowerCase();
  if (!MAP_STYLE_NAMES.has(name)) return res.status(400).json({ error: 'Неизвестный стиль карты.' });
  try {
    const style = structuredClone(await fetchMapResource(`style:${name}`, `https://tiles.openfreemap.org/styles/${name}`));
    // Proxy the JSON resources that MapLibre otherwise fetches directly from the
    // public tile server. A transient empty sprite/TileJSON response used to cause
    // JSON.parse("unexpected end of data") in the map worker.
    style.sprite = '/api/map/sprite';
    if (style.sources?.openmaptiles?.url) style.sources.openmaptiles.url = '/api/map/planet';
    res.set({ 'Cache-Control': 'public, max-age=3600', 'Content-Type': 'application/json; charset=utf-8' }).json(style);
  } catch (error) {
    console.error('[Map style proxy]', error.message);
    res.status(503).json({ error: error.message });
  }
});

app.get('/api/map/planet', async (_req, res) => {
  try {
    const value = await fetchMapResource('planet-tilejson', 'https://tiles.openfreemap.org/planet');
    res.set({ 'Cache-Control': 'public, max-age=3600', 'Content-Type': 'application/json; charset=utf-8' }).json(value);
  } catch (error) {
    console.error('[Map TileJSON proxy]', error.message);
    res.status(503).json({ error: error.message });
  }
});

for (const variant of ['', '@2x']) {
  app.get(`/api/map/sprite${variant}.json`, async (_req, res) => {
    try {
      const value = await fetchMapResource(`sprite-json:${variant}`, `${MAP_SPRITE_BASE}${variant}.json`);
      res.set({ 'Cache-Control': 'public, max-age=86400', 'Content-Type': 'application/json; charset=utf-8' }).json(value);
    } catch (error) {
      console.error('[Map sprite JSON proxy]', error.message);
      res.status(503).json({ error: error.message });
    }
  });
  app.get(`/api/map/sprite${variant}.png`, async (_req, res) => {
    try {
      const value = await fetchMapResource(`sprite-png:${variant}`, `${MAP_SPRITE_BASE}${variant}.png`, { json: false });
      res.set({ 'Cache-Control': 'public, max-age=86400', 'Content-Type': 'image/png' }).send(value);
    } catch (error) {
      console.error('[Map sprite PNG proxy]', error.message);
      res.status(503).json({ error: error.message });
    }
  });
}

function playableBuildings() {
  return getBuildings().filter((item) => item.coordinates
    && Number.isFinite(Number(item.coordinates.lat)) && Number.isFinite(Number(item.coordinates.lon))
    && Array.isArray(item.photos) && item.photos.some((photo) => photo.playable !== false && photo.url));
}

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'domoguess-api', cachedBuildings: playableBuildings().length, stream: liveDomofotoStream.status() }));
app.get('/api/catalogue', async (_req, res) => {
  try {
    await liveDomofotoStream.refreshCityCatalogue();
    res.set('Cache-Control', 'public, max-age=300').json(liveDomofotoStream.catalogueOptions());
  } catch (error) { res.status(503).json({ error: error.message, ...liveDomofotoStream.catalogueOptions() }); }
});

app.get('/api/stats', (_req, res) => {
  const buildings = playableBuildings();
  res.json({ buildings: buildings.length, photos: buildings.reduce((sum, item) => sum + item.photos.filter((p) => p.playable !== false).length, 0), source: 'domophoto.ru', stream: liveDomofotoStream.status() });
});

app.get('/api/round', async (req, res) => {
  try {
    const houseFilter = req.query.houseFilter === 'multi' ? 'multi' : 'all';
    const gameMode = req.query.gameMode === 'series' ? 'series' : 'location';
    const parseList = (value) => {
      if (!value) return [];
      if (typeof value === 'string' && value.startsWith('[')) { try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed.map((item) => String(item).trim()).filter(Boolean) : []; } catch { return []; } }
      return String(value).split(',').map((item) => item.trim()).filter(Boolean);
    };
    const floors = parseList(req.query.floors).map(Number).filter((value) => Number.isInteger(value) && value >= 1 && value <= 100);
    const config = { gameMode, floors, series: parseList(req.query.series), countries: parseList(req.query.countries), regions: parseList(req.query.regions), includePlans: req.query.includePlans === 'true' };
    // Each filter/mode has its own prepared queue. Multi-storey rounds never reuse
    // detached private houses, and series rounds only contain a known project code.
    const building = await liveDomofotoStream.nextRound(houseFilter, config);
    const photos = building.photos.filter((photo) => photo.playable !== false && photo.url && (config.includePlans || photo.kind !== 'plan')).map((photo) => ({
      id: photo.id, url: photo.url, pageUrl: photo.pageUrl,
      author: photo.author, authorUrl: photo.authorUrl, license: photo.license, kind: photo.kind || 'exterior'
    }));
    if (!photos.length) return res.status(503).json({ error: 'У найденного здания нет доступной фотографии.' });
    const response = { id: createRoundToken(building), gameMode, houseFilter, config, photos };
    if (gameMode === 'series') response.seriesOptions = liveDomofotoStream.makeSeriesOptions(building.series);
    // The series answer and all location metadata remain server-side until submit.
    res.set('Cache-Control', 'no-store').json(response);
  } catch (error) {
    res.status(503).json({ error: error.message, stream: liveDomofotoStream.status() });
  }
});

app.post('/api/series-guess', (req, res) => {
  const { roundId, series } = req.body || {};
  const selectedSeries = String(series || '').trim();
  if (!roundId || !selectedSeries || selectedSeries.length > 64) {
    return res.status(400).json({ error: 'Нужны roundId и обозначение серии.' });
  }
  const building = readRoundToken(roundId);
  if (!building) return res.status(410).json({ error: 'Раунд истёк или повреждён. Запросите следующий раунд.' });
  if (!building.series) return res.status(422).json({ error: 'У этого здания не указана серия. Запросите следующий раунд.' });
  const correct = selectedSeries.localeCompare(building.series, 'ru', { sensitivity: 'base' }) === 0;
  res.json({
    mode: 'series', correct, score: correct ? 5000 : 0,
    chosenSeries: selectedSeries, series: building.series, seriesUrl: building.seriesUrl,
    locationText: building.locationText, city: building.city,
    floors: building.floors, construction: building.construction, sourceUrl: building.sourceUrl
  });
});

app.post('/api/guess', (req, res) => {
  const { roundId, lat, lon } = req.body || {};
  const guessLat = Number(lat), guessLon = Number(lon);
  if (!roundId || !Number.isFinite(guessLat) || !Number.isFinite(guessLon) || Math.abs(guessLat) > 90 || Math.abs(guessLon) > 180) {
    return res.status(400).json({ error: 'Нужны roundId и координаты lat/lon в допустимых диапазонах.' });
  }
  const building = readRoundToken(roundId);
  if (!building) return res.status(410).json({ error: 'Раунд истёк или повреждён. Запросите следующий раунд.' });
  const distance = haversineKm({ lat: guessLat, lon: guessLon }, building.coordinates);
  res.json({
    distanceKm: Number(distance.toFixed(2)), score: scoreForDistance(distance), guess: { lat: guessLat, lon: guessLon }, actual: building.coordinates,
    locationText: building.locationText, city: building.city, street: building.street,
    series: building.series, floors: building.floors, construction: building.construction, sourceUrl: building.sourceUrl
  });
});

if (process.env.NODE_ENV === 'production' && !process.env.VERCEL) {
  const dist = path.join(root, 'client', 'dist');
  app.use(express.static(dist, { maxAge: '1h' }));
  app.get('/{*path}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

if (process.env.VERCEL) {
  // Vercel's Express adapter does not support express.static(). Files in public/**
  // normally come from its CDN, but this fallback also serves them from the
  // Function bundle so a missing/static-asset routing rule cannot blank the SPA.
  const frontendRoot = path.join(root, 'public');
  const frontendIndex = path.join(frontendRoot, 'index.html');

  app.get('/', (_req, res, next) => {
    res.sendFile(frontendIndex, (error) => {
      if (error && !res.headersSent) next(error);
    });
  });

  // Some browsers request /favicon.ico even when the document declares an SVG.
  app.get('/favicon.ico', (_req, res, next) => {
    res.sendFile(path.join(frontendRoot, 'favicon.svg'), (error) => {
      if (error && !res.headersSent) next(error);
    });
  });

  app.get('/{*path}', (req, res, next) => {
    let pathname;
    try {
      pathname = decodeURIComponent(req.path);
    } catch {
      return res.status(400).end();
    }

    // Leave API misses to the JSON 404 handler below; never fall back to HTML.
    if (pathname === '/api' || pathname.startsWith('/api/')) return next();

    const relativePath = pathname.replace(/^\/+/, '');
    if (relativePath.includes('\0')) return res.status(400).end();
    const assetPath = path.resolve(frontendRoot, relativePath);
    if (assetPath !== frontendRoot && !assetPath.startsWith(`${frontendRoot}${path.sep}`)) {
      return res.status(400).end();
    }

    // Keep asset failures as 404s; non-file paths receive the SPA entry point.
    const target = path.extname(relativePath) ? assetPath : frontendIndex;
    res.sendFile(target, (error) => {
      if (!error || res.headersSent) return;
      if (error.status === 404 || error.statusCode === 404) return res.status(404).end();
      next(error);
    });
  });
}

app.use('/api', (_req, res) => res.status(404).json({ error: 'API route not found.' }));
app.use((error, _req, res, _next) => { console.error(error); res.status(500).json({ error: error.message || 'Internal server error.' }); });
export { app };

export function startServer({ port = Number(process.env.PORT || 4179), host = '127.0.0.1' } = {}) {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, host, () => {
      liveDomofotoStream.start();
      const address = server.address();
      console.log(`DomoGuess API: http://${host}:${address.port} · live Domofoto scraper active`);
      resolve(server);
    });
    server.once('error', reject);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  startServer().catch((error) => {
    console.error('DomoGuess server failed to start:', error);
    process.exitCode = 1;
  });
}
