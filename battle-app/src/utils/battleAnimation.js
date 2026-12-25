import {
  playAttackSfx,
  playCutInSfx,
  playFaintSfx,
  playHitSfx,
} from "./battleSfx.js";

export async function playAttackSequence({
  baseAnim,
  announceMessage,
  damageMessage,
  waitStep,
  setAnimState,
  setMessage,
  onHpDrop,
  hasFainted = false,
  onTransform,
}) {
  setAnimState({ ...baseAnim, phase: "announce" });
  setMessage(announceMessage);
  if (!(await waitStep(450))) return false;

  if (baseAnim.isSpecial) {
    setAnimState({ ...baseAnim, phase: "cutin" });
    playCutInSfx();
    if (!(await waitStep(750))) return false;
  }

  // 変身は windup 前の演出：onTransform で攻撃側フィールドの画像・ステータスを
  // このタイミングで差し替え、450ms は CSS の mega_evolve アニメ時間内に収める
  if (baseAnim.didMegaEvolve || baseAnim.didGimmickTransform) {
    setAnimState({ ...baseAnim, phase: "mega_evolve" });
    onTransform?.();
    if (!(await waitStep(450))) return false;
  }

  setAnimState({ ...baseAnim, phase: "windup" });
  if (!(await waitStep(220))) return false;

  setAnimState({ ...baseAnim, phase: "effect" });
  playAttackSfx(baseAnim.moveCategory, baseAnim.sfxAttackId);
  const effectDuration = Number(baseAnim.fxDurationMs) || 450;
  if (!(await waitStep(effectDuration))) return false;

  setAnimState({ ...baseAnim, phase: "hit" });
  playHitSfx(baseAnim.effectiveness, baseAnim.sfxHitId);
  const intervalDuration =
    typeof baseAnim.fxIntervalMs === "number" ? baseAnim.fxIntervalMs : 350;
  if (!(await waitStep(intervalDuration))) return false;

  setAnimState({ ...baseAnim, phase: "hp_drop" });
  setMessage(damageMessage);
  onHpDrop();

  if (hasFainted) {
    playFaintSfx();
  }
  if (!(await waitStep(550))) return false;

  return true;
}
