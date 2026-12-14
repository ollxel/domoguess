export default function SeriesQuizPanel({ options = [], onGuess, disabled = false }) {
  return <aside className="series-quiz-card" aria-label="Угадай серию дома">
    <div className="series-quiz-heading">
      <div>
        <span className="ui-eyebrow">РЕЖИМ СЕРИЙ</span>
        <strong>Какая это серия дома?</strong>
      </div>
      <span className="series-quiz-mark">№</span>
    </div>
    <p className="series-quiz-intro">Выбери обозначение типового проекта. Не обязательно знать серии заранее — попробуй сопоставить этажность, окна, балконы и форму фасада.</p>
    <div className="series-options">
      {options.map((series, index) => <button
        type="button"
        key={`${series}-${index}`}
        className="series-option"
        disabled={disabled}
        onClick={() => onGuess(series)}
      >
        <span className="series-option-index">{String.fromCharCode(65 + index)}</span>
        <span className="series-option-copy"><strong>{series}</strong><small>Серия / проект жилого дома</small></span>
        <span className="series-option-arrow">↗</span>
      </button>)}
    </div>
    <div className="series-quiz-tip"><strong>Подсказка</strong><span>Серия — не адрес и не число этажей. Это обозначение проекта, по которому строили дома с похожей конструкцией и планировкой.</span></div>
  </aside>;
}
