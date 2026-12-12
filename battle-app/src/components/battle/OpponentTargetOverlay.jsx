import TypeBadge from "../TypeBadge.jsx";
import { evaluateAttackTarget, hpBarColor } from "../../utils/battleLogic.js";

// 相手フィールド（生存・ひんし・疲労状態）の1体分の情報カード
// 画像・名前・タイプ・状態（ひんし/疲労/HPバー）・相性・先攻目安・ダメージ目安
function OpponentTargetCard({ pokemon, evaluation }) {
  const fainted = !!pokemon.isFainted;
  const fatigued = !fainted && (pokemon.fatigueTurns ?? 0) > 0;
  const maxHp = pokemon.maxHp || 1;
  const hpRatio = Math.max(0, Math.min(1, (pokemon.currentHp ?? 0) / maxHp));

  return (
    <div className={`opp-target-card ${fainted ? "is-fainted" : ""}`}>
      <img
        className={`opp-target-sprite ${
          fainted ? "opp-target-sprite-fainted" : ""
        }`}
        src={pokemon.sprites?.front}
        alt={pokemon.name}
      />
      <span className="opp-target-name">{pokemon.name}</span>
      <div className="opp-target-types">
        <TypeBadge
          type={pokemon.type1 || pokemon.type}
          showLabel={false}
          size="sm"
        />
        <TypeBadge type={pokemon.type2} showLabel={false} size="sm" />
      </div>

      {fainted ? (
        <span className="opp-target-fainted">ひんし（対象外）</span>
      ) : (
        <>
          <div className="opp-target-hp">
            <div
              className="opp-target-hpfill"
              style={{
                width: `${Math.round(hpRatio * 100)}%`,
                background: hpBarColor(pokemon),
              }}
            />
          </div>
          {fatigued && (
            <span
              className="opp-target-fatigue"
              title={`疲労中（あと${pokemon.fatigueTurns}ターン）`}
            >
              💦{pokemon.fatigueTurns}
            </span>
          )}
          <div className="opp-target-badges">
            <span className={`opp-target-eval tier-${evaluation.tier}`}>
              {evaluation.label}
            </span>
            <span
              className={`opp-target-speed speed-${evaluation.speedTier}`}
            >
              {evaluation.speedLabel}
            </span>
          </div>
          <span className="opp-target-damage">
            ダメージ: {evaluation.damageHint}
          </span>
        </>
      )}
    </div>
  );
}

// 仮選択中（attacker が存在する間）のみに表示される相手データオーバーレイ。
// .battle-field 内の相手フィールド上部（.battle-row-p2 と同じ領域）に
// 3カラムのカードで重ねて描画する（背後の相手ポケモンが隠れてもよい設計）。
//
// 公平性ルール：場に出ている3体（opponentField）の公開情報のみを使用し、
// 相手の控え（ベンチ）や相手が現在選択中のインデックスには一切触れない。
//
// @param {object|null} attacker - 仮選択中の自分のポケモン（null のときは非表示）
// @param {Array} opponentField - 相手フィールド（最大3体）
// @returns {JSX|null}
export default function OpponentTargetOverlay({ attacker, opponentField }) {
  if (!attacker) return null;
  const targets = Array.isArray(opponentField)
    ? opponentField.slice(0, 3)
    : [];
  if (targets.length === 0) return null;

  return (
    <div className="opp-target-overlay">
      {targets.map((opp, i) => {
        const evaluation = evaluateAttackTarget(attacker, opp);
        return (
          <OpponentTargetCard
            key={`${opp.id ?? opp.name}-${i}`}
            pokemon={opp}
            evaluation={evaluation}
          />
        );
      })}
    </div>
  );
}
