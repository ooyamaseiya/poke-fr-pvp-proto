import { useEffect, useRef, useState } from "react";
import { evaluateDmaxGauge } from "../../utils/battleLogic.js";
import { playUiSfx, playCutInSfx } from "../../utils/battleSfx.js";
import { useI18n } from "../../i18n/i18n.jsx";
import "./DmaxGaugeModal.css";

// 片道 550ms の三角波で往復させる（reduced-motion でも操作の核なので動かす）
const TRIP_MS = 550;
const RESULT_SHOW_MS = 550;

export default function DmaxGaugeModal({ isOpen, onComplete }) {
  const { t } = useI18n();
  const [phase, setPhase] = useState("playing");
  const [result, setResult] = useState(null);
  const [position, setPosition] = useState(0);

  const judgedRef = useRef(false);
  const positionRef = useRef(0);
  const rafRef = useRef(0);
  const resultTimerRef = useRef(0);
  const startRef = useRef(0);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const judge = () => {
    if (judgedRef.current) return;
    judgedRef.current = true;
    cancelAnimationFrame(rafRef.current);
    const r = evaluateDmaxGauge(positionRef.current);
    setResult(r);
    setPosition(positionRef.current);
    setPhase("result");
    if (r.rank === "PERFECT") playCutInSfx();
    else if (r.rank === "GOOD") playUiSfx("confirm");
    else playUiSfx("cancel");
    resultTimerRef.current = window.setTimeout(() => {
      onCompleteRef.current?.(r);
    }, RESULT_SHOW_MS);
  };

  useEffect(() => {
    if (!isOpen) return undefined;
    judgedRef.current = false;
    positionRef.current = 0;
    setPhase("playing");
    setResult(null);
    setPosition(0);
    startRef.current = performance.now();

    const tick = (now) => {
      // 三角波 t => (t < 0.5 ? t*2 : 2 - t*2) で 0.0〜1.0 を滑らかに往復
      const cycle = ((now - startRef.current) % (TRIP_MS * 2)) / (TRIP_MS * 2);
      const p = cycle < 0.5 ? cycle * 2 : 2 - cycle * 2;
      positionRef.current = p;
      setPosition(p);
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

  const badgeText =
    result?.rank === "PERFECT"
      ? t("dmaxGauge.badgePerfect")
      : result?.rank === "GOOD"
        ? t("dmaxGauge.badgeGood")
        : t("dmaxGauge.badgeMiss");

  return (
    <div className="dmax-gauge-modal" role="dialog" aria-label={t("dmaxGauge.title")}>
      <div className="dmax-gauge-window">
        <div className="dmax-gauge-title">{t("dmaxGauge.title")}</div>
        <p className="dmax-gauge-hint">{t("dmaxGauge.hint")}</p>
        <div className="dmax-gauge-bar" aria-hidden="true">
          <div className="dmax-gauge-zone dmax-gauge-zone-good" />
          <div className="dmax-gauge-zone dmax-gauge-zone-perfect" />
          <div
            className="dmax-gauge-cursor"
            style={{ left: `${position * 100}%` }}
          />
        </div>
        {phase === "result" ? (
          <div className="dmax-gauge-badge">
            <span className="dmax-gauge-badge-text">{badgeText}</span>
          </div>
        ) : (
          <button
            type="button"
            className="dmax-gauge-btn"
            data-sfx="select"
            onClick={judge}
          >
            {t("dmaxGauge.stopBtn")}
          </button>
        )}
      </div>
    </div>
  );
}
