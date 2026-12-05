import "./ResultModal.css";

// リザルト画面モーダル（Step 2-4b-1：独立UIコンポーネント）
// 見たみのみ：受け取った勝敗とスコアを金銀風に表示し、
// ボタン押下で onRematch / onReturnTitle を呼ぶだけ。
// 勝敗判定・KO数・残りHPの集計・バトル状態更新は親コンポーネントの責任。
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
  if (!isOpen) return null;

  const winnerKey = winner || "DRAW";
  const titleText =
    winnerKey === "P1"
      ? "P1 の かち！"
      : winnerKey === "P2"
        ? "P2 の かち！"
        : "ひきわけ！";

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
            <span className="result-modal-score-label">たおした かず</span>
            <span className="result-modal-score-values">
              <span className="result-modal-score-value result-modal-score-value-p1">
                P1 {p1Ko}たい
              </span>
              <span className="result-modal-score-vs">vs</span>
              <span className="result-modal-score-value result-modal-score-value-p2">
                {p2Ko}たい P2
              </span>
            </span>
          </div>
          <div className="result-modal-score-row">
            <span className="result-modal-score-label">のこりHP ごうけい</span>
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
            おなじ チームで もういちど
          </button>
          <button
            type="button"
            className="result-modal-button result-modal-button-sub"
            data-sfx="cancel"
            onClick={() => onReturnTitle?.()}
          >
            タイトルへ もどる
          </button>
        </div>
      </div>
    </div>
  );
}
