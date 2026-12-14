import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { ensureRoundTokenSecret } from './ensure-round-token-secret-lib.mjs';

// Exercise the same root Express entry that Vercel discovers, without requiring
// Vercel credentials or touching the live Domofoto scraper.
const root = path.dirname(fileURLToPath(import.meta.url));
const entrySource = fs.readFileSync(path.join(root, '..', 'index.js'), 'utf8');
assert.match(entrySource, /import\s+express\s+from\s+['"]express['"]/);
const vercelConfig = JSON.parse(fs.readFileSync(path.join(root, '..', 'vercel.json'), 'utf8'));
assert.equal(vercelConfig.framework, 'express');
assert.equal(vercelConfig.rewrites, undefined, 'Express backend routing must not use legacy internal rewrites');
process.env.VERCEL = '1';
process.env.NODE_ENV = 'production';
ensureRoundTokenSecret();
const { default: app } = await import('../index.js');
const server = createServer(app);

await new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolve);
});

const address = server.address();
const baseUrl = `http://127.0.0.1:${address.port}`;

try {
  const statsResponse = await fetch(`${baseUrl}/api/stats`, { headers: { connection: 'close' } });
  assert.equal(statsResponse.status, 200, 'GET /api/stats must be routed to Express');
  const stats = await statsResponse.json();
  assert.equal(typeof stats.buildings, 'number');
  assert.equal(typeof stats.photos, 'number');

  const guessResponse = await fetch(`${baseUrl}/api/guess`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', connection: 'close' },
    body: '{}'
  });
  assert.equal(guessResponse.status, 400, 'POST /api/guess must reach Express validation');

  const missingResponse = await fetch(`${baseUrl}/api/__smoke_missing_route__`, { headers: { connection: 'close' } });
  assert.equal(missingResponse.status, 404, 'unknown API routes must return JSON 404');

  console.log('Vercel Express entry smoke passed: stats, guess validation, and API 404 routing.');
} finally {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
