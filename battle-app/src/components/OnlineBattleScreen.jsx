import { useCallback, useEffect, useRef, useState } from "react";
import {
  getSfxMuted,
  playAttackSfx,
  playCutInSfx,
  playFaintSfx,
  playHitSfx,
  setSfxMuted,
} from "../utils/battleSfx.js";
import {
  getTtsMuted,
  setTtsMuted,
  speak,
  stopSpeaking,
  unlockTts,
} from "../utils/battleTts.js";
import {
  getBgmMuted,
  playBgm,
  setBgmMuted,
  stopBgm,
} from "../utils/battleBgm.js";
import {
  fetchRoomState,
  requestRematch,
  submitReplace,
  submitSelect,
} from "../utils/roomApi.js";
import AttackEffectOverlay from "./AttackEffectOverlay.jsx";
import TypeBadge from "./TypeBadge.jsx";
import BenchSelectModal from "./BenchSelectModal.jsx";
import ResultModal from "./ResultModal.jsx";
import SpecialCutInOverlay from "./SpecialCutInOverlay.jsx";
import "./BattleScreen.css";

// ===== Step Net-3：オンラインバトル画面 =====
// 2台の端末で同時ブラインド選択 → サーバーが確定したターン結果（lastTurnResult）を、
// オフライン BattleScreen と同じ演出（攻撃モーション・18タイプエフェクト・カットイン・8bit SE）で再生する。
// 視点反転：P1 / P2 どちらの端末でも「自分のポケモン＝手前（後ろ姿）、相手のポケモン＝奥（前姿）」。

// ポーリング間隔：1000ms（Step Net-2 と同一仕様）
const POLL_INTERVAL_MS = 1000;

// 演出状態（BattleScreen.jsx と同一構造：AttackEffectOverlay / SpecialCutInOverlay が参照する）
// phase: 'idle' | 'announce' | 'cutin' | 'windup' | 'effect' | 'hit' | 'hp_drop'
// attackerSide / defenderSide: 'player'（手前・自分）| 'enemy'（奥・相手）| null
const INITIAL_ANIM_STATE = {
  phase: "idle",
  attackerSide: null,
  defenderSide: null,
  attackerIndex: null,
  defenderIndex: null,
  moveName: "",
  moveType: "",
  moveCategory: "",
  isSpecial: false,
  effectiveness: 1,
  damage: 0,
  gimmickType: "",
  attackerName: "",
};

// HPバーの色（残りHP割合に応じて：>50%緑 / 21〜50%黄 / 20%以下赤。BattleScreen.jsx と同一）
function hpBarColor(p) {
  const ratio = p.currentHp / p.maxHp;
  if (ratio > 0.5) return "#30B830";
  if (ratio >= 0.21) return "#F8C028";
  return "#E83030";
}

// POST エンドポイント（/select /replace /rematch）は { roomCode, player, state } の
// 包装で返すのに対し、GET（ポーリング）は state を直接返す。
// どちらも state 形状に正規化する。
const unwrapState = (res) => res?.state ?? res;

/**
 * オンラインバトル画面（Step Net-3）
 * Props: { roomCode, player, initialRoomState, onBack }
 * - player: 'P1' | 'P2'（自分のサーバー側立場）
 * - initialRoomState: Step Net-2 のロビーで受け取った初期ルーム状態（status='SELECT'）
 */
export default function OnlineBattleScreen({
  roomCode,
  player,
  initialRoomState,
  onBack,
}) {
  const myPlayer = player; // 'P1' | 'P2'
  const oppPlayer = player === "P1" ? "P2" : "P1";

  // 視点マッピング：サーバー上の 'P1' / 'P2' を、画面上の 'player'（手前）/ 'enemy'（奥）へ変換
  const toVisualSide = useCallback(
    (p) => (p === myPlayer ? "player" : "enemy"),
    [myPlayer],
  );

  // 最新のルーム状態（ポーリング / submitSelect レスポンスで必ず更新。
  // 演出中も更新し続け、演出終了後の同期・メッセージ分岐に使う）
  const [roomState, setRoomState] = useState(initialRoomState);
  // 表示用フィールド State：
  // ポーリングの field を直接描画せず、ローカルに保持する。
  // 理由は、HPバーを「演出再生（announce → windup → effect → hit）が終わってから
  // hp_drop フェーズで初めて減らす」必要があるため。
  const [displayMyField, setDisplayMyField] = useState(
    () => initialRoomState?.players?.[myPlayer]?.field ?? [],
  );
  const [displayOppField, setDisplayOppField] = useState(
    () => initialRoomState?.players?.[oppPlayer]?.field ?? [],
  );
  // 仮選択（直接タップ）：自陣の選択ポケモンインデックス（未確定）
  const [pendingIndex, setPendingIndex] = useState(null);
  // 演出実行中フラグ（タップ・ポーリング上書きをブロック）
  const [isAnimating, setIsAnimating] = useState(false);
  // 選択送信中フラグ（OK ボタンの二重押し防止）
  const [isSubmitting, setIsSubmitting] = useState(false);
  // 演出状態（単一 State：CSS モーション / エフェクト / カットインが参照する）
  const [animState, setAnimState] = useState(INITIAL_ANIM_STATE);
  // 演出メッセージ
  const [message, setMessage] = useState("");
  // 効果音ミュート状態（localStorage を復元）
  const [sfxMuted, setSfxMutedState] = useState(getSfxMuted);
  // つうしん / 選択送信のエラーメッセージ
  const [error, setError] = useState("");

  const isAnimatingRef = useRef(false);
  // 最後に演出を再生したターン番号（二重再生防止）
  const lastPlayedTurnRef = useRef(0);
  // 最新のルーム状態を Ref にも保持（演出中のポーリング結果を保持しておく）
  const latestStateRef = useRef(initialRoomState);
  // シーケンス世代ID（アンマウント時に ++ して、古い setTimeout の State 書き換えを無効化）
  const sequenceIdRef = useRef(0);

  // アンマウント時の安全なキャンセル：世代IDを bump して進行中の演出を中断
  // （Step TTS-1：再生中の音声ガイドも停止する）
  useEffect(() => {
    return () => {
      sequenceIdRef.current += 1;
      stopSpeaking();
    };
  }, []);

  // キャンセル可能な待機関数（BattleScreen.jsx と同一仕組み）
  // resolve される値は「まだ有効（true）/ キャンセル済み（false）」を意味する。
  const waitStep = (ms, seqId) =>
    new Promise((resolve) => {
      window.setTimeout(() => {
        resolve(sequenceIdRef.current === seqId);
      }, ms);
    });

  // ミュート切替：モジュール内 State + localStorage とローカル State を同期
  const toggleSfx = () => {
    const next = !sfxMuted;
    setSfxMuted(next);
    setSfxMutedState(next);
  };
  // 音声ガイドミュート状態（Step TTS-1：初回 getTtsMuted で localStorage を復元）
  const [ttsMuted, setTtsMutedState] = useState(getTtsMuted);
  // 音声ガイドミュート切替：setTtsMuted（モジュール内 State + localStorage）とローカル State を同期
  const toggleTts = () => {
    const next = !ttsMuted;
    setTtsMuted(next);
    setTtsMutedState(next);
  };
  // BGMミュート状態（Step BGM-1：初回 getBgmMuted で localStorage を復元）
  const [bgmMuted, setBgmMutedState] = useState(getBgmMuted);
  // BGMミュート切替：setBgmMuted（モジュール内 State + localStorage）とローカル State を同期
  const toggleBgm = () => {
    const next = !bgmMuted;
    setBgmMuted(next);
    setBgmMutedState(next);
  };
  // 音声ガイド：最後に読み上げたフェーズのキー（1秒ポーリングの重複読み上げ防止）
  const lastSpokenKeyRef = useRef("");

  // ===== サーバー確定ターン結果の演出再生（Step Net-3 のコア） =====
  // announce → (cutin) → windup → effect → hit → hp_drop を順番に実行する。
  // ダメージ（HPバー減少）は hp_drop フェーズで初めて反映する。
  const playTurnResultSequence = async (turnResult, latestRoomState) => {
    const seqId = sequenceIdRef.current;
    // 1. 演出開始：タップ・ポーリングによる field 上書きをブロック
    setIsAnimating(true);
    isAnimatingRef.current = true;
    setPendingIndex(null);

    try {
      // 2. すばやさ判定メッセージ表示（約1000ms）
      const order = turnResult.turnOrder;
      const firstName = turnResult.attacks[0]?.attackerName ?? "";
      setMessage(
        order.isTie
          ? `すばやさが おなじ！ ランダムで せんこうは ${order.first} の ${firstName}！`
          : `${order.first} の ${firstName} の すばやさが やさか！ せんこうは ${order.first}！`,
      );
      if (!(await waitStep(1000, seqId))) return;

      // 3. 攻撃イベントを順番に再生
      for (const atk of turnResult.attacks) {
        const attackerSide = toVisualSide(atk.attackerPlayer);
        const defenderSide = toVisualSide(atk.defenderPlayer);
        // 演出状態のベース（phase を除く。各フェーズで phase を上書きして set する）
        const baseAnim = {
          attackerSide,
          defenderSide,
          attackerIndex: atk.attackerIndex,
          defenderIndex: atk.defenderIndex,
          moveName: atk.moveName,
          moveType: atk.moveType,
          moveCategory: atk.moveCategory,
          isSpecial: !!atk.isSpecial,
          gimmickType: atk.gimmickType || "",
          attackerName: atk.attackerName,
          effectiveness: atk.effectiveness,
          damage: atk.totalDamage,
        };

        // フェーズ1: announce（攻撃メッセージ表示。この時点では HP を減らさない）
        setAnimState({ ...baseAnim, phase: "announce" });
        setMessage(
          `${atk.attackerPlayer} の ${atk.attackerName} の ${atk.moveName}！`,
        );
        // 音声ガイド（Step TTS-1）：攻撃発動時
        speak(`${atk.attackerName}の${atk.moveName}！`);
        if (!(await waitStep(450, seqId))) return;

        // フェーズ1.5: cutin（特殊技カットイン：isSpecial が true のときのみ）
        if (baseAnim.isSpecial) {
          setAnimState({ ...baseAnim, phase: "cutin" });
          playCutInSfx();
          if (!(await waitStep(750, seqId))) return;
        }

        // フェーズ2: windup（攻撃側1体のみの突進・発光モーション）
        setAnimState({ ...baseAnim, phase: "windup" });
        if (!(await waitStep(220, seqId))) return;

        // フェーズ3: effect（タイプ別エフェクト＋攻撃発動音）
        setAnimState({ ...baseAnim, phase: "effect" });
        playAttackSfx(baseAnim.moveCategory);
        if (!(await waitStep(450, seqId))) return;

        // フェーズ4: hit（被弾点滅・画面揺れ＋被弾音）
        setAnimState({ ...baseAnim, phase: "hit" });
        playHitSfx(baseAnim.effectiveness);
        if (!(await waitStep(350, seqId))) return;

        // フェーズ5: hp_drop（ここで初めて HP State を更新し、HPバーが滑らかに減る）
        setAnimState({ ...baseAnim, phase: "hp_drop" });
        setMessage("あいての ポケモンたちに ダメージ！");
        if (defenderSide === "player") setDisplayMyField(atk.fieldAfterAttack);
        else setDisplayOppField(atk.fieldAfterAttack);
        // ひんし確定時：レトロなダウン音（金銀風 8bit）＋音声ガイド
        if (atk.newlyFaintedIndices?.length > 0) {
          playFaintSfx();
          const faintedNow = (atk.fieldAfterAttack ?? []).filter(
            (p) => p.isFainted,
          );
          if (faintedNow.length > 0) {
            speak(`${faintedNow.map((p) => p.name).join("と")}はたおれた！`);
          }
        }
        if (!(await waitStep(550, seqId))) return;
      }

      // 4. 後攻スキップ（後攻のポケモンがたおれていた場合）
      if (turnResult.skippedSecond) {
        setMessage(`${turnResult.skippedSecond.pokemonName} は たおれた！`);
        // 音声ガイド（Step TTS-1）：ひんし・後攻スキップ
        speak(`${turnResult.skippedSecond.pokemonName}はたおれた！`);
        if (!(await waitStep(1000, seqId))) return;
      }
    } finally {
      // 5. 演出終了後の同期：演出状態リセット＋最新ルーム状態から field を反映
      // （疲労更新後の最新状態を反映して、次ターンの選択可能状態を正しく表示する）
      setAnimState(INITIAL_ANIM_STATE);
      const latest = latestStateRef.current || latestRoomState;
      setDisplayMyField(latest?.players?.[myPlayer]?.field ?? []);
      setDisplayOppField(latest?.players?.[oppPlayer]?.field ?? []);
      setIsAnimating(false);
      isAnimatingRef.current = false;
      setMessage("");
    }
  };

  // ===== 未再生ターン結果（lastTurnResult）の検知と再生 =====
  // ポーリングと submitSelect レスポンスの両方で呼ばれる。
  // lastPlayedTurnRef を先に同期更新して、2つの経路の競合による二重再生を防ぐ。
  const checkNewTurnResult = (state) => {
    const t = state?.lastTurnResult;
    if (t && t.turnNumber > lastPlayedTurnRef.current) {
      lastPlayedTurnRef.current = t.turnNumber;
      playTurnResultSequence(t, state);
    }
  };

  // ===== HTTP ポーリング（1000ms 間隔） =====
  // アンマウント時に必ず clearInterval。
  // 演出再生中は displayMyField / displayOppField の上書きを保留し、
  // 最新の roomState だけを Ref / State に保持しておく。
  useEffect(() => {
    if (!roomCode || !myPlayer) return;
    let cancelled = false;

    const pollOnce = async () => {
      try {
        const state = await fetchRoomState(roomCode, myPlayer);
        if (cancelled) return;
        latestStateRef.current = state;
        setRoomState(state);
        if (!isAnimatingRef.current) {
          setDisplayMyField(state.players?.[myPlayer]?.field ?? []);
          setDisplayOppField(state.players?.[oppPlayer]?.field ?? []);
        }
        // 相手が自分のリザルト画面を見ている間に「もういちど」ボタンを押した場合、
        // ポーリングで turn=1 / lastTurnResult=null が返ってくる。
        // 自端末側も自動リセットして、リザルトモーダルを閉じ 1 ターン目から再戦開始。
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
          setDisplayMyField(state.players?.[myPlayer]?.field ?? []);
          setDisplayOppField(state.players?.[oppPlayer]?.field ?? []);
        }
        checkNewTurnResult(state);
      } catch (err) {
        if (cancelled) return;
        // 404（30分タイムアウト等でルームが消えた）：ポーリングを停止して案内表示
        const roomMissing =
          err.message === "ルームが見つかりません" ||
          err.message === "HTTP 404";
        if (roomMissing) {
          clearInterval(id);
          setError("ルームが みつかりません。『もどる』から やりなおしてね");
          return;
        }
        // その他のつうしんエラー：案内表示
        setError(`ルームの つうしんが ちゅどうされました。（${err.message}）`);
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

  // ===== 選択送信（OK ボタン：ブラインド選択の確定） =====
  // レスポンスに新しい lastTurnResult が含まれていれば即座に演出再生へ進む。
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
      // 未解決（相手未選択）の場合：field を同期して「相手待ち」状態を表示
      if (!isAnimatingRef.current) {
        setDisplayMyField(state.players?.[myPlayer]?.field ?? []);
        setDisplayOppField(state.players?.[oppPlayer]?.field ?? []);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  // ===== ひんし時の控え交代送信（Step Net-4：BenchSelectModal 接続） =====
  // 二重送信防止フラグ（isSubmitting）を立ったまま submitReplace を呼び、
  // 返却された nextState を roomState / field へ即時反映する。
  // 複数体同時ダウンで needsReplace が true のままなら、
  // showMyReplaceModal の判定によりモーダルが開き続け、次の 1 体を自動で選ぶ。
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
      setDisplayMyField(nextState.players?.[myPlayer]?.field ?? []);
      setDisplayOppField(nextState.players?.[oppPlayer]?.field ?? []);
    } catch (err) {
      setError(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  // ===== 再戦（Step Net-4：POST /api/rooms/:code/rematch） =====
  // 進行中の演出世代 ID を安全に bump（古い setTimeout の State 書き換えを無効化）し、
  // ローカル状態を初期化して 1 ターン目からの再戦を開始する。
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
      setDisplayMyField(nextState.players?.[myPlayer]?.field ?? []);
      setDisplayOppField(nextState.players?.[oppPlayer]?.field ?? []);
    } catch (err) {
      setError(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  // ===== UI 導出値 =====
  const mySide = roomState?.players?.[myPlayer];
  const oppSide = roomState?.players?.[oppPlayer];
  const hasSelected = !!mySide?.hasSelected;
  const oppHasSelected = !!oppSide?.hasSelected;
  const status = roomState?.status;
  const turn = roomState?.turn ?? 1;
  const maxTurns = roomState?.maxTurns ?? 6;
  const p1Ko = roomState?.players?.P1?.koCount ?? 0;
  const p2Ko = roomState?.players?.P2?.koCount ?? 0;

  // Step Net-4：控え交代 / リザルト の表示条件（演出中（isAnimating）は表示しない）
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

  // 仮選択中のポケモン（自陣のみ。相手陣はタップ不可なので取得しない）
  const pendingPokemon =
    pendingIndex !== null ? displayMyField[pendingIndex] : null;

  // タップ可能条件（自陣のみ）：SELECT 中・未選択・演出中でない・送信中でない・ひんしでない・疲労中でない
  const canSelectBase =
    status === "SELECT" &&
    !hasSelected &&
    !isAnimating &&
    !isSubmitting;

  // ===== 音声ガイド（Step TTS-1）：フェーズ状態が変化した瞬間だけ 1 回読み上げ =====
  // オンライン画面は 1 秒ポーリングで再描画が走るため、
  // lastSpokenKeyRef でキー管理し、状態が変化した瞬間だけ speak(...) を呼ぶ。
  const battleResultData = roomState?.battleResult;
  useEffect(() => {
    let key = "";
    let text = "";
    if (pendingIndex !== null) {
      // ポケモン仮選択時（pendingIndex が変わったとき）
      const p = displayMyField[pendingIndex];
      if (p) {
        key = `pending:${p.name}:${turn}`;
        text = `${p.name}！これでよければオッケーをおしてね`;
      }
    } else if (!isAnimating) {
      if (status === "SELECT" && !hasSelected) {
        // 自分の選択待ち
        key = `select:my:${turn}`;
        text = "たたかうポケモンをタップしてね";
      } else if (status === "SELECT" && hasSelected) {
        // 選択確定後・相手待ち
        key = `select:opp-wait:${turn}`;
        text = "あいてをまっているよ";
      } else if (showMyReplaceModal) {
        // 自分の控え交代モーダル表示時
        key = `replace:my:${turn}`;
        text = "つぎにだすポケモンをえらんでね";
      } else if (waitingOppReplace) {
        // 相手の控え交代待ち時
        key = `replace:opp-wait:${turn}`;
        text = "あいてがポケモンをえらんでいるよ";
      } else if (status === "RESULT" && battleResultData) {
        // リザルト表示時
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
      // 仮選択時は同時に unlockTts() で iOS/Safari の音声エンジンを起こす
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

  // ===== BGM（Step BGM-1）：フェーズ連動再生 =====
  // 通常バトル中：'battle'（ループ）
  // リザルト表示時：winner === myPlayer → 'victory' / それ以外（敗北・引き分け）→ 'defeat'（ループなし）
  // 再戦で status === 'SELECT' に戻ったら自動的に 'battle' に切り替わる
  useEffect(() => {
    if (!isAnimating && status === "RESULT" && roomState?.battleResult) {
      if (roomState.battleResult.winner === myPlayer) {
        playBgm("victory", { loop: false });
      } else {
        playBgm("defeat", { loop: false });
      }
    } else {
      playBgm("battle", { loop: true });
    }
  }, [isAnimating, status, roomState?.battleResult, myPlayer]);

  // アンマウント時のクリーンアップ：BGM も停止
  useEffect(() => {
    return () => {
      stopBgm();
    };
  }, []);

  // メッセージウィンドウの表示分岐（Step Net-3 仕様）
  let displayMessage = "";
  let showConfirm = false;
  if (isAnimating) {
    // 1. 演出再生中：現在の演出メッセージ
    displayMessage = message;
  } else if (pendingPokemon) {
    // 2. 仮選択中：技名・技タイプ・素早さ＋確認メッセージ＋OKボタン
    showConfirm = true;
  } else if (error) {
    displayMessage = error;
  } else if (status === "SELECT" && hasSelected) {
    // 3. 選択送信済み・相手待ち
    displayMessage = "せんたく かんりょう！ あいての せんたくを まっています…";
  } else if (status === "SELECT" && !hasSelected) {
    // 4. 未選択
    displayMessage = oppHasSelected
      ? "あなたの ターン！ こうげきする ポケモンを タップしてね！（あいては せんたくずみ！）"
      : "あなたの ターン！ こうげきする ポケモンを タップしてね！";
  } else if (status === "REPLACE") {
    // 5a. 控え交代中：自分が選ぶ（BenchSelectModal が開く）／相手が選んでいる（待機中）
    displayMessage = waitingOppReplace
      ? "あいてが つぎに だす ポケモンを えらんでいます…"
      : "ひんしの ポケモンが います！ ひかえの ポケモンを えらんでね！";
  } else if (status === "RESULT") {
    // 5b. 試合終了：ResultModal が画面を覆う（battleResult 欠落時のみフォールバック表示）
    displayMessage = roomState?.battleResult ? "" : "バトル しゅうりょう！";
  }

  return (
    <div className="battle-screen">
      {/* ① ヘッダーバー（2行：ルーム情報 / スコア＋操作） */}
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
          {/* 効果音ミュート切替（BattleScreen と同じ操作感） */}
          <button
            className="battle-sfx-toggle"
            data-sfx="click"
            onClick={toggleSfx}
            aria-pressed={sfxMuted}
            title="効果音 ON/OFF"
            style={{
              fontFamily: "inherit",
              fontSize: "11px",
              fontWeight: "bold",
              color: "var(--ink)",
              background: sfxMuted ? "#fff" : "#7ad7f0",
              border: "2px solid var(--ink)",
              boxShadow: "2px 2px 0 var(--ink)",
              padding: "2px 8px",
              cursor: "pointer",
              lineHeight: 1.2,
            }}
          >
            {sfxMuted ? "🔇 SE: OFF" : "🔊 SE: ON"}
          </button>
          {/* 音声ガイドミュート切替（Step TTS-1：SEボタンの隣に同じデザインで配置） */}
          <button
            className="battle-sfx-toggle"
            data-sfx="click"
            onClick={toggleTts}
            aria-pressed={ttsMuted}
            title="音声ガイド ON/OFF"
            style={{
              fontFamily: "inherit",
              fontSize: "11px",
              fontWeight: "bold",
              color: "var(--ink)",
              background: ttsMuted ? "#fff" : "#a7e6a0",
              border: "2px solid var(--ink)",
              boxShadow: "2px 2px 0 var(--ink)",
              padding: "2px 8px",
              cursor: "pointer",
              lineHeight: 1.2,
            }}
          >
            {ttsMuted ? "🔇 こえ: OFF" : "🗣️ こえ: ON"}
          </button>
          {/* BGMミュート切替（Step BGM-1：こえボタンの隣に同じデザインで配置） */}
          <button
            className="battle-sfx-toggle"
            data-sfx="click"
            onClick={toggleBgm}
            aria-pressed={bgmMuted}
            title="BGM ON/OFF"
            style={{
              fontFamily: "inherit",
              fontSize: "11px",
              fontWeight: "bold",
              color: "var(--ink)",
              background: bgmMuted ? "#fff" : "#f0c87a",
              border: "2px solid var(--ink)",
              boxShadow: "2px 2px 0 var(--ink)",
              padding: "2px 8px",
              cursor: "pointer",
              lineHeight: 1.2,
            }}
          >
            {bgmMuted ? "🔇 BGM: OFF" : "🎵 BGM: ON"}
          </button>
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

      {/* ② バトルフィールド（奥＝相手 / 手前＝自分：視点反転済み） */}
      <section
        className="battle-field"
        data-battle-phase={animState.phase}
        data-hit-intensity={
          animState.isSpecial || animState.effectiveness > 1
            ? "strong"
            : animState.effectiveness < 1
              ? "weak"
              : "normal"
        }
      >
        {/* Layer 1：空とスタジアム遠景（上部 約34%：地平線は 32%〜36% 付近）
            観客席シルエット・ライトポール・白いフェンスは軽量なインライン SVG で描画。
            地平線付近の薄い白のもやは .battle-sky::after の linear-gradient（空気遠近法） */}
        <div className="battle-sky" aria-hidden="true">
          <svg
            className="battle-sky-stadium"
            viewBox="0 0 420 100"
            preserveAspectRatio="xMidYMax slice"
          >
            <defs>
              <pattern
                id="battle-crowd-dots"
                width="14"
                height="10"
                patternUnits="userSpaceOnUse"
              >
                <circle cx="3" cy="3" r="1.6" fill="rgba(255, 255, 255, 0.4)" />
                <circle
                  cx="10"
                  cy="7"
                  r="1.4"
                  fill="rgba(255, 255, 255, 0.26)"
                />
              </pattern>
            </defs>
            {/* 観客席：上段（カーブしたスタンド）＋ 観客の点描 */}
            <path d="M0 36 Q210 12 420 36 L420 60 L0 60 Z" fill="#46688f" />
            <path
              d="M0 36 Q210 12 420 36 L420 60 L0 60 Z"
              fill="url(#battle-crowd-dots)"
            />
            {/* 観客席：下段＋ 観客の点描 */}
            <path d="M0 60 L420 60 L420 88 L0 88 Z" fill="#365578" />
            <path
              d="M0 60 L420 60 L420 88 L0 88 Z"
              fill="url(#battle-crowd-dots)"
            />
            {/* ライトポール（4本） */}
            <g>
              <rect x="30" y="12" width="4" height="26" fill="#5a7391" />
              <rect x="22" y="5" width="20" height="8" rx="3" fill="#e8f1fa" />
              <rect x="150" y="12" width="4" height="26" fill="#5a7391" />
              <rect x="142" y="5" width="20" height="8" rx="3" fill="#e8f1fa" />
              <rect x="266" y="12" width="4" height="26" fill="#5a7391" />
              <rect x="258" y="5" width="20" height="8" rx="3" fill="#e8f1fa" />
              <rect x="386" y="12" width="4" height="26" fill="#5a7391" />
              <rect x="378" y="5" width="20" height="8" rx="3" fill="#e8f1fa" />
            </g>
            {/* 白いフェンス（地平線沿い：横枠＋支柱） */}
            <rect x="0" y="88" width="420" height="4" fill="#f4f8fc" />
            <g fill="#e8f0f8">
              <rect x="18" y="92" width="3" height="8" />
              <rect x="70" y="92" width="3" height="8" />
              <rect x="122" y="92" width="3" height="8" />
              <rect x="174" y="92" width="3" height="8" />
              <rect x="226" y="92" width="3" height="8" />
              <rect x="278" y="92" width="3" height="8" />
              <rect x="330" y="92" width="3" height="8" />
              <rect x="382" y="92" width="3" height="8" />
            </g>
          </svg>
        </div>

        {/* Layer 2：2D パース芝生フィールド（CSS 3D を使わず、ハの字芝生＋横長楕円で確実に遠近感を出す） */}
        <div className="battle-ground-2d" aria-hidden="true">
          <svg
            className="battle-ground-svg"
            viewBox="0 0 420 360"
            preserveAspectRatio="none"
          >
            <defs>
              {/* 奥（明るく淡い緑）→ 手前（濃く鮮やかな緑）の芝生グラデーション */}
              <linearGradient id="grass-base" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#5cb862" />
                <stop offset="45%" stopColor="#419449" />
                <stop offset="100%" stopColor="#2e7336" />
              </linearGradient>
            </defs>

            {/* 芝生ベース */}
            <rect
              x="0"
              y="0"
              width="420"
              height="360"
              fill="url(#grass-base)"
            />

            {/* 奥に向かってすぼまる芝刈り縦ストライプ（ハの字パース） */}
            <g fill="rgba(255, 255, 255, 0.06)">
              <polygon points="175,0 245,0 290,360 130,360" />
              <polygon points="35,0 105,0 -30,360 -190,360" />
              <polygon points="315,0 385,0 610,360 450,360" />
            </g>

            {/* 手前に来るほど間隔が広がる横の芝刈り帯 */}
            <g fill="rgba(10, 40, 14, 0.07)">
              <rect x="0" y="18" width="420" height="22" />
              <rect x="0" y="68" width="420" height="36" />
              <rect x="0" y="148" width="420" height="54" />
              <rect x="0" y="264" width="420" height="76" />
            </g>

            {/* フィールド外周の台形白線（奥は細く、手前へ広がる） */}
            <g fill="none" stroke="rgba(255, 255, 255, 0.55)">
              <line x1="56" y1="16" x2="364" y2="16" strokeWidth="2" />
              <line x1="56" y1="16" x2="-8" y2="360" strokeWidth="3.5" />
              <line x1="364" y1="16" x2="428" y2="360" strokeWidth="3.5" />
            </g>

            {/* 中央白線＋モンスターボール風センターサークル（横長楕円で斜め視点を表現） */}
            <g
              fill="none"
              stroke="rgba(255, 255, 255, 0.9)"
              strokeWidth="4.5"
              filter="drop-shadow(0 1px 1px rgba(0, 0, 0, 0.3))"
            >
              {/* 中央ライン（サイドライン〜内円まで） */}
              <line x1="27" y1="175" x2="182" y2="175" />
              <line x1="238" y1="175" x2="393" y2="175" />
              {/* 外側の楕円 */}
              <ellipse cx="210" cy="175" rx="102" ry="34" />
            </g>

            {/* 中央ボタン（内側の楕円） */}
            <ellipse
              cx="210"
              cy="175"
              rx="28"
              ry="10"
              fill="rgba(255, 255, 255, 0.88)"
              stroke="rgba(255, 255, 255, 0.95)"
              strokeWidth="3.5"
            />
          </svg>
        </div>

        {/* Layer 3：ポケモン配置レイヤー（3D パースの外・2D 通常空間：文字・スプライトが歪まない）
            奥（相手チーム・前姿・小さめ）：displayOppField */}
        <div className="battle-row battle-row-p2">
          {displayOppField.map((p, i) => {
            // 演出は「攻撃/被弾の該当 1 体」のみに適用（side + 個体インデックスで判定）
            const isAttacker =
              animState.attackerSide === "enemy" &&
              animState.attackerIndex === i;
            const isDefender =
              animState.defenderSide === "enemy" &&
              animState.defenderIndex === i;
            return (
              <div
                key={`${p.id ?? p.name}-${i}`}
                className="battle-card"
                // 奥（相手陣）はタップ不可
                data-side="enemy"
                data-anim-role={
                  isAttacker ? "attacker" : isDefender ? "defender" : "idle"
                }
                data-anim-phase={
                  isAttacker || isDefender ? animState.phase : "idle"
                }
                data-move-category={animState.moveCategory || "物理"}
              >
                <div className="battle-status">
                  {(p.type1 || p.type || p.type2) && (
                    <div className="battle-types">
                      {(p.type1 || p.type) && <TypeBadge type={p.type1 || p.type} showLabel={false} size="sm" />}
                      {p.type2 && <TypeBadge type={p.type2} showLabel={false} size="sm" />}
                    </div>
                  )}
                  <span className="battle-name">{p.name}</span>
                  <div className="hp-bar">
                    <div
                      className="hp-fill"
                      style={{
                        width: `${Math.round((p.currentHp / p.maxHp) * 100)}%`,
                        background: hpBarColor(p),
                      }}
                    />
                  </div>
                </div>
                {/* 疲労状態：立ち絵コンテナ（position:relative）の左上に 💦 マークをオーバーレイ表示 */}
                <div className="battle-sprite-wrap">
                  <img
                    className={`pixel-img battle-sprite battle-sprite-front ${
                      p.isFainted
                        ? "battle-sprite-fainted"
                        : p.fatigueTurns > 0
                          ? "battle-sprite-fatigued"
                          : ""
                    }`}
                    src={p.sprites?.front}
                    alt={p.name}
                  />
                  {p.fatigueTurns > 0 && !p.isFainted && (
                    <span
                      className="battle-fatigue-badge"
                      title={`疲労中（あと${p.fatigueTurns}ターン）`}
                    >
                      💦{p.fatigueTurns}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Layer 3（つづき）：手前（自分のチーム・後ろ姿・大きめ）：displayMyField */}
        <div className="battle-row battle-row-p1">
          {displayMyField.map((p, i) => {
            // 演出は「攻撃/被弾の該当 1 体」のみに適用（side + 個体インデックスで判定）
            const isAttacker =
              animState.attackerSide === "player" &&
              animState.attackerIndex === i;
            const isDefender =
              animState.defenderSide === "player" &&
              animState.defenderIndex === i;
            // タップ選択条件（自陣のみ）
            const canSelect =
              canSelectBase && !p.isFainted && p.fatigueTurns === 0;
            return (
              <div
                key={`${p.id ?? p.name}-${i}`}
                className={`battle-card ${
                  i === pendingIndex && canSelectBase
                    ? "battle-card-pending battle-card-pending-p1"
                    : ""
                } ${canSelect ? "battle-card-selectable" : ""}`}
                onClick={() => {
                  if (canSelect) {
                    setError("");
                    setPendingIndex(i);
                  }
                }}
                role={canSelect ? "button" : undefined}
                tabIndex={canSelect ? 0 : undefined}
                onKeyDown={(e) => {
                  if (
                    canSelect &&
                    (e.key === "Enter" ||
                      e.key === " " ||
                      e.key === "Spacebar")
                  ) {
                    e.preventDefault();
                    setError("");
                    setPendingIndex(i);
                  }
                }}
                aria-pressed={i === pendingIndex && canSelectBase}
                data-side="player"
                data-anim-role={
                  isAttacker ? "attacker" : isDefender ? "defender" : "idle"
                }
                data-anim-phase={
                  isAttacker || isDefender ? animState.phase : "idle"
                }
                data-move-category={animState.moveCategory || "物理"}
              >
                {/* 疲労状態：立ち絵コンテナ（position:relative）の左上に 💦 マークをオーバーレイ表示 */}
                <div className="battle-sprite-wrap">
                  <img
                    className={`pixel-img battle-sprite battle-sprite-back ${
                      p.isFainted
                        ? "battle-sprite-fainted"
                        : p.fatigueTurns > 0
                          ? "battle-sprite-fatigued"
                          : ""
                    }`}
                    src={p.sprites?.back}
                    alt={p.name}
                  />
                  {p.fatigueTurns > 0 && !p.isFainted && (
                    <span
                      className="battle-fatigue-badge"
                      title={`疲労中（あと${p.fatigueTurns}ターン）`}
                    >
                      💦{p.fatigueTurns}
                    </span>
                  )}
                </div>
                <div className="battle-status">
                  {(p.type1 || p.type || p.type2) && (
                    <div className="battle-types">
                      {(p.type1 || p.type) && <TypeBadge type={p.type1 || p.type} showLabel={false} size="sm" />}
                      {p.type2 && <TypeBadge type={p.type2} showLabel={false} size="sm" />}
                    </div>
                  )}
                  <span className="battle-name">{p.name}</span>
                  <div className="hp-bar">
                    <div
                      className="hp-fill"
                      style={{
                        width: `${Math.round((p.currentHp / p.maxHp) * 100)}%`,
                        background: hpBarColor(p),
                      }}
                    />
                  </div>
                  <span className="battle-hp">
                    {p.currentHp}/{p.maxHp}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Layer 4：エフェクト＆カットイン（既存のオーバーレイをそのまま維持） */}
        <div
          className="battle-effect-layer"
          data-phase={animState.phase}
          data-move-type={animState.moveType}
          data-move-category={animState.moveCategory}
          aria-hidden="true"
        >
          <AttackEffectOverlay animState={animState} />
          <SpecialCutInOverlay animState={animState} />
        </div>
      </section>

      {/* ③ メッセージウィンドウ（仮選択中は技詳細＋OKボタンを表示） */}
      <div className="battle-message">
        {showConfirm && pendingPokemon ? (
          <div className="battle-confirm-box">
            <div className="battle-confirm-info">
              <div className="battle-confirm-meta">
                <span className="battle-confirm-move">
                  わざ: {pendingPokemon.moveName || "たいあたり"}
                </span>
                <TypeBadge
                  type={pendingPokemon.moveType || "ノーマル"}
                  showLabel={true}
                  size="sm"
                />
                <span className="battle-confirm-spd">
                  すばやさ: {pendingPokemon.spd}
                </span>
              </div>
              <p className="battle-confirm-prompt">
                {pendingPokemon.name} を つかう？
              </p>
            </div>
            <button
              type="button"
              className="battle-confirm-ok"
              data-sfx="confirm"
              onClick={handleConfirm}
              disabled={isSubmitting || isAnimating}
            >
              OK
            </button>
          </div>
        ) : (
          <div className="battle-message-row">
            <p>{displayMessage}</p>
          </div>
        )}
      </div>

      {/* ④ ひんし時の控え交代モーダル（Step Net-4：本人視点のみ開く） */}
      <BenchSelectModal
        isOpen={showMyReplaceModal}
        playerLabel={myPlayer}
        benchPokemons={mySide?.bench ?? []}
        onSelect={handleOnlineReplace}
      />

      {/* ⑤ 試合終了リザルトモーダル（Step Net-4：勝敗・KO数・残りHP合計） */}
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
