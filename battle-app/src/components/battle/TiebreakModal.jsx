import { useEffect, useRef, useState } from "react";
import {
  TIEBREAK_CHOICES,
  pickRandomTiebreakChoice,
} from "../../utils/battleLogic.js";
import { useI18n } from "../../i18n/i18n.jsx";
import TypeBadge from "../TypeBadge.jsx";
import "./TiebreakModal.css";

// 同速先攻のミニゲーム：3つのタイプ（ほのお / みず / くさ）で先攻を決める。
// deadlineAt はサーバーが各ラウンドで更新するため、カウントダウンと
// タイムアウト自動送信はローカル時刻で計算する。
export default function TiebreakModal({ isOpen, tiebreak, onSelect, disabled }) {
  const { t } = useI18n();
  const [remaining, setRemaining] = useState(0);
  // 二重送信防止：ラウンドが変わるたびにリセットし、タイムアウト時の
  // 自動送信を1回だけ発火させる
  const submittedRef = useRef(false);

  const myChoice = tiebreak?.myChoice ?? null;
  const round = tiebreak?.round ?? 0;

  // round が変わるたびに interval を再構築（ポーリング時の tiebreak
  // オブジェクト参照更新で毎秒再発火しないよう、round のみでキーにする）
  useEffect(() => {
    if (!isOpen || !tiebreak) return undefined;
    submittedRef.current = false;
    const deadlineAt = tiebreak.deadlineAt;
    const update = () => {
      const rem = Math.max(0, deadlineAt - Date.now());
      setRemaining(rem);
      // タイムアウト：未選択ならランダムで自動送信（サーバー側も同様に補完）
      if (rem <= 0 && !tiebreak.myChoice && !submittedRef.current) {
        submittedRef.current = true;
        onSelect(pickRandomTiebreakChoice());
      }
    };
    update();
    const id = window.setInterval(update, 100);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, round]);

  if (!isOpen || !tiebreak) return null;

  const secondsLeft = Math.ceil(remaining / 1000);
  const waiting = myChoice !== null;

  return (
    <div className="tiebreak-modal" role="dialog" aria-label={t("tiebreak.title")}>
      <div className="tiebreak-window">
        <div className="tiebreak-title">{t("tiebreak.title")}</div>
        <div className="tiebreak-round">
          {t("tiebreak.round", { round: tiebreak.round, max: tiebreak.maxRounds })}
        </div>
        <div className="tiebreak-time">{t("tiebreak.timeLeft", { sec: secondsLeft })}</div>
        {tiebreak.lastResult && (
          <div className="tiebreak-draw">
            {t("tiebreak.drawMsg")}
            <div className="tiebreak-last">
              {t("tiebreak.lastRound", {
                me: tiebreak.lastResult.myChoice,
                opp: tiebreak.lastResult.oppChoice,
              })}
            </div>
          </div>
        )}
        {waiting ? (
          <div className="tiebreak-wait">{t("tiebreak.waitOpp")}</div>
        ) : (
          <div className="tiebreak-buttons">
            {TIEBREAK_CHOICES.map((choice) => (
              <button
                key={choice}
                type="button"
                className="tiebreak-btn"
                data-sfx="select"
                onClick={() => onSelect(choice)}
                disabled={disabled}
              >
                <TypeBadge type={choice} showLabel size="md" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
