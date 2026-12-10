// 攻撃演出シーケンス共通ヘルパー（BattleScreen / OnlineBattleScreen 共通）
import {
  playAttackSfx,
  playCutInSfx,
  playFaintSfx,
  playHitSfx,
} from "./battleSfx.js";
import { speak } from "./battleTts.js";

/**
 * 1回の攻撃演出（announce → [cutin] → windup → effect → hit → hp_drop）を実行する。
 * 途中でキャンセルされた場合は false、完走した場合は true を返す。
 */
export async function playAttackSequence({
  baseAnim,
  announceMessage,
  speakAttackText,
  waitStep,
  setAnimState,
  setMessage,
  onHpDrop,
  faintedNames = [],
}) {
  setAnimState({ ...baseAnim, phase: "announce" });
  setMessage(announceMessage);
  speak(speakAttackText);
  if (!(await waitStep(450))) return false;

  if (baseAnim.isSpecial) {
    setAnimState({ ...baseAnim, phase: "cutin" });
    playCutInSfx();
    if (!(await waitStep(750))) return false;
  }

  setAnimState({ ...baseAnim, phase: "windup" });
  if (!(await waitStep(220))) return false;

  setAnimState({ ...baseAnim, phase: "effect" });
  playAttackSfx(baseAnim.moveCategory, baseAnim.sfxAttackId);
  if (!(await waitStep(baseAnim.fxDurationMs || 450))) return false;

  setAnimState({ ...baseAnim, phase: "hit" });
  playHitSfx(baseAnim.effectiveness, baseAnim.sfxHitId);
  if (!(await waitStep(350))) return false;

  setAnimState({ ...baseAnim, phase: "hp_drop" });
  setMessage("あいての ポケモンたちに ダメージ！");
  onHpDrop();

  if (faintedNames.length > 0) {
    playFaintSfx();
    speak(`${faintedNames.join("と")}はたおれた！`);
  }
  if (!(await waitStep(550))) return false;

  return true;
}
