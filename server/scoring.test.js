import test from 'node:test';
import assert from 'node:assert/strict';
import { haversineKm, scoreForDistance } from './scoring.js';
import { getBuildings } from './storage.js';

test('haversine distance is zero for identical coordinates', () => {
  assert.equal(haversineKm({ lat: 60, lon: 30 }, { lat: 60, lon: 30 }), 0);
});

test('haversine uses great-circle distance across one degree of latitude', () => {
  const distance = haversineKm({ lat: 0, lon: 0 }, { lat: 1, lon: 0 });
  assert.ok(Math.abs(distance - 111.195) < 0.02, `unexpected distance: ${distance}`);
});

test('haversine chooses the short path across the antimeridian', () => {
  const distance = haversineKm({ lat: 0, lon: 179 }, { lat: 0, lon: -179 });
  assert.ok(distance > 220 && distance < 223, `unexpected distance: ${distance}`);
});

test('score is capped, non-negative, and decreases with distance', () => {
  assert.equal(scoreForDistance(0), 5000);
  assert.ok(scoreForDistance(100) > scoreForDistance(1000));
  assert.equal(scoreForDistance(100_000), 0);
  assert.ok(Number.isInteger(scoreForDistance(234.5)));
});

test('game cache contains only records acquired from the live scraper', () => {
  const buildings = getBuildings();
  assert.ok(buildings.every((building) => building.source === 'domophoto-live'));
  assert.ok(!buildings.some((building) => ['70561','67707','70914','397359','145677','11417','286373'].includes(String(building.id))));
});
