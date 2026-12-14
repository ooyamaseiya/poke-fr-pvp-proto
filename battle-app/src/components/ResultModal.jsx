import { useI18n } from "../i18n/i18n.jsx";
import "./ResultModal.css";

// リザルト画面モーダル：見たみのみ、受け取った勝敗とスコアを金銀風に表示し、
// ボタン押下で onRematch / onReturnTitle を呼ぶだけ
export default function ResultModal({
  isOpen,
  winner,
  reason,
  p1Ko,
  p2Ko,
  p1RemainingHp,
  p2RemainingHp,
  onRematch,
  onReturnTitle,
}) {
  const { t } = useI18n();
  if (!isOpen) return null;

  const winnerKey = winner || "DRAW";
  const titleText =
    winnerKey === "DRAW"
      ? t("resultModal.drawTitle")
      : t("resultModal.winTitle", { player: winnerKey });

  return (
    <div className="result-modal">
      <div className="result-modal-window">
        <header
          className={`result-modal-header result-modal-header-${winnerKey.toLowerCase()}`}
        >
          <h1 className="result-modal-title">{titleText}</h1>
          {reason ? (
            <p className="result-modal-reason">{reason}</p>
          ) : null}
        </header>

        <div className="result-modal-score">
          <div className="result-modal-score-row">
            <span className="result-modal-score-label">
              {t("resultModal.koLabel")}
            </span>
            <span className="result-modal-score-values">
              <span className="result-modal-score-value result-modal-score-value-p1">
                {t("resultModal.koP1", { count: p1Ko })}
              </span>
              <span className="result-modal-score-vs">vs</span>
              <span className="result-modal-score-value result-modal-score-value-p2">
                {t("resultModal.koP2", { count: p2Ko })}
              </span>
            </span>
          </div>
          <div className="result-modal-score-row">
            <span className="result-modal-score-label">
              {t("resultModal.hpLabel")}
            </span>
            <span className="result-modal-score-values">
              <span className="result-modal-score-value result-modal-score-value-p1">
                P1 {p1RemainingHp}
              </span>
              <span className="result-modal-score-vs">vs</span>
              <span className="result-modal-score-value result-modal-score-value-p2">
                {p2RemainingHp} P2
              </span>
            </span>
          </div>
        </div>

        <div className="result-modal-actions">
          <button
            type="button"
            className="result-modal-button result-modal-button-main"
            data-sfx="confirm"
            onClick={() => onRematch?.()}
          >
            {t("resultModal.rematchBtn")}
          </button>
          <button
            type="button"
            className="result-modal-button result-modal-button-sub"
            data-sfx="cancel"
            onClick={() => onReturnTitle?.()}
          >
            {t("resultModal.returnTitleBtn")}
          </button>
        </div>
      </div>
    </div>
  );
}
