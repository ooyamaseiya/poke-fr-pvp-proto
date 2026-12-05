import TypeBadge from "../TypeBadge.jsx";

// メッセージウィンドウ内の仮選択確認UI（わざ詳細 + OKボタン）
export default function BattleConfirmBox({ pokemon, onConfirm, disabled }) {
  return (
    <div className="battle-confirm-box">
      <div className="battle-confirm-info">
        <div className="battle-confirm-meta">
          <span className="battle-confirm-move">
            わざ: {pokemon.moveName || "たいあたり"}
          </span>
          <TypeBadge
            type={pokemon.moveType || "ノーマル"}
            showLabel={true}
            size="sm"
          />
          <span className="battle-confirm-spd">すばやさ: {pokemon.spd}</span>
        </div>
        <p className="battle-confirm-prompt">{pokemon.name} を つかう？</p>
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
