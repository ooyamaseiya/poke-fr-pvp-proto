import TypeBadge from "../TypeBadge.jsx";

export default function BattleConfirmBox({ pokemon, onConfirm, disabled }) {
  return (
    <div className="battle-confirm-box">
      <div className="battle-confirm-main">
        <div className="battle-confirm-attacker">
          <span className="battle-confirm-name">{pokemon.name}</span>
          <span className="battle-confirm-move">
            わざ: {pokemon.moveName || "たいあたり"}
          </span>
          <TypeBadge
            type={pokemon.moveType || "ノーマル"}
            showLabel={true}
            size="sm"
          />
          {pokemon.moveCategory ? (
            <span className="battle-confirm-tag">
              分類: {pokemon.moveCategory}
            </span>
          ) : null}
          {pokemon.movePower != null ? (
            <span className="battle-confirm-tag">
              威力: {pokemon.movePower}
            </span>
          ) : null}
          <span className="battle-confirm-stat">
            こうげき: {pokemon.atk ?? 100}
          </span>
          <span className="battle-confirm-stat">
            すばやさ: {pokemon.spd ?? 0}
          </span>
        </div>
      </div>

      <button
        type="button"
        className="battle-confirm-ok"
        data-sfx="confirm"
        onClick={onConfirm}
        disabled={disabled}
      >
        OK
      </button>
    </div>
  );
}
