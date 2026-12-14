import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'cheerio';
import { clean, getCoordinates, getFields, getHtml } from './scraper.js';
import { getBuildings, upsertBuilding } from './storage.js';

const BASE = 'https://domophoto.ru';
const here = path.dirname(fileURLToPath(import.meta.url));
export const LIVE_STATE_FILE = path.join(process.env.DOMOGUESS_DATA_DIR || path.join(here, 'data'), 'live-stream-state.json');
const PREFETCH_TARGET = 8;
const WAIT_FOR_ROUND_MS = 90_000;
const CATALOGUE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CITY_DRAWS = 28;
const MAX_RECENT_BUILDINGS = 4_000;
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
    version: 2,
    cities: [], cityBag: [], cityTotals: {}, catalogueFetchedAt: 0,
    readyBuildingIds: [], recentBuildingIds: [], lastCity: null,
    parsedBuildings: 0, rejectedBuildings: 0, rejectedCities: 0,
    cityDraws: 0, listingPagesFetched: 0, catalogueRefreshes: 0,
    lastError: null
  };
}

function readState(filePath = LIVE_STATE_FILE) {
  try {
    const saved = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (saved.version !== 2) return freshState();
    return {
      ...freshState(), ...saved,
      cities: Array.isArray(saved.cities) ? saved.cities : [],
      cityBag: Array.isArray(saved.cityBag) ? saved.cityBag.map(String) : [],
      readyBuildingIds: Array.isArray(saved.readyBuildingIds) ? saved.readyBuildingIds.map(String) : [],
      recentBuildingIds: Array.isArray(saved.recentBuildingIds) ? saved.recentBuildingIds.map(String).slice(-MAX_RECENT_BUILDINGS) : [],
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
    const license = getLicense(metaText, fallbackLicense);
    if (!license || RESTRICTED_LICENSE.test(metaText) || !OPEN_LICENSE.test(license)) return;

    const authorAnchor = meta.find('a[href^="/author/"]').filter((__, link) => clean($(link).text())).first();
    const author = clean(authorAnchor.text()) || 'Автор не указан';
    found.set(String(photoId), {
      id: String(photoId), url: imageUrl,
      pageUrl: new URL(anchor.attr('href'), BASE).href,
      author,
      authorUrl: authorAnchor.attr('href') ? new URL(authorAnchor.attr('href'), BASE).href : null,
      license, playable: true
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
  const series = clean($('a[href^="/projects/"]').filter((_, el) => /\/projects\/\d+\//.test($(el).attr('href') || '')).first().text())
    || clean($('td.ds').filter((_, el) => /серия/i.test($(el).text())).first().next('td').text()) || candidate.series || null;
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
      author: 'Автор не указан', authorUrl: null, license: fallbackLicense, playable: true
    }];
  }
  if (!photos.length) return { ok: false, reason: 'У здания нет доступных фотографий с открытой лицензией.' };

  return {
    ok: true,
    building: {
      id: buildingId, source: 'domophoto-live', sourceUrl: candidate.url,
      title, locationText, city, street: fields.street || candidate.address,
      series, floors: fields.floors || candidate.floors || null,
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
    this.readyBuildingIds = this.state.readyBuildingIds.filter((id) => this.records.has(String(id)));
    this.recentBuildingIds = [...new Set(this.state.recentBuildingIds.map(String))].slice(-MAX_RECENT_BUILDINGS);
    this.recentBuildingSet = new Set(this.recentBuildingIds);
    this.waiters = [];
    this.workerRunning = false;
    this.started = false;
    this.lastProgressAt = null;
    this.lastCity = this.state.lastCity || null;
  }

  start() {
    // First round is requested synchronously; then the worker fills the rolling queue.
    if (this.started) return;
    this.started = true;
  }

  persist() {
    this.state.readyBuildingIds = this.readyBuildingIds;
    this.state.recentBuildingIds = this.recentBuildingIds.slice(-MAX_RECENT_BUILDINGS);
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

  ensureWorker() {
    if (this.workerRunning) return;
    this.workerRunning = true;
    this.pump().catch((error) => {
      this.state.lastError = error.message;
      this.persist();
      console.error('[Domofoto city sampler]', error);
    }).finally(() => {
      this.workerRunning = false;
      if (this.started && this.readyBuildingIds.length < this.prefetchTarget) {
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

  async nextRound() {
    this.start();
    for (;;) {
      if (this.readyBuildingIds.length) {
        const id = String(this.readyBuildingIds.shift());
        const building = this.records.get(id);
        if (!building) { this.persist(); continue; }
        this.persist();
        this.ensureWorker();
        return building;
      }
      this.ensureWorker();
      await this.waitForReady();
    }
  }

  async refreshCityCatalogue() {
    if (this.state.cities.length && Date.now() - this.state.catalogueFetchedAt < CATALOGUE_TTL_MS) return;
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
  }

  nextCity() {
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

  async pickRandomResidentialBuilding(city) {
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
    for (let attempt = 0; attempt < MAX_CITY_DRAWS; attempt += 1) {
      const recordIndex = randomInt(totalRecords, this.random);
      if (sampledIndices.has(recordIndex)) continue;
      sampledIndices.add(recordIndex);
      const offset = Math.floor(recordIndex / 30) * 30;
      let pageHtml = pageCache.get(offset);
      if (!pageHtml) {
        pageHtml = await this.fetchHtml(`${listUrl}&st=${offset}`, `${BASE}/cities/${city.id}/`);
        pageCache.set(offset, pageHtml);
        this.state.listingPagesFetched += 1;
      }
      const rows = parseCityBuildingRows(pageHtml);
      const row = rows[recordIndex - offset];
      if (!row || !row.hasPhoto || !/жил(?:ой|ое|ые)|многоквартирн/i.test(row.purpose || '')) continue;
      if (NON_RESIDENTIAL.test(`${row.address} ${row.series} ${row.purpose}`)) continue;
      if (this.recentBuildingSet.has(String(row.id))) continue;

      const buildingHtml = await this.fetchHtml(row.url, `${BASE}/list.php?cid=${city.id}`);
      const parsed = parseLiveBuilding({ ...row, city }, buildingHtml);
      if (!parsed.ok) {
        this.state.rejectedBuildings += 1;
        this.state.lastError = parsed.reason;
        this.persist();
        continue;
      }
      parsed.building.photos = shuffle(parsed.building.photos, this.random);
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

  async pump() {
    while (this.started && this.readyBuildingIds.length < this.prefetchTarget) {
      this.state.lastError = null;
      try {
        await this.refreshCityCatalogue();
        let building = null;
        // Select a locality uniformly from the shuffled city bag. If the selected
        // locality has no playable residential records, move on to another locality.
        for (let cityAttempt = 0; cityAttempt < Math.min(24, Math.max(1, this.state.cities.length)); cityAttempt += 1) {
          const city = this.nextCity();
          if (!city) break;
          building = await this.pickRandomResidentialBuilding(city);
          if (building) {
            this.lastCity = `${city.region}, ${city.name}`;
            break;
          }
        }
        if (!building) {
          this.state.lastError = 'В выбранных населённых пунктах пока не найден жилой дом с фотографией.';
          this.persist();
          await sleep(RETRY_DELAY_MS);
          continue;
        }

        this.saveBuilding(building);
        this.records.set(String(building.id), building);
        this.readyBuildingIds.push(String(building.id));
        this.rememberBuilding(building);
        this.state.parsedBuildings += 1;
        this.state.lastError = null;
        this.lastProgressAt = new Date().toISOString();
        this.persist();
        this.notifyWaiters();
      } catch (error) {
        this.state.lastError = error.message;
        this.persist();
        console.warn('[Domofoto city sampler]', error.message);
        await sleep(RETRY_DELAY_MS);
      }
    }
  }

  status() {
    return {
      mode: 'city-random',
      scanning: this.workerRunning,
      ready: this.readyBuildingIds.length,
      pending: Math.max(0, this.prefetchTarget - this.readyBuildingIds.length),
      parsed: this.state.parsedBuildings,
      rejected: this.state.rejectedBuildings,
      cached: this.records.size,
      scannedPages: this.state.listingPagesFetched,
      cityCount: this.state.cities.length,
      citiesRemainingThisCycle: this.state.cityBag.length,
      cityDraws: this.state.cityDraws,
      lastCity: this.lastCity,
      lastProgressAt: this.lastProgressAt,
      lastError: this.state.lastError
    };
  }
}

export const liveDomofotoStream = new LiveDomofotoStream();
