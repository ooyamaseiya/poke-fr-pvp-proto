import { useEffect, useRef, useState } from "react";
import { evaluateTeraPattern } from "../../utils/battleLogic.js";
import { playUiSfx, playCutInSfx } from "../../utils/battleSfx.js";
import { useI18n } from "../../i18n/i18n.jsx";
import "./TeraPatternModal.css";

const MEMORIZE_STEP_MS = 600;
const HIGHLIGHT_MS = 400;
const INPUT_LIMIT_MS = 5000;
const SEQUENCE_LEN = 3;
const CRYSTAL_COUNT = 4;
const RESULT_SHOW_MS = 550;

// 色覚多様性への配慮：色だけでなく形・番号でも区別できるようにする
const CRYSTALS = [
  { name: "あか", glyph: "▲", num: "1" },
  { name: "あお", glyph: "●", num: "2" },
  { name: "みどり", glyph: "■", num: "3" },
  { name: "むらさき", glyph: "◆", num: "4" },
];

export default function TeraPatternModal({ isOpen, onComplete }) {
  const { t } = useI18n();
  const [phase, setPhase] = useState("memorize");
  const [highlight, setHighlight] = useState(-1);
  const [result, setResult] = useState(null);

  const judgedRef = useRef(false);
  const phaseRef = useRef("memorize");
  const sequenceRef = useRef([]);
  const correctCountRef = useRef(0);
  const timersRef = useRef([]);
  const resultTimerRef = useRef(0);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const finish = (r) => {
    if (judgedRef.current) return;
    judgedRef.current = true;
    timersRef.current.forEach(window.clearTimeout);
    timersRef.current = [];
    setHighlight(-1);
    setResult(r);
    phaseRef.current = "result";
    setPhase("result");
    if (r.rank === "PERFECT") playCutInSfx();
    else if (r.rank === "GOOD") playUiSfx("confirm");
    else playUiSfx("cancel");
    resultTimerRef.current = window.setTimeout(() => {
      onCompleteRef.current?.(r);
    }, RESULT_SHOW_MS);
  };

  const handleCrystalTap = (idx) => {
    if (phaseRef.current !== "input" || judgedRef.current) return;
    const expected = sequenceRef.current[correctCountRef.current];
    if (idx === expected) {
      correctCountRef.current += 1;
      playUiSfx("confirm");
      if (correctCountRef.current >= SEQUENCE_LEN) {
        finish(evaluateTeraPattern(true, correctCountRef.current, SEQUENCE_LEN));
        return;
      }
      return;
    }
    finish(evaluateTeraPattern(false, correctCountRef.current, SEQUENCE_LEN));
  };

  useEffect(() => {
    if (!isOpen) return undefined;
    judgedRef.current = false;
    phaseRef.current = "memorize";
    correctCountRef.current = 0;
    setPhase("memorize");
    setHighlight(-1);
    setResult(null);

    sequenceRef.current = Array.from(
      { length: SEQUENCE_LEN },
      () => Math.floor(Math.random() * CRYSTAL_COUNT),
    );

    const timers = [];
    // memorize：各クリスタルを MEMORIZE_STEP_MS 間隔で点灯
    sequenceRef.current.forEach((idx, i) => {
      timers.push(
        window.setTimeout(() => setHighlight(idx), i * MEMORIZE_STEP_MS),
      );
      timers.push(
        window.setTimeout(
          () => setHighlight(-1),
          i * MEMORIZE_STEP_MS + HIGHLIGHT_MS,
        ),
      );
    });
    const inputStart = SEQUENCE_LEN * MEMORIZE_STEP_MS + HIGHLIGHT_MS;
    timers.push(
      window.setTimeout(() => {
        phaseRef.current = "input";
        setPhase("input");
      }, inputStart),
    );
    // 制限時間：input 開始から超えたらその時点の correctCount で判定
    timers.push(
      window.setTimeout(
        () =>
          finish(
            evaluateTeraPattern(false, correctCountRef.current, SEQUENCE_LEN),
          ),
        inputStart + INPUT_LIMIT_MS,
      ),
    );
    timersRef.current = timers;

    return () => {
      timers.forEach(window.clearTimeout);
      window.clearTimeout(resultTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  const badgeText =
    result?.rank === "PERFECT"
      ? t("teraPattern.badgePerfect")
      : result?.rank === "GOOD"
        ? t("teraPattern.badgeGood")
        : t("teraPattern.badgeMiss");

  return (
    <div className="tera-pattern-modal" role="dialog" aria-label={t("teraPattern.title")}>
      <div className="tera-pattern-window">
        <div className="tera-pattern-title">{t("teraPattern.title")}</div>
        <p className="tera-pattern-hint">
          {phase === "memorize"
            ? t("teraPattern.hintMemorize")
            : phase === "input"
              ? t("teraPattern.hintInput")
              : ""}
        </p>
        <div className="tera-pattern-grid">
          {CRYSTALS.map((c, i) => (
            <button
              key={i}
              type="button"
              className={`tera-pattern-crystal tera-pattern-crystal-${i}${
                highlight === i ? " is-lit" : ""
              }`}
              disabled={phase === "result"}
              onClick={() => handleCrystalTap(i)}
              aria-label={`クリスタル ${c.num}`}
            >
              <span className="tera-pattern-crystal-glyph" aria-hidden="true">
                {c.glyph}
              </span>
              <span className="tera-pattern-crystal-num" aria-hidden="true">
                {c.num}
              </span>
            </button>
          ))}
        </div>
        {phase === "result" && (
          <div className="tera-pattern-badge">
            <span className="tera-pattern-badge-text">{badgeText}</span>
          </div>
        )}
      </div>
    </div>
  );
}
