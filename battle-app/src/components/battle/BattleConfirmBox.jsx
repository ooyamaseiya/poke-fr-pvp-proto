import TypeBadge from "../TypeBadge.jsx";

// メッセージウィンドウ内の仮選択確認UI
// 選択中の自分のポケモン（名・技名・技タイプ・分類/威力・すばやさ）と「OK」ボタンのみを
// すっきり配置する（下部スペースを圧迫しない）。
// 相手フィールド（最大3体）のタイプ・状態・攻撃相性は
// 各相手の HUDカード（div.hud-card）内の相性バッジ＋言葉（仮選択中の連合表示）
// に表示するため、ここでは参照しない。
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
