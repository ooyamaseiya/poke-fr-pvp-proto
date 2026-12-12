import TypeBadge from "../TypeBadge.jsx";
import { evaluateAttackTarget, hpBarColor } from "../../utils/battleLogic.js";

// 相手フィールド（生存・ひんし・疲労状態）の1体分のミニ枠
function OpponentMini({ pokemon, evaluation }) {
  const fainted = !!pokemon.isFainted;
  const fatigued = !fainted && (pokemon.fatigueTurns ?? 0) > 0;
  const maxHp = pokemon.maxHp || 1;
  const hpRatio = Math.max(0, Math.min(1, (pokemon.currentHp ?? 0) / maxHp));

  return (
    <div
      className={`battle-confirm-target ${fainted ? "is-fainted" : ""}`}
    >
      <span className="battle-confirm-target-name">{pokemon.name}</span>
      <div className="battle-confirm-target-types">
        <TypeBadge
          type={pokemon.type1 || pokemon.type}
          showLabel={false}
          size="sm"
        />
        <TypeBadge type={pokemon.type2} showLabel={false} size="sm" />
      </div>

      {fainted ? (
        <span className="battle-confirm-target-fainted">ひんし（対象外）</span>
      ) : (
        <>
          <div className="battle-confirm-target-hp">
            <div
              className="battle-confirm-target-hpfill"
              style={{
                width: `${Math.round(hpRatio * 100)}%`,
                background: hpBarColor(pokemon),
              }}
            />
          </div>
          {fatigued && (
            <span
              className="battle-confirm-target-fatigue"
              title={`疲労中（あと${pokemon.fatigueTurns}ターン）`}
            >
              💦{pokemon.fatigueTurns}
            </span>
          )}
          <span
            className={`battle-confirm-target-eval tier-${evaluation.tier}`}
          >
            {evaluation.label}
          </span>
          <span
            className={`battle-confirm-target-speed speed-${evaluation.speedTier}`}
          >
            {evaluation.speedLabel}
          </span>
          <span className="battle-confirm-target-damage">
            ダメージ: {evaluation.damageHint}
          </span>
        </>
      )}
    </div>
  );
}

// メッセージウィンドウ内の仮選択確認UI
// 上段：選択中の自分のポケモン・技データ
// 下段：相手フィールド（最大3体）のタイプ・状態・攻撃相性
// 右側：OKボタン（常に押しやすい位置に固定）
export default function BattleConfirmBox({
  pokemon,
  opponentField,
  onConfirm,
  disabled,
}) {
  const targets = Array.isArray(opponentField) ? opponentField.slice(0, 3) : [];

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

        {targets.length > 0 && (
          <div className="battle-confirm-targets">
            {targets.map((opp, i) => {
              const evaluation = evaluateAttackTarget(pokemon, opp);
              return (
                <OpponentMini
                  key={`${opp.id ?? opp.name}-${i}`}
                  pokemon={opp}
                  evaluation={evaluation}
                />
              );
            })}
          </div>
        )}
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
