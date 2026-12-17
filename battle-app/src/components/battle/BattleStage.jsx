import {
  evaluateAttackTarget,
  getEffectiveAttacker,
  hpBarColor,
} from "../../utils/battleLogic.js";
import { useI18n } from "../../i18n/i18n.jsx";
import AttackEffectOverlay from "../AttackEffectOverlay.jsx";
import SpecialCutInOverlay from "../SpecialCutInOverlay.jsx";
import TypeBadge from "../TypeBadge.jsx";
import StadiumBackdrop from "./StadiumBackdrop.jsx";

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
  const { t } = useI18n();
  const isAttacker =
    animState.attackerSide === side && animState.attackerIndex === index;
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
      </div>
      {orderBadge && (
        <span
          className={`battle-order-badge ${
            orderBadge.isFirst
              ? "battle-order-badge-first"
              : "battle-order-badge-second"
          }`}
        >
          {orderBadge.isFirst ? t("battle.orderFirst") : t("battle.orderSecond")}
        </span>
      )}
    </div>
  );
}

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
  const { t } = useI18n();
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
        ? t("battle.evalGreat")
        : evaluation.effectiveness === 1
          ? t("battle.evalNormal")
          : evaluation.effectiveness > 0
            ? t("battle.evalWeak")
            : t("battle.evalNone")
      : "";

  const speedLabel = showEval
    ? evaluation.speedTier === "fast"
      ? t("battle.speedFast")
      : evaluation.speedTier === "tie"
        ? t("battle.speedTie")
        : t("battle.speedSlow")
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
        <span className="hud-spw">{t("battle.spdLabel", { spd: pokemon.spd })}</span>
        {!isPlayerSide && pokemon.fatigueTurns > 0 && !pokemon.isFainted && (
          <span
            className="hud-fatigue"
            title={t("battle.fatigueTitle", { turns: pokemon.fatigueTurns })}
          >
            💦{pokemon.fatigueTurns}
          </span>
        )}
      </div>
      <div className="hp-bar">
        <div
          className="hp-fill"
          style={{
            width: `${Math.round((pokemon.currentHp / pokemon.maxHp) * 100)}%`,
            background: hpBarColor(pokemon),
          }}
        />
      </div>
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
      {isPlayerSide && (
        <div className="hud-card-bottom">
          <span className="battle-hp">
            {pokemon.currentHp}/{pokemon.maxHp}
          </span>
          {pokemon.fatigueTurns > 0 && !pokemon.isFainted && (
            <span
              className="hud-fatigue"
              title={t("battle.fatigueTitle", { turns: pokemon.fatigueTurns })}
            >
              💦{pokemon.fatigueTurns}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export default function BattleStage({
  topField,
  bottomField,
  animState,
  getTopCardProps,
  getBottomCardProps,
  pendingPokemon,
  pendingSide,
  useGimmick = false,
}) {
  // 技ごとの画面揺れ指定（fxShake）を最優先で反映：
  // "none"→揺れなし(weak) / "strong"→強揺れ / "normal"→通常揺れ、未指定は従来どおり相性で判定。
  const hitIntensity =
    animState.fxShake === "none"
      ? "weak"
      : animState.fxShake === "strong"
        ? "strong"
        : animState.fxShake === "normal"
          ? "normal"
          : animState.isSpecial || animState.effectiveness > 1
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

      <div className="hud-enemy">
        {topField.map((p, i) => {
          const cardProps = getTopCardProps ? getTopCardProps(p, i) : {};
          const isSelected = (cardProps.extraClassName || "").includes("battle-card-selected");
          const isPending = (cardProps.extraClassName || "").includes("battle-card-pending");
          const evaluation =
            pendingPokemon && pendingSide === "player"
              ? evaluateAttackTarget(getEffectiveAttacker(pendingPokemon, useGimmick), p, {
                  spreadCount: topField.filter((x) => !x.isFainted).length,
                  useGimmick,
                })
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

    <div className="battle-player-hud-area">
      <div className="hud-player">
        {bottomField.map((p, i) => {
          const cardProps = getBottomCardProps ? getBottomCardProps(p, i) : {};
          const isSelected = (cardProps.extraClassName || "").includes("battle-card-selected");
          const isPending = (cardProps.extraClassName || "").includes("battle-card-pending");
          const evaluation =
            pendingPokemon && pendingSide === "enemy"
              ? evaluateAttackTarget(getEffectiveAttacker(pendingPokemon, useGimmick), p, {
                  spreadCount: bottomField.filter((x) => !x.isFainted).length,
                  useGimmick,
                })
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
