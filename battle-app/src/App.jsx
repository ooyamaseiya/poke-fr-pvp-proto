import { useState, useCallback, useEffect } from "react";
import EntryScreen from "./components/EntryScreen.jsx";
import HandoverScreen from "./components/HandoverScreen.jsx";
import BattleScreen from "./components/BattleScreen.jsx";
import OnlineLobbyScreen from "./components/OnlineLobbyScreen.jsx";
import OnlineBattleScreen from "./components/OnlineBattleScreen.jsx";
import { playBgm, stopBgm } from "./utils/battleBgm.js";
import { playUiSfx } from "./utils/battleSfx.js";

// モード選択画面（Step Net-2）：オフライン／オンラインの導線
function ModeSelectScreen({ onSelectOffline, onSelectOnline }) {
  return (
    <div className="window">
      <div className="window-title">POKE BATTLE</div>
      <p className="window-subtitle">
        2人で1つのスマホ、
        <br />
        1戦！
      </p>
      <div className="entry-footer">
        <button
          className="btn btn-primary"
          data-sfx="confirm"
          onClick={onSelectOffline}
        >
          1だいで たいせん（オフライン）
        </button>
        <button
          className="btn btn-primary"
          data-sfx="confirm"
          onClick={onSelectOnline}
        >
          2だいで つうしんたいせん（オンライン）
        </button>
      </div>
    </div>
  );
}

// ゲームフェーズ（画面遷移）の管理
// MODE -> ENTRY_P1 -> HANDOVER_TO_P2 -> ENTRY_P2 -> BATTLE
//      -> ONLINE_LOBBY -> ONLINE_BATTLE（Step Net-3：通信対戦）
export default function App() {
  const [phase, setPhase] = useState("MODE");
  const [p1Team, setP1Team] = useState([]);
  const [p2Team, setP2Team] = useState([]);
  const [onlineReady, setOnlineReady] = useState(null);

  const startOffline = useCallback(() => {
    setP1Team([]);
    setP2Team([]);
    setPhase("ENTRY_P1");
  }, []);

  // BGM（Step BGM-1）：タイトル・ロビー・エントリー画面の間、'title' をループ再生
  // バトル画面（BATTLE / ONLINE_BATTLE）へ遷移したときは stopBgm() で終了し、
  // バトル画面側の制御に委ねる。
  useEffect(() => {
    if (phase === "BATTLE" || phase === "ONLINE_BATTLE") {
      stopBgm();
      return;
    }
    playBgm("title", { loop: true });
  }, [phase]);

  const startOnline = useCallback(() => {
    setOnlineReady(null);
    setPhase("ONLINE_LOBBY");
  }, []);

  const confirmP1 = useCallback((team) => {
    setP1Team(team);
    setPhase("HANDOVER_TO_P2");
  }, []);

  const handleHandover = useCallback(() => {
    setPhase("ENTRY_P2");
  }, []);

  const confirmP2 = useCallback((team) => {
    setP2Team(team);
    setPhase("BATTLE");
  }, []);

  const backToTitle = useCallback(() => {
    setPhase("MODE");
  }, []);

  // UI操作SE（Step UI-SFX）：グローバルクリック委譲（Event Delegation）。
  // document レベルで click を捕捉し、操作可能なUI要素なら音色を判定して
  // playUiSfx() を再生する。個別コンポーネントの onClick を触らない。
  useEffect(() => {
    const UI_SFX_TYPES = new Set(["confirm", "cancel", "select", "click"]);
    const handleGlobalClick = (event) => {
      if (!(event.target instanceof Element)) return;
      const el = event.target.closest(
        'button, [role="button"], .battle-card-selectable, .slot-filled, ' +
          'input[type="radio"], input[type="checkbox"], label'
      );
      if (!el) return;
      // 非活性・無効指定の要素は鳴らさない
      if (el.disabled === true) return;
      if (el.getAttribute("aria-disabled") === "true") return;
      if (el.dataset.sfx === "none") return;
      // 音色判定：① data-sfx 指定 → ② カード・スロットクラス → ③ デフォルト click
      const sfxType =
        UI_SFX_TYPES.has(el.dataset.sfx)
          ? el.dataset.sfx
          : el.classList.contains("battle-card-selectable") ||
            el.classList.contains("pokemon-card") ||
            el.classList.contains("slot-filled")
            ? "select"
            : "click";
      playUiSfx(sfxType);
    };
    document.addEventListener("click", handleGlobalClick, { capture: true });
    return () =>
      document.removeEventListener("click", handleGlobalClick, { capture: true });
  }, []);

  // オンライン：両者の準備完了通知（OnlineLobbyScreen のポーリング検知）
  const handleBattleReady = useCallback((payload) => {
    setOnlineReady(payload);
    setPhase("ONLINE_BATTLE");
  }, []);

  let screen;
  switch (phase) {
    case "MODE":
      screen = (
        <ModeSelectScreen
          onSelectOffline={startOffline}
          onSelectOnline={startOnline}
        />
      );
      break;
    case "ENTRY_P1":
      screen = (
        <EntryScreen
          player={1}
          playerColor="#2860d8"
          selected={p1Team}
          onConfirm={confirmP1}
        />
      );
      break;
    case "HANDOVER_TO_P2":
      screen = <HandoverScreen onContinue={handleHandover} />;
      break;
    case "ENTRY_P2":
      screen = (
        <EntryScreen
          player={2}
          playerColor="#d82828"
          selected={p2Team}
          onConfirm={confirmP2}
        />
      );
      break;
    case "BATTLE":
      screen = (
        <BattleScreen p1Team={p1Team} p2Team={p2Team} onBack={backToTitle} />
      );
      break;
    case "ONLINE_LOBBY":
      screen = (
        <OnlineLobbyScreen
          onBack={backToTitle}
          onBattleReady={handleBattleReady}
        />
      );
      break;
    case "ONLINE_BATTLE":
      screen = (
        <OnlineBattleScreen
          roomCode={onlineReady?.roomCode}
          player={onlineReady?.player}
          initialRoomState={onlineReady?.initialRoomState}
          onBack={startOnline}
        />
      );
      break;
    default:
      screen = null;
  }

  return (
    <div
      className={`app-shell ${
        phase === "BATTLE" || phase === "ONLINE_BATTLE"
          ? "app-shell-battle"
          : ""
      }`}
    >
      {screen}
    </div>
  );
}
