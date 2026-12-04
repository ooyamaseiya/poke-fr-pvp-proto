import { useState, useCallback } from "react";
import EntryScreen from "./components/EntryScreen.jsx";
import HandoverScreen from "./components/HandoverScreen.jsx";
import BattleScreen from "./components/BattleScreen.jsx";
import OnlineLobbyScreen from "./components/OnlineLobbyScreen.jsx";
import { LEAD_COUNT } from "./data/pokemonMaster.js";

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
        <button className="btn btn-primary" onClick={onSelectOffline}>
          1だいで たいせん（オフライン）
        </button>
        <button className="btn btn-primary" onClick={onSelectOnline}>
          2だいで つうしんたいせん（オンライン）
        </button>
      </div>
    </div>
  );
}

// オンラインバトル準備完了確認画面（仮）
// Step Net-3 でオンライン対応 BattleScreen を接続するまでの代替画面。
// 2端末間で同期が完了したことを目視確認できる。
function OnlineReadyScreen({
  roomCode,
  player,
  initialRoomState,
  onBackToLobby,
}) {
  const leads = (key) =>
    (initialRoomState?.players?.[key]?.field ?? []).slice(0, LEAD_COUNT);
  return (
    <div className="window">
      <div className="window-title">通信バトル じゅんび かんりょう！</div>
      <p className="window-subtitle">
        ルーム: <b>{roomCode}</b>
      </p>
      <p className="window-subtitle">じぶん: {player}</p>
      <div className="team-panel">
        <div className="team-panel-title">P1 の せんはつ</div>
        {leads("P1").map((p, i) => (
          <p key={`${p.id ?? p.name}-${i}`}>
            {i + 1}: {p.name}
          </p>
        ))}
      </div>
      <div className="team-panel">
        <div className="team-panel-title">P2 の せんはつ</div>
        {leads("P2").map((p, i) => (
          <p key={`${p.id ?? p.name}-${i}`}>
            {i + 1}: {p.name}
          </p>
        ))}
      </div>
      <div className="entry-footer">
        <button className="btn" onClick={onBackToLobby}>
          ロビーへ もどる
        </button>
      </div>
    </div>
  );
}

// ゲームフェーズ（画面遷移）の管理
// MODE -> ENTRY_P1 -> HANDOVER_TO_P2 -> ENTRY_P2 -> BATTLE
//      -> ONLINE_LOBBY -> ONLINE_READY（Step Net-2：通信対戦）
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

  // オンライン：両者の準備完了通知（OnlineLobbyScreen のポーリング検知）
  const handleBattleReady = useCallback((payload) => {
    setOnlineReady(payload);
    setPhase("ONLINE_READY");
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
    case "ONLINE_READY":
      screen = (
        <OnlineReadyScreen
          roomCode={onlineReady?.roomCode}
          player={onlineReady?.player}
          initialRoomState={onlineReady?.initialRoomState}
          onBackToLobby={startOnline}
        />
      );
      break;
    default:
      screen = null;
  }

  return (
    <div className={`app-shell ${phase === "BATTLE" ? "app-shell-battle" : ""}`}>
      {screen}
    </div>
  );
}
