import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'cheerio';
import { clean, getCoordinates, getFields, getHtml } from './scraper.js';
import { getBuildings, upsertBuilding } from './storage.js';
import { matchesGameConfig, normalizeGameConfig } from './game-config.js';

const BASE = 'https://domophoto.ru';
const here = path.dirname(fileURLToPath(import.meta.url));
export const LIVE_STATE_FILE = path.join(process.env.DOMOGUESS_DATA_DIR || (process.env.VERCEL ? path.join('/tmp', 'domoguess') : path.join(here, 'data')), 'live-stream-state.json');
const PREFETCH_TARGET = process.env.VERCEL ? 1 : 8;
const WAIT_FOR_ROUND_MS = process.env.VERCEL ? 55_000 : 90_000;
const VERCEL_ROUND_BUDGET_MS = 42_000;
const CATALOGUE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CITY_DRAWS = 28;
const MAX_RECENT_BUILDINGS = 4_000;
const HOUSE_FILTERS = ['all', 'multi'];
const FALLBACK_SERIES_POOL = [
  '1-464Д', '1-447С', '1-335', '1-515/9', 'II-29', 'II-49', 'II-68',
  'П-44', 'П-3', 'П-46', 'П-55', 'П-30', 'И-209А', 'ЭЖИП', '1-511',
  '1-510', '1-528КП', '1-507', '1-528', '1-464А'
];
const PRIVATE_HOUSE = /индивидуальн|частн(?:ый|ого|ому|ом)?\s+(?:жил(?:ой|ого|ому)\s+)?дом|одноквартирн|коттедж|ижс|садов(?:ый|ого)\s+дом|дачн(?:ый|ого)\s+дом|single[- ]family/i;
const GENERIC_SERIES_LABEL = /этажн|квартирн|проект|типовые|деревянн|кирпичн|жилых|индивидуальн|домов|строительств|панельн|общежити|серии и проекты|каталог/i;
const MAX_PHOTOS_PER_BUILDING = 24;
const RETRY_DELAY_MS = 4_000;

// Countries represented in the Domofoto city catalogue for Russia + CIS.
const CIS_COUNTRIES = [
  'Россия', 'Беларусь', 'Казахстан', 'Кыргызстан', 'Узбекистан',
  'Армения', 'Азербайджан', 'Молдова', 'Таджикистан'
];
const COUNTRY_SET = new Set(CIS_COUNTRIES);
const NON_RESIDENTIAL = /детск(?:ие|ий|ая)|ясл(?:и|ей)|сад(?:ы|ик|ов)|школ(?:а|ы|ьн)|гостиниц|мотел|трамвайн(?:ое|ый|ые) депо|насосн(?:ая|ые) станц|канализац|телефонн(?:ая|ые) связ|здани(?:е|я) и сооружени(?:е|я) связи|общеобразовательн|торгов(?:ый|ое|ая)|магазин|производственн|промышленн|котельн|гараж|парковк|склад|библиотек|спортивн|дворец|музе|театр|кинотеатр|больниц|поликлиник|административн|церкв|храм|вокзал|мост|прачечн|столов(?:ая|ые)|панорам|телецентр|радиостанц/i;
const RESIDENTIAL_SERIES = /(?:^|[\s,(])(?:1\s*[-–]\s*\d{2,4}[а-яё]?|ii\s*[-– ]\s*\d{1,3}[а-яё]?|п\s*[-–]?\s*\d{1,3}[а-яё]?|и\s*[-–]\s*\d{1,3}[а-яё]?|\d{2,4}[а-яё]?)(?:$|[\s,)/])/i;
const OPEN_LICENSE = /общественное достояние|public\s+domain|CC\s*[- ]?BY(?:\s*[- ]?SA)?(?:\s*\d(?:\.\d)?)?|CC0/i;
const RESTRICTED_LICENSE = /copyright|авторское право|все права защищены|CC\s*[- ]?BY\s*[- ]?(?:NC|ND)/i;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const shuffle = (items, random = Math.random) => {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
};
const randomInt = (max, random = Math.random) => Math.min(max - 1, Math.floor(random() * max));

function freshState() {
  return {
    version: 3,
    cities: [], cityBag: [], cityTotals: {}, catalogueFetchedAt: 0,
    readyBuildingIdsByMode: { all: [], multi: [], 'all:series': [], 'multi:series': [] },
    recentBuildingIds: [], seriesPool: [], lastCity: null,
    parsedBuildings: 0, rejectedBuildings: 0, rejectedCities: 0,
    cityDraws: 0, listingPagesFetched: 0, catalogueRefreshes: 0,
    lastError: null
  };
}

function readState(filePath = LIVE_STATE_FILE) {
  try {
    const saved = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (![2, 3].includes(saved.version)) return freshState();
    const readyByMode = saved.readyBuildingIdsByMode || { all: saved.readyBuildingIds || [] };
    return {
      ...freshState(), ...saved, version: 3,
      cities: Array.isArray(saved.cities) ? saved.cities : [],
      cityBag: Array.isArray(saved.cityBag) ? saved.cityBag.map(String) : [],
      readyBuildingIdsByMode: {
        all: Array.isArray(readyByMode.all) ? readyByMode.all.map(String) : [],
        multi: Array.isArray(readyByMode.multi) ? readyByMode.multi.map(String) : [],
        'all:series': Array.isArray(readyByMode['all:series']) ? readyByMode['all:series'].map(String) : [],
        'multi:series': Array.isArray(readyByMode['multi:series']) ? readyByMode['multi:series'].map(String) : []
      },
      recentBuildingIds: Array.isArray(saved.recentBuildingIds) ? saved.recentBuildingIds.map(String).slice(-MAX_RECENT_BUILDINGS) : [],
      seriesPool: Array.isArray(saved.seriesPool) ? saved.seriesPool.map(clean).filter(isGuessableSeries).slice(-1500) : [],
      cityTotals: saved.cityTotals && typeof saved.cityTotals === 'object' ? saved.cityTotals : {}
    };
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) console.warn('Live scraper state read failed:', error.message);
    return freshState();
  }
}

function writeState(state, filePath = LIVE_STATE_FILE) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  fs.renameSync(temporary, filePath);
}

export function classifyPhotoKind(value = '') {
  return /планировк|план\s+(?:этажа|квартир|дома)|черт[её]ж|поэтажн|схема\s+(?:этажа|дома)/i.test(String(value)) ? 'plan' : 'exterior';
}

function fullSizePhotoUrl(thumbnailPath) {
  if (!thumbnailPath || !/^\/photo\//.test(thumbnailPath)) return null;
  const fullPath = thumbnailPath.replace(/_s(?=\.(?:jpe?g|png|webp)$)/i, '');
  return fullPath === thumbnailPath ? null : new URL(fullPath, BASE).href;
}

function getLicense(text, fallback = null) {
  const raw = clean(text);
  const match = raw.match(/Общественное достояние|Public\s+Domain|CC\s*[- ]?BY(?:\s*[- ]?SA)?(?:\s*\d(?:\.\d)?)?|CC0|Copyright[^\n]*/i);
  return clean(match?.[0]) || fallback;
}

/** Parse Domofoto's /cities/ hierarchy into an even, flat RF/CIS locality pool. */
export function parseCityCatalogue(html) {
  const $ = load(html);
  const cities = new Map();
  $('h4').each((_, heading) => {
    const region = clean($(heading).text());
    const country = CIS_COUNTRIES.find((name) => region === name || region.startsWith(`${name},`) || region.startsWith(`${name} `));
    if (!country) return;

    $(heading).next('div').find('a[href^="/cities/"]').each((__, anchor) => {
      const href = $(anchor).attr('href') || '';
      const id = href.match(/^\/cities\/(\d+)\/$/)?.[1];
      const name = clean($(anchor).text());
      if (!id || !name || /прочие\s+н\.п\./i.test(name)) return;
      cities.set(id, { id, name, country, region });
    });
  });
  return [...cities.values()];
}

/**
 * A city list is paginated in 30 records. `td.d` contains a linked photo thumbnail
 * when a building has at least one photo; `td.n` is the building card link;
 * the `td.ds` at the end of the row is the building purpose.
 */
export function parseCityBuildingRows(html) {
  const $ = load(html);
  const rows = [];
  $('tr').each((_, row) => {
    const tr = $(row);
    const buildingAnchor = tr.find('a[href^="/building/"]').first();
    const buildingId = (buildingAnchor.attr('href') || '').match(/\/building\/(\d+)/)?.[1];
    if (!buildingId) return;

    const photoAnchor = tr.find('td.d a[href^="/photo/"]').first();
    const thumbnailPath = photoAnchor.find('img.f').attr('src') || photoAnchor.find('img').attr('src');
    const photoId = (photoAnchor.attr('href') || '').match(/\/photo\/(\d+)/)?.[1];
    const photoKind = classifyPhotoKind(`${photoAnchor.attr('title') || ''} ${photoAnchor.find('img').attr('alt') || ''}`);
    const series = clean(tr.find('td.cs').eq(0).text()) || null;
    const floors = clean(tr.find('td.cs').eq(1).text()) || null;
    const purpose = clean(tr.find('td.ds').last().text()) || null;

    rows.push({
      id: String(buildingId), url: new URL(`/building/${buildingId}/`, BASE).href,
      address: clean(buildingAnchor.text()),
      hasPhoto: Boolean(photoId && fullSizePhotoUrl(thumbnailPath)),
      photoId: photoId ? String(photoId) : null,
      photoUrl: fullSizePhotoUrl(thumbnailPath),
      photoPageUrl: photoId ? new URL(photoAnchor.attr('href'), BASE).href : null,
      series, floors, purpose
    });
  });
  return rows;
}

export function parseCityListingSummary(html) {
  const $ = load(html);
  const text = clean($('body').text());
  const match = text.match(/Показано\s+записей\s*:\s*\d+\s+из\s+(\d+)/i);
  const rows = parseCityBuildingRows(html);
  return { totalRecords: Number(match?.[1] || rows.length), rows };
}

export function isClearlyNonResidentialCandidate(candidate = {}) {
  const text = `${candidate.address || ''} ${candidate.series || ''} ${candidate.purpose || ''}`;
  return NON_RESIDENTIAL.test(text) || !/жил(?:ой|ое|ые|ого|ому)|многоквартирн/i.test(String(candidate.purpose || ''));
}

export function getFloorCount(value) {
  const match = String(value ?? '').match(/\d+/);
  return match ? Number(match[0]) : 0;
}

export function isGuessableSeries(value) {
  const series = clean(value);
  if (!series || series.length > 36 || GENERIC_SERIES_LABEL.test(series)) return false;
  const coded = /^(?:(?:1|2|ii|iii|iv|п|и|к|э)\s*[-–]\s*[\wа-яё/]+|[а-яё]{1,4}\s*[-–]?\s*\d{1,4}[а-яё]?|[0-9]{2,4}[а-яё]?)$/i;
  const acronym = /^[А-ЯЁ]{2,8}$/u;
  return coded.test(series) || acronym.test(series);
}

export function isHouseEligible(candidate = {}, houseFilter = 'all') {
  const title = candidate.title || candidate.address || '';
  const purpose = candidate.purpose || '';
  const series = candidate.series || '';
  const floors = candidate.floors || '';
  if (!isResidentialBuilding({ title, series, purpose, floors })) return false;
  if (houseFilter !== 'multi') return true;
  if (PRIVATE_HOUSE.test(`${title} ${purpose} ${series}`)) return false;
  return getFloorCount(floors) >= 2;
}

export function isResidentialBuilding({ title = '', series = '', purpose = '', floors = '' } = {}) {
  const text = `${title} ${series} ${purpose}`.toLocaleLowerCase('ru');
  if (NON_RESIDENTIAL.test(text)) return false;
  if (/жил(?:ой|ое|ые|ого|ому)|многоквартирн|общежити/i.test(purpose)) return true;
  if (/хрущёв|хрущев|сталинк|панельн(?:ый|ые)|кирпичн(?:ый|ые) жил|блочн(?:ый|ые) жил|типов(?:ой|ые) жил/i.test(text)) return true;
  if (RESIDENTIAL_SERIES.test(series)) return true;
  const numericFloors = Number(String(floors).match(/\d+/)?.[0] || 0);
  return numericFloors >= 3 && /жил(?:ой|ое|ые)|многоквартирн|дом/i.test(text);
}

/** Collect every usable photo row attached to the same building detail page. */
export function parseBuildingPhotos($, buildingId, buildingUrl, footerHtml = '') {
  const fallbackLicense = /материалы.{0,100}CC\s*[- ]?BY\s*[- ]?SA.{0,100}если не указано иное/i.test(footerHtml)
    ? 'CC-BY-SA (лицензия сайта по умолчанию)' : null;
  const found = new Map();

  $('a.prw[href^="/photo/"]').each((_, element) => {
    const anchor = $(element);
    const row = anchor.closest('tr');
    const photoId = (anchor.attr('href') || '').match(/\/photo\/(\d+)/)?.[1];
    const thumbnail = anchor.find('img.f').attr('src') || anchor.find('img').attr('src');
    const imageUrl = fullSizePhotoUrl(thumbnail);
    if (!photoId || !imageUrl || found.has(photoId)) return;

    const description = row.find('td.pb_descr').first();
    const referencedBuildingIds = new Set();
    description.find('a[href^="/building/"]').each((__, link) => {
      const id = ($(link).attr('href') || '').match(/\/building\/(\d+)/)?.[1];
      if (id) referencedBuildingIds.add(String(id));
    });
    // One photograph linked to several separate houses is not a reliable clue
    // for a single coordinate, so leave it out.
    if (referencedBuildingIds.size > 1) return;
    if (referencedBuildingIds.size === 1 && !referencedBuildingIds.has(String(buildingId))) return;

    const meta = description.find('p.sm').first();
    const metaText = clean(meta.text());
    const photoText = clean(`${description.text()} ${anchor.attr('title') || ''} ${anchor.find('img').attr('alt') || ''}`);
    const kind = classifyPhotoKind(photoText);
    const license = getLicense(metaText, fallbackLicense);
    if (!license || RESTRICTED_LICENSE.test(metaText) || !OPEN_LICENSE.test(license)) return;

    const authorAnchor = meta.find('a[href^="/author/"]').filter((__, link) => clean($(link).text())).first();
    const author = clean(authorAnchor.text()) || 'Автор не указан';
    found.set(String(photoId), {
      id: String(photoId), url: imageUrl,
      pageUrl: new URL(anchor.attr('href'), BASE).href,
      author,
      authorUrl: authorAnchor.attr('href') ? new URL(authorAnchor.attr('href'), BASE).href : null,
      license, kind, playable: true
    });
  });
  return [...found.values()].slice(0, MAX_PHOTOS_PER_BUILDING);
}

export function parseLiveBuilding(candidate, html) {
  const $ = load(html);
  const fields = getFields($);
  const coordinates = getCoordinates(html, $);
  const buildingId = String(candidate.id);
  const title = clean($('h1').first().text()) || `Здание ${buildingId}`;
  const seriesLink = $('a[href^="/projects/"]').filter((_, el) => /\/projects\/\d+\//.test($(el).attr('href') || '')).first();
  const series = clean(seriesLink.text())
    || clean($('td.ds').filter((_, el) => /серия/i.test($(el).text())).first().next('td').text()) || candidate.series || null;
  const seriesUrl = seriesLink.attr('href') ? new URL(seriesLink.attr('href'), BASE).href : null;
  const purpose = fields.purpose || candidate.purpose || 'Жилой дом';
  const locationText = fields.locationText || null;
  const city = fields.city || candidate.city?.name || null;

  if (!coordinates) return { ok: false, reason: 'На карточке здания не найдены координаты.' };
  if (!locationText || !/^(?:Россия|Беларусь|Казахстан|Кыргызстан|Узбекистан|Армения|Азербайджан|Молдова|Таджикистан),/i.test(locationText)) {
    return { ok: false, reason: 'Объект не относится к России или СНГ.' };
  }
  if (!isResidentialBuilding({ title, series, purpose, floors: fields.floors || candidate.floors || '' })) {
    return { ok: false, reason: `Не жилой типовой дом: ${series || purpose || title}` };
  }

  const footerHtml = $('.sitecopy').text() || $('.footer').text() || '';
  let photos = parseBuildingPhotos($, buildingId, candidate.url, footerHtml);
  if (!photos.length && candidate.photoId && candidate.photoUrl) {
    // The selected city-list row itself proves that at least this image belongs
    // to the current building. A building page without photo rows is unusual;
    // retain the row image only when the page declares the site's open default.
    const fallbackLicense = /материалы.{0,100}CC\s*[- ]?BY\s*[- ]?SA.{0,100}если не указано иное/i.test(footerHtml)
      ? 'CC-BY-SA (лицензия сайта по умолчанию)' : null;
    if (fallbackLicense) photos = [{
      id: String(candidate.photoId), url: candidate.photoUrl, pageUrl: candidate.photoPageUrl,
      author: 'Автор не указан', authorUrl: null, license: fallbackLicense, kind: candidate.photoKind || 'exterior', playable: true
    }];
  }
  if (!photos.length) return { ok: false, reason: 'У здания нет доступных фотографий с открытой лицензией.' };

  return {
    ok: true,
    building: {
      id: buildingId, source: 'domophoto-live', sourceUrl: candidate.url,
      title, locationText, city, country: candidate.city?.country || null, region: candidate.city?.region || null, street: fields.street || candidate.address,
      series, seriesUrl, floors: fields.floors || candidate.floors || null,
      construction: fields.construction, purpose, coordinates,
      photos, scrapedAt: new Date().toISOString()
    }
  };
}

export class LiveDomofotoStream {
  constructor({ stateFile = LIVE_STATE_FILE, prefetchTarget = PREFETCH_TARGET, waitForRoundMs = WAIT_FOR_ROUND_MS, fetchHtml = getHtml, random = Math.random, saveBuilding = upsertBuilding, cachedBuildings = getBuildings } = {}) {
    this.stateFile = stateFile;
    this.prefetchTarget = prefetchTarget;
    this.waitForRoundMs = waitForRoundMs;
    this.fetchHtml = fetchHtml;
    this.random = random;
    this.saveBuilding = saveBuilding;
    this.state = readState(stateFile);
    this.records = new Map(cachedBuildings().map((building) => [String(building.id), building]));
    this.readyBuildingIdsByMode = Object.fromEntries(['all', 'multi', 'all:series', 'multi:series'].map((key) => [
      key, this.state.readyBuildingIdsByMode[key].filter((id) => this.records.has(String(id)))
    ]));
    this.activeModeKey = 'all';
    this.recentBuildingIds = [...new Set(this.state.recentBuildingIds.map(String))].slice(-MAX_RECENT_BUILDINGS);
    this.recentBuildingSet = new Set(this.recentBuildingIds);
    this.waiters = [];
    this.workerRunning = false;
    this.serverlessRequests = 0;
    this.inFlightBuildingIds = new Set();
    this.started = false;
    this.configsByMode = new Map();
    this.roundDeadlineAt = Infinity;
    this.lastProgressAt = null;
    this.lastCity = this.state.lastCity || null;
    this.cityCatalogueRefresh = null;
    this.seriesPool = new Set([
      ...FALLBACK_SERIES_POOL,
      ...this.state.seriesPool,
      ...[...this.records.values()].map((building) => clean(building.series)).filter(isGuessableSeries)
    ]);
  }

  start() {
    // First round is requested synchronously; then the worker fills the rolling queue.
    if (this.started) return;
    this.started = true;
  }

  persist() {
    this.state.readyBuildingIdsByMode = this.readyBuildingIdsByMode;
    this.state.recentBuildingIds = this.recentBuildingIds.slice(-MAX_RECENT_BUILDINGS);
    this.state.seriesPool = [...this.seriesPool].slice(-1500);
    this.state.lastCity = this.lastCity;
    writeState(this.state, this.stateFile);
  }

  notifyWaiters() {
    const waiters = this.waiters.splice(0);
    for (const waiter of waiters) {
      clearTimeout(waiter.timer);
      waiter.resolve();
    }
  }

  rejectWaiters(error) {
    const waiters = this.waiters.splice(0);
    for (const waiter of waiters) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
  }

  withinRequestBudget(deadlineAt = this.roundDeadlineAt) {
    return !process.env.VERCEL || Date.now() < deadlineAt;
  }

  ensureWorker() {
    if (this.workerRunning) return;
    this.workerRunning = true;
    this.pump().catch((error) => {
      this.state.lastError = error.message;
      this.persist();
      console.error('[Domofoto city sampler]', error);
    }).finally(() => {
      this.workerRunning = false;
      const pendingQueue = this.readyBuildingIdsByMode[this.activeModeKey] || [];
      // In serverless mode a worker is only allowed to serve the active request.
      // Do not schedule another invocation after the response/queue hand-off.
      if (!process.env.VERCEL && this.started && pendingQueue.length < this.prefetchTarget) {
        setTimeout(() => this.ensureWorker(), this.state.lastError ? RETRY_DELAY_MS : 0);
      }
    });
  }

  async waitForReady() {
    await new Promise((resolve, reject) => {
      const waiter = { resolve, reject, timer: null };
      waiter.timer = setTimeout(() => {
        this.waiters = this.waiters.filter((item) => item !== waiter);
        reject(new Error('Domofoto пока не отдал подходящий дом. Выбор населённого пункта и поиск продолжаются в фоне; попробуйте ещё раз.'));
      }, this.waitForRoundMs);
      this.waiters.push(waiter);
    });
  }

  async nextServerlessRound(config) {
    const modeKey = JSON.stringify(config);
    this.configsByMode.set(modeKey, config);
    const queue = this.readyBuildingIdsByMode[modeKey] ||= [];
    this.serverlessRequests += 1;
    try {
      while (queue.length) {
        const id = String(queue.shift());
        const building = this.records.get(id);
        if (!building || !isHouseEligible(building, config.houseFilter)
          || (config.gameMode === 'series' && !isGuessableSeries(building.series))
          || !matchesGameConfig(building, { country: building.country, region: building.region }, config)) {
          this.persist();
          continue;
        }
        this.persist();
        return building;
      }

      // A serverless request owns its mode and deadline. Never share activeModeKey,
      // roundDeadlineAt or the local background worker with another visitor's request.
      const deadlineAt = Date.now() + VERCEL_ROUND_BUDGET_MS;
      await this.refreshCityCatalogue();
      let building = null;
      const { houseFilter } = config;
      const requireSeries = config.gameMode === 'series';
      for (let cityAttempt = 0; cityAttempt < Math.min(24, Math.max(1, this.state.cities.length))
        && this.withinRequestBudget(deadlineAt); cityAttempt += 1) {
        const city = this.nextCity(config);
        if (!city) break;
        building = await this.pickRandomResidentialBuilding(city, { houseFilter, requireSeries, config, deadlineAt });
        if (building) {
          this.lastCity = `${city.region}, ${city.name}`;
          break;
        }
      }
      if (!building) {
        const reason = this.withinRequestBudget(deadlineAt)
          ? 'В выбранных населённых пунктах пока не найден жилой дом с фотографией.'
          : 'Поиск дома превысил лимит времени серверного запроса.';
        throw new Error(`${reason} Попробуйте запросить раунд ещё раз.`);
      }

      const buildingId = String(building.id);
      try {
        this.saveBuilding(building);
        this.records.set(buildingId, building);
        this.rememberBuilding(building);
        this.state.parsedBuildings += 1;
        this.state.lastError = null;
        this.lastProgressAt = new Date().toISOString();
        this.persist();
        return building;
      } finally {
        this.inFlightBuildingIds.delete(buildingId);
      }
    } catch (error) {
      this.state.lastError = error.message;
      this.persist();
      throw error;
    } finally {
      this.serverlessRequests = Math.max(0, this.serverlessRequests - 1);
    }
  }

  async nextRound(houseFilter = 'all', options = {}) {
    this.start();
    const config = normalizeGameConfig({ ...options, houseFilter });
    if (process.env.VERCEL) return this.nextServerlessRound(config);

    const normalizedFilter = config.houseFilter;
    const requireSeries = config.gameMode === 'series';
    this.activeModeKey = JSON.stringify(config);
    this.configsByMode.set(this.activeModeKey, config);
    this.readyBuildingIdsByMode[this.activeModeKey] ||= [];
    this.roundDeadlineAt = Infinity;
    for (;;) {
      const queue = this.readyBuildingIdsByMode[this.activeModeKey];
      if (queue.length) {
        const id = String(queue.shift());
        const building = this.records.get(id);
        if (!building || !isHouseEligible(building, normalizedFilter) || (requireSeries && !isGuessableSeries(building.series)) || !matchesGameConfig(building, { country: building.country, region: building.region }, config)) { this.persist(); continue; }
        this.persist();
        this.ensureWorker();
        return building;
      }
      this.ensureWorker();
      await this.waitForReady();
    }
  }

  registerSeries(value) {
    const series = clean(value);
    if (isGuessableSeries(series)) this.seriesPool.add(series);
  }

  makeSeriesOptions(correctSeries) {
    this.registerSeries(correctSeries);
    const distractors = shuffle([...this.seriesPool].filter((series) => series !== clean(correctSeries)), this.random).slice(0, 3);
    if (distractors.length < 3) throw new Error('Пока недостаточно известных серий для режима угадывания серии.');
    return shuffle([clean(correctSeries), ...distractors], this.random);
  }

  async refreshCityCatalogue() {
    if (this.state.cities.length && Date.now() - this.state.catalogueFetchedAt < CATALOGUE_TTL_MS) return;
    // /api/catalogue and /api/round are requested together on first page load.
    // Share one upstream request across concurrent requests to this warm Function.
    if (this.cityCatalogueRefresh) {
      await this.cityCatalogueRefresh;
      return;
    }
    const refresh = (async () => {
      const html = await this.fetchHtml(`${BASE}/cities/`, `${BASE}/`);
      const cities = parseCityCatalogue(html);
      if (!cities.length) throw new Error('В каталоге Domofoto не удалось найти населённые пункты России и СНГ.');
      this.state.cities = cities;
      this.state.cityBag = shuffle(cities.map((city) => String(city.id)), this.random);
      this.state.cityTotals = {};
      this.state.catalogueFetchedAt = Date.now();
      this.state.catalogueRefreshes += 1;
      this.lastProgressAt = new Date().toISOString();
      this.persist();
    })();
    this.cityCatalogueRefresh = refresh;
    try {
      await refresh;
    } finally {
      if (this.cityCatalogueRefresh === refresh) this.cityCatalogueRefresh = null;
    }
  }

  nextCity(config = null) {
    if (config && (config.countries.length || config.regions.length)) {
      const eligible = this.state.cities.filter((city) => (!config.countries.length || config.countries.includes(city.country)) && (!config.regions.length || config.regions.includes(city.region)));
      if (!eligible.length) return null;
      const city = eligible[randomInt(eligible.length, this.random)];
      this.lastCity = `${city.region}, ${city.name}`;
      this.state.cityDraws += 1;
      return city;
    }
    if (!this.state.cityBag.length) {
      this.state.cityBag = shuffle(this.state.cities.map((city) => String(city.id)), this.random);
      this.state.cityTotals = {};
    }
    const id = String(this.state.cityBag.shift());
    const city = this.state.cities.find((item) => String(item.id) === id);
    if (!city) return null;
    this.lastCity = `${city.region}, ${city.name}`;
    this.state.cityDraws += 1;
    this.persist();
    return city;
  }

  async pickRandomResidentialBuilding(city, { houseFilter = 'all', requireSeries = false, config = {}, deadlineAt = this.roundDeadlineAt } = {}) {
    const listUrl = `${BASE}/list.php?cid=${encodeURIComponent(city.id)}`;
    let firstHtml = null;
    let totalRecords = Number(this.state.cityTotals[String(city.id)] || 0);
    if (!totalRecords) {
      firstHtml = await this.fetchHtml(listUrl, `${BASE}/cities/${city.id}/`);
      const firstSummary = parseCityListingSummary(firstHtml);
      totalRecords = firstSummary.totalRecords;
      this.state.cityTotals[String(city.id)] = totalRecords;
      this.state.listingPagesFetched += 1;
      this.persist();
    }
    if (!totalRecords) return null;

    const sampledIndices = new Set();
    const pageCache = new Map();
    if (firstHtml) pageCache.set(0, firstHtml);

    // Uniform rejection sampling: choose a record index from the full city list,
    // then reject entries without a photo or with a non-residential purpose.
    // Conditional on being playable, every listed building has the same chance.
    for (let attempt = 0; attempt < MAX_CITY_DRAWS && this.withinRequestBudget(deadlineAt); attempt += 1) {
      const recordIndex = randomInt(totalRecords, this.random);
      if (sampledIndices.has(recordIndex)) continue;
      sampledIndices.add(recordIndex);
      const offset = Math.floor(recordIndex / 30) * 30;
      let pageHtml = pageCache.get(offset);
      if (!pageHtml) {
        if (!this.withinRequestBudget(deadlineAt)) break;
        pageHtml = await this.fetchHtml(`${listUrl}&st=${offset}`, `${BASE}/cities/${city.id}/`);
        pageCache.set(offset, pageHtml);
        this.state.listingPagesFetched += 1;
      }
      const rows = parseCityBuildingRows(pageHtml);
      rows.forEach((item) => this.registerSeries(item.series));
      const row = rows[recordIndex - offset];
      if (!row || !row.hasPhoto || !isHouseEligible(row, houseFilter)) continue;
      if (requireSeries && row.series && !isGuessableSeries(row.series)) continue;
      const buildingId = String(row.id);
      if (this.recentBuildingSet.has(buildingId) || this.inFlightBuildingIds.has(buildingId)) continue;

      if (!this.withinRequestBudget(deadlineAt)) break;
      this.inFlightBuildingIds.add(buildingId);
      let parsed;
      try {
        const buildingHtml = await this.fetchHtml(row.url, `${BASE}/list.php?cid=${city.id}`);
        parsed = parseLiveBuilding({ ...row, city }, buildingHtml);
      } catch (error) {
        this.inFlightBuildingIds.delete(buildingId);
        throw error;
      }
      if (!parsed.ok || !isHouseEligible(parsed.building || row, houseFilter) || (requireSeries && !isGuessableSeries(parsed.building?.series)) || !matchesGameConfig(parsed.building, city, config) || (!config.includePlans && !parsed.building.photos.some((photo) => photo.kind !== 'plan'))) {
        this.inFlightBuildingIds.delete(buildingId);
        this.state.rejectedBuildings += 1;
        this.state.lastError = parsed.reason || 'Здание не подходит под выбранный фильтр.';
        this.persist();
        continue;
      }
      this.registerSeries(parsed.building.series);
      parsed.building.photos = shuffle(parsed.building.photos, this.random);
      // Keep the reservation until the caller persists and remembers this building.
      return parsed.building;
    }
    this.state.rejectedCities += 1;
    return null;
  }

  rememberBuilding(building) {
    const id = String(building.id);
    this.recentBuildingSet.add(id);
    this.recentBuildingIds.push(id);
    if (this.recentBuildingIds.length > MAX_RECENT_BUILDINGS) {
      const removed = this.recentBuildingIds.splice(0, this.recentBuildingIds.length - MAX_RECENT_BUILDINGS);
      for (const oldId of removed) this.recentBuildingSet.delete(oldId);
    }
  }

  async pump(modeKey = this.activeModeKey) {
    const config = this.configsByMode.get(modeKey) || normalizeGameConfig();
    const { houseFilter } = config;
    const requireSeries = config.gameMode === 'series';
    const readyQueue = this.readyBuildingIdsByMode[modeKey];
    while (this.started && this.activeModeKey === modeKey && readyQueue.length < this.prefetchTarget) {
      this.state.lastError = null;
      try {
        await this.refreshCityCatalogue();
        let building = null;
        // Select a locality uniformly from the shuffled city bag. If the selected
        // locality has no playable residential records, move on to another locality.
        for (let cityAttempt = 0; cityAttempt < Math.min(24, Math.max(1, this.state.cities.length)) && this.withinRequestBudget(); cityAttempt += 1) {
          const city = this.nextCity(config);
          if (!city) break;
          building = await this.pickRandomResidentialBuilding(city, { houseFilter, requireSeries, config });
          if (building) {
            this.lastCity = `${city.region}, ${city.name}`;
            break;
          }
        }
        if (!building) {
          this.state.lastError = 'В выбранных населённых пунктах пока не найден жилой дом с фотографией.';
          this.persist();
          if (process.env.VERCEL) {
            this.rejectWaiters(new Error(`${this.state.lastError} Попробуйте запросить раунд ещё раз.`));
            return;
          }
          await sleep(RETRY_DELAY_MS);
          continue;
        }

        const buildingId = String(building.id);
        try {
          this.saveBuilding(building);
          this.records.set(buildingId, building);
          readyQueue.push(buildingId);
          this.rememberBuilding(building);
          this.state.parsedBuildings += 1;
          this.state.lastError = null;
          this.lastProgressAt = new Date().toISOString();
          this.persist();
          this.notifyWaiters();
        } finally {
          this.inFlightBuildingIds.delete(buildingId);
        }
      } catch (error) {
        this.state.lastError = error.message;
        this.persist();
        console.warn('[Domofoto city sampler]', error.message);
        if (process.env.VERCEL) {
          this.rejectWaiters(error);
          return;
        }
        await sleep(RETRY_DELAY_MS);
      }
    }
  }


  catalogueOptions() {
    const countries = [...new Set(this.state.cities.map((city) => city.country))].sort((a, b) => a.localeCompare(b, 'ru'));
    const regions = [...new Set(this.state.cities.map((city) => city.region))].sort((a, b) => a.localeCompare(b, 'ru'));
    const regionCountries = Object.fromEntries([...new Set(regions)].map((region) => [region, this.state.cities.find((city) => city.region === region)?.country || '']));
    return { countries, regions, regionCountries, series: [...new Set([...FALLBACK_SERIES_POOL, ...this.seriesPool])].sort((a, b) => a.localeCompare(b, 'ru')), cityCount: this.state.cities.length };
  }

  status() {
    return {
      mode: 'city-random',
      scanning: process.env.VERCEL ? this.serverlessRequests > 0 : this.workerRunning,
      activeHouseFilter: process.env.VERCEL ? 'per-request' : this.activeModeKey,
      ready: (this.readyBuildingIdsByMode[this.activeModeKey] || []).length,
      readyAll: this.readyBuildingIdsByMode.all.length,
      readyMulti: this.readyBuildingIdsByMode.multi.length,
      pending: Math.max(0, this.prefetchTarget - (this.readyBuildingIdsByMode[this.activeModeKey] || []).length),
      parsed: this.state.parsedBuildings,
      rejected: this.state.rejectedBuildings,
      cached: this.records.size,
      scannedPages: this.state.listingPagesFetched,
      cityCount: this.state.cities.length,
      citiesRemainingThisCycle: this.state.cityBag.length,
      cityDraws: this.state.cityDraws,
      seriesCount: this.seriesPool.size,
      lastCity: this.lastCity,
      lastProgressAt: this.lastProgressAt,
      lastError: this.state.lastError
    };
  }
}

export const liveDomofotoStream = new LiveDomofotoStream();
