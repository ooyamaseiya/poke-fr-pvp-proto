const TOGGLE_BASE_STYLE = {
  fontFamily: "inherit",
  fontSize: "11px",
  fontWeight: "bold",
  color: "var(--ink)",
  border: "2px solid var(--ink)",
  boxShadow: "2px 2px 0 var(--ink)",
  padding: "2px 8px",
  cursor: "pointer",
  lineHeight: 1.2,
};

// ヘッダー用 SFX / 音声ガイド / BGM ミュート切替ボタン群
export default function BattleAudioControls({
  sfxMuted,
  ttsMuted,
  bgmMuted,
  onToggleSfx,
  onToggleTts,
  onToggleBgm,
}) {
  return (
    <>
      <button
        className="battle-sfx-toggle"
        data-sfx="click"
        onClick={onToggleSfx}
        aria-pressed={sfxMuted}
        title="効果音 ON/OFF"
        style={{ ...TOGGLE_BASE_STYLE, background: sfxMuted ? "#fff" : "#7ad7f0" }}
      >
        {sfxMuted ? "🔇 SE: OFF" : "🔊 SE: ON"}
      </button>
      <button
        className="battle-sfx-toggle"
        data-sfx="click"
        onClick={onToggleTts}
        aria-pressed={ttsMuted}
        title="音声ガイド ON/OFF"
        style={{ ...TOGGLE_BASE_STYLE, background: ttsMuted ? "#fff" : "#a7e6a0" }}
      >
        {ttsMuted ? "🔇 こえ: OFF" : "🗣️ こえ: ON"}
      </button>
      <button
        className="battle-sfx-toggle"
        data-sfx="click"
        onClick={onToggleBgm}
        aria-pressed={bgmMuted}
        title="BGM ON/OFF"
        style={{ ...TOGGLE_BASE_STYLE, background: bgmMuted ? "#fff" : "#f0c87a" }}
      >
        {bgmMuted ? "🔇 BGM: OFF" : "🎵 BGM: ON"}
      </button>
    </>
  );
}
