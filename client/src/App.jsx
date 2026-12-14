import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PhotoViewer from './components/PhotoViewer.jsx';
import { apiFetch } from './lib/api.js';
const STATS_REFRESH_INTERVAL_MS = import.meta.env.VITE_DOMOGUESS_RUNTIME === 'vercel' ? 15_000 : 3_000;
const MapPanel = lazy(() => import('./components/MapPanel.jsx'));
const ResultMiniMap = lazy(() => import('./components/ResultMiniMap.jsx'));
const SeriesQuizPanel = lazy(() => import('./components/SeriesQuizPanel.jsx'));

const DEFAULT_SETTINGS = { autoAdvance: true, delaySeconds: 5, mapStyle: 'liberty', theme: 'dark', accent: 'amber', musicEnabled: false, musicVolume: 24, houseFilter: 'all', gameMode: 'location', floors: [], series: [], countries: [], regions: [], includePlans: false };
function readSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem('domoguess-settings') || '{}');
    return { autoAdvance: saved.autoAdvance ?? true, delaySeconds: [3,5,8,10].includes(Number(saved.delaySeconds)) ? Number(saved.delaySeconds) : 5, mapStyle: ['liberty','bright','positron','dark'].includes(saved.mapStyle) ? saved.mapStyle : 'liberty',
      theme: ['dark','light'].includes(saved.theme) ? saved.theme : 'dark',
      accent: ['amber','green','blue','rose','violet'].includes(saved.accent) ? saved.accent : 'amber',
      musicEnabled: false,
      musicVolume: Math.max(0, Math.min(100, Number(saved.musicVolume ?? 24))),
      houseFilter: ['all', 'multi'].includes(saved.houseFilter) ? saved.houseFilter : 'all',
      gameMode: ['location', 'series'].includes(saved.gameMode) ? saved.gameMode : 'location',
      floors: Array.isArray(saved.floors) ? saved.floors.map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 100) : [],
      series: Array.isArray(saved.series) ? saved.series.map(String).slice(0, 200) : [],
      countries: Array.isArray(saved.countries) ? saved.countries.map(String).slice(0, 50) : [],
      regions: Array.isArray(saved.regions) ? saved.regions.map(String).slice(0, 200) : [],
      includePlans: saved.includePlans === true };
  } catch { return DEFAULT_SETTINGS; }
}
async function api(path, options) {
  const response = await apiFetch(path, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

function SettingsPanel({ settings, onChange, onClose, stats, catalogue }) {
  const availableRegions = catalogue.regions.filter(region => !settings.countries.length || catalogue.regionCountries?.[region] && settings.countries.includes(catalogue.regionCountries[region]));
  const setMulti = (key, event) => onChange({ [key]: [...event.target.selectedOptions].map(option => option.value) });
  return <>
    <button className="popover-scrim" aria-label="Закрыть настройки" onClick={onClose} />
    <section className="settings-panel" aria-label="Настройки игры">
      <div className="settings-heading"><div><span className="ui-eyebrow">ПАРАМЕТРЫ</span><strong>Настройки игры</strong></div><button className="close-settings" onClick={onClose} aria-label="Закрыть">×</button></div>
      <label className="setting-row"><span><strong>Тип домов</strong><small>Какие здания попадут в раунды</small></span><select value={settings.houseFilter} onChange={e => onChange({ houseFilter: e.target.value })}><option value="all">Все жилые дома</option><option value="multi">От 2 этажей, без частных</option></select></label>
      <label className="setting-row"><span><strong>Режим игры</strong><small>Что нужно угадать</small></span><select value={settings.gameMode} onChange={e => onChange({ gameMode: e.target.value })}><option value="location">Угадать местоположение</option><option value="series">Угадать серию дома</option></select></label>
      <div className="constructor-block"><div className="constructor-title"><strong>Конструктор раунда</strong><small>Настрой географию и тип зданий. Пустой список означает «без ограничений».</small></div>
        <label className="constructor-field"><span>Страны</span><select multiple size="4" value={settings.countries} onChange={e => { const countries = [...e.target.selectedOptions].map(o => o.value); onChange({ countries, regions: settings.regions.filter(region => catalogue.regionCountries?.[region] ? countries.includes(catalogue.regionCountries[region]) : true) }); }}>{catalogue.countries.map(country => <option key={country} value={country}>{country}</option>)}</select></label>
        <label className="constructor-field"><span>Регионы</span><select multiple size="5" value={settings.regions} onChange={e => setMulti('regions', e)}>{availableRegions.map(region => <option key={region} value={region}>{region}</option>)}</select></label>
        <label className="constructor-field"><span>Серии домов</span><select multiple size="5" value={settings.series} onChange={e => setMulti('series', e)}>{catalogue.series.map(series => <option key={series} value={series}>{series}</option>)}</select></label>
        <div className="constructor-field"><span>Этажность</span><div className="floor-picker">{Array.from({ length: 30 }, (_, i) => i + 1).map(floor => <label key={floor} title={`${floor} этажей`}><input type="checkbox" checked={settings.floors.includes(floor)} onChange={e => onChange({ floors: e.target.checked ? [...settings.floors, floor].sort((a,b) => a-b) : settings.floors.filter(value => value !== floor) })}/>{floor}</label>)}</div></div>
        <label className="setting-row setting-toggle"><span><strong>Планировки и чертежи</strong><small>Добавлять фотографии планов этажей</small></span><input type="checkbox" checked={settings.includePlans} onChange={e => onChange({ includePlans: e.target.checked })}/></label>
        <button type="button" className="constructor-reset" onClick={() => onChange({ floors: [], series: [], countries: [], regions: [], includePlans: false })}>Сбросить фильтры конструктора</button>
      </div>
      <label className="setting-row setting-toggle"><span><strong>Автопереход</strong><small>Следующий дом загрузится сам</small></span><input type="checkbox" checked={settings.autoAdvance} onChange={e => onChange({ autoAdvance: e.target.checked })} /></label>
      <label className="setting-row"><span><strong>Задержка после ответа</strong><small>Время показа результата</small></span><select value={settings.delaySeconds} onChange={e => onChange({ delaySeconds: Number(e.target.value) })}><option value="3">3 секунды</option><option value="5">5 секунд</option><option value="8">8 секунд</option><option value="10">10 секунд</option></select></label>
      <label className="setting-row"><span><strong>Оформление</strong><small>Тема интерфейса</small></span><select value={settings.theme} onChange={e => onChange({ theme: e.target.value })}><option value="dark">Тёмная</option><option value="light">Светлая</option></select></label>
      <label className="setting-row"><span><strong>Акцентный цвет</strong><small>Кнопки и метки</small></span><select value={settings.accent} onChange={e => onChange({ accent: e.target.value })}><option value="amber">Тёплый янтарный</option><option value="green">Зелёный</option><option value="blue">Синий</option><option value="rose">Розовый</option><option value="violet">Фиолетовый</option></select></label>
      <label className="setting-row setting-toggle"><span><strong>Фоновая музыка</strong><small>Оригинальный спокойный ambient-луп</small></span><input type="checkbox" checked={settings.musicEnabled} onChange={e => onChange({ musicEnabled: e.target.checked })} /></label>
      <label className="setting-row volume-setting"><span><strong>Громкость музыки</strong><small>{settings.musicVolume}%</small></span><input type="range" min="0" max="100" step="1" value={settings.musicVolume} onChange={e => onChange({ musicVolume: Number(e.target.value) })} /></label>
      <label className="setting-row"><span><strong>Стиль карты</strong><small>Подписи городов и дорог</small></span><select value={settings.mapStyle} onChange={e => onChange({ mapStyle: e.target.value })}><option value="liberty">Liberty · подробная</option><option value="bright">Bright · светлая</option><option value="positron">Positron · минимальная</option><option value="dark">Dark · тёмная</option></select></label>
      <div className="settings-dataset"><strong>Рандомизатор городов Domofoto · {stats.stream?.scanning ? 'выбирает следующий город и дом' : (stats.stream?.ready ?? 0) > 0 ? 'раунды готовы' : 'ищет населённый пункт'}</strong><span>В каталоге РФ и СНГ: {stats.stream?.cityCount?.toLocaleString('ru-RU') ?? '…'} населённых пунктов · до конца случайного цикла: {stats.stream?.citiesRemainingThisCycle?.toLocaleString('ru-RU') ?? '…'} · готово раундов: {stats.stream?.ready ?? 0}. Последний город: {stats.stream?.lastCity || '—'} · доступно обозначений серий: {stats.stream?.seriesCount ?? 0}. Для режима 2+ этажей парсер дополнительно исключает индивидуальные и частные дома.</span></div>
    </section>
  </>;
}

function ResultModal({ result, photo, settings, onNext }) {
  const [remaining, setRemaining] = useState(settings.delaySeconds);
  const [advancing, setAdvancing] = useState(false);
  const advancingRef = useRef(false);
  const transitionSeconds = settings.delaySeconds;
  const shouldAutoAdvance = settings.autoAdvance;
  const advance = useCallback(() => {
    if (advancingRef.current) return;
    advancingRef.current = true;
    setAdvancing(true);
    onNext();
  }, [onNext]);
  useEffect(() => {
    setRemaining(transitionSeconds);
    if (!shouldAutoAdvance || advancing) return undefined;
    const endAt = Date.now() + transitionSeconds * 1000;
    const timer = window.setInterval(() => {
      const seconds = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      setRemaining(seconds);
      if (seconds === 0) { window.clearInterval(timer); advance(); }
    }, 150);
    return () => window.clearInterval(timer);
  }, [shouldAutoAdvance, transitionSeconds, advancing, advance]);
  const distance = Number(result.distanceKm || 0).toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
  if (result.mode === 'series') return <div className="result-overlay" role="dialog" aria-modal="true" aria-labelledby="result-title">
    <section className="result-card series-result-card">
      <div className="result-heading"><div><span className="ui-eyebrow">СЕРИЯ ДОМА</span><h2 id="result-title">{result.correct ? 'Точно в цель!' : 'Правильный ответ'}</h2></div><div className="round-score"><strong>{Number(result.score || 0).toLocaleString('ru-RU')}</strong><span>ОЧКОВ / 5 000</span></div></div>
      <div className={`series-answer-banner ${result.correct ? 'is-correct' : 'is-incorrect'}`}><span>{result.correct ? 'ТЫ УГАДАЛ СЕРИЮ' : 'ЭТО БЫЛА СЕРИЯ'}</span><strong>{result.series || 'Серия не указана'}</strong></div>
      <div className="series-learning-note"><strong>Что означает серия?</strong><p>Это обозначение типового проекта здания. Оно описывает конструкцию и планировку, а не адрес. У домов одной серии могут отличаться отделка и отдельные детали фасада.</p><p>Для следующего раза сравнивай ритм окон, форму балконов, число подъездов и этажность.</p></div>
      <div className="result-details"><div className="result-address"><span>МЕСТО</span><strong>{result.locationText || result.city || 'Адрес не указан'}</strong></div><div className="building-facts">{result.floors && <span>{result.floors} этажей</span>}{result.construction && <span>{result.construction}</span>}</div><div className="photo-facts"><span>Фото: {photo?.author || 'автор не указан'}</span>{photo?.license && <span>{photo.license}</span>}</div><div className="result-links"><a href={result.seriesUrl || result.sourceUrl || 'https://domophoto.ru/'} target="_blank" rel="noreferrer">Изучить серию на Domofoto ↗</a>{photo?.pageUrl && <a href={photo.pageUrl} target="_blank" rel="noreferrer">Страница фотографии ↗</a>}</div></div>
      <button className="next-round-button" onClick={advance} disabled={advancing}>{advancing ? 'Загружаем…' : 'Следующий раунд'} <span>→</span></button>
      {shouldAutoAdvance && !advancing && <div className="countdown-note">Автопереход через {remaining} сек. · можно перейти сразу</div>}
    </section>
  </div>;
  return <div className="result-overlay" role="dialog" aria-modal="true" aria-labelledby="result-title">
    <section className="result-card">
      <div className="result-heading"><div><span className="ui-eyebrow">РАУНД ЗАВЕРШЁН</span><h2 id="result-title">Вот где был этот дом</h2></div><div className="round-score"><strong>{Number(result.score || 0).toLocaleString('ru-RU')}</strong><span>ОЧКОВ / 5 000</span></div></div>
      <div className="result-map-title"><span>ТВОЯ ДОГАДКА И РЕАЛЬНОЕ МЕСТО</span></div>
      <Suspense fallback={<div className="result-map-loading"><span className="loader-ring" /></div>}>
        <ResultMiniMap guess={result.guess || result.guessCoordinates} actual={result.actual} />
      </Suspense>
      <div className="distance-summary"><span>РАССТОЯНИЕ</span><strong>{distance}<small>км</small></strong></div>
      <div className="result-details">
        <div className="result-address"><span>МЕСТО</span><strong>{result.locationText || result.city || 'Адрес не указан'}</strong></div>
        <div className="building-facts">{result.series && <span>{result.series}</span>}{result.floors && <span>{result.floors} этажей</span>}{result.construction && <span>{result.construction}</span>}</div>
        <div className="photo-facts"><span>Фото: {photo?.author || 'автор не указан'}</span>{photo?.license && <span>{photo.license}</span>}</div>
        <div className="result-links"><a href={result.sourceUrl || 'https://domophoto.ru/'} target="_blank" rel="noreferrer">Открыть здание на Domofoto ↗</a>{photo?.pageUrl && <a href={photo.pageUrl} target="_blank" rel="noreferrer">Страница фотографии ↗</a>}</div>
      </div>
      <button className="next-round-button" onClick={advance} disabled={advancing}>{advancing ? 'Загружаем…' : 'Следующий раунд'} <span>→</span></button>
      {shouldAutoAdvance && !advancing && <div className="countdown-note">Автопереход через {remaining} сек. · можно перейти сразу</div>}
    </section>
  </div>;
}

export default function App() {
  const [round, setRound] = useState(null);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [guess, setGuess] = useState(null);
  const [result, setResult] = useState(null);
  const [stats, setStats] = useState({ buildings: 0, photos: 0 });
  const [catalogue, setCatalogue] = useState({ countries: [], regions: [], series: [], regionCountries: {} });
  const [roundNumber, setRoundNumber] = useState(1);
  const [totalScore, setTotalScore] = useState(0);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [seriesSubmitting, setSeriesSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [settings, setSettings] = useState(readSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const audioRef = useRef(null);
  useEffect(() => { try { localStorage.setItem('domoguess-settings', JSON.stringify(settings)); } catch { /* Storage may be disabled. */ } }, [settings]);
  useEffect(() => { if (audioRef.current) audioRef.current.volume = settings.musicVolume / 100; }, [settings.musicVolume]);
  useEffect(() => {
    let cancelled = false;
    const refreshStreamStats = async () => {
      try {
        const nextStats = await api('/api/stats');
        if (!cancelled) setStats(nextStats);
      } catch { /* A temporary local API hiccup must not interrupt the active round. */ }
    };
    refreshStreamStats();
    api('/api/catalogue').then(setCatalogue).catch(() => undefined);
    const timer = window.setInterval(refreshStreamStats, STATS_REFRESH_INTERVAL_MS);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, []);
  const loadRound = useCallback(async (config = settings) => {
    setLoading(true); setError(''); setResult(null); setGuess(null);
    try {
      const query = new URLSearchParams({ houseFilter: config.houseFilter || 'all', gameMode: config.gameMode || 'location', floors: JSON.stringify(config.floors || []), series: JSON.stringify(config.series || []), countries: JSON.stringify(config.countries || []), regions: JSON.stringify(config.regions || []), includePlans: String(config.includePlans === true) });
      const nextRound = await api(`/api/round?${query}`);
      setRound(nextRound); setPhotoIndex(0);
      api('/api/stats').then(setStats).catch(() => undefined);
      return true;
    } catch (loadError) { setError(loadError.message); return false; }
    finally { setLoading(false); }
  }, [settings.houseFilter, settings.gameMode, settings.floors, settings.series, settings.countries, settings.regions, settings.includePlans]);
  const updateSettings = patch => {
    const nextSettings = { ...settings, ...patch };
    setSettings(nextSettings);
    if (patch.musicVolume !== undefined && audioRef.current) audioRef.current.volume = patch.musicVolume / 100;
    if (patch.musicEnabled !== undefined && audioRef.current) {
      if (patch.musicEnabled) {
        audioRef.current.volume = nextSettings.musicVolume / 100;
        audioRef.current.play().catch(() => setError('Браузер заблокировал звук. Нажми на кнопку музыки ещё раз.'));
      } else audioRef.current.pause();
    }
    if (Object.keys(patch).some(key => ['houseFilter','gameMode','floors','series','countries','regions','includePlans'].includes(key)) && round) {
      setRoundNumber(1); setTotalScore(0);
      loadRound(nextSettings);
    }
  };
  const toggleMusic = () => updateSettings({ musicEnabled: !settings.musicEnabled });


  const initialRoundRequested = useRef(false);
  useEffect(() => { if (!initialRoundRequested.current) { initialRoundRequested.current = true; loadRound(); } }, [loadRound]);
  const currentPhoto = useMemo(() => round?.photos?.[photoIndex] || round?.photos?.[0], [round, photoIndex]);

  const submitGuess = async () => {
    if (!round || !guess || result || submitting) return;
    setSubmitting(true); setError('');
    try {
      const data = await api('/api/guess', { method: 'POST', body: JSON.stringify({ roundId: round.id, lat: guess.lat, lon: guess.lon }) });
      setResult(data); setTotalScore(score => score + data.score);
    } catch (submitError) { setError(submitError.message); }
    finally { setSubmitting(false); }
  };
  const submitSeriesGuess = async series => {
    if (!round || result || seriesSubmitting) return;
    setSeriesSubmitting(true); setError('');
    try {
      const data = await api('/api/series-guess', { method: 'POST', body: JSON.stringify({ roundId: round.id, series }) });
      setResult(data); setTotalScore(score => score + data.score);
    } catch (submitError) { setError(submitError.message); }
    finally { setSeriesSubmitting(false); }
  };

  const nextRound = useCallback(async () => {
    if (loading) return;
    const loaded = await loadRound();
    if (loaded) setRoundNumber(number => number + 1);
  }, [loading, loadRound]);

  return <div className="game-app" data-theme={settings.theme} data-accent={settings.accent}>
    <audio ref={audioRef} src="/audio/ambient-loop.mp3" loop preload="none" />
    <main className="photo-fullscreen">
      {round && <PhotoViewer photos={round.photos} photoIndex={photoIndex} onPhotoChange={setPhotoIndex} />}
      {!round && <div className="photo-empty"><span className="photo-empty-mark">⌂</span><strong>{loading ? 'Загружаем дом…' : 'Раунд не загружен'}</strong><span>{error ? 'Не удалось получить подходящий дом. Проверь соединение и попробуй снова.' : 'Ищем подходящий жилой дом в каталоге Domofoto.'}</span>{!loading && <button type="button" className="retry-round-button" onClick={() => loadRound()}>Повторить попытку ↻</button>}</div>}
      {loading && round && <div className="loading-shade"><span className="loader-ring" /></div>}
    </main>
    <header className="game-toolbar">
      <div className="toolbar-stats"><div className="toolbar-item"><span>РАУНД</span><strong>{String(roundNumber).padStart(2, '0')}</strong></div><i /><div className="toolbar-item"><span>ОЧКИ</span><strong>{totalScore.toLocaleString('ru-RU')}</strong></div></div>
      <div className="toolbar-actions">
      <button className={`music-button ${settings.musicEnabled ? 'is-playing' : ''}`} onClick={toggleMusic} aria-label={settings.musicEnabled ? 'Выключить музыку' : 'Включить музыку'} title={settings.musicEnabled ? 'Музыка включена' : 'Включить музыку'}><span>{settings.musicEnabled ? '♫' : '♪'}</span></button>
      <button className={`settings-button ${settingsOpen ? 'active' : ''}`} onClick={() => setSettingsOpen(open => !open)} aria-label="Настройки" aria-expanded={settingsOpen}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8Z"/><path d="m19.4 13.5 1.1.9-1.6 2.8-1.4-.5a7.8 7.8 0 0 1-1.7 1l-.2 1.5h-3.2l-.3-1.5a7.8 7.8 0 0 1-1.7-1l-1.4.5-1.6-2.8 1.1-.9a7.7 7.7 0 0 1 0-2l-1.1-.9 1.6-2.8 1.4.5a7.8 7.8 0 0 1 1.7-1l.3-1.5h3.2l.2 1.5a7.8 7.8 0 0 1 1.7 1l1.4-.5 1.6 2.8-1.1.9a7.7 7.7 0 0 1 0 2Z"/></svg></button>
      </div>
    </header>
    {round && round.gameMode === 'series' && <Suspense fallback={null}><SeriesQuizPanel key={round.id} options={round.seriesOptions} onGuess={submitSeriesGuess} disabled={seriesSubmitting || Boolean(result)} /></Suspense>}
    {round && round.gameMode !== 'series' && <Suspense fallback={null}><MapPanel key={round.id} roundId={round.id} guess={guess} onPlace={setGuess} result={result} onSubmit={submitGuess} submitting={submitting} mapStyle={settings.mapStyle} /></Suspense>}
    {settingsOpen && <SettingsPanel settings={settings} onChange={updateSettings} onClose={() => setSettingsOpen(false)} stats={stats} catalogue={catalogue} />}
    {result && <ResultModal result={result} photo={currentPhoto} settings={settings} onNext={nextRound} />}
    {error && <div className="error-toast" role="alert"><span>!</span>{error}<button type="button" onClick={() => setError('')} aria-label="Закрыть">×</button></div>}
  </div>;
}
