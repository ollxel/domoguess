import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoundToken, readRoundToken } from './round-token.js';

const building = {
  id: '367264', coordinates: { lat: 46.352715099923, lon: 48.067470788956 },
  locationText: 'Астрахань, 2-я Зеленгинская улица', city: 'Астрахань', street: '2-я Зеленгинская улица',
  series: '135Б', seriesUrl: 'https://domophoto.ru/projects/1/', floors: '9', construction: '1980',
  sourceUrl: 'https://domophoto.ru/building/367264/'
};

test('round token keeps answer metadata encrypted and restores it on another request', () => {
  const token = createRoundToken(building);
  assert.match(token, /^v1\./);
  assert.equal(token.includes('Астрахань'), false);
  assert.equal(token.includes('367264'), false);
  assert.deepEqual(readRoundToken(token), { ...building, version: 1, issuedAt: readRoundToken(token).issuedAt });
});

test('round token rejects tampering and malformed values', () => {
  const token = createRoundToken(building);
  const parts = token.split('.');
  parts[3] = `${parts[3][0] === 'A' ? 'B' : 'A'}${parts[3].slice(1)}`;
  const changed = parts.join('.');
  assert.equal(readRoundToken(changed), null);
  assert.equal(readRoundToken('not-a-round'), null);
  assert.equal(readRoundToken(null), null);
});

test('round token refuses a building without valid coordinates', () => {
  assert.throws(() => createRoundToken({ id: '1', coordinates: { lat: 120, lon: 10 } }));
});
