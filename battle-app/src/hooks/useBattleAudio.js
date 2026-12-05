import { useCallback, useState } from "react";
import { getSfxMuted, setSfxMuted } from "../utils/battleSfx.js";
import { getTtsMuted, setTtsMuted } from "../utils/battleTts.js";
import { getBgmMuted, setBgmMuted } from "../utils/battleBgm.js";

// SFX / 音声ガイド(TTS) / BGM のミュート状態とトグルを一元管理するフック
export function useBattleAudio() {
  const [sfxMuted, setSfxMutedState] = useState(getSfxMuted);
  const [ttsMuted, setTtsMutedState] = useState(getTtsMuted);
  const [bgmMuted, setBgmMutedState] = useState(getBgmMuted);

  const toggleSfx = useCallback(() => {
    setSfxMutedState((prev) => {
      const next = !prev;
      setSfxMuted(next);
      return next;
    });
  }, []);

  const toggleTts = useCallback(() => {
    setTtsMutedState((prev) => {
      const next = !prev;
      setTtsMuted(next);
      return next;
    });
  }, []);

  const toggleBgm = useCallback(() => {
    setBgmMutedState((prev) => {
      const next = !prev;
      setBgmMuted(next);
      return next;
    });
  }, []);

  return {
    sfxMuted,
    ttsMuted,
    bgmMuted,
    toggleSfx,
    toggleTts,
    toggleBgm,
  };
}
