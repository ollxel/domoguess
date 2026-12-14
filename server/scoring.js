const EARTH_RADIUS_KM = 6371.0088;
export function haversineKm(a, b) {
  const rad = (degrees) => degrees * Math.PI / 180;
  const lat1 = rad(a.lat), lat2 = rad(b.lat);
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(Math.min(1, h)));
}
export function scoreForDistance(km) { return Math.max(0, Math.min(5000, Math.round(5000 * Math.exp(-km / 1400)))); }
