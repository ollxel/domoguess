import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { ROUND_TOKEN_SECRET } from './round-token-secret.generated.js';

const VERSION = 'v1';
const MAX_AGE_MS = 48 * 60 * 60 * 1000;
const KEY = createHash('sha256').update(ROUND_TOKEN_SECRET).digest();

function base64url(value) {
  return Buffer.from(value).toString('base64url');
}

export function createRoundToken(building) {
  const lat = Number(building?.coordinates?.lat);
  const lon = Number(building?.coordinates?.lon);
  if (!building?.id || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    throw new Error('Нельзя создать раунд без корректных координат здания.');
  }

  const payload = {
    version: 1,
    issuedAt: Date.now(),
    id: String(building.id),
    coordinates: { lat, lon },
    locationText: building.locationText || null,
    city: building.city || null,
    street: building.street || null,
    series: building.series || null,
    seriesUrl: building.seriesUrl || null,
    floors: building.floors || null,
    construction: building.construction || null,
    sourceUrl: building.sourceUrl || `https://domophoto.ru/building/${encodeURIComponent(String(building.id))}/`
  };

  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', KEY, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, base64url(iv), base64url(tag), base64url(encrypted)].join('.');
}

export function readRoundToken(token) {
  if (typeof token !== 'string' || token.length > 4096) return null;
  const [version, ivText, tagText, encryptedText, extra] = token.split('.');
  if (version !== VERSION || !ivText || !tagText || !encryptedText || extra !== undefined) return null;

  try {
    const iv = Buffer.from(ivText, 'base64url');
    const tag = Buffer.from(tagText, 'base64url');
    const encrypted = Buffer.from(encryptedText, 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || !encrypted.length) return null;

    const decipher = createDecipheriv('aes-256-gcm', KEY, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    const payload = JSON.parse(plaintext);
    const lat = Number(payload?.coordinates?.lat);
    const lon = Number(payload?.coordinates?.lon);
    const age = Date.now() - Number(payload?.issuedAt);
    if (payload?.version !== 1 || !payload.id || !Number.isFinite(age) || age < -60_000 || age > MAX_AGE_MS
      || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return { ...payload, coordinates: { lat, lon } };
  } catch {
    return null;
  }
}
