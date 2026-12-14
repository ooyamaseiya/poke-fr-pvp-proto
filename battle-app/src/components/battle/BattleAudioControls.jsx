import { useI18n } from "../../i18n/i18n.jsx";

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

export default function BattleAudioControls({
  sfxMuted,
  ttsMuted,
  bgmMuted,
  onToggleSfx,
  onToggleTts,
  onToggleBgm,
}) {
  const { t } = useI18n();
  return (
    <>
      <button
        className="battle-sfx-toggle"
        data-sfx="click"
        onClick={onToggleSfx}
        aria-pressed={sfxMuted}
        title={t("audio.seTitle")}
        style={{ ...TOGGLE_BASE_STYLE, background: sfxMuted ? "#fff" : "#7ad7f0" }}
      >
        {sfxMuted ? t("audio.seOff") : t("audio.seOn")}
      </button>
      <button
        className="battle-sfx-toggle"
        data-sfx="click"
        onClick={onToggleTts}
        aria-pressed={ttsMuted}
        title={t("audio.voiceTitle")}
        style={{ ...TOGGLE_BASE_STYLE, background: ttsMuted ? "#fff" : "#a7e6a0" }}
      >
        {ttsMuted ? t("audio.voiceOff") : t("audio.voiceOn")}
      </button>
      <button
        className="battle-sfx-toggle"
        data-sfx="click"
        onClick={onToggleBgm}
        aria-pressed={bgmMuted}
        title={t("audio.bgmTitle")}
        style={{ ...TOGGLE_BASE_STYLE, background: bgmMuted ? "#fff" : "#f0c87a" }}
      >
        {bgmMuted ? t("audio.bgmOff") : t("audio.bgmOn")}
      </button>
    </>
  );
}
