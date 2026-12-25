import { canUseGimmick } from "./battleLogic.js";

/**
 * 現在の対戦状態からフェーズ音声の発火キーと TTS キーを導出する。
 * 発火対象がなければ空キーを返す（呼び出し側が lastSpokenKeyRef で
 * 重複発火を抑制する）。
 */
export function computePhaseVoice({
  isAnimating,
  status,
  hasSelected,
  showMyReplaceModal,
  waitingOppReplace,
  pendingIndex,
  myField,
  gimmickUses,
  turn,
  maxTurns,
  myPlayer,
  battleResult,
}) {
  if (isAnimating) return { key: "", voiceKey: "" };
  if (status === "SELECT" && !hasSelected) {
    if (pendingIndex !== null) {
      const targetPoke = myField[pendingIndex];
      const remUses = gimmickUses ?? 2;
      if (targetPoke && canUseGimmick(targetPoke, remUses)) {
        return {
          key: `move-choice:my:${turn}:${pendingIndex}`,
          voiceKey: "select_move_choice",
        };
      }
    } else {
      // ターン目番号のボイスは 1〜5 のみ生成済みのため、範囲外は汎用ボイスでフォールバック
      return {
        key: `select:my:${turn}`,
        voiceKey:
          turn >= maxTurns
            ? "turn_final"
            : turn <= 5
              ? `turn_my_${turn}`
              : "turn_my",
      };
    }
    return { key: "", voiceKey: "" };
  }
  if (status === "SELECT" && hasSelected) {
    return { key: `select:opp-wait:${turn}`, voiceKey: "wait_opp" };
  }
  if (showMyReplaceModal) {
    return { key: `replace:my:${turn}`, voiceKey: "replace_my" };
  }
  if (waitingOppReplace) {
    return { key: `replace:opp-wait:${turn}`, voiceKey: "replace_opp" };
  }
  if (status === "RESULT" && battleResult) {
    return {
      key: `result:${battleResult.winner}`,
      voiceKey:
        battleResult.winner === myPlayer
          ? "win_my"
          : battleResult.winner === "DRAW"
            ? "draw"
            : "lose_my",
    };
  }
  return { key: "", voiceKey: "" };
}

/**
 * フェーズ遷移スプラッシュの {key,title,subtitle,variant} を導出する。
 * 対象フェーズでなければ null を返す。
 * displayMyField のような 1 秒ポーリングで参照が変わる状態に依存させず、
 * キーが変化しただけで発火する設計のため、状態のプリミティブ値のみを引数に取る。
 */
export function computePhaseSplash({
  isAnimating,
  status,
  hasSelected,
  showMyReplaceModal,
  waitingOppReplace,
  turn,
  maxTurns,
  variant,
  t,
  battleResult,
}) {
  if (isAnimating) return null;
  if (status === "SELECT" && !hasSelected) {
    return {
      key: "select:my:" + turn,
      title:
        turn >= maxTurns
          ? t("splash.finalTurn")
          : t("splash.turnNumber", { turn }),
      subtitle: t("splash.turnSub", { turn, maxTurns }),
      variant,
    };
  }
  if (status === "SELECT" && hasSelected) {
    return {
      key: "select:wait:" + turn,
      title: t("splash.waitOpponent"),
      subtitle: "",
      variant: "neutral",
    };
  }
  if (showMyReplaceModal) {
    return {
      key: "replace:my:" + turn,
      title: t("splash.replaceYour"),
      subtitle: t("splash.replaceSub"),
      variant,
    };
  }
  if (waitingOppReplace) {
    return {
      key: "replace:wait:" + turn,
      title: t("splash.waitOppReplace"),
      subtitle: "",
      variant: "neutral",
    };
  }
  if (status === "RESULT" && battleResult) {
    return {
      key: "result:" + battleResult.winner,
      title: t("splash.battleFinish"),
      subtitle: "",
      variant: "gold",
    };
  }
  return null;
}
