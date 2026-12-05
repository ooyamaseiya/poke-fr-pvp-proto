import { useCallback, useEffect, useRef, useState } from "react";
import EntryScreen from "./EntryScreen.jsx";
import { LEAD_COUNT } from "../data/pokemonMaster.js";
import {
  createRoom,
  joinRoom,
  fetchRoomState,
  submitRoomTeam,
} from "../utils/roomApi.js";
import { speak, stopSpeaking, unlockTts } from "../utils/battleTts.js";
import "./OnlineLobbyScreen.css";

// ポーリング間隔：1000ms（Step Net-2 仕様）
const POLL_INTERVAL_MS = 1000;

/**
 * オンラインロビー画面（Step Net-2）
 * 3つの画面ステップを管理する：
 *  ① 入室メニュー（roomCode === null）：ルーム作成（P1）／合言葉参加（P2）
 *  ② ルーム待機 ＆ 自分のパーティ登録（1秒間隔の HTTP ポーリング）
 *  ③ 両者の準備完了（status === 'SELECT'）→ onBattleReady で App.jsx へ通知
 */
export default function OnlineLobbyScreen({ onBack, onBattleReady }) {
  const [roomCode, setRoomCode] = useState(null);
  const [player, setPlayer] = useState(null); // 'P1' | 'P2'
  const [roomState, setRoomState] = useState(null);
  const [myTeam, setMyTeam] = useState(null); // 自分が登録したパーティ（null=未登録）
  const [showEntry, setShowEntry] = useState(false);
  const [isWorking, setIsWorking] = useState(false);
  const [error, setError] = useState("");
  const [joinCode, setJoinCode] = useState("");
  // CPUモード（1人テスト）：AIレベル（'random' | 'normal'）。デフォルトはランダム
  const [aiLevel, setAiLevel] = useState("random");
  // onBattleReady は1回だけ呼ぶ（ポーリングの重複送信防止）
  const battleReadyRef = useRef(false);
  const intervalRef = useRef(null);
  // 音声ガイド：最後に読み上げたフェーズのキー（ポーリングの重複読み上げ防止）
  const lastSpokenKeyRef = useRef("");

  // アンマウント時：再生中の音声を停止（クリーンアップ）
  useEffect(() => {
    return () => {
      stopSpeaking();
    };
  }, []);

  // ===== 音声ガイド（Step TTS-1）：フェーズ状態が変化した瞬間だけ 1 回読み上げ =====
  // 1秒ポーリングで再描画が走るため、lastSpokenKeyRef でキー管理し、
  // 状態が変化したときのみ speak() を呼ぶ。
  const isCpuModeEarly = roomState?.mode === "cpu";
  const oppJoinedEarly =
    player === "P1"
      ? (roomState?.players?.P2?.joined ?? false)
      : (roomState?.players?.P1?.joined ?? false);
  useEffect(() => {
    let key = "";
    let text = "";
    if (roomCode === null) {
      // 入室メニュー表示時
      key = "lobby:menu";
      text = "ルームをつくるか、あいことばをいれてね";
    } else if (!isCpuModeEarly && !oppJoinedEarly) {
      // ルーム作成後・P2 入室待ち
      key = "lobby:waiting-opp";
      text = "ルームができたよ！あいてにばんごうをおしえてね";
    } else if (myTeam !== null && roomState?.status !== "SELECT") {
      // 自分のパーティ登録済み・相手待ち
      key = "lobby:waiting-team";
      text = "あいてのじゅんびをまっているよ";
    }
    if (key && key !== lastSpokenKeyRef.current) {
      lastSpokenKeyRef.current = key;
      speak(text);
    }
  }, [roomCode, myTeam, roomState, isCpuModeEarly, oppJoinedEarly]);

  // ===== ステップ②：1秒間隔のルーム状態ポーリング =====
  // roomCode がある間のみ実行。アンマウント時・退出時に必ず clearInterval。
  useEffect(() => {
    if (!roomCode) return;
    let cancelled = false;

    const stop = () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };

    const pollOnce = async () => {
      try {
        const state = await fetchRoomState(roomCode, player);
        if (cancelled) return;
        setRoomState(state);
        // ステップ③：両者の準備完了を検知 → バトル開始通知（1回のみ）
        if (state.status === "SELECT" && !battleReadyRef.current) {
          battleReadyRef.current = true;
          stop();
          onBattleReady({ roomCode, player, initialRoomState: state });
        }
      } catch (err) {
        if (cancelled) return;
        // 404（ルームがTTLで消えた）／つうしんエラー：ポーリングを停止して案内
        stop();
        setError(`ルームの つうしんが ちぇどされました。（${err.message}）`);
      }
    };

    pollOnce();
    intervalRef.current = setInterval(pollOnce, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      stop();
    };
  }, [roomCode, player, onBattleReady]);

  // ===== ステップ①：ルームを つくる（P1） =====
  const handleCreate = useCallback(async () => {
    unlockTts();
    if (isWorking) return;
    setIsWorking(true);
    setError("");
    try {
      const result = await createRoom();
      setRoomCode(result.roomCode);
      setPlayer("P1");
      setRoomState(result.state);
    } catch (err) {
      setError(err.message);
    } finally {
      setIsWorking(false);
    }
  }, [isWorking]);

  // ===== ステップ①：ルームに はいる（P2） =====
  const handleJoin = useCallback(async () => {
    unlockTts();
    if (isWorking) return;
    const code = joinCode.trim();
    if (!/^\d{4}$/.test(code)) {
      setError("4桁の ルームコードを 入力してね");
      return;
    }
    setIsWorking(true);
    setError("");
    try {
      const result = await joinRoom(code);
      setRoomCode(result.roomCode);
      setPlayer("P2");
      setRoomState(result.state);
    } catch (err) {
      // 404（ルームが 存在しない）／409（ルームが 満員）など：サーバーのメッセージを案内
      setError(err.message);
    } finally {
      setIsWorking(false);
    }
  }, [isWorking, joinCode]);

  // ===== ステップ①：CPUと たいせん（1人テスト） =====
  // P2（CPU）はサーバー側で入室・6体登録済み。
  // P1 がパーティを登録した瞬間に SELECT となり、ステップ②でそのまま onBattleReady へ。
  const handleCreateCpu = useCallback(async () => {
    unlockTts();
    if (isWorking) return;
    setIsWorking(true);
    setError("");
    try {
      const result = await createRoom({ mode: "cpu", aiLevel });
      setRoomCode(result.roomCode);
      setPlayer("P1");
      setRoomState(result.state);
    } catch (err) {
      setError(err.message);
    } finally {
      setIsWorking(false);
    }
  }, [isWorking, aiLevel]);

  // ===== ステップ②：6体登録完了 → サーバーに送信 =====
  const handleSingleComplete = useCallback(
    async (team) => {
      setShowEntry(false);
      setIsWorking(true);
      try {
        // POST /team のレスポンスは { roomCode, player, state } の包装。
        // state 本体を抜いてルーム状態として保存する（BattleScreen と同一の unwrap）。
        const result = await submitRoomTeam(roomCode, player, team);
        const state = result?.state ?? result;
        setMyTeam(team);
        setRoomState(state);
        // 相手チームと合わせ両者揃った瞬間は即 SELECT（ポーリング待たない）
        if (state.status === "SELECT" && !battleReadyRef.current) {
          battleReadyRef.current = true;
          onBattleReady({ roomCode, player, initialRoomState: state });
        }
      } catch (err) {
        setError(err.message);
        setShowEntry(true); // 登録画面に戻して再挑戦
      } finally {
        setIsWorking(false);
      }
    },
    [roomCode, player, onBattleReady]
  );

  // エントリー中を中止してロビー待機へ戻る（チームは破棄）
  const handleCancelEntry = useCallback(() => {
    setShowEntry(false);
    setError("");
  }, []);

  // ===== ステップ②：自分のパーティ登録中（EntryScreen 1プレイヤーモード） =====
  if (roomCode !== null && showEntry) {
    return (
      <EntryScreen
        singlePlayerLabel={player}
        onSingleComplete={handleSingleComplete}
        onCancel={handleCancelEntry}
      />
    );
  }

  // ===== ステップ①：入室メニュー =====
  if (roomCode === null) {
    return (
      <div className="window">
        <div className="window-title">つうしんたいせん</div>
        <p className="window-subtitle">
          2だい で 1つのルーム。
          <br />
          4桁の ルームコード が 合言葉だよ！
        </p>

        <div className="lobby-actions">
          <button
            className="btn btn-primary"
            data-sfx="confirm"
            onClick={handleCreate}
            disabled={isWorking}
          >
            ルームを つくる（P1）
          </button>
        </div>

        <div className="lobby-join">
          <p className="lobby-join-label">ルームに はいる（P2）</p>
          <input
            className="lobby-code-input"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={4}
            value={joinCode}
            onChange={(e) =>
              setJoinCode(e.target.value.replace(/\D/g, "").slice(0, 4))
            }
            placeholder="4桁"
            aria-label="ルームコード"
          />
          <button
            className="btn"
            data-sfx="confirm"
            onClick={handleJoin}
            disabled={isWorking || joinCode.length !== 4}
          >
            さんか する
          </button>
        </div>

        {/* CPUとたいせん（1人テスト）セクション */}
        <div className="lobby-cpu">
          <p className="lobby-cpu-label">CPUと たいせん（1人テスト）</p>
          <div className="lobby-ai-toggle" role="radiogroup" aria-label="AIレベル">
            <label>
              <input
                type="radio"
                name="aiLevel"
                value="random"
                checked={aiLevel === "random"}
                onChange={() => setAiLevel("random")}
              />
              ランダム（テスト用）
            </label>
            <label>
              <input
                type="radio"
                name="aiLevel"
                value="normal"
                checked={aiLevel === "normal"}
                onChange={() => setAiLevel("normal")}
              />
              ふつう（AI）
            </label>
          </div>
          <button
            className="btn btn-primary"
            data-sfx="confirm"
            onClick={handleCreateCpu}
            disabled={isWorking}
          >
            CPUと たいせん
          </button>
        </div>

        {error && <p className="lobby-error">{error}</p>}

        <div className="lobby-actions">
          <button
            className="btn"
            data-sfx="cancel"
            onClick={() => {
              unlockTts();
              onBack();
            }}
          >
            タイトルへ もどる
          </button>
        </div>
      </div>
    );
  }

  // ===== ステップ②：ルーム待機 ＆ 自分のパーティ登録 =====
  // CPUモード（1人テスト）：相手はCPU。レベル表示とルームコード表示を切り替える。
  const isCpuMode = roomState?.mode === "cpu";
  const aiLevelLabel = roomState?.aiLevel === "normal" ? "ふつう" : "ランダム";
  const oppKey = player === "P1" ? "P2" : "P1";
  const opp = roomState?.players?.[oppKey] ?? null;
  const oppJoined = opp ? opp.joined : false;
  const readyLabel = (key) =>
    roomState?.players?.[key]?.hasTeam
      ? "じゅんびOK"
      : "えらびちゅう";

  // 待機メッセージ：P2未入室はコード案内、P2入室済み・相手未登録は登録待ち
  // CPUモード：相手はCPU（常に入室済み）なのでルームコード案内は不要
  const waitMessage = isCpuMode ? (
    <>CPUの たいせん じゅんびが かんりょうしました。はじまる まつ…</>
  ) : player === "P1" && !oppJoined ? (
    <>
      あいてに ルームコード <b>{roomCode}</b> を おしえてね！
    </>
  ) : (
    <>あいてが パーティを とうろくするのを まっています…</>
  );

  return (
    <div className="window">
      <div className="window-title">
        {player} の つうしんロビー
      </div>

      {/* 上部：ルーム情報バー（常時表示） */}
      <div className="lobby-info-bar">
        <div className="lobby-info-row">
          <span className="lobby-room-code">
            {isCpuMode ? `ROOM: ${roomCode} [CPU]` : `ルーム: ${roomCode}`}
          </span>
          <span className="lobby-badge">じぶん: {player}</span>
        </div>
        <div className="lobby-info-row">
          <span>
            あいて:{" "}
            {isCpuMode
              ? `CPU (${aiLevelLabel}) じゅんびOK`
              : oppJoined
                ? "入室ずみ"
                : "待機中…"}
          </span>
          <span>
            <span className="lobby-ready">P1: {readyLabel("P1")}</span>{" "}
            <span className="lobby-ready">P2: {readyLabel("P2")}</span>
          </span>
        </div>
      </div>

      {error && <p className="lobby-error">{error}</p>}

      {myTeam === null && !error ? (
        <>
          <p className="lobby-note">
            自分の パーティを まず とうろくしてね
            <br />
            （あいての 入室を まつ 必要は ないよ）
          </p>
          <div className="lobby-actions">
            <button
              className="btn btn-primary"
              data-sfx="confirm"
              onClick={() => {
                unlockTts();
                setShowEntry(true);
              }}
            >
              パーティを とうろくする
            </button>
          </div>
        </>
      ) : (
        myTeam !== null && (
          <>
            <div className="lobby-my-team">
              <p className="lobby-my-team-title">
                じぶんの パーティ（とうろくずみ）
              </p>
              {myTeam.map((p, i) => (
                <div key={`${p.id ?? p.name}-${i}`} className="lobby-team-row">
                  <span className="lobby-team-label">
                    {i < LEAD_COUNT ? "先発" : "控え"}
                  </span>
                  {p.sprites?.front ? (
                    <img
                      className="pixel-img lobby-team-img"
                      src={p.sprites.front}
                      alt={p.name}
                    />
                  ) : null}
                  <span>{p.name}</span>
                </div>
              ))}
            </div>
            <p className="lobby-wait-msg">{waitMessage}</p>
          </>
        )
      )}

      <div className="lobby-actions">
        <button
          className="btn"
          data-sfx="cancel"
          onClick={() => {
            unlockTts();
            onBack();
          }}
        >
          タイトルへ もどる
        </button>
      </div>
    </div>
  );
}
