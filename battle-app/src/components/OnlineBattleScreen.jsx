import { useCallback, useEffect, useRef, useState } from "react";
import { useBattleAudio } from "../hooks/useBattleAudio.js";
import { playAttackSequence } from "../utils/battleAnimation.js";
import { playBgm, stopBgm } from "../utils/battleBgm.js";
import { INITIAL_ANIM_STATE } from "../utils/battleLogic.js";
import { speak, stopSpeaking, unlockTts } from "../utils/battleTts.js";
import { getMoveRecipe, loadMoveMaster } from "../utils/moveApi.js";
import {
  fetchRoomState,
  requestRematch,
  submitReplace,
  submitSelect,
} from "../utils/roomApi.js";
import BattleAudioControls from "./battle/BattleAudioControls.jsx";
import BattleConfirmBox from "./battle/BattleConfirmBox.jsx";
import BattleStage from "./battle/BattleStage.jsx";
import "./BattleScreen.css";
import BenchSelectModal from "./BenchSelectModal.jsx";
import ResultModal from "./ResultModal.jsx";

const POLL_INTERVAL_MS = 1000;
const unwrapState = (res) => res?.state ?? res;

export default function OnlineBattleScreen({
  roomCode,
  player,
  initialRoomState,
  onBack,
}) {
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

  const {
    sfxMuted,
    ttsMuted,
    bgmMuted,
    toggleSfx,
    toggleTts,
    toggleBgm,
  } = useBattleAudio();

  const isAnimatingRef = useRef(false);
  const lastPlayedTurnRef = useRef(0);
  const latestStateRef = useRef(initialRoomState);
  const sequenceIdRef = useRef(0);
  const lastSpokenKeyRef = useRef("");

  useEffect(() => {
    return () => {
      sequenceIdRef.current += 1;
      stopSpeaking();
      stopBgm();
    };
  }, []);

  // Step 3: 技マスタ（演出レシピ）の取得・キャッシュ（オフライン時は静かに無視）
  useEffect(() => {
    loadMoveMaster();
  }, []);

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
          ? `すばやさが おなじ！ ランダムで せんこうは ${order.first} の ${firstName}！`
          : `${order.first} の ${firstName} の すばやさが はやい！ せんこうは ${order.first}！`,
      );
      if (!(await waitStep(1000, seqId))) return;

      for (const atk of turnResult.attacks) {
        const attackerSide = toVisualSide(atk.attackerPlayer);
        const defenderSide = toVisualSide(atk.defenderPlayer);
        // perTargetDamages からダメージを受けた（dmg > 0）インデックスを抽出。
        // 未定義・空の場合は [defenderIndex] にフォールバックする。
        const targetIndices =
          Array.isArray(atk.perTargetDamages) && atk.perTargetDamages.length > 0
            ? atk.perTargetDamages
                .map((d, i) => (d > 0 ? i : null))
                .filter((i) => i !== null)
            : [atk.defenderIndex];
        // Step 3: 技マスタ（/api/moves）から技名の演出レシピを解決。
        // 未登録・オフライン（null）の場合は従来どおり自動エフェクト・SE で再生する。
        // P1/P2 双方の画面で同じ技名 → 同じレシピが解決され、
        // 同一エフェクト・SE が再生される。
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
          gimmickType: atk.gimmickType || "",
          attackerName: atk.attackerName,
          effectiveness: atk.effectiveness,
          damage: atk.totalDamage,
          fxColorType: recipe ? recipe.fxColorType : "",
          fxLayers: recipe ? recipe.fxLayers : [],
          fxDurationMs: recipe ? recipe.fxDurationMs : 450,
          sfxAttackId: recipe ? recipe.sfxAttackId : "",
          sfxHitId: recipe ? recipe.sfxHitId : "",
        };
        const faintedNames =
          atk.newlyFaintedIndices?.length > 0
            ? (atk.fieldAfterAttack ?? [])
                .filter((p) => p.isFainted)
                .map((p) => p.name)
            : [];

        const completed = await playAttackSequence({
          baseAnim,
          announceMessage: `${atk.attackerPlayer} の ${atk.attackerName} の ${atk.moveName}！`,
          speakAttackText: `${atk.attackerName}の${atk.moveName}！`,
          waitStep: (ms) => waitStep(ms, seqId),
          setAnimState,
          setMessage,
          onHpDrop: () => {
            if (defenderSide === "player") setDisplayMyField(atk.fieldAfterAttack);
            else setDisplayOppField(atk.fieldAfterAttack);
          },
          faintedNames,
        });
        if (!completed) return;
      }

      if (turnResult.skippedSecond) {
        setMessage(`${turnResult.skippedSecond.pokemonName} は たおれた！`);
        speak(`${turnResult.skippedSecond.pokemonName}はたおれた！`);
        if (!(await waitStep(1000, seqId))) return;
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
          setPendingIndex(null);
          setAnimState(INITIAL_ANIM_STATE);
          setIsAnimating(false);
          isAnimatingRef.current = false;
          setMessage("");
          syncFieldsFromState(state);
        }
        checkNewTurnResult(state);
      } catch (err) {
        if (cancelled) return;
        const roomMissing =
          err.message === "ルームが見つかりません" ||
          err.message === "HTTP 404";
        if (roomMissing) {
          clearInterval(id);
          setError("ルームが みつかりません。『もどる』から やりなおしてね");
          return;
        }
        setError(`ルームの つうしんが ちゅうだんされました。（${err.message}）`);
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

  const handleConfirm = async () => {
    if (pendingIndex === null || isSubmitting) return;
    const idx = pendingIndex;
    setIsSubmitting(true);
    setError("");
    try {
      const state = unwrapState(await submitSelect(roomCode, myPlayer, idx));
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
      setPendingIndex(null);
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

  const pendingPokemon =
    pendingIndex !== null ? displayMyField[pendingIndex] : null;
  const canSelectBase =
    status === "SELECT" && !hasSelected && !isAnimating && !isSubmitting;

  const battleResultData = roomState?.battleResult;
  useEffect(() => {
    let key = "";
    let text = "";
    if (pendingIndex !== null) {
      const p = displayMyField[pendingIndex];
      if (p) {
        key = `pending:${p.name}:${turn}`;
        text = `${p.name}！これでよければオッケーをおしてね`;
      }
    } else if (!isAnimating) {
      if (status === "SELECT" && !hasSelected) {
        key = `select:my:${turn}`;
        text = "たたかうポケモンをタップしてね";
      } else if (status === "SELECT" && hasSelected) {
        key = `select:opp-wait:${turn}`;
        text = "あいてをまっているよ";
      } else if (showMyReplaceModal) {
        key = `replace:my:${turn}`;
        text = "つぎにだすポケモンをえらんでね";
      } else if (waitingOppReplace) {
        key = `replace:opp-wait:${turn}`;
        text = "あいてがポケモンをえらんでいるよ";
      } else if (status === "RESULT" && battleResultData) {
        key = `result:${battleResultData.winner}`;
        text =
          battleResultData.winner === myPlayer
            ? "きみのかち！やったね！"
            : battleResultData.winner === "DRAW"
              ? "ひきわけ！"
              : "ざんねん、あいてのかち！";
      }
    }
    if (key && key !== lastSpokenKeyRef.current) {
      lastSpokenKeyRef.current = key;
      if (key.startsWith("pending:")) unlockTts();
      speak(text);
    }
  }, [
    pendingIndex,
    displayMyField,
    isAnimating,
    status,
    hasSelected,
    showMyReplaceModal,
    waitingOppReplace,
    battleResultData,
    turn,
    myPlayer,
  ]);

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
    displayMessage = "せんたく かんりょう！ あいての せんたくを まっています…";
  } else if (status === "SELECT" && !hasSelected) {
    displayMessage = oppHasSelected
      ? "あなたの ターン！ こうげきする ポケモンを タップしてね！（あいては せんたくずみ！）"
      : "あなたの ターン！ こうげきする ポケモンを タップしてね！";
  } else if (status === "REPLACE") {
    displayMessage = waitingOppReplace
      ? "あいてが つぎに だす ポケモンを えらんでいます…"
      : "ひんしの ポケモンが います！ ひかえの ポケモンを えらんでね！";
  } else if (status === "RESULT") {
    displayMessage = roomState?.battleResult ? "" : "バトル しゅうりょう！";
  }

  return (
    <div className="battle-screen">
      <header className="battle-header online-battle-header">
        <div className="online-battle-header-row">
          <span className="battle-turn">
            TURN {turn}/{maxTurns}
          </span>
          <span className="online-room-code">ROOM: {roomCode}</span>
          <span className="online-me-badge">あなた: {myPlayer}</span>
        </div>
        <div className="online-battle-header-row">
          <span className="battle-score">
            P1 {p1Ko} - {p2Ko} P2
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
            onClick={onBack}
            disabled={isAnimating}
          >
            もどる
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
            },
          };
        }}
      />

      <div className="battle-message">
        {showConfirm && pendingPokemon ? (
          <BattleConfirmBox
            pokemon={pendingPokemon}
            onConfirm={handleConfirm}
            disabled={isSubmitting || isAnimating}
          />
        ) : (
          <div className="battle-message-row">
            <p>{displayMessage}</p>
          </div>
        )}
      </div>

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
        onReturnTitle={onBack}
      />
    </div>
  );
}
