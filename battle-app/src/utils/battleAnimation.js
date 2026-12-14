import {
  playAttackSfx,
  playCutInSfx,
  playFaintSfx,
  playHitSfx,
} from "./battleSfx.js";
import { speakDynamic } from "./battleTts.js";

export async function playAttackSequence({
  baseAnim,
  announceMessage,
  damageMessage,
  waitStep,
  setAnimState,
  setMessage,
  onHpDrop,
  faintedNames = [],
}) {
  setAnimState({ ...baseAnim, phase: "announce" });
  setMessage(announceMessage);
  speakDynamic("attack_announce", {
    name: baseAnim.attackerName,
    move: baseAnim.moveName,
  });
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

  if (faintedNames.length > 0) {
    playFaintSfx();
    speakDynamic("fainted", { names: faintedNames.join("と") });
  }
  if (!(await waitStep(550))) return false;

  return true;
}
