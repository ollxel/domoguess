import test from 'node:test';
import assert from 'node:assert/strict';
import { matchesGameConfig, normalizeGameConfig } from './game-config.js';

test('game constructor normalizes and deduplicates all filter dimensions', () => {
  assert.deepEqual(normalizeGameConfig({ floors: ['5', 9, 5, 0, 'x'], series: ['135Б', '135Б'], countries: ['Россия'], regions: ['Москва'], includePlans: true }), {
    houseFilter: 'all', gameMode: 'location', floors: [5, 9], series: ['135Б'], countries: ['Россия'], regions: ['Москва'], includePlans: true
  });
});

test('game config matches building floors, series, country and region together', () => {
  const building = { floors: '9 этажей', series: '135Б' };
  const city = { country: 'Россия', region: 'Москва' };
  const config = { floors: [9], series: ['135Б'], countries: ['Россия'], regions: ['Москва'] };
  assert.equal(matchesGameConfig(building, city, config), true);
  assert.equal(matchesGameConfig(building, { ...city, region: 'Тульская область' }, config), false);
  assert.equal(matchesGameConfig({ ...building, floors: '12' }, city, config), false);
  assert.equal(matchesGameConfig({ ...building, series: 'П-44' }, city, config), false);
});

test('empty filter lists mean unrestricted selection', () => {
  assert.equal(matchesGameConfig({ floors: '5', series: 'П-44' }, { country: 'Беларусь', region: 'Минская область' }, {}), true);
});
