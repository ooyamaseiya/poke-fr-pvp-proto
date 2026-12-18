import TypeBadge from "../TypeBadge.jsx";
import { useI18n } from "../../i18n/i18n.jsx";
import {
  BALANCE_CONFIG,
  canUseGimmick,
  hasMegaForm,
} from "../../utils/battleLogic.js";

// ギミック技は独立データを持たず、通常技の同一技名に gimmickType 種別を付与する
// 仕様のため、ギミック選択肢の技名は pokemon.moveName を流用する
export default function BattleConfirmBox({
  pokemon,
  onConfirm,
  onSelectMove,
  disabled,
  remainingGimmickUses = 0,
  selectedMoveKind = "normal",
}) {
  const { t } = useI18n();
  const isFatigued = Number(pokemon.fatigueTurns) > 0;
  const baseAtk = pokemon.atk ?? 100;
  const fatiguedAtk = Math.max(
    1,
    Math.floor(baseAtk * BALANCE_CONFIG.fatigueAtkMultiplier),
  );
  const canGimmick = canUseGimmick(pokemon, remainingGimmickUses);
  const moveName = pokemon.moveName || t("battle.defaultMove");
  const isGimmickSelected = selectedMoveKind === "gimmick" && canGimmick;

  return (
    <div className="battle-confirm-box">
      <div className="battle-confirm-main">
        <div className="battle-confirm-attacker">
          <span className="battle-confirm-name">{pokemon.name}</span>
          <span className="battle-confirm-move">
            {t("battle.confirmMove", { move: moveName })}
          </span>
          {isGimmickSelected ? (
            <span className="battle-confirm-gimmick-chip">
              {pokemon.gimmickType}
            </span>
          ) : (
            <TypeBadge
              type={pokemon.moveType || "ノーマル"}
              showLabel={true}
              size="sm"
            />
          )}
          {pokemon.moveCategory ? (
            <span className="battle-confirm-tag">
              {t("battle.confirmCategory", { category: pokemon.moveCategory })}
            </span>
          ) : null}
          {pokemon.movePower != null ? (
            <span className="battle-confirm-tag">
              {t("battle.confirmPower", { power: pokemon.movePower })}
            </span>
          ) : null}
          {isFatigued && (
            <span
              className="battle-confirm-tag"
              title={t("battle.fatigueTitle", { turns: pokemon.fatigueTurns })}
            >
              💦{pokemon.fatigueTurns}
            </span>
          )}
          <span className="battle-confirm-stat">
            {isFatigued
              ? t("battle.confirmAtkFatigued", {
                  from: baseAtk,
                  to: fatiguedAtk,
                })
              : t("battle.confirmAtk", { atk: baseAtk })}
          </span>
          <span className="battle-confirm-stat">
            {t("battle.confirmSpd", { spd: pokemon.spd ?? 0 })}
          </span>
          {isGimmickSelected && hasMegaForm(pokemon) && (
            <span className="battle-confirm-mega">
              {pokemon.megaForm.atk != null && (
                <span className="battle-confirm-mega-item">
                  {t("battle.megaAtkChange", {
                    from: pokemon.atk,
                    to: pokemon.megaForm.atk,
                  })}
                </span>
              )}
              {pokemon.megaForm.spd != null && (
                <span className="battle-confirm-mega-item">
                  {t("battle.megaSpdChange", {
                    from: pokemon.spd,
                    to: pokemon.megaForm.spd,
                  })}
                </span>
              )}
              {pokemon.megaForm.type1 && (
                <span className="battle-confirm-mega-item">
                  {t("battle.megaTypeChange", {
                    from: pokemon.type1 || pokemon.type,
                    to: pokemon.megaForm.type1,
                  })}
                </span>
              )}
            </span>
          )}
        </div>
        <div className="battle-confirm-moves">
          <button
            type="button"
            className={`battle-move-option ${
              !isGimmickSelected ? "battle-move-option-selected" : ""
            }`}
            aria-pressed={!isGimmickSelected}
            onClick={() => onSelectMove?.("normal")}
            disabled={disabled}
          >
            <TypeBadge
              type={pokemon.moveType || "ノーマル"}
              showLabel={false}
              size="sm"
            />
            <span className="battle-move-option-name">{moveName}</span>
          </button>
          {canGimmick && (
            <button
              type="button"
              className={`battle-move-option ${
                isGimmickSelected ? "battle-move-option-selected" : ""
              }`}
              aria-pressed={isGimmickSelected}
              onClick={() => onSelectMove?.("gimmick")}
              disabled={disabled}
            >
              <span className="battle-confirm-gimmick-chip">
                {pokemon.gimmickType}
              </span>
              <span className="battle-move-option-name">{moveName}</span>
            </button>
          )}
          {canGimmick && (
            <span className="battle-gimmick-uses">
              {t("battle.gimmickUsesLabel", { count: remainingGimmickUses })}
            </span>
          )}
        </div>
        <p className="battle-confirm-msg">
          {t("battle.confirmMoveMsg", { name: pokemon.name, move: moveName })}
        </p>
      </div>

      <button
        type="button"
        className="battle-confirm-ok"
        data-sfx="confirm"
        onClick={() => onConfirm(isGimmickSelected ? "gimmick" : "normal")}
        disabled={disabled}
      >
        {t("battle.confirmOk")}
      </button>
    </div>
  );
}
