import { useEffect, useRef, useState } from 'react';
import { Map as MapLibreMap, Marker, NavigationControl, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { apiUrl } from '../lib/api.js';

setWorkerUrl(workerUrl);
const RESULT_STYLE = apiUrl('/api/map/style/liberty');

export default function ResultMiniMap({ guess, actual }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!containerRef.current || !guess || !actual) return undefined;
    const map = new MapLibreMap({
      container: containerRef.current,
      style: RESULT_STYLE,
      center: [(guess.lon + actual.lon) / 2, (guess.lat + actual.lat) / 2],
      zoom: 4,
      attributionControl: true,
      interactive: false,
      renderWorldCopies: false,
      maxPitch: 0
    });
    mapRef.current = map;
    let markers = [];
    const onLoad = () => {
      setReady(true);
      const yourPin = document.createElement('div');
      yourPin.className = 'result-pin result-pin-guess';
      yourPin.setAttribute('aria-label', 'Твоя точка');
      const actualPin = document.createElement('div');
      actualPin.className = 'result-pin result-pin-actual';
      actualPin.setAttribute('aria-label', 'Настоящее место');
      markers = [
        new Marker({ element: yourPin, anchor: 'center' }).setLngLat([guess.lon, guess.lat]).addTo(map),
        new Marker({ element: actualPin, anchor: 'center' }).setLngLat([actual.lon, actual.lat]).addTo(map)
      ];
      map.addSource('result-route', {
        type: 'geojson',
        data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[guess.lon, guess.lat], [actual.lon, actual.lat]] } }
      });
      map.addLayer({
        id: 'result-route-line', type: 'line', source: 'result-route',
        paint: { 'line-color': '#d58a60', 'line-width': 3, 'line-dasharray': [2, 1.8], 'line-opacity': 0.95 }
      });
      const bounds = [[Math.min(guess.lon, actual.lon), Math.min(guess.lat, actual.lat)], [Math.max(guess.lon, actual.lon), Math.max(guess.lat, actual.lat)]];
      map.fitBounds(bounds, { padding: { top: 34, right: 68, bottom: 34, left: 68 }, maxZoom: 8, duration: 450 });
    };
    map.on('load', onLoad);
    map.on('error', event => console.warn('Result map:', event.error || event));
    const observer = new ResizeObserver(() => map.resize());
    observer.observe(containerRef.current);
    return () => {
      observer.disconnect();
      markers.forEach(marker => marker.remove());
      map.off('load', onLoad);
      map.remove();
      mapRef.current = null;
      setReady(false);
    };
  }, [guess?.lat, guess?.lon, actual?.lat, actual?.lon]);

  return <div className="result-map-shell">
    <div ref={containerRef} className="result-map-canvas" />
    {!ready && <div className="result-map-loading"><span className="loader-ring" /></div>}
    <div className="result-map-legend"><span><i className="legend-dot legend-guess" /> ТВОЯ ТОЧКА</span><span><i className="legend-dot legend-actual" /> НАСТОЯЩЕЕ МЕСТО</span></div>
  </div>;
}
