import { useEffect, useRef, useState } from "react";
import { evaluateDmaxGauge } from "../../utils/battleLogic.js";
import { useGimmickResult } from "../../hooks/useGimmickResult.js";
import { useI18n } from "../../i18n/i18n.jsx";
import "./DmaxGaugeModal.css";

// 片道 550ms の三角波で往復させる（reduced-motion でも操作の核なので動かす）
const TRIP_MS = 550;

export default function DmaxGaugeModal({ isOpen, onComplete }) {
  const { t } = useI18n();
  const { phase, result, judgedRef, complete, reset, clearResultTimer } =
    useGimmickResult(onComplete);
  const [position, setPosition] = useState(0);

  const positionRef = useRef(0);
  const rafRef = useRef(0);
  const startRef = useRef(0);

  const judge = () => {
    if (judgedRef.current) return;
    cancelAnimationFrame(rafRef.current);
    setPosition(positionRef.current);
    complete(evaluateDmaxGauge(positionRef.current));
  };

  useEffect(() => {
    if (!isOpen) return undefined;
    reset();
    positionRef.current = 0;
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
      clearResultTimer();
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
