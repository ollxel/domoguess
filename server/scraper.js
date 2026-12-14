import { load } from 'cheerio';
import { pathToFileURL } from 'node:url';

const BASE = 'https://domophoto.ru';
const UA = 'DomoGuess-local-game/1.0 (polite educational scraper)';
const GAP_MS = 2200;
const MAX_PHOTOS = 8;
let lastRequest = 0;
let requestQueue = Promise.resolve();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const clean = (s) => String(s || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();

function checkedBuildingUrl(input) {
  let url;
  try { url = new URL(input); } catch { throw new Error('Передайте полный URL карточки Domofoto.'); }
  if (!['domophoto.ru', 'www.domophoto.ru'].includes(url.hostname.toLowerCase())) throw new Error('Разрешён только домен domophoto.ru.');
  if (!/^\/building\/\d+\/?$/.test(url.pathname)) throw new Error('Поддерживаются URL карточек вида https://domophoto.ru/building/12345/. Поиск Domofoto требует авторизацию.');
  url.protocol = 'https:'; url.hostname = 'domophoto.ru';
  return url;
}

export async function getHtml(url, referer = `${BASE}/`) {
  // Queue requests globally: parallel imports must not bypass the polite delay.
  const task = requestQueue.then(async () => {
    const wait = GAP_MS - (Date.now() - lastRequest);
    if (wait > 0) await sleep(wait);
    lastRequest = Date.now();
    const response = await fetch(url, {
      headers: { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'Accept-Language': 'ru-RU,ru;q=0.9,en;q=0.7', Referer: referer },
      signal: AbortSignal.timeout(process.env.VERCEL ? 8_000 : 20_000), redirect: 'follow'
    });
    if (!response.ok) throw new Error(`Domofoto вернул HTTP ${response.status}: ${url}`);
    const html = await response.text();
    if (/you need to log in|нужно войти/i.test(html.slice(0, 12000))) throw new Error('Страница требует авторизацию на Domofoto.');
    return html;
  });
  requestQueue = task.catch(() => undefined);
  return task;
}

export function getFields($) {
  const rows = [];
  $('td.ds').each((_, el) => rows.push({ label: clean($(el).text()).replace(/:$/, '').toLocaleLowerCase('ru'), value: clean($(el).next('td').text()), cell: $(el).next('td') }));
  const pick = (...patterns) => rows.find((row) => patterns.some((pattern) => pattern.test(row.label)))?.value || null;
  const location = rows.find((row) => /местонахожд|местоположен|расположен|^location$/.test(row.label));
  return {
    locationText: location?.value || null,
    city: clean(location?.cell.find('a[href^="/cities/"]').first().text()) || null,
    street: clean(location?.cell.find('a[href^="/list.php"]').first().text()) || null,
    floors: pick(/этажност/, /^floors?$/),
    construction: pick(/окончание строительств/, /^строительство$/, /^construction/),
    purpose: pick(/название\/назначение/, /^назначение$/, /^function$/)
  };
}

export function getCoordinates(html, $) {
  // Selector/regex for the current site: Map(latitude, longitude, options).
  const match = html.match(/\b(?:Map|initMap)\s*\(\s*(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)/i);
  if (match) {
    const lat = Number(match[1]), lon = Number(match[2]);
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return { lat, lon };
  }
  const geo = $('meta[name="geo.position"]').attr('content');
  if (geo) {
    const [lat, lon] = geo.split(/[;,\s]+/).map(Number);
    if (Number.isFinite(lat) && Number.isFinite(lon)) return { lat, lon };
  }
  const lat = html.match(/(?:latitude|geo\.latitude)\s*[:=]\s*["']?(-?\d{1,3}(?:\.\d+)?)/i);
  const lon = html.match(/(?:longitude|geo\.longitude)\s*[:=]\s*["']?(-?\d{1,3}(?:\.\d+)?)/i);
  if (lat && lon && Math.abs(Number(lat[1])) <= 90 && Math.abs(Number(lon[1])) <= 180) return { lat: Number(lat[1]), lon: Number(lon[1]) };
  return null;
}

function getPhotoPages($, buildingId) {
  const found = new Map();
  $('a.prw[href]').each((_, el) => {
    const id = ($(el).attr('href') || '').match(/\/photo\/(\d+)/)?.[1];
    if (id) found.set(id, new URL(`/photo/${id}/?vid=${buildingId}`, BASE).href);
  });
  if (!found.size) $('img.f[src]').each((_, el) => {
    const id = ($(el).attr('src') || '').match(/\/(\d+)_s\.(?:jpg|jpeg|png|webp)/i)?.[1];
    if (id) found.set(id, new URL(`/photo/${id}/?vid=${buildingId}`, BASE).href);
  });
  return [...found.values()].slice(0, MAX_PHOTOS);
}

async function scrapePhoto(pageUrl, buildingUrl) {
  const $ = load(await getHtml(pageUrl, buildingUrl));
  const imagePath = $('#ph').attr('src') || $('img#photo').attr('src');
  if (!imagePath) return { playable: false, reason: 'Не найдено полноразмерное изображение.' };
  const info = clean($('#pp-item-info').text());
  const match = info.match(/(?:Лицензия|License)\s*:\s*([^·]+?)(?=Опубликовано|Published|Просмотров|Views|$)/i);
  const footer = clean($('.sitecopy').text());
  const license = clean(match?.[1]) || (/CC-BY-SA/i.test(footer) ? 'CC-BY-SA (лицензия сайта по умолчанию)' : 'Unknown');
  const forbidden = /copyright|авторское право|все права защищены/i.test(license);
  const openLicense = /CC\s*[- ]?BY(?:\s*[- ]?SA)?(?:\s*\d(?:\.\d)?)?|CC0|PUBLIC DOMAIN/i.test(license);
  const restrictedVariant = /CC\s*[- ]?BY\s*[- ]?(?:NC|ND)/i.test(license);
  if (forbidden || restrictedVariant || !openLicense) return { playable: false, reason: `Неигровая лицензия: ${license}` };
  const authorLink = $('a[href^="/author/"]').filter((_, el) => clean($(el).text())).first();
  const author = clean(authorLink.text()) || 'Автор не указан';
  const id = pageUrl.match(/\/photo\/(\d+)/)?.[1] || null;
  return { id, url: new URL(imagePath, BASE).href, pageUrl, author, authorUrl: authorLink.attr('href') ? new URL(authorLink.attr('href'), BASE).href : null, license, playable: true };
}

export async function scrapeBuilding(inputUrl) {
  const url = checkedBuildingUrl(inputUrl);
  const id = url.pathname.match(/\d+/)[0];
  const html = await getHtml(url.href);
  const $ = load(html);
  const title = clean($('h1').first().text()) || `Здание ${id}`;
  const fields = getFields($);
  const series = clean($('a[href^="/projects/"]').filter((_, el) => /\/projects\/\d+\//.test($(el).attr('href') || '')).first().text()) || null;
  const coordinates = getCoordinates(html, $);
  const photos = [], rejectedPhotos = [];
  for (const pageUrl of getPhotoPages($, id)) {
    try {
      const photo = await scrapePhoto(pageUrl, url.href);
      if (photo.playable) photos.push(photo);
      else rejectedPhotos.push({ pageUrl, reason: photo.reason });
    } catch (error) { rejectedPhotos.push({ pageUrl, reason: error.message }); }
  }
  return {
    id: String(id), source: 'domophoto', sourceUrl: url.href, title,
    locationText: fields.locationText || [fields.city, fields.street].filter(Boolean).join(', ') || title,
    city: fields.city, street: fields.street, series, floors: fields.floors,
    construction: fields.construction, purpose: fields.purpose, coordinates,
    photos, rejectedPhotos, scrapedAt: new Date().toISOString()
  };
}

async function cli() {
  const args = process.argv.slice(2);
  const url = args.find((item) => /^https?:\/\//i.test(item));
  if (!url) { console.log('Usage: npm run scrape -- https://domophoto.ru/building/70561/'); process.exitCode = 1; return; }
  try {
    const building = await scrapeBuilding(url);
    const playable = Boolean(building.coordinates && building.photos.length);
    console.log(JSON.stringify({ ...building, playable, photoCount: building.photos.length, rejectedPhotoCount: building.rejectedPhotos.length }, null, 2));
    if (!playable) process.exitCode = 2;
  } catch (error) { console.error(`Scrape failed: ${error.message}`); process.exitCode = 1; }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) cli();
