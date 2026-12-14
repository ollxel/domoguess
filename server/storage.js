import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const dataDirectory = process.env.DOMOGUESS_DATA_DIR || (process.env.VERCEL ? path.join('/tmp', 'domoguess') : path.join(here, 'data'));
export const DATA_FILE = path.join(dataDirectory, 'buildings.json');
export function getBuildings() {
  try { const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); return Array.isArray(data) ? data : []; }
  catch (error) { if (error.code !== 'ENOENT') console.error('Cache read failed:', error.message); return []; }
}
export function writeBuildings(buildings) {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const tmp = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(buildings, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, DATA_FILE);
}
export function upsertBuilding(building) {
  const buildings = getBuildings();
  const index = buildings.findIndex((item) => String(item.id) === String(building.id));
  if (index >= 0) buildings[index] = { ...buildings[index], ...building };
  else buildings.push(building);
  writeBuildings(buildings);
  return building;
}
