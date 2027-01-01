import { useCallback, useEffect, useRef, useState } from "react";
import { useBattleAudio } from "../hooks/useBattleAudio.js";
import { useRoomActions } from "../hooks/useRoomActions.js";
import { playAttackSequence } from "../utils/battleAnimation.js";
import { playBgm, stopBgm } from "../utils/battleBgm.js";
import { INITIAL_ANIM_STATE } from "../utils/battleLogic.js";
import { computePhaseVoice, computePhaseSplash } from "../utils/battlePhaseVoice.js";
import { speakKey, stopSpeaking } from "../utils/battleTts.js";
import { getMoveRecipe, loadMoveMaster } from "../utils/moveApi.js";
import { useI18n } from "../i18n/i18n.jsx";
import {
  fetchRoomState,
} from "../utils/roomApi.js";
import { clearOnlineSession } from "../utils/onlineSession.js";
import BattleAudioControls from "./battle/BattleAudioControls.jsx";
import BattleConfirmBox from "./battle/BattleConfirmBox.jsx";
import BattleStage from "./battle/BattleStage.jsx";
import GimmickMiniGameModal from "./battle/GimmickMiniGameModal.jsx";
import PhaseSplashOverlay from "./battle/PhaseSplashOverlay.jsx";
import TiebreakModal from "./battle/TiebreakModal.jsx";
import "./BattleScreen.css";
import BenchSelectModal from "./BenchSelectModal.jsx";
import ResultModal from "./ResultModal.jsx";

const POLL_INTERVAL_MS = 1000;

export default function OnlineBattleScreen({
  roomCode,
  player,
  initialRoomState,
  onBack,
}) {
  const { t } = useI18n();
  const myPlayer = player;
  const oppPlayer = player === "P1" ? "P2" : "P1";

  const toVisualSide = useCallback(
    (p) => (p === myPlayer ? "player" : "enemy"),
    [myPlayer],
  );

  const [roomState, setRoomState] = useState(initialRoomState);
  const [displayMyField, setDisplayMyField] = useState(
    () => initialRoomState?.players?.[myPlayer]?.field ?? [],
  );
  const [displayOppField, setDisplayOppField] = useState(
    () => initialRoomState?.players?.[oppPlayer]?.field ?? [],
  );
  const [pendingIndex, setPendingIndex] = useState(null);
  const [isAnimating, setIsAnimating] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [animState, setAnimState] = useState(INITIAL_ANIM_STATE);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [selectedMoveKind, setSelectedMoveKind] = useState("normal");
  const [timingTarget, setTimingTarget] = useState(null);
  const [splash, setSplash] = useState(null);

  const {
    sfxMuted,
    ttsMuted,
    bgmMuted,
    toggleSfx,
    toggleTts,
    toggleBgm,
  } = useBattleAudio();

  const isAnimatingRef = useRef(false);
  // リロード復帰時、initialRoomState.lastTurnResult は完了済みターンを含む。
  // 0 のままだと復帰直後に過去の攻撃演出が再再生されるため turnNumber でスキップ
  const lastPlayedTurnRef = useRef(
    initialRoomState?.lastTurnResult?.turnNumber ?? 0
  );
  const latestStateRef = useRef(initialRoomState);
  const sequenceIdRef = useRef(0);
  const lastSpokenKeyRef = useRef("");
  const lastSplashKeyRef = useRef("");

  const myVariant = myPlayer === "P1" ? "p1" : "p2";

  useEffect(() => {
    return () => {
      sequenceIdRef.current += 1;
      stopSpeaking();
      stopBgm();
    };
  }, []);

  useEffect(() => {
    loadMoveMaster();
  }, []);

  // mega_evolve フェーズで画像を差し替える直前に空白が出るのを防ぐため、
  // 自チーム・相手チームの mega / gimmick front/back をウォームアップする。
  // 相手 bench は TEAM_SETUP 中伏せのため、マウント時だけでなく roomState 変化時に
  // 未ロード URL だけ追加ロードする（ref Set で重複防止）
  const loadedMegaUrlsRef = useRef(new Set());
  useEffect(() => {
    const urls = [];
    for (const side of [
      roomState?.players?.[myPlayer],
      roomState?.players?.[oppPlayer],
    ]) {
      for (const p of [...(side?.field ?? []), ...(side?.bench ?? [])]) {
        const megaFront = p.megaForm?.sprites?.front;
        const megaBack = p.megaForm?.sprites?.back;
        const gimmickFront = p.gimmickSprites?.front;
        const gimmickBack = p.gimmickSprites?.back;
        for (const url of [megaFront, megaBack, gimmickFront, gimmickBack]) {
          if (url && !loadedMegaUrlsRef.current.has(url)) {
            loadedMegaUrlsRef.current.add(url);
            urls.push(url);
          }
        }
      }
    }
    for (const url of urls) {
      const img = new Image();
      img.src = url;
    }
  }, [roomState, myPlayer, oppPlayer]);

  const waitStep = (ms, seqId) =>
    new Promise((resolve) => {
      window.setTimeout(() => {
        resolve(sequenceIdRef.current === seqId);
      }, ms);
    });

  const syncFieldsFromState = useCallback(
    (state) => {
      setDisplayMyField(state?.players?.[myPlayer]?.field ?? []);
      setDisplayOppField(state?.players?.[oppPlayer]?.field ?? []);
    },
    [myPlayer, oppPlayer],
  );

  const playTurnResultSequence = async (turnResult, latestRoomState) => {
    const seqId = sequenceIdRef.current;
    setIsAnimating(true);
    isAnimatingRef.current = true;
    setPendingIndex(null);

    try {
      const order = turnResult.turnOrder;
      const firstName = turnResult.attacks[0]?.attackerName ?? "";
      setMessage(
        order.isTie
          ? t("battle.speedTieOnline", { first: order.first, name: firstName })
          : t("battle.speedDiffOnline", { first: order.first, name: firstName }),
      );
      if (!(await waitStep(3000, seqId))) return;

      for (const atk of turnResult.attacks) {
        const attackerSide = toVisualSide(atk.attackerPlayer);
        const defenderSide = toVisualSide(atk.defenderPlayer);
        const targetIndices =
          Array.isArray(atk.perTargetDamages) && atk.perTargetDamages.length > 0
            ? atk.perTargetDamages
                .map((d, i) => (d > 0 ? i : null))
                .filter((i) => i !== null)
            : [atk.defenderIndex];
        // 技マスタから演出レシピを解決：未登録・オフライン（null）なら従来どおり自動エフェクト・SE。
        // P1/P2 双方で同じ技名→同じレシピが解決され、同一エフェクト・SE が再生される。
        const recipe = getMoveRecipe(atk.moveName);
        const baseAnim = {
          attackerSide,
          defenderSide,
          attackerIndex: atk.attackerIndex,
          defenderIndex: atk.defenderIndex,
          targetIndices,
          moveName: atk.moveName,
          moveType: atk.moveType,
          moveCategory: atk.moveCategory,
          isSpecial: !!atk.isSpecial,
          didMegaEvolve: !!atk.didMegaEvolve,
          didGimmickTransform: !!atk.didGimmickTransform,
          gimmickType: atk.gimmickType || "",
          gimmickRank: atk.gimmickRank || "",
          attackerName: atk.attackerName,
          effectiveness: atk.effectiveness,
          damage: atk.totalDamage,
          fxColorType: recipe ? recipe.fxColorType : "",
          fxLayers: recipe ? recipe.fxLayers : [],
          fxDurationMs: recipe ? recipe.fxDurationMs : 450,
          fxIntervalMs: recipe ? recipe.fxIntervalMs : 350,
          fxScale: recipe ? recipe.fxScale : 0.7,
          fxShake: recipe ? recipe.fxShake : "normal",
          sfxAttackId: recipe ? recipe.sfxAttackId : "",
          sfxHitId: recipe ? recipe.sfxHitId : "",
        };
        const hasFainted = atk.newlyFaintedIndices?.length > 0;

        const completed = await playAttackSequence({
          baseAnim,
          announceMessage: t("battle.attackAnnounce", {
            player: atk.attackerPlayer,
            name: atk.attackerName,
            move: atk.moveName,
          }),
          damageMessage: t("battle.damageDealt"),
          waitStep: (ms) => waitStep(ms, seqId),
          setAnimState,
          setMessage,
          // mega_evolve フェーズで攻撃側フィールドをサーバー送信済みスナップショットに差し替え
          onTransform: () => {
            if (!atk.attackerFieldAfterTransform) return;
            if (attackerSide === "player") {
              setDisplayMyField(atk.attackerFieldAfterTransform);
            } else {
              setDisplayOppField(atk.attackerFieldAfterTransform);
            }
          },
          onHpDrop: () => {
            if (defenderSide === "player") setDisplayMyField(atk.fieldAfterAttack);
            else setDisplayOppField(atk.fieldAfterAttack);
          },
          hasFainted,
        });
        if (!completed) return;
      }

      if (turnResult.skippedSecond) {
        setMessage(
          t("battle.faintedMsg", { name: turnResult.skippedSecond.pokemonName }),
        );
        if (!(await waitStep(3000, seqId))) return;
      }
    } finally {
      setAnimState(INITIAL_ANIM_STATE);
      syncFieldsFromState(latestStateRef.current || latestRoomState);
      setIsAnimating(false);
      isAnimatingRef.current = false;
      setMessage("");
    }
  };

  const checkNewTurnResult = (state) => {
    const t = state?.lastTurnResult;
    if (t && t.turnNumber > lastPlayedTurnRef.current) {
      lastPlayedTurnRef.current = t.turnNumber;
      playTurnResultSequence(t, state);
    }
  };

  useEffect(() => {
    if (!roomCode || !myPlayer) return undefined;
    let cancelled = false;

    const pollOnce = async () => {
      try {
        const state = await fetchRoomState(roomCode, myPlayer);
        if (cancelled) return;
        latestStateRef.current = state;
        setRoomState(state);
        // ポーリングでターン結果を初めて受けたとき、HP の先行反映が演出より先に
        // 走り技エフェクトが逆転するため、演出開始（isAnimatingRef を同期的に true）を
        // 同期より先に呼ぶ
        checkNewTurnResult(state);
        if (!isAnimatingRef.current) {
          syncFieldsFromState(state);
        }
        const oppRematched =
          state.status === "SELECT" &&
          state.turn === 1 &&
          state.lastTurnResult === null &&
          lastPlayedTurnRef.current > 0;
        if (oppRematched) {
          lastPlayedTurnRef.current = 0;
          lastSplashKeyRef.current = "";
          setSplash(null);
          setPendingIndex(null);
          setAnimState(INITIAL_ANIM_STATE);
          setIsAnimating(false);
          isAnimatingRef.current = false;
          setMessage("");
          syncFieldsFromState(state);
        }
      } catch (err) {
        if (cancelled) return;
        const roomMissing =
          err.message === "ルームが見つかりません" ||
          err.message === "HTTP 404";
        if (roomMissing) {
          clearInterval(id);
          clearOnlineSession(roomCode);
          setError(t("battle.errRoomNotFound"));
          return;
        }
        setError(t("battle.errDisconnected", { detail: err.message }));
      }
    };

    pollOnce();
    const id = setInterval(pollOnce, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomCode, myPlayer]);

  const {
    handleConfirm,
    handleTimingComplete,
    handleTiebreakSelect,
    handleOnlineReplace,
    handleOnlineRematch,
  } = useRoomActions({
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
  });

  // 明示的な離脱：レジュームセッションも削除し、次回訪問時に
  // 終了済みルームを復帰先に提案しない
  const handleBackToLobby = useCallback(() => {
    clearOnlineSession(roomCode);
    onBack();
  }, [roomCode, onBack]);

  const mySide = roomState?.players?.[myPlayer];
  const oppSide = roomState?.players?.[oppPlayer];
  const hasSelected = !!mySide?.hasSelected;
  const oppHasSelected = !!oppSide?.hasSelected;
  const status = roomState?.status;
  const turn = roomState?.turn ?? 1;
  const maxTurns = roomState?.maxTurns ?? 6;
  const p1Ko = roomState?.players?.P1?.koCount ?? 0;
  const p2Ko = roomState?.players?.P2?.koCount ?? 0;

  const showMyReplaceModal =
    !isAnimating &&
    status === "REPLACE" &&
    !!mySide?.needsReplace &&
    (mySide?.bench?.length ?? 0) > 0;
  const waitingOppReplace =
    !isAnimating &&
    status === "REPLACE" &&
    !mySide?.needsReplace &&
    !!oppSide?.needsReplace;
  const showResultModal =
    !isAnimating &&
    status === "RESULT" &&
    roomState?.battleResult !== null;
  const showTiebreakModal =
    !isAnimating && status === "TIEBREAK" && Boolean(roomState?.tiebreak);

  const pendingPokemon =
    pendingIndex !== null ? displayMyField[pendingIndex] : null;
  const canSelectBase =
    status === "SELECT" && !hasSelected && !isAnimating && !isSubmitting;

  const battleResultData = roomState?.battleResult;
  // 状態キーが変化した瞬間だけ 1 回 speakKey を発火させる。
  // キーには turn / pendingIndex のプリミティブ値を使う（displayMyField の
  // 配列参照更新でポーリング時に再発火しないよう依存から除外）。
  // 技が 1 つしかないポケモン選択時は空キーで、lastSpokenKeyRef を上書きしないことで
  // キャンセル時の再選択でターン開始ボイスが再発火しないよう抑止する。
  useEffect(() => {
    const { key, voiceKey } = computePhaseVoice({
      isAnimating,
      status,
      hasSelected,
      showMyReplaceModal,
      waitingOppReplace,
      pendingIndex,
      myField: displayMyField,
      gimmickUses: mySide?.gimmickUses,
      turn,
      maxTurns,
      myPlayer,
      battleResult: battleResultData,
    });
    if (key && key !== lastSpokenKeyRef.current) {
      lastSpokenKeyRef.current = key;
      speakKey(voiceKey);
    }
  }, [
    pendingIndex,
    isAnimating,
    status,
    hasSelected,
    showMyReplaceModal,
    waitingOppReplace,
    battleResultData,
    turn,
    myPlayer,
  ]);

  // フェーズ遷移スプラッシュ：攻撃アニメ中は出さない（アニメ終了後に遷移したフェーズに対してのみ）。
  // displayMyField のような 1 秒ポーリングで参照が変わる状態には依存させず、
  // キーが変化しただけで発火（ポーリング再描画・選択やり直しでの再発火を防止）。
  useEffect(() => {
    const next = computePhaseSplash({
      isAnimating,
      status,
      hasSelected,
      showMyReplaceModal,
      waitingOppReplace,
      turn,
      maxTurns,
      variant: myVariant,
      t,
      battleResult: battleResultData,
    });
    if (next && next.key !== lastSplashKeyRef.current) {
      lastSplashKeyRef.current = next.key;
      setSplash(next);
    }
  }, [
    isAnimating,
    status,
    hasSelected,
    showMyReplaceModal,
    waitingOppReplace,
    battleResultData?.winner,
    turn,
    maxTurns,
    myVariant,
    t,
  ]);

  useEffect(() => {
    if (!splash) return;
    const id = window.setTimeout(() => setSplash(null), 3000);
    return () => window.clearTimeout(id);
  }, [splash]);

  useEffect(() => {
    if (!isAnimating && status === "RESULT" && roomState?.battleResult) {
      playBgm(roomState.battleResult.winner === myPlayer ? "victory" : "defeat", {
        loop: false,
      });
    } else {
      playBgm("battle", { loop: true });
    }
  }, [isAnimating, status, roomState?.battleResult, myPlayer]);

  let displayMessage = "";
  let showConfirm = false;
  if (isAnimating) {
    displayMessage = message;
  } else if (pendingPokemon) {
    showConfirm = true;
  } else if (error) {
    displayMessage = error;
  } else if (status === "SELECT" && hasSelected) {
    displayMessage = t("battle.waitOnlineOpp");
  } else if (status === "SELECT" && !hasSelected) {
    displayMessage = oppHasSelected
      ? t("battle.selectOnlineMyOppReady")
      : t("battle.selectOnlineMy");
  } else if (status === "REPLACE") {
    displayMessage = waitingOppReplace
      ? t("battle.waitOppReplace")
      : t("battle.replacePrompt");
  } else if (status === "RESULT") {
    displayMessage = roomState?.battleResult ? "" : t("battle.battleEnd");
  }

  return (
    <div className="battle-screen">
      <header className="battle-header online-battle-header">
        <div className="online-battle-header-row">
          <span className="battle-turn">
            TURN {turn}/{maxTurns}
          </span>
          <span className="online-room-code">ROOM: {roomCode}</span>
          <span className="online-me-badge">{t("battle.meBadge", { player: myPlayer })}</span>
        </div>
        <div className="online-battle-header-row">
          <span className="battle-score">
            P1 {p1Ko} - {p2Ko} P2
          </span>
          <span className="battle-gimmick-uses-header">
            {t("battle.gimmickUsesLabel", { count: mySide?.gimmickUses ?? 2 })}
          </span>
          <BattleAudioControls
            sfxMuted={sfxMuted}
            ttsMuted={ttsMuted}
            bgmMuted={bgmMuted}
            onToggleSfx={toggleSfx}
            onToggleTts={toggleTts}
            onToggleBgm={toggleBgm}
          />
          <button
            className="battle-back"
            data-sfx="cancel"
            onClick={handleBackToLobby}
            disabled={isAnimating}
          >
            {t("battle.backBtn")}
          </button>
        </div>
      </header>

      <BattleStage
        topField={displayOppField}
        bottomField={displayMyField}
        animState={animState}
        pendingPokemon={pendingPokemon}
        pendingSide={pendingPokemon ? "player" : null}
        getBottomCardProps={(p, i) => {
          const selectable =
            canSelectBase && !p.isFainted && p.fatigueTurns === 0;
          return {
            selectable,
            extraClassName:
              i === pendingIndex && canSelectBase
                ? "battle-card-pending battle-card-pending-p1"
                : "",
            ariaPressed: i === pendingIndex && canSelectBase,
            onSelect: (idx) => {
              setError("");
              setPendingIndex(idx);
              setSelectedMoveKind("normal");
            },
          };
        }}
      />

      <PhaseSplashOverlay splash={splash} />

      <div className="battle-message">
        {showConfirm && pendingPokemon ? (
          <BattleConfirmBox
            pokemon={pendingPokemon}
            onConfirm={handleConfirm}
            onSelectMove={setSelectedMoveKind}
            disabled={isSubmitting || isAnimating}
            remainingGimmickUses={mySide?.gimmickUses ?? 2}
            selectedMoveKind={selectedMoveKind}
          />
        ) : (
          <div className="battle-message-row">
            <p>{displayMessage}</p>
          </div>
        )}
      </div>

      <GimmickMiniGameModal
        isOpen={timingTarget !== null}
        gimmickType={
          timingTarget !== null
            ? displayMyField[timingTarget]?.gimmickType
            : ""
        }
        onComplete={handleTimingComplete}
      />

      <TiebreakModal
        isOpen={showTiebreakModal}
        tiebreak={roomState?.tiebreak}
        onSelect={handleTiebreakSelect}
        disabled={isSubmitting}
      />

      <BenchSelectModal
        isOpen={showMyReplaceModal}
        playerLabel={myPlayer}
        benchPokemons={mySide?.bench ?? []}
        onSelect={handleOnlineReplace}
      />

      <ResultModal
        isOpen={showResultModal}
        winner={roomState?.battleResult?.winner ?? "DRAW"}
        reason={roomState?.battleResult?.reason ?? ""}
        p1Ko={roomState?.battleResult?.p1Ko ?? 0}
        p2Ko={roomState?.battleResult?.p2Ko ?? 0}
        p1RemainingHp={roomState?.battleResult?.p1RemainingHp ?? 0}
        p2RemainingHp={roomState?.battleResult?.p2RemainingHp ?? 0}
        onRematch={handleOnlineRematch}
        onReturnTitle={handleBackToLobby}
      />
    </div>
  );
}
