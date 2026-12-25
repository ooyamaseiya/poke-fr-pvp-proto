import { useRef, useState } from "react";
import { playUiSfx, playCutInSfx } from "../utils/battleSfx.js";

// 結果バッジを一定時間表示してから確定（onComplete 1回だけ）
const RESULT_SHOW_MS = 550;

/**
 * ギミックミニゲーム4モダルの共通結果処理：judgedRef ガード、
 * result/phase 状態、PERFECT/GOOD/MISS の結果 SFX 選択、
 * RESULT_SHOW_MS 後の onComplete 発火タイマー。
 * i18n のバッジ文言（モジュールごとに key が異なる）は各モダルのまま。
 * initialPhase は TeraPatternModal が "memorize" から始まるためパラメータ化。
 */
export function useGimmickResult(onComplete, initialPhase = "playing") {
  const [phase, setPhase] = useState(initialPhase);
  const [result, setResult] = useState(null);
  const judgedRef = useRef(false);
  const resultTimerRef = useRef(0);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const reset = () => {
    judgedRef.current = false;
    setResult(null);
    setPhase(initialPhase);
  };

  const complete = (r) => {
    if (judgedRef.current) return;
    judgedRef.current = true;
    setResult(r);
    setPhase("result");
    if (r.rank === "PERFECT") playCutInSfx();
    else if (r.rank === "GOOD") playUiSfx("confirm");
    else playUiSfx("cancel");
    resultTimerRef.current = window.setTimeout(() => {
      onCompleteRef.current?.(r);
    }, RESULT_SHOW_MS);
  };

  const clearResultTimer = () => {
    window.clearTimeout(resultTimerRef.current);
  };

  return { phase, setPhase, result, judgedRef, complete, reset, clearResultTimer };
}
