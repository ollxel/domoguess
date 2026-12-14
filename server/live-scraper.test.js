import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  LiveDomofotoStream,
  parseBuildingPhotos,
  parseCityBuildingRows,
  parseCityCatalogue,
  parseCityListingSummary,
  parseLiveBuilding,
  getFloorCount, isHouseEligible, isGuessableSeries, isResidentialBuilding
} from './live-scraper.js';
import { load } from 'cheerio';

const cityCatalogueFixture = `
<h4>Россия, Астраханская область</h4><div>
  <b><a href="/cities/3309/">Астрахань</a></b><br>
  <b><a href="/cities/3905/">Ахтубинск</a></b><br>
  <b><a href="/cities/4480/">Ахтубинский район, прочие н.п.</a></b>
</div>
<h4>Беларусь, Брестская область</h4><div>
  <b><a href="/cities/454/">Барановичи</a></b><br>
  <b><a href="/cities/469/">Белоозерск</a></b>
</div>
<h4>Франция, Иль-де-Франс</h4><div><b><a href="/cities/999/">Париж</a></b></div>
<h4>Казахстан, Алматы</h4><div><b><a href="/cities/59/">Алматы</a></b></div>
`;

const cityListingFixture = `
<div>Показано записей: 2 из 2</div>
<table>
<tr><td class="d"><a href="/photo/380072/"><img class="f" src="/photo/03/80/07/380072_s.jpg"></a></td><td class="n"><a href="/building/367264/">2-я Зеленгинская улица, 1 корп. 3</a></td><td class="ds"></td><td class="cs">135Б</td><td class="cs">9</td><td class="rs"></td><td class="rs">2008</td><td class="ds">Жилой дом</td></tr>
<tr><td class="d"><div></div></td><td class="n"><a href="/building/12345/">Школа № 1</a></td><td class="ds"></td><td class="cs">Школа</td><td class="cs">3</td><td class="rs"></td><td class="rs"></td><td class="ds">Школа</td></tr>
</table>`;

const buildingFixture = `<h1>Астрахань, 2-я Зеленгинская улица, 1 корп. 3</h1>
<script>initMap(46.352715099923, 48.067470788956, { zoom: 16 });</script>
<table>
<tr><td class="ds">Местонахождение:</td><td>Россия, Астраханская область, Астрахань, 2-я Зеленгинская улица <a href="/cities/3309/">Астрахань</a></td></tr>
<tr><td class="ds">Серия:</td><td><a href="/projects/123/">135Б</a></td></tr>
<tr><td class="ds">Этажность:</td><td>9</td></tr>
<tr><td class="ds">Окончание строительства:</td><td>2008</td></tr>
<tr><td class="ds">Название/назначение:</td><td>Жилой дом</td></tr>
</table>
<table>
<tr><td class="pb_photo"><a href="/photo/380072/?vid=367264" class="prw"><img class="f" src="/photo/03/80/07/380072_s.jpg"></a></td><td class="pb_descr"><p class="sm"><b>13 декабря 2026 г.</b><br>Автор: <a href="/author/18710/">Cat2000</a><br>Общественное достояние</p></td></tr>
<tr><td class="pb_photo"><a href="/photo/362305/?vid=367264" class="prw"><img class="f" src="/photo/03/62/30/362305_s.jpg"></a></td><td class="pb_descr"><p><a href="/building/367262/">Другой корпус</a><br><a href="/building/367723/">Ещё один дом</a></p><p class="sm">CC-BY-SA 4.0</p></td></tr>
<tr><td class="pb_photo"><a href="/photo/314702/?vid=367264" class="prw"><img class="f" src="/photo/03/14/70/314702_s.jpg"></a></td><td class="pb_descr"><p class="sm"><b>3 июня 2025 г.</b><br>Автор: <a href="/author/18710/">Cat2000</a><br>Mark</p></td></tr>
<tr><td class="pb_photo"><a href="/photo/314704/?vid=367264" class="prw"><img class="f" src="/photo/03/14/70/314704_s.jpg" alt="Планировка этажа"></a></td><td class="pb_descr"><p>Планировка этажа</p><p class="sm">CC-BY-SA 4.0</p></td></tr>
<tr><td class="pb_photo"><a href="/photo/314703/?vid=367264" class="prw"><img class="f" src="/photo/03/14/70/314703_s.jpg"></a></td><td class="pb_descr"><p class="sm">Автор: <a href="/author/1/">Restricted</a><br>CC-BY-NC 4.0</p></td></tr>
</table>
<div class="sitecopy">Материалы сайта распространяются по лицензии CC-BY-SA, если не указано иное.</div>`;

function temporaryState() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'domoguess-city-stream-'));
  return { file: path.join(directory, 'stream.json'), cleanup: () => fs.rmSync(directory, { recursive: true, force: true }) };
}

test('city catalogue includes RF and CIS localities only and excludes aggregate other-locality entries', () => {
  const cities = parseCityCatalogue(cityCatalogueFixture);
  assert.deepEqual(cities.map((city) => city.id).sort(), ['3309', '3905', '454', '469', '59']);
  assert.ok(cities.every((city) => city.country !== 'Франция'));
  assert.ok(cities.every((city) => !/прочие н\.п\./i.test(city.name)));
});

test('city listing parses a full city record count and individual building/photo rows', () => {
  const summary = parseCityListingSummary(cityListingFixture);
  assert.equal(summary.totalRecords, 2);
  assert.equal(summary.rows.length, 2);
  assert.equal(summary.rows[0].id, '367264');
  assert.equal(summary.rows[0].hasPhoto, true);
  assert.equal(summary.rows[0].photoUrl, 'https://domophoto.ru/photo/03/80/07/380072.jpg');
  assert.equal(summary.rows[0].purpose, 'Жилой дом');
  assert.equal(summary.rows[1].hasPhoto, false);
});

test('building photo parser restores all open-licensed photos for one building and skips ambiguous/restricted photos', () => {
  const $ = load(buildingFixture);
  const photos = parseBuildingPhotos($, '367264', 'https://domophoto.ru/building/367264/', $('.sitecopy').text());
  assert.equal(photos.length, 3);
  assert.deepEqual(photos.map((photo) => photo.id), ['380072', '314702', '314704']);
  assert.equal(photos[2].kind, 'plan');
  assert.equal(photos[0].license, 'Общественное достояние');
  assert.equal(photos[0].author, 'Cat2000');
  assert.equal(photos[1].license, 'CC-BY-SA (лицензия сайта по умолчанию)');
  assert.equal(photos[1].url, 'https://domophoto.ru/photo/03/14/70/314702.jpg');
});

test('residential card parser extracts exact coordinates, metadata, and multiple photos', () => {
  const candidate = {
    id: '367264', url: 'https://domophoto.ru/building/367264/',
    address: '2-я Зеленгинская улица, 1 корп. 3', series: '135Б', floors: '9',
    purpose: 'Жилой дом', city: { id: '3309', name: 'Астрахань', country: 'Россия' },
    photoId: '380072', photoUrl: 'https://domophoto.ru/photo/03/80/07/380072.jpg'
  };
  const result = parseLiveBuilding(candidate, buildingFixture);
  assert.equal(result.ok, true);
  assert.deepEqual(result.building.coordinates, { lat: 46.352715099923, lon: 48.067470788956 });
  assert.equal(result.building.series, '135Б');
  assert.equal(result.building.floors, '9');
  assert.equal(result.building.photos.length, 3);
  assert.equal(result.building.photos[1].id, '314702');
  assert.equal(result.building.photos[2].kind, 'plan');
});

test('constructor catalogue exposes country-to-region relationships and known series', () => {
  const temporary = temporaryState();
  try {
    const stream = new LiveDomofotoStream({ stateFile: temporary.file, cachedBuildings: () => [] });
    stream.state.cities = parseCityCatalogue(cityCatalogueFixture);
    const options = stream.catalogueOptions();
    assert.deepEqual(options.countries, ['Беларусь', 'Казахстан', 'Россия']);
    assert.equal(options.regionCountries['Россия, Астраханская область'], 'Россия');
    assert.ok(options.series.includes('1-464Д'));
  } finally { temporary.cleanup(); }
});

test('concurrent first-page requests share one city-catalogue fetch', async () => {
  const temporary = temporaryState();
  let fetchCount = 0;
  try {
    const stream = new LiveDomofotoStream({
      stateFile: temporary.file,
      cachedBuildings: () => [],
      fetchHtml: async () => {
        fetchCount += 1;
        await new Promise((resolve) => setTimeout(resolve, 10));
        return cityCatalogueFixture;
      }
    });
    await Promise.all(Array.from({ length: 5 }, () => stream.refreshCityCatalogue()));
    assert.equal(fetchCount, 1);
    assert.equal(stream.state.cities.length, 5);
  } finally {
    temporary.cleanup();
  }
});

test('city bag samples unique localities before starting a new random cycle', () => {
  const temporary = temporaryState();
  try {
    const stream = new LiveDomofotoStream({ stateFile: temporary.file, random: () => 0.41, cachedBuildings: () => [] });
    stream.state.cities = [
      { id: '1', name: 'А', country: 'Россия' },
      { id: '2', name: 'Б', country: 'Беларусь' },
      { id: '3', name: 'В', country: 'Казахстан' }
    ];
    stream.state.cityBag = ['1', '2', '3'];
    const firstCycle = [stream.nextCity().id, stream.nextCity().id, stream.nextCity().id];
    assert.equal(new Set(firstCycle).size, 3);
    const next = stream.nextCity();
    assert.ok(firstCycle.includes(next.id));
    assert.equal(stream.status().cityCount, 3);
  } finally { temporary.cleanup(); }
});

test('only residential buildings are eligible for a guessing round', () => {
  assert.equal(isResidentialBuilding({ series: '1-464Д', purpose: 'Жилой дом', floors: '5' }), true);
  assert.equal(isResidentialBuilding({ series: '135Б', purpose: 'Жилой дом', floors: '9' }), true);
  assert.equal(isResidentialBuilding({ series: 'Трамвайные депо', purpose: 'Депо', floors: '1' }), false);
  assert.equal(isResidentialBuilding({ series: 'Детские ясли, сады и ясли-сады', purpose: 'Детский сад', floors: '2' }), false);
});


test('all-houses filter accepts private and low-rise residential houses', () => {
  assert.equal(isHouseEligible({ address: 'Частный дом', purpose: 'Индивидуальный жилой дом', floors: '1', hasPhoto: true }, 'all'), true);
  assert.equal(isHouseEligible({ address: 'Жилой дом', purpose: 'Жилой дом', floors: '1', hasPhoto: true }, 'all'), true);
});

test('multi-storey filter requires at least two floors and rejects private houses', () => {
  assert.equal(getFloorCount('2'), 2);
  assert.equal(getFloorCount('9 этажей'), 9);
  assert.equal(getFloorCount(''), 0);
  assert.equal(isHouseEligible({ address: 'Панельный дом', purpose: 'Жилой дом', series: '1-464Д', floors: '5', hasPhoto: true }, 'multi'), true);
  assert.equal(isHouseEligible({ address: 'Дом на две семьи', purpose: 'Жилой дом', series: '', floors: '2', hasPhoto: true }, 'multi'), true);
  assert.equal(isHouseEligible({ address: 'Частный дом', purpose: 'Индивидуальный жилой дом', floors: '3', hasPhoto: true }, 'multi'), false);
  assert.equal(isHouseEligible({ address: 'Коттедж', purpose: 'Частный жилой дом', floors: '2', hasPhoto: true }, 'multi'), false);
  assert.equal(isHouseEligible({ address: 'Одноэтажный жилой дом', purpose: 'Жилой дом', floors: '1', hasPhoto: true }, 'multi'), false);
  assert.equal(isHouseEligible({ address: 'Школа', purpose: 'Школа', floors: '3', hasPhoto: true }, 'multi'), false);
});

test('series mode accepts actual series codes and rejects catalogue group labels', () => {
  assert.equal(isGuessableSeries('1-464Д'), true);
  assert.equal(isGuessableSeries('135Б'), true);
  assert.equal(isGuessableSeries('П46'), true);
  assert.equal(isGuessableSeries('Больницы'), false);
  assert.equal(isGuessableSeries('ЭЖИП'), true);
  assert.equal(isGuessableSeries('Типовые и повторно применяемые проекты и серии кирпичных жилых домов'), false);
  assert.equal(isGuessableSeries('Индивидуальные проекты монолитных каркасных жилых домов'), false);
  assert.equal(isGuessableSeries(''), false);
});

test('a cold serverless instance can build series choices without a warmed cache', () => {
  const temporary = temporaryState();
  try {
    const stream = new LiveDomofotoStream({ stateFile: temporary.file, cachedBuildings: () => [] });
    const options = stream.makeSeriesOptions('135Б');
    assert.equal(options.length, 4);
    assert.equal(new Set(options).size, 4);
    assert.ok(options.includes('135Б'));
  } finally { temporary.cleanup(); }
});

test('a cold Vercel round is built inside its request without a background worker', async () => {
  const temporary = temporaryState();
  const previousVercel = process.env.VERCEL;
  process.env.VERCEL = '1';
  try {
    const stream = new LiveDomofotoStream({
      stateFile: temporary.file,
      cachedBuildings: () => [],
      saveBuilding: () => undefined,
      random: () => 0,
      prefetchTarget: 1
    });
    stream.fetchHtml = async (url) => {
      if (url.endsWith('/cities/')) return cityCatalogueFixture;
      if (url.includes('list.php?cid=3309')) return cityListingFixture;
      if (url.includes('/building/367264/')) return buildingFixture;
      throw new Error(`Unexpected fixture request: ${url}`);
    };

    const building = await stream.nextRound('all', {
      floors: [9], countries: ['Россия'], regions: ['Россия, Астраханская область']
    });

    assert.equal(building.id, '367264');
    assert.equal(building.floors, '9');
    assert.deepEqual(building.coordinates, { lat: 46.352715099923, lon: 48.067470788956 });
    assert.equal(stream.status().scanning, false, 'Vercel must not leave a background scraper running');
    assert.equal(stream.serverlessRequests, 0);
  } finally {
    if (previousVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = previousVercel;
    temporary.cleanup();
  }
});

test('concurrent Vercel requests keep independent filters and round deadlines', async () => {
  const temporary = temporaryState();
  const previousVercel = process.env.VERCEL;
  process.env.VERCEL = '1';
  let activeSelections = 0;
  let maxActiveSelections = 0;
  try {
    const stream = new LiveDomofotoStream({
      stateFile: temporary.file,
      cachedBuildings: () => [],
      saveBuilding: () => undefined,
      random: () => 0,
      waitForRoundMs: 100
    });
    stream.state.cities = [{ id: '3309', name: 'Астрахань', country: 'Россия', region: 'Россия, Астраханская область' }];
    stream.state.cityBag = ['3309'];
    stream.state.catalogueFetchedAt = Date.now();
    stream.pickRandomResidentialBuilding = async (_city, { config }) => {
      activeSelections += 1;
      maxActiveSelections = Math.max(maxActiveSelections, activeSelections);
      await new Promise((resolve) => setTimeout(resolve, 30));
      activeSelections -= 1;
      const floors = config.floors[0];
      return {
        id: `floor-${floors}`, address: 'Тестовая улица, 1', purpose: 'Жилой дом',
        floors: String(floors), series: '135Б', country: 'Россия',
        region: 'Россия, Астраханская область',
        coordinates: { lat: 46.35, lon: 48.06 }, photos: [{ kind: 'exterior', url: 'https://example.test/house.jpg' }]
      };
    };

    const fiveFloors = stream.nextRound('all', { floors: [5] });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const nineFloors = stream.nextRound('all', { floors: [9] });
    const [fiveFloorBuilding, nineFloorBuilding] = await Promise.all([fiveFloors, nineFloors]);

    assert.equal(fiveFloorBuilding.floors, '5');
    assert.equal(nineFloorBuilding.floors, '9');
    assert.equal(maxActiveSelections, 2, 'serverless rounds should progress concurrently');
    assert.equal(stream.serverlessRequests, 0);
    assert.equal(stream.status().scanning, false);
  } finally {
    if (previousVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = previousVercel;
    temporary.cleanup();
  }
});

test('series answers contain four unique options including the correct series', () => {
  const temporary = temporaryState();
  try {
    const cached = ['1-464Д', '1-447Ю', '135Б', 'П46', '1-515/5', '1-511'].map((series, index) => ({ id: String(index), series, photos: [] }));
    const stream = new LiveDomofotoStream({ stateFile: temporary.file, random: () => 0.41, cachedBuildings: () => cached });
    const options = stream.makeSeriesOptions('1-464Д');
    assert.equal(options.length, 4);
    assert.equal(new Set(options).size, 4);
    assert.ok(options.includes('1-464Д'));
  } finally { temporary.cleanup(); }
});
