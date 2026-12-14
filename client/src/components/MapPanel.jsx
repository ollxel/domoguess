import { useEffect, useRef, useState } from 'react';
import { Map as MapLibreMap, Marker, NavigationControl, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { apiUrl } from '../lib/api.js';

setWorkerUrl(workerUrl);
const MAP_STYLES = {
  liberty: '/api/map/style/liberty',
  bright: '/api/map/style/bright',
  positron: '/api/map/style/positron',
  dark: '/api/map/style/dark'
};
const EMPTY_MAP_STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'map-background', type: 'background', paint: { 'background-color': '#e4e6df' } }]
};

async function fetchValidatedMapStyle(styleName) {
  const url = new URL(apiUrl(MAP_STYLES[styleName] || MAP_STYLES.liberty), window.location.origin).href;
  let lastError;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const response = await fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-store' });
      if (!response.ok) throw new Error(`Map style HTTP ${response.status}`);
      const body = await response.text();
      if (!body.trim()) throw new Error('Пустой ответ стиля карты.');
      const style = JSON.parse(body);
      if (!style || style.version !== 8 || !Array.isArray(style.layers) || !style.sources) {
        throw new Error('Некорректная структура стиля карты.');
      }
      // MapLibre requires an absolute sprite URL. Resolve our same-origin proxy
      // paths against the page (Vite in development, Express in production).
      if (typeof style.sprite === 'string') style.sprite = new URL(style.sprite, url).href;
      if (style.sources.openmaptiles?.url) {
        style.sources.openmaptiles.url = new URL(style.sources.openmaptiles.url, url).href;
      }
      return style;
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise(resolve => window.setTimeout(resolve, 300 * (2 ** attempt)));
    }
  }
  throw lastError || new Error('Не удалось загрузить стиль карты.');
}

// Bring major city names into the Russia/CIS overview scale. Roads themselves are already
// generalized by the Liberty/Bright styles; only city-label thresholds need a small adjustment.
function improveOverviewLabels(_previous, style) {
  return {
    ...style,
    layers: style.layers.map(layer => {
      if (['label_city', 'label_city_capital'].includes(layer.id)) {
        return { ...layer, minzoom: 1.55, layout: { ...layer.layout, 'text-size': layer.id === 'label_city_capital' ? 11.5 : 10.5 } };
      }
      if (layer.id === 'label_town') {
        return { ...layer, minzoom: 4.4, layout: { ...layer.layout, 'text-size': 9 } };
      }
      if (['place_city', 'place_city_large'].includes(layer.id)) {
        return { ...layer, minzoom: 1.55, layout: { ...layer.layout, 'text-size': 10.5 } };
      }
      if (layer.id === 'place_town') {
        return { ...layer, minzoom: 4.4, layout: { ...layer.layout, 'text-size': 9 } };
      }
      return layer;
    })
  };
}

export default function MapPanel({ roundId, guess, onPlace, result, onSubmit, submitting, mapStyle = 'liberty' }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const loadedStyleRef = useRef('');
  const guessMarkerRef = useRef(null);
  const actualMarkerRef = useRef(null);
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const expanded = hovered || pinned;

  useEffect(() => {
    if (!containerRef.current) return undefined;
    const map = new MapLibreMap({
      container: containerRef.current,
      style: EMPTY_MAP_STYLE,
      center: [80, 56], zoom: 1.7, minZoom: 1.5, maxZoom: 18,
      attributionControl: true, renderWorldCopies: false,
      dragRotate: false, pitchWithRotate: false, maxPitch: 0,
      cooperativeGestures: false, transformStyle: improveOverviewLabels
    });
    mapRef.current = map;
    map.addControl(new NavigationControl({ showCompass: false, visualizePitch: false }), 'top-right');
    let didInitialFly = false;
    const onStyleReady = () => {
      setMapReady(true);
      map.resize();
      if (!didInitialFly) {
        didInitialFly = true;
        map.flyTo({ center: [80, 56], zoom: 1.7, duration: 850, essential: true });
      }
    };
    const onMapError = event => {
      const message = event.error?.message || String(event.error || 'unknown map error');
      console.warn('MapLibre resource error:', message);
    };
    const onClick = event => { if (!result) onPlace({ lat: event.lngLat.lat, lon: event.lngLat.lng }); };
    map.on('style.load', onStyleReady);
    map.on('error', onMapError);
    map.on('click', onClick);
    const observer = new ResizeObserver(() => map.resize());
    observer.observe(containerRef.current);
    const frame = window.requestAnimationFrame(() => map.resize());
    return () => {
      window.cancelAnimationFrame(frame); observer.disconnect();
      guessMarkerRef.current?.remove(); actualMarkerRef.current?.remove();
      guessMarkerRef.current = null; actualMarkerRef.current = null;
      map.off('style.load', onStyleReady); map.off('error', onMapError); map.off('click', onClick); map.remove(); mapRef.current = null;
      setMapReady(false);
    };
    // One map instance per round; style updates are handled separately.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roundId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || loadedStyleRef.current === mapStyle) return undefined;
    let cancelled = false;
    loadedStyleRef.current = mapStyle;
    fetchValidatedMapStyle(mapStyle).then(style => {
      if (!cancelled && mapRef.current === map) {
        map.setStyle(style, { diff: false, transformStyle: improveOverviewLabels });
      }
    }).catch(error => {
      loadedStyleRef.current = '';
      console.error('Map style could not be loaded:', error.message);
    });
    return () => { cancelled = true; };
  }, [mapStyle, mapReady, roundId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    guessMarkerRef.current?.remove(); actualMarkerRef.current?.remove();
    guessMarkerRef.current = null; actualMarkerRef.current = null;
    if (guess) {
      const marker = document.createElement('div'); marker.className = 'guess-map-marker';
      guessMarkerRef.current = new Marker({ element: marker, anchor: 'center' }).setLngLat([guess.lon, guess.lat]).addTo(map);
    }
    if (result?.actual) {
      const marker = document.createElement('div'); marker.className = 'actual-map-marker';
      actualMarkerRef.current = new Marker({ element: marker, anchor: 'center' }).setLngLat([result.actual.lon, result.actual.lat]).addTo(map);
      if (guess) {
        const bounds = [[Math.min(guess.lon, result.actual.lon), Math.min(guess.lat, result.actual.lat)], [Math.max(guess.lon, result.actual.lon), Math.max(guess.lat, result.actual.lat)]];
        map.fitBounds(bounds, { padding: { top: 54, right: 54, bottom: 54, left: 54 }, maxZoom: 9, duration: 900 });
      } else map.flyTo({ center: [result.actual.lon, result.actual.lat], zoom: 8, duration: 900 });
    }
    if (map.getSource('guess-route')) {
      const coordinates = guess && result?.actual ? [[guess.lon, guess.lat], [result.actual.lon, result.actual.lat]] : [];
      map.getSource('guess-route').setData({ type: 'FeatureCollection', features: coordinates.length ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } }] : [] });
    }
  }, [guess, result, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const addRoute = () => {
      if (!map.getSource('guess-route')) map.addSource('guess-route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      if (!map.getLayer('guess-route-line')) map.addLayer({ id: 'guess-route-line', type: 'line', source: 'guess-route', paint: { 'line-color': '#e58a5d', 'line-width': 3, 'line-dasharray': [2, 2], 'line-opacity': 0.95 } });
    };
    map.on('style.load', addRoute); addRoute();
    return () => map.off('style.load', addRoute);
  }, [mapReady, mapStyle]);

  return <aside className={`map-card ${expanded ? 'is-expanded' : ''}`} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)} aria-label="Карта для ответа">
    <div className="map-card-head"><div><span className="ui-eyebrow">КАРТА</span><strong>{guess ? 'Точка выбрана' : 'Россия и СНГ'}</strong></div><button className={`map-pin-toggle ${pinned ? 'active' : ''}`} onClick={() => setPinned(value => !value)} title={pinned ? 'Открепить карту' : 'Закрепить карту'} aria-label={pinned ? 'Открепить карту' : 'Закрепить карту'}>{pinned ? '⌖' : '⌗'}</button></div>
    <div className="map-wrap"><div ref={containerRef} className="maplibre-container" />{!mapReady && <div className="map-loading"><span className="loader-ring" /></div>}</div>
    <div className="map-card-foot"><button type="button" className="guess-button" disabled={!guess || submitting || Boolean(result)} onClick={onSubmit}>{submitting ? 'Проверяем…' : result ? 'Ответ принят' : 'Ответить'}{!submitting && !result && <span>↗</span>}</button></div>
  </aside>;
}
