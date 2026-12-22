// 音声ガイドモジュール：固定ガイダンスを VOICEVOX（ずんだもん）生成 wav で再生する。
// ブラウザ標準 TTS は完全に廃止。wav 未生成・404・自動再生ブロック時は
// フォールバックせず console.warn で無音のまま安全に終了する（en にも wav ソースがないため
// 同様に無音で扱う）。
// 全処理は try/catch で囲む：非対応環境・例外・ミュート中は静かに無視する（絶対にアプリをクラッシュさせない）

import { withBase } from "./basePath.js";

const TTS_MUTED_KEY = "pokemon_battle_tts_muted";

let ttsMuted = false;
try {
  const saved = window.localStorage.getItem(TTS_MUTED_KEY);
  if (saved === "1" || saved === "true") ttsMuted = true;
} catch (e) {
}

export function getTtsMuted() {
  return ttsMuted;
}

export function setTtsMuted(muted) {
  ttsMuted = !!muted;
  try {
    window.localStorage.setItem(TTS_MUTED_KEY, ttsMuted ? "1" : "0");
  } catch (e) {
  }
  if (ttsMuted) {
    stopSpeaking();
  }
}

// 単一再生スロット：新シークエンスは旧 Audio を無効化し、旧 onended/onerror の
// 遅延コールバックで旧キューを復活させない（連打・画面遷移の競合防止）
let activeSession = null;

export function stopSpeaking() {
  const session = activeSession;
  activeSession = null;
  if (session) {
    for (const audio of session.audios) {
      try {
        audio.pause();
      } catch (e) {
      }
    }
  }
}

// 複数 WAV を順番に再生する。
// 1 トラックが 404・未生成のときはブラウザ TTS へフォールバックせず警告して
// そのシークエンス全体を安全に終了する
export function playVoiceSequence(paths, { interrupt = true } = {}) {
  if (ttsMuted) return;
  const trackList = (Array.isArray(paths) ? paths : [paths]).filter(
    (p) => typeof p === "string" && p !== "",
  );
  if (trackList.length === 0) return;
  if (interrupt) stopSpeaking();
  const session = { index: 0, audios: [] };
  activeSession = session;

  const playNext = () => {
    if (activeSession !== session) return; // stopSpeaking・新シークエンスで無効化済み
    const src = trackList[session.index];
    if (src === undefined) {
      activeSession = null;
      return;
    }
    session.index += 1;
    const audio = new Audio(src);
    session.audios.push(audio);
    audio.onended = () => {
      if (activeSession === session) playNext();
    };
    audio.onerror = () => {
      if (activeSession !== session) return;
      activeSession = null;
      console.warn("[battleTts] voice wav unavailable:", src);
    };
    audio.play().catch(() => {
      // 自発の pause()（連打・画面遷移）による AbortError は正常停止なのでログしない
      if (activeSession !== session) return;
      activeSession = null;
      console.warn("[battleTts] voice play blocked:", src);
    });
  };
  playNext();
}

const VOICE_BASE = withBase("/voices/ja");

// ja の固定ガイダンスは voicevox 生成 wav のみで再生する。
// 再生失敗（404・自動再生ブロック等）はログ出力のみで Web Speech API 読上げは行わない
export function speakKey(voiceKey, options = {}) {
  playVoiceSequence([`${VOICE_BASE}/${voiceKey}.wav`], options);
}
