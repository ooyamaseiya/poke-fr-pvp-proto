import { useEffect, useRef, useState } from "react";
import { evaluateGimmickTiming } from "../../utils/battleLogic.js";
import { playUiSfx, playCutInSfx } from "../../utils/battleSfx.js";
import { useI18n } from "../../i18n/i18n.jsx";
import "./GimmickTimingModal.css";

// 判定は経過時間（progress）基準：reduced-motion 環境や E2E でも
// クリック／タップ・Space/Enter で即座に判定できる。
// 時間による自動判定（タイムアウト確定）はせず、収縮サイクルは
// ボタン押下まで無限に繰り返す
const SHRINK_TOTAL_MS = 1800;
const RESULT_SHOW_MS = 550;
const TARGET_PROGRESS = 0.75;

// 収縮リングは 240px → 0px で線形収まり、ジャスト位置（0.75）で
// ターゲットリング（96px）と完全に重なるように 0.75 で折り返す
function shrinkScaleAt(progress) {
  if (progress <= TARGET_PROGRESS) {
    return 1 - (progress / TARGET_PROGRESS) * 0.6;
  }
  const tail = (progress - TARGET_PROGRESS) / (1 - TARGET_PROGRESS);
  return 0.4 * (1 - tail);
}

export default function GimmickTimingModal({ isOpen, onComplete }) {
  const { t } = useI18n();
  const [phase, setPhase] = useState("playing");
  const [result, setResult] = useState(null);
  const [progress, setProgress] = useState(0);

  const judgedRef = useRef(false);
  const rafRef = useRef(0);
  const resultTimerRef = useRef(0);
  const startRef = useRef(0);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const reducedMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const judge = () => {
    if (judgedRef.current) return;
    judgedRef.current = true;
    cancelAnimationFrame(rafRef.current);
    // 押下瞬間のサイクル位置（0〜1 のループ位置）を確定値として採用する
    const p = (Math.max(0, performance.now() - startRef.current) / SHRINK_TOTAL_MS) % 1;
    const r = evaluateGimmickTiming(p);
    setResult(r);
    setProgress(p);
    setPhase("result");
    if (r.rank === "PERFECT") playCutInSfx();
    else if (r.rank === "GOOD") playUiSfx("confirm");
    else playUiSfx("cancel");
    // 結果バッジを一定時間表示してから確定（onComplete 1回だけ）
    resultTimerRef.current = window.setTimeout(() => {
      onCompleteRef.current?.(r);
    }, RESULT_SHOW_MS);
  };

  useEffect(() => {
    if (!isOpen) return undefined;
    judgedRef.current = false;
    setResult(null);
    setPhase("playing");
    setProgress(0);
    startRef.current = performance.now();

    const tick = (now) => {
      // 1.0 に到達しても判定せず 0 に折り返して無限ループさせる
      const p = ((now - startRef.current) / SHRINK_TOTAL_MS) % 1;
      setProgress(p);
      rafRef.current = window.requestAnimationFrame(tick);
    };
    rafRef.current = window.requestAnimationFrame(tick);

    const onKeyDown = (e) => {
      if (e.key === " " || e.key === "Enter" || e.code === "Space") {
        e.preventDefault();
        judge();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      cancelAnimationFrame(rafRef.current);
      window.clearTimeout(resultTimerRef.current);
      window.removeEventListener("keydown", onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  const ringScale = reducedMotion ? 1 : shrinkScaleAt(progress);
  const badgeText =
    result?.rank === "PERFECT"
      ? t("gimmickTiming.badgePerfect")
      : result?.rank === "GOOD"
        ? t("gimmickTiming.badgeGood")
        : t("gimmickTiming.badgeMiss");

  return (
    <div className="gimmick-timing-modal" role="dialog" aria-label={t("gimmickTiming.title")}>
      <div className="gimmick-timing-window">
        <div className="gimmick-timing-title">{t("gimmickTiming.title")}</div>
        <p className="gimmick-timing-hint">{t("gimmickTiming.hint")}</p>
        <div className="gimmick-timing-rings" aria-hidden="true">
          <div className="gimmick-timing-target" />
          {!reducedMotion && (
            <div
              className="gimmick-timing-shrink"
              style={{ transform: `scale(${ringScale})` }}
            />
          )}
        </div>
        {phase === "result" ? (
          <div className="gimmick-timing-badge">
            <span className="gimmick-timing-badge-text">{badgeText}</span>
          </div>
        ) : (
          <button
            type="button"
            className="gimmick-timing-btn"
            data-sfx="select"
            onClick={judge}
          >
            {t("gimmickTiming.tapBtn")}
          </button>
        )}
      </div>
    </div>
  );
}
