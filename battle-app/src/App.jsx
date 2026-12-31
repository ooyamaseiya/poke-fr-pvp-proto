import { useState, useCallback, useEffect } from "react";
import OnlineLobbyScreen from "./components/OnlineLobbyScreen.jsx";
import OnlineBattleScreen from "./components/OnlineBattleScreen.jsx";
import { useI18n } from "./i18n/i18n.jsx";
import { playBgm } from "./utils/battleBgm.js";
import { playUiSfx } from "./utils/battleSfx.js";

function ModeSelectScreen({ onSelectOnline, onSelectCpu }) {
  const { lang, setLang, t } = useI18n();
  return (
    <div className="window">
      <div className="window-title">{t("app.title")}</div>
      <p className="window-subtitle">
        {t("app.subtitleLine1")}
        <br />
        {t("app.subtitleLine2")}
      </p>
      <div className="entry-footer">
        <button
          className="btn btn-primary"
          data-sfx="confirm"
          onClick={onSelectOnline}
        >
          {t("app.modeOnline")}
        </button>
        <button
          className="btn btn-primary"
          data-sfx="confirm"
          onClick={onSelectCpu}
        >
          {t("app.modeCpu")}
        </button>
      </div>
      <div className="lang-switch">
        <button
          className="btn lang-switch-btn"
          data-sfx="click"
          onClick={() => setLang(lang === "ja" ? "en" : "ja")}
          aria-pressed={lang === "en"}
        >
          日本語 / English
        </button>
      </div>
      <p className="app-credit">{t("app.credit")}</p>
    </div>
  );
}

export default function App() {
  const [phase, setPhase] = useState("MODE");
  const [onlineReady, setOnlineReady] = useState(null);

  // BGM：タイトル・ロビー・エントリー画面の間は 'title' をループ再生。
  // バトル画面は自身のマウント effect で playBgm("battle") して自前で引き継ぐ。
  // ここでは stopBgm() しないこと：子 effect が親 effect より先に実行されるため、
  // 呼び出すとバトル画面が立ち上げたばかりの battle BGM を teardown してしまう
  useEffect(() => {
    if (phase === "ONLINE_BATTLE") return;
    playBgm("title", { loop: true });
  }, [phase]);

  const startOnline = useCallback(() => {
    setOnlineReady(null);
    setPhase("ONLINE_LOBBY");
  }, []);

  const startCpu = useCallback(() => {
    setOnlineReady(null);
    setPhase("CPU_LOBBY");
  }, []);

  const backToTitle = useCallback(() => {
    setPhase("MODE");
  }, []);

  // UI操作SE：グローバルクリック委譲（Event Delegation）。
  // document レベルで click を捕捉して音色を判定し playUiSfx() を再生（個別コンポーネントの onClick を触らない）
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

  const handleBattleReady = useCallback((payload) => {
    setOnlineReady(payload);
    setPhase("ONLINE_BATTLE");
  }, []);

  let screen;
  switch (phase) {
    case "MODE":
      screen = (
        <ModeSelectScreen
          onSelectOnline={startOnline}
          onSelectCpu={startCpu}
        />
      );
      break;
    case "CPU_LOBBY":
      screen = (
        <OnlineLobbyScreen
          mode="cpu"
          onBack={backToTitle}
          onBattleReady={handleBattleReady}
        />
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
        phase === "ONLINE_BATTLE" ? "app-shell-battle" : ""
      }`}
    >
      {screen}
    </div>
  );
}
