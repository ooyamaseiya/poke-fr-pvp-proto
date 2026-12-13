import { evaluateAttackTarget, hpBarColor } from "../../utils/battleLogic.js";
import AttackEffectOverlay from "../AttackEffectOverlay.jsx";
import SpecialCutInOverlay from "../SpecialCutInOverlay.jsx";
import TypeBadge from "../TypeBadge.jsx";

function StadiumBackdrop() {
  return (
    <>
      <div className="battle-sky" aria-hidden="true">
        <svg
          className="battle-sky-stadium"
          viewBox="0 0 420 100"
          preserveAspectRatio="xMidYMax slice"
        >
          <defs>
            <pattern
              id="battle-crowd-dots"
              width="14"
              height="10"
              patternUnits="userSpaceOnUse"
            >
              <circle cx="3" cy="3" r="1.6" fill="rgba(255, 255, 255, 0.4)" />
              <circle cx="10" cy="7" r="1.4" fill="rgba(255, 255, 255, 0.26)" />
            </pattern>
          </defs>
          <path d="M0 36 Q210 12 420 36 L420 60 L0 60 Z" fill="#46688f" />
          <path
            d="M0 36 Q210 12 420 36 L420 60 L0 60 Z"
            fill="url(#battle-crowd-dots)"
          />
          <path d="M0 60 L420 60 L420 88 L0 88 Z" fill="#365578" />
          <path
            d="M0 60 L420 60 L420 88 L0 88 Z"
            fill="url(#battle-crowd-dots)"
          />
          <g>
            <rect x="30" y="12" width="4" height="26" fill="#5a7391" />
            <rect x="22" y="5" width="20" height="8" rx="3" fill="#e8f1fa" />
            <rect x="150" y="12" width="4" height="26" fill="#5a7391" />
            <rect x="142" y="5" width="20" height="8" rx="3" fill="#e8f1fa" />
            <rect x="266" y="12" width="4" height="26" fill="#5a7391" />
            <rect x="258" y="5" width="20" height="8" rx="3" fill="#e8f1fa" />
            <rect x="386" y="12" width="4" height="26" fill="#5a7391" />
            <rect x="378" y="5" width="20" height="8" rx="3" fill="#e8f1fa" />
          </g>
          <rect x="0" y="88" width="420" height="4" fill="#f4f8fc" />
          <g fill="#e8f0f8">
            <rect x="18" y="92" width="3" height="8" />
            <rect x="70" y="92" width="3" height="8" />
            <rect x="122" y="92" width="3" height="8" />
            <rect x="174" y="92" width="3" height="8" />
            <rect x="226" y="92" width="3" height="8" />
            <rect x="278" y="92" width="3" height="8" />
            <rect x="330" y="92" width="3" height="8" />
            <rect x="382" y="92" width="3" height="8" />
          </g>
        </svg>
      </div>

      <div className="battle-ground-2d" aria-hidden="true">
        <svg
          className="battle-ground-svg"
          viewBox="0 0 420 360"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id="grass-base" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#6ec468" />
              <stop offset="50%" stopColor="#449647" />
              <stop offset="100%" stopColor="#2a6b31" />
            </linearGradient>
          </defs>
          <rect x="0" y="0" width="420" height="360" fill="url(#grass-base)" />
          <g fill="rgba(255, 255, 255, 0.06)">
            <polygon points="175,0 245,0 290,360 130,360" />
            <polygon points="35,0 105,0 -30,360 -190,360" />
            <polygon points="315,0 385,0 610,360 450,360" />
          </g>
          <g fill="rgba(10, 40, 14, 0.07)">
            <rect x="0" y="18" width="420" height="22" />
            <rect x="0" y="68" width="420" height="36" />
            <rect x="0" y="148" width="420" height="54" />
            <rect x="0" y="264" width="420" height="76" />
          </g>
          <g fill="none" stroke="rgba(255, 255, 255, 0.55)">
            <line x1="56" y1="16" x2="364" y2="16" strokeWidth="2" />
            <line x1="56" y1="16" x2="-8" y2="360" strokeWidth="3.5" />
            <line x1="364" y1="16" x2="428" y2="360" strokeWidth="3.5" />
          </g>
          <g
            fill="none"
            stroke="rgba(255, 255, 255, 0.9)"
            strokeWidth="4.5"
            filter="drop-shadow(0 1px 1px rgba(0, 0, 0, 0.3))"
          >
            <line x1="27" y1="175" x2="182" y2="175" />
            <line x1="238" y1="175" x2="393" y2="175" />
            <ellipse cx="210" cy="175" rx="102" ry="34" />
          </g>
          <ellipse
            cx="210"
            cy="175"
            rx="28"
            ry="10"
            fill="rgba(255, 255, 255, 0.88)"
            stroke="rgba(255, 255, 255, 0.95)"
            strokeWidth="3.5"
          />
        </svg>
        {/* 敵側台座（楕円） */}
        <div className="battle-base-enemy" />
        {/* 味方側台座（楕円） */}
        <div className="battle-base-player" />
      </div>
    </>
  );
}

function PokemonCard({
  pokemon,
  index,
  side,
  animState,
  selectable,
  extraClassName,
  ariaPressed,
  onSelect,
  orderBadge,
}) {
  const isAttacker =
    animState.attackerSide === side && animState.attackerIndex === index;
  // 全体攻撃：targetIndices の対象スロット全員に被弾リアクションを付与
  const targetList =
    Array.isArray(animState.targetIndices) && animState.targetIndices.length > 0
      ? animState.targetIndices
      : animState.defenderIndex !== null && animState.defenderIndex !== undefined
        ? [animState.defenderIndex]
        : [];
  const isDefender =
    animState.defenderSide === side && targetList.includes(index);
  const isPlayerSide = side === "player";

  const handleKeyDown = (e) => {
    if (
      selectable &&
      (e.key === "Enter" || e.key === " " || e.key === "Spacebar")
    ) {
      e.preventDefault();
      onSelect?.(index);
    }
  };

  return (
    <div
      className={`battle-card ${extraClassName || ""} ${
        selectable ? "battle-card-selectable" : ""
      }`.trim()}
      onClick={selectable ? () => onSelect?.(index) : undefined}
      role={selectable ? "button" : undefined}
      tabIndex={selectable ? 0 : undefined}
      onKeyDown={selectable ? handleKeyDown : undefined}
      aria-pressed={ariaPressed}
      data-side={side}
      data-anim-role={isAttacker ? "attacker" : isDefender ? "defender" : "idle"}
      data-anim-phase={isAttacker || isDefender ? animState.phase : "idle"}
      data-move-category={animState.moveCategory || "物理"}
    >
      <div className="battle-sprite-wrap">
        <img
          className={`pixel-img battle-sprite ${
            isPlayerSide ? "battle-sprite-back" : "battle-sprite-front"
          } ${
            pokemon.isFainted
              ? "battle-sprite-fainted"
              : pokemon.fatigueTurns > 0
                ? "battle-sprite-fatigued"
                : ""
          }`}
          src={isPlayerSide ? pokemon.sprites?.back : pokemon.sprites?.front}
          alt={pokemon.name}
        />
        {pokemon.fatigueTurns > 0 && !pokemon.isFainted && (
          <span
            className="battle-fatigue-badge"
            title={`疲労中（あと${pokemon.fatigueTurns}ターン）`}
          >
            💦{pokemon.fatigueTurns}
          </span>
        )}
      </div>
      {orderBadge && (
        <span
          className={`battle-order-badge ${
            orderBadge.isFirst
              ? "battle-order-badge-first"
              : "battle-order-badge-second"
          }`}
        >
          {orderBadge.isFirst ? "1st せんこう" : "2nd こうこう"}
        </span>
      )}
    </div>
  );
}

// HUDカード（ステータス枠：タイプ・名前・HPバー）
// スプライト本体から分離したステータス枠。
// 敵：ステージ内左上の縦並びオーバーレイ（.hud-enemy）。
// 味方：ステージ直下の専用エリア（.battle-player-hud-area）。
// selectable な状態（味方カード）ではタップで同じポケモンを選択する。
// evaluation（選択中の技から受ける相性）が渡されると、
// 相性バッジ＋言葉の連合表示行を追加する（仮選択中のみ）。
function HudCard({
  pokemon,
  side,
  selected,
  pending,
  selectable,
  ariaPressed,
  onSelect,
  index,
  evaluation,
}) {
  const isPlayerSide = side === "player";
  const selectedClass = selected
    ? `hud-card-selected ${isPlayerSide ? "hud-card-selected-p1" : "hud-card-selected-p2"}`
    : "";
  const pendingClass = pending
    ? `hud-card-pending ${isPlayerSide ? "hud-card-pending-p1" : "hud-card-pending-p2"}`
    : "";
  const faintedClass = pokemon.isFainted ? "hud-card-fainted" : "";
  const selectableClass = selectable ? "hud-card-selectable" : "";

  // 相性バッジ＋言葉（ひんしは攻撃対象外のため非表示：カード自体がグレーアウト）
  const showEval = !!evaluation && !pokemon.isFainted;
  const evalLabel =
    showEval
      ? evaluation.effectiveness > 1
        ? "こうかばつぐん"
        : evaluation.effectiveness === 1
          ? "ふつう"
          : evaluation.effectiveness > 0
            ? "いまひとつ"
            : "こうかなし"
      : "";

  // すばやさによる先攻・後攻バッジ（determineTurnOrder と同一基準）
  const speedLabel = showEval
    ? evaluation.speedTier === "fast"
      ? "⚡せんこう"
      : evaluation.speedTier === "tie"
        ? "どうそく"
        : "こうこう"
    : "";

  const handleKeyDown = (e) => {
    if (
      selectable &&
      (e.key === "Enter" || e.key === " " || e.key === "Spacebar")
    ) {
      e.preventDefault();
      onSelect?.(index);
    }
  };

  return (
    <div
      className={`hud-card ${faintedClass} ${selectedClass} ${pendingClass} ${selectableClass}`.trim()}
      onClick={selectable ? () => onSelect?.(index) : undefined}
      role={selectable ? "button" : undefined}
      tabIndex={selectable ? 0 : undefined}
      onKeyDown={selectable ? handleKeyDown : undefined}
      aria-pressed={selectable ? ariaPressed : undefined}
    >
      {/* 1段目：小さな前向き立ち絵＋タイプアイコン＋ポケモン名（横並び） */}
      <div className="hud-card-top">
        {!isPlayerSide && pokemon.sprites?.front && (
          <img
            className={`pixel-img hud-sprite ${
              pokemon.isFainted ? "hud-sprite-fainted" : ""
            }`}
            src={pokemon.sprites.front}
            alt={pokemon.name}
          />
        )}
        {(pokemon.type1 || pokemon.type || pokemon.type2) && (
          <div className="battle-types">
            {(pokemon.type1 || pokemon.type) && (
              <TypeBadge
                type={pokemon.type1 || pokemon.type}
                showLabel={false}
                size="sm"
              />
            )}
            {pokemon.type2 && (
              <TypeBadge type={pokemon.type2} showLabel={false} size="sm" />
            )}
          </div>
        )}
        <span className="hud-name">{pokemon.name}</span>
      </div>
      {/* 2段目：HPバー */}
      <div className="hp-bar">
        <div
          className="hp-fill"
          style={{
            width: `${Math.round((pokemon.currentHp / pokemon.maxHp) * 100)}%`,
            background: hpBarColor(pokemon),
          }}
        />
      </div>
      {/* 3段目（仮選択中のみ）：すばやさの先攻・後攻＋相性バッジ＋言葉 */}
      {showEval && (
        <div className="hud-eval">
          <span
            className={`hud-speed-badge speed-${evaluation.speedTier}`}
          >
            {speedLabel}
          </span>
          <span className={`hud-eval-badge tier-${evaluation.tier}`}>
            {evalLabel}
          </span>
        </div>
      )}
      {/* 4段目（味方側のみ）：HP数値＋疲労中バッジ */}
      {isPlayerSide && (
        <div className="hud-card-bottom">
          <span className="battle-hp">
            {pokemon.currentHp}/{pokemon.maxHp}
          </span>
          {pokemon.fatigueTurns > 0 && !pokemon.isFainted && (
            <span
              className="hud-fatigue"
              title={`疲労中（あと${pokemon.fatigueTurns}ターン）`}
            >
              💦{pokemon.fatigueTurns}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

// バトルフィールド共通コンポーネント（BattleScreen / OnlineBattleScreen 共通）
// 仮選択中（pendingPokemon が存在する間）のみ、仮選択ポケモン側の「相手」である
// 各相手ポケモンの HUDカード（div.hud-card）内に相性バッジ＋言葉の
// 連合表示を追加する（旧 OpponentTargetOverlay の統合）。
export default function BattleStage({
  topField,
  bottomField,
  animState,
  getTopCardProps,
  getBottomCardProps,
  pendingPokemon,
  pendingSide,
}) {
  const hitIntensity =
    animState.isSpecial || animState.effectiveness > 1
      ? "strong"
      : animState.effectiveness < 1
        ? "weak"
        : "normal";

  return (
    <>
    <section
      className="battle-field"
      data-battle-phase={animState.phase}
      data-hit-intensity={hitIntensity}
    >
      <StadiumBackdrop />

      {/* Layer 6：HUD（敵：ステージ内・左上 縦3段）
          仮選択中（pendingSide="player"）には各カードに相性バッジ＋言葉を追加 */}
      <div className="hud-enemy">
        {topField.map((p, i) => {
          const cardProps = getTopCardProps ? getTopCardProps(p, i) : {};
          const isSelected = (cardProps.extraClassName || "").includes("battle-card-selected");
          const isPending = (cardProps.extraClassName || "").includes("battle-card-pending");
          const evaluation =
            pendingPokemon && pendingSide === "player"
              ? evaluateAttackTarget(pendingPokemon, p)
              : null;
          return (
            <HudCard
              key={`hud-opp-${p.id ?? p.name}-${i}`}
              pokemon={p}
              side="enemy"
              selected={isSelected}
              pending={isPending}
              evaluation={evaluation}
            />
          );
        })}
      </div>

      <div className="battle-row battle-row-p2">
        {topField.map((p, i) => {
          const cardProps = getTopCardProps ? getTopCardProps(p, i) : {};
          return (
            <PokemonCard
              key={`${p.id ?? p.name}-${i}`}
              pokemon={p}
              index={i}
              side="enemy"
              animState={animState}
              {...cardProps}
            />
          );
        })}
      </div>

      <div className="battle-row battle-row-p1">
        {bottomField.map((p, i) => {
          const cardProps = getBottomCardProps ? getBottomCardProps(p, i) : {};
          return (
            <PokemonCard
              key={`${p.id ?? p.name}-${i}`}
              pokemon={p}
              index={i}
              side="player"
              animState={animState}
              {...cardProps}
            />
          );
        })}
      </div>

      <div
        className="battle-effect-layer"
        data-phase={animState.phase}
        data-move-type={animState.moveType}
        data-move-category={animState.moveCategory}
        aria-hidden="true"
      >
        <AttackEffectOverlay animState={animState} />
        <SpecialCutInOverlay animState={animState} />
      </div>
    </section>

    {/* 味方ステータス専用エリア：ステージの直下（メッセージウィンドウの上）。
        オーバーレイではない独立エリアで、味方ポケモンの後ろ姿に被らない。
        selectable なカードはタップで同じポケモンを選択できる。 */}
    <div className="battle-player-hud-area">
      <div className="hud-player">
        {bottomField.map((p, i) => {
          const cardProps = getBottomCardProps ? getBottomCardProps(p, i) : {};
          const isSelected = (cardProps.extraClassName || "").includes("battle-card-selected");
          const isPending = (cardProps.extraClassName || "").includes("battle-card-pending");
          const evaluation =
            pendingPokemon && pendingSide === "enemy"
              ? evaluateAttackTarget(pendingPokemon, p)
              : null;
          return (
            <HudCard
              key={`hud-player-${p.id ?? p.name}-${i}`}
              pokemon={p}
              side="player"
              index={i}
              selected={isSelected}
              pending={isPending}
              selectable={cardProps.selectable}
              ariaPressed={cardProps.ariaPressed}
              onSelect={cardProps.onSelect}
              evaluation={evaluation}
            />
          );
        })}
      </div>
    </div>
    </>
  );
}
