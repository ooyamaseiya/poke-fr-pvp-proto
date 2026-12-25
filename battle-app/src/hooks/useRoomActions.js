import { INITIAL_ANIM_STATE } from "../utils/battleLogic.js";
import {
  requestRematch,
  submitReplace,
  submitSelect,
  submitTiebreak,
} from "../utils/roomApi.js";

const unwrapState = (res) => res?.state ?? res;

/**
 * オンライン対戦の送信ハンドラー（選択 / 目押し完了 / 交代 / 再戦）をまとめる。
 * 共通の「isSubmitting ガード → API 送信 → 状態更新 → ターン結果チェック →
 * finally で解除」の流れをここで閉じる。コンポーネント側は表示・アニメ再生のみ残す。
 *
 * 再戦だけを持つリセット処理（sequenceId 増分・各種 ref 初期化）は
 * playTurnResultSequence の並行実行を止めるための意図的副作用なので、
 * フック内専用関数として保持する。
 */
export function useRoomActions({
  roomCode,
  myPlayer,
  isSubmitting,
  pendingIndex,
  timingTarget,
  latestStateRef,
  sequenceIdRef,
  lastPlayedTurnRef,
  lastSplashKeyRef,
  isAnimatingRef,
  setIsSubmitting,
  setRoomState,
  setPendingIndex,
  setTimingTarget,
  setSelectedMoveKind,
  setAnimState,
  setSplash,
  setIsAnimating,
  setMessage,
  setError,
  syncFieldsFromState,
  checkNewTurnResult,
}) {
  const handleConfirm = async (kind) => {
    if (pendingIndex === null || isSubmitting) return;
    const idx = pendingIndex;
    const gim = kind === "gimmick";
    // ギミック技：即座に送信せず、目押しミニゲームを先に判定する
    if (gim) {
      setPendingIndex(null);
      setTimingTarget(idx);
      return;
    }
    setSelectedMoveKind("normal");
    setIsSubmitting(true);
    setError("");
    try {
      const state = unwrapState(
        await submitSelect(roomCode, myPlayer, idx, { useGimmick: gim }),
      );
      latestStateRef.current = state;
      setRoomState(state);
      setPendingIndex(null);
      checkNewTurnResult(state);
      if (!isAnimatingRef.current) {
        syncFieldsFromState(state);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleTimingComplete = async (result) => {
    const idx = timingTarget;
    setTimingTarget(null);
    if (idx === null) return;
    setSelectedMoveKind("normal");
    setIsSubmitting(true);
    setError("");
    try {
      const state = unwrapState(
        await submitSelect(roomCode, myPlayer, idx, {
          useGimmick: true,
          gimmickChargeMult: result.multiplier,
          gimmickRank: result.rank,
        }),
      );
      latestStateRef.current = state;
      setRoomState(state);
      checkNewTurnResult(state);
      if (!isAnimatingRef.current) {
        syncFieldsFromState(state);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOnlineReplace = async (benchIndex) => {
    if (isSubmitting) return;
    const idx = Number(benchIndex);
    if (!Number.isInteger(idx) || idx < 0) return;
    setIsSubmitting(true);
    setError("");
    try {
      const nextState = unwrapState(
        await submitReplace(roomCode, myPlayer, idx),
      );
      latestStateRef.current = nextState;
      setRoomState(nextState);
      syncFieldsFromState(nextState);
    } catch (err) {
      setError(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleTiebreakSelect = async (choice) => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setError("");
    try {
      const state = unwrapState(
        await submitTiebreak(roomCode, myPlayer, choice),
      );
      latestStateRef.current = state;
      setRoomState(state);
      checkNewTurnResult(state);
      if (!isAnimatingRef.current) {
        syncFieldsFromState(state);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOnlineRematch = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setError("");
    try {
      const nextState = unwrapState(
        await requestRematch(roomCode, myPlayer),
      );
      sequenceIdRef.current += 1;
      lastPlayedTurnRef.current = 0;
      // 再戦時にターン目スプラッシュが再発火するよう、キー履歴をリセット
      lastSplashKeyRef.current = "";
      setSplash(null);
      setPendingIndex(null);
      setTimingTarget(null);
      setSelectedMoveKind("normal");
      setAnimState(INITIAL_ANIM_STATE);
      setIsAnimating(false);
      isAnimatingRef.current = false;
      setMessage("");
      latestStateRef.current = nextState;
      setRoomState(nextState);
      syncFieldsFromState(nextState);
    } catch (err) {
      setError(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return {
    handleConfirm,
    handleTimingComplete,
    handleTiebreakSelect,
    handleOnlineReplace,
    handleOnlineRematch,
  };
}
