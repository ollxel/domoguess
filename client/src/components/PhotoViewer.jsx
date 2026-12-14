import { useEffect, useRef, useState } from 'react';

export default function PhotoViewer({ photos = [], photoIndex, onPhotoChange }) {
  const photo = photos[photoIndex] || photos[0];
  const stageRef = useRef(null);
  const dragRef = useRef(null);
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [failed, setFailed] = useState(false);
  const reset = () => { setScale(1); setOffset({ x: 0, y: 0 }); };
  useEffect(() => { reset(); setFailed(false); }, [photo?.id, photo?.url]);
  const zoom = delta => setScale(value => {
    const next = Math.max(1, Math.min(5, Number((value + delta).toFixed(2))));
    if (next === 1) setOffset({ x: 0, y: 0 });
    return next;
  });
  const onWheel = event => { event.preventDefault(); zoom(event.deltaY < 0 ? 0.18 : -0.18); };
  const onPointerDown = event => {
    if (scale <= 1) return;
    stageRef.current?.setPointerCapture?.(event.pointerId);
    dragRef.current = { x: event.clientX, y: event.clientY, ox: offset.x, oy: offset.y };
  };
  const onPointerMove = event => {
    if (!dragRef.current) return;
    setOffset({ x: dragRef.current.ox + event.clientX - dragRef.current.x, y: dragRef.current.oy + event.clientY - dragRef.current.y });
  };
  const onPointerUp = () => { dragRef.current = null; };
  if (!photo) return <div className="photo-empty"><div className="photo-empty-mark">⌂</div><strong>Фотография не найдена</strong></div>;

  return <section className="photo-stage">
    <div className="photo-backdrop" />
    {photo.kind === 'plan' && <div className="photo-kind-badge">ПЛАНИРОВКА / ЧЕРТЁЖ</div>}
    <div ref={stageRef} className={`photo-canvas ${scale > 1 ? 'is-zoomed' : ''}`} onWheel={onWheel} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onDoubleClick={() => setScale(value => value > 1 ? 1 : 2)}>
      {!failed ? <img key={photo.url} className="building-photo" src={photo.url} alt="Фотография жилого дома" draggable="false" onError={() => setFailed(true)} style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})` }} /> : <div className="photo-empty"><div className="photo-empty-mark">⌂</div><strong>Фотография недоступна</strong><span>Проверьте доступность оригинала на Domofoto.</span></div>}
    </div>
    <div className="photo-controls" aria-label="Управление масштабом фотографии">
      <button type="button" title="Уменьшить" onClick={() => zoom(-0.2)}>−</button><span>{Math.round(scale * 100)}%</span><button type="button" title="Увеличить" onClick={() => zoom(0.2)}>+</button><button type="button" title="Сбросить масштаб" onClick={reset}>↺</button>
    </div>
    {photos.length > 1 && <div className="photo-switcher" aria-label="Переключение фотографий">
      <button type="button" onClick={() => onPhotoChange((photoIndex - 1 + photos.length) % photos.length)} aria-label="Предыдущее фото">‹</button>
      <span>ФОТО {photoIndex + 1} ИЗ {photos.length}</span>
      <button type="button" onClick={() => onPhotoChange((photoIndex + 1) % photos.length)} aria-label="Следующее фото">›</button>
    </div>}
  </section>;
}
