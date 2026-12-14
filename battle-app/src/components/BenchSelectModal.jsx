import { useI18n } from "../i18n/i18n.jsx";
import "./BenchSelectModal.css";

// 控え選択モーダル：見たみのみ、受け取った benchPokemons を金銀風に表示し、
// タップされた控えポケモンの配列インデックスを onSelect に通知するだけ
export default function BenchSelectModal({
  isOpen,
  playerLabel,
  benchPokemons,
  onSelect,
}) {
  const { t } = useI18n();
  if (!isOpen) return null;

  const bench = Array.isArray(benchPokemons)
    ? benchPokemons.slice(0, 3)
    : [];

  return (
    <div className="bench-select-modal">
      <div className="bench-select-modal-window">
        <header
          className={`bench-select-modal-header bench-select-modal-header-${
            (playerLabel || "").toLowerCase()
          }`}
        >
          <h1 className="bench-select-modal-title">
            {t("benchModal.title", { player: playerLabel })}
          </h1>
          <p className="bench-select-modal-sub">
            {t("benchModal.sub")}
          </p>
        </header>

        {bench.length > 0 ? (
          <div className="bench-select-modal-list">
            {bench.map((pokemon, index) => (
              <button
                key={`${pokemon.id}-${index}`}
                type="button"
                className="bench-select-modal-row"
                data-sfx="select"
                onClick={() => onSelect?.(index)}
                aria-label={t("benchModal.selectAria", { name: pokemon.name })}
              >
                <img
                  className="bench-select-modal-sprite"
                  src={pokemon.sprites?.front}
                  alt={pokemon.name}
                />
                <span className="bench-select-modal-info">
                  <span className="bench-select-modal-name">
                    {pokemon.name}
                  </span>
                  <span className="bench-select-modal-move">
                    {pokemon.moveName}
                  </span>
                </span>
                <span className="bench-select-modal-stats">
                  <span className="bench-select-modal-hp">
                    HP {pokemon.maxHp}
                  </span>
                  <span
                    className="bench-select-modal-speed"
                    aria-label={t("entry.speedAria", { spd: pokemon.spd })}
                  >
                    {"▲".repeat(pokemon.spd)}
                  </span>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <p className="bench-select-modal-empty">
            {t("benchModal.empty")}
          </p>
        )}
      </div>
    </div>
  );
}
