import TypeBadge from "../TypeBadge.jsx";
import { useI18n } from "../../i18n/i18n.jsx";

export default function BattleConfirmBox({
  pokemon,
  onConfirm,
  disabled,
  remainingGimmickUses = 0,
  useGimmick = false,
  onToggleGimmick,
}) {
  const { t } = useI18n();
  const canGimmick =
    remainingGimmickUses > 0 &&
    Boolean(pokemon?.gimmickType) &&
    !pokemon?.hasUsedGimmick;

  return (
    <div className="battle-confirm-box">
      <div className="battle-confirm-main">
        <div className="battle-confirm-attacker">
          <span className="battle-confirm-name">{pokemon.name}</span>
          <span className="battle-confirm-move">
            {t("battle.confirmMove", { move: pokemon.moveName || t("battle.defaultMove") })}
          </span>
          <TypeBadge
            type={pokemon.moveType || "ノーマル"}
            showLabel={true}
            size="sm"
          />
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
          <span className="battle-confirm-stat">
            {t("battle.confirmAtk", { atk: pokemon.atk ?? 100 })}
          </span>
          <span className="battle-confirm-stat">
            {t("battle.confirmSpd", { spd: pokemon.spd ?? 0 })}
          </span>
        </div>
        {canGimmick && (
          <div className="battle-gimmick-row">
            <button
              type="button"
              className={`battle-gimmick-toggle ${useGimmick ? "battle-gimmick-toggle-on" : ""}`}
              aria-pressed={useGimmick}
              onClick={onToggleGimmick}
              disabled={disabled}
            >
              {useGimmick
                ? t("battle.gimmickToggleOn")
                : t("battle.gimmickToggleOff")}
            </button>
            <span className="battle-gimmick-uses">
              {t("battle.gimmickUsesLabel", { count: remainingGimmickUses })}
            </span>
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
        {t("battle.confirmOk")}
      </button>
    </div>
  );
}
