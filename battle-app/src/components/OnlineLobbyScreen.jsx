import { useCallback, useEffect, useRef, useState } from "react";
import EntryScreen from "./EntryScreen.jsx";
import { LEAD_COUNT } from "../data/pokemonMaster.js";
import {
  createRoom,
  joinRoom,
  fetchRoomState,
  submitRoomTeam,
} from "../utils/roomApi.js";
import { useI18n } from "../i18n/i18n.jsx";
import { speakKey, stopSpeaking, unlockTts } from "../utils/battleTts.js";
import "./OnlineLobbyScreen.css";

const POLL_INTERVAL_MS = 1000;

/**
 * オンラインロビー画面：入室メニュー → ルーム待機＆パーティ登録 →
 * 両者準備完了（status === 'SELECT'）で onBattleReady
 */
export default function OnlineLobbyScreen({ onBack, onBattleReady }) {
  const { t } = useI18n();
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

  useEffect(() => {
    return () => {
      stopSpeaking();
    };
  }, []);

  // フェーズ状態が変化した瞬間だけ 1 回読み上げ（1秒ポーリングの再描画を
  // lastSpokenKeyRef のキー管理で抑制）
  const isCpuModeEarly = roomState?.mode === "cpu";
  const oppJoinedEarly =
    player === "P1"
      ? (roomState?.players?.P2?.joined ?? false)
      : (roomState?.players?.P1?.joined ?? false);
  useEffect(() => {
    let key = "";
    let voiceKey = "";
    if (roomCode === null) {
      key = "lobby:menu";
      voiceKey = "lobby_menu";
    } else if (!isCpuModeEarly && !oppJoinedEarly) {
      key = "lobby:waiting-opp";
      voiceKey = "lobby_waiting_opp";
    } else if (myTeam !== null && roomState?.status !== "SELECT") {
      key = "lobby:waiting-team";
      voiceKey = "lobby_waiting_team";
    }
    if (key && key !== lastSpokenKeyRef.current) {
      lastSpokenKeyRef.current = key;
      speakKey(voiceKey);
    }
  }, [roomCode, myTeam, roomState, isCpuModeEarly, oppJoinedEarly]);

  // roomCode がある間のみ実行：アンマウント時・退出時に必ず clearInterval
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
        if (state.status === "SELECT" && !battleReadyRef.current) {
          battleReadyRef.current = true;
          stop();
          onBattleReady({ roomCode, player, initialRoomState: state });
        }
      } catch (err) {
        if (cancelled) return;
        // 404（ルームがTTLで消えた）／つうしんエラー：ポーリングを停止して案内
        stop();
        setError(t("lobby.errDisconnected", { detail: err.message }));
      }
    };

    pollOnce();
    intervalRef.current = setInterval(pollOnce, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      stop();
    };
  }, [roomCode, player, onBattleReady]);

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

  const handleJoin = useCallback(async () => {
    unlockTts();
    if (isWorking) return;
    const code = joinCode.trim();
    if (!/^\d{4}$/.test(code)) {
      setError(t("lobby.errInvalidCode"));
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
      setError(err.message);
    } finally {
      setIsWorking(false);
    }
  }, [isWorking, joinCode]);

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

  const handleCancelEntry = useCallback(() => {
    setShowEntry(false);
    setError("");
  }, []);

  if (roomCode !== null && showEntry) {
    return (
      <EntryScreen
        singlePlayerLabel={player}
        onSingleComplete={handleSingleComplete}
        onCancel={handleCancelEntry}
      />
    );
  }

  if (roomCode === null) {
    return (
      <div className="window">
        <div className="window-title">{t("lobby.title")}</div>
        <p className="window-subtitle">
          {t("lobby.subtitleLine1")}
          <br />
          {t("lobby.subtitleLine2")}
        </p>

        <div className="lobby-actions">
          <button
            className="btn btn-primary"
            data-sfx="confirm"
            onClick={handleCreate}
            disabled={isWorking}
          >
            {t("lobby.createBtn")}
          </button>
        </div>

        <div className="lobby-join">
          <p className="lobby-join-label">{t("lobby.joinLabel")}</p>
          <input
            className="lobby-code-input"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={4}
            value={joinCode}
            onChange={(e) =>
              setJoinCode(e.target.value.replace(/\D/g, "").slice(0, 4))
            }
            placeholder={t("lobby.codePlaceholder")}
            aria-label={t("lobby.codeAria")}
          />
          <button
            className="btn"
            data-sfx="confirm"
            onClick={handleJoin}
            disabled={isWorking || joinCode.length !== 4}
          >
            {t("lobby.joinBtn")}
          </button>
        </div>

        <div className="lobby-cpu">
          <p className="lobby-cpu-label">{t("lobby.cpuLabel")}</p>
          <div className="lobby-ai-toggle" role="radiogroup" aria-label={t("lobby.aiLevelAria")}>
            <label>
              <input
                type="radio"
                name="aiLevel"
                value="random"
                checked={aiLevel === "random"}
                onChange={() => setAiLevel("random")}
              />
              {t("lobby.aiRandom")}
            </label>
            <label>
              <input
                type="radio"
                name="aiLevel"
                value="normal"
                checked={aiLevel === "normal"}
                onChange={() => setAiLevel("normal")}
              />
              {t("lobby.aiNormal")}
            </label>
          </div>
          <button
            className="btn btn-primary"
            data-sfx="confirm"
            onClick={handleCreateCpu}
            disabled={isWorking}
          >
            {t("lobby.cpuBtn")}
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
            {t("lobby.backTitleBtn")}
          </button>
        </div>
      </div>
    );
  }

  const isCpuMode = roomState?.mode === "cpu";
  const aiLevelLabel =
    roomState?.aiLevel === "normal"
      ? t("lobby.aiLevelNormal")
      : t("lobby.aiLevelRandom");
  const oppKey = player === "P1" ? "P2" : "P1";
  const opp = roomState?.players?.[oppKey] ?? null;
  const oppJoined = opp ? opp.joined : false;
  const readyLabel = (key) =>
    roomState?.players?.[key]?.hasTeam
      ? t("lobby.readyOk")
      : t("lobby.readySelecting");

  const waitMessage = isCpuMode ? (
    t("lobby.waitCpu")
  ) : player === "P1" && !oppJoined ? (
    <>
      {t("lobby.waitTellCodePrefix")}
      <b>{roomCode}</b>
      {t("lobby.waitTellCodeSuffix")}
    </>
  ) : (
    t("lobby.waitOppTeam")
  );

  return (
    <div className="window">
      <div className="window-title">
        {t("lobby.roomTitle", { player })}
      </div>

      <div className="lobby-info-bar">
        <div className="lobby-info-row">
          <span className="lobby-room-code">
            {isCpuMode
              ? t("lobby.roomCodeCpu", { code: roomCode })
              : t("lobby.roomCodeNormal", { code: roomCode })}
          </span>
          <span className="lobby-badge">{t("lobby.meBadge", { player })}</span>
        </div>
        <div className="lobby-info-row">
          <span>
            {t("lobby.oppLabel")}
            {isCpuMode
              ? t("lobby.oppCpuReady", { level: aiLevelLabel })
              : oppJoined
                ? t("lobby.oppJoined")
                : t("lobby.oppWaiting")}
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
            {t("lobby.noteRegisterFirst")}
            <br />
            {t("lobby.noteNoWait")}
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
              {t("lobby.registerTeamBtn")}
            </button>
          </div>
        </>
      ) : (
        myTeam !== null && (
          <>
            <div className="lobby-my-team">
              <p className="lobby-my-team-title">
                {t("lobby.myTeamTitle")}
              </p>
              {myTeam.map((p, i) => (
                <div key={`${p.id ?? p.name}-${i}`} className="lobby-team-row">
                  <span className="lobby-team-label">
                    {i < LEAD_COUNT ? t("entry.slotLead") : t("entry.slotBench")}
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
          {t("lobby.backTitleBtn")}
        </button>
      </div>
    </div>
  );
}
