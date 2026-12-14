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
assert.equal(vercelConfig.functions?.['index.js']?.includeFiles, 'public/**', 'frontend build output must be bundled for the Express fallback');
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
  const homeResponse = await fetch(`${baseUrl}/`, { headers: { connection: 'close' } });
  assert.equal(homeResponse.status, 200, 'GET / must return the frontend HTML');
  const homeHtml = await homeResponse.text();
  assert.match(homeHtml, /<div id="root"><\/div>/, 'frontend HTML must contain the React root');

  const scriptPath = homeHtml.match(/<script[^>]+src="([^"]+)"/)?.[1];
  const stylePath = homeHtml.match(/<link[^>]+href="([^"]+\.css)"/)?.[1];
  assert.ok(scriptPath, 'frontend HTML must reference its built JavaScript');
  assert.ok(stylePath, 'frontend HTML must reference its built stylesheet');

  const [scriptResponse, styleResponse, faviconResponse, legacyFaviconResponse] = await Promise.all([
    fetch(new URL(scriptPath, baseUrl), { headers: { connection: 'close' } }),
    fetch(new URL(stylePath, baseUrl), { headers: { connection: 'close' } }),
    fetch(`${baseUrl}/favicon.svg`, { headers: { connection: 'close' } }),
    fetch(`${baseUrl}/favicon.ico`, { headers: { connection: 'close' } })
  ]);
  assert.equal(scriptResponse.status, 200, 'built JavaScript must be available');
  assert.match(scriptResponse.headers.get('content-type') || '', /javascript/);
  assert.equal(styleResponse.status, 200, 'built CSS must be available');
  assert.match(styleResponse.headers.get('content-type') || '', /css/);
  assert.equal(faviconResponse.status, 200, 'SVG favicon must be available');
  assert.equal(legacyFaviconResponse.status, 200, 'legacy favicon path must resolve');

  const missingAssetResponse = await fetch(`${baseUrl}/assets/__smoke_missing_asset__.js`, { headers: { connection: 'close' } });
  assert.equal(missingAssetResponse.status, 404, 'missing frontend assets must not return the SPA HTML');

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
  assert.match(missingResponse.headers.get('content-type') || '', /application\/json/, 'unknown API routes must not fall through to the SPA');

  console.log('Vercel Express smoke passed: frontend HTML/assets/favicon, stats, guess validation, and API 404 routing.');
} finally {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
