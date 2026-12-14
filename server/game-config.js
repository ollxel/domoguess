export const FLOOR_CHOICES = Array.from({ length: 30 }, (_, index) => index + 1);

export function normalizeGameConfig(input = {}) {
  const floors = Array.isArray(input.floors)
    ? [...new Set(input.floors.map(Number).filter((value) => Number.isInteger(value) && value >= 1 && value <= 100))].sort((a, b) => a - b)
    : [];
  const strings = (value, max = 100) => Array.isArray(value)
    ? [...new Set(value.map((item) => String(item).trim()).filter((item) => item && item.length <= max))].slice(0, 200)
    : [];
  return {
    houseFilter: input.houseFilter === 'multi' ? 'multi' : 'all',
    gameMode: input.gameMode === 'series' ? 'series' : 'location',
    floors,
    series: strings(input.series, 64),
    countries: strings(input.countries, 100),
    regions: strings(input.regions, 180),
    includePlans: input.includePlans === true
  };
}

export function matchesGameConfig(building, city, config) {
  const normalized = normalizeGameConfig(config);
  if (normalized.countries.length && !normalized.countries.includes(city?.country)) return false;
  if (normalized.regions.length && !normalized.regions.includes(city?.region)) return false;
  if (normalized.floors.length) {
    const count = Number(String(building?.floors ?? '').match(/\d+/)?.[0] || 0);
    if (!normalized.floors.includes(count)) return false;
  }
  if (normalized.series.length && !normalized.series.includes(String(building?.series || '').trim())) return false;
  return true;
}
