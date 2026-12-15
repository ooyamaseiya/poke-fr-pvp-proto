// 音声ガイドモジュール：ja の固定ガイダンスは VOICEVOX 生成 wav（/voices/ja/*.wav）で
// 確実に再生する。ja 固定ガイダンスは Web Speech API へのフォールバックを禁止し、
// 再生失敗時は console.error するだけで静かに中止する（policy reject を TTS 読上げに変換しない）。
// en は Web Speech API のみ（locales[lang].voice / voiceDynamic のテキストを読む）
// 自動再生ポリシー対策（iOS / Safari）：未解除時のみ unlockTts() により空文字・
// 非常に短い無音発話を 1 回だけ実行して音声エンジンを起こす
// 全処理は try/catch で囲む：非対応環境・例外・ミュート中は静かに無視する（絶対にアプリをクラッシュさせない）

import jaLocale from "../i18n/locales/ja.json";
import enLocale from "../i18n/locales/en.json";

const LOCALES = { ja: jaLocale, en: enLocale };
const TTS_MUTED_KEY = "pokemon_battle_tts_muted";
const LANG_KEY = "pokemon_battle_lang";

let ttsMuted = false;
try {
  const saved = window.localStorage.getItem(TTS_MUTED_KEY);
  if (saved === "1" || saved === "true") ttsMuted = true;
} catch (e) {
}

// 言語判定は React コンテキストに依存させない（非 React モジュールから呼ばれるため）
function getLang() {
  try {
    const saved = window.localStorage.getItem(LANG_KEY);
    return saved === "en" ? "en" : "ja";
  } catch (e) {
    return "ja";
  }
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

// ja 読み上げ用のローマ字・表記正規化（en では P1/P2 のまま読みたいため非適用）
export function normalizeSpeechText(text) {
  let t = String(text ?? "");
  const REPLACEMENTS = [
    ["P1", "プレイヤー1"],
    ["P2", "プレイヤー2"],
    ["CPU", "コンピューター"],
    ["HP", "エイチピー"],
    ["OK", "オッケー"],
  ];
  for (const [from, to] of REPLACEMENTS) {
    t = t.split(from).join(to);
  }
  t = t.replace(/\s+/g, " ").trim();
  return t;
}

function canSpeak() {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

// 再生中の wav 音声（speakKey 由来）を停止する。
// Audio.play() の rejection は握りつぶして pageerror 化させない
let currentAudioEl = null;
function stopCurrentAudio() {
  if (currentAudioEl) {
    const el = currentAudioEl;
    currentAudioEl = null;
    try {
      el.pause();
      // 次発話で同じファイルの先頭から再生されるよう位置もリセット
      el.currentTime = 0;
    } catch (e) {
    }
  }
}

export function stopSpeaking() {
  stopCurrentAudio();
  if (!canSpeak()) return;
  try {
    window.speechSynthesis.cancel();
  } catch (e) {
  }
}

// interrupt=true のとき cancel() してから新しい発話を再生（連打による渋滞防止）
export function speak(text, { interrupt = true, rate = 1.05, pitch = 1.15 } = {}) {
  if (!canSpeak()) return;
  if (ttsMuted) return;
  const lang = getLang();
  const normalized =
    lang === "ja" ? normalizeSpeechText(text) : String(text ?? "").trim();
  if (!normalized) return;
  try {
    if (interrupt) {
      stopCurrentAudio();
      window.speechSynthesis.cancel();
    }
    const uttr = new SpeechSynthesisUtterance(normalized);
    uttr.lang = lang === "ja" ? "ja-JP" : "en-US";
    uttr.rate = rate;
    uttr.pitch = pitch;
    try {
      const prefix = lang === "ja" ? "ja" : "en";
      const voices = window.speechSynthesis.getVoices();
      const matched = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith(prefix));
      if (matched) uttr.voice = matched;
    } catch (e) {
    }
    window.speechSynthesis.speak(uttr);
  } catch (e) {
  }
}

// ja の固定ガイダンスは voicevox 生成 wav のみで再生する。
// 再生失敗（404・自動再生ブロック等）はログ出力のみで、ja 固定ガイダンスの
// Web Speech API 読上げは行わない（元 TTS の「〜なのだ！」読上げ混入を防止）
export function speakKey(voiceKey, { interrupt = true } = {}) {
  if (ttsMuted) return;
  if (interrupt) stopSpeaking();
  const lang = getLang();
  if (lang === "ja") {
    const src = `/voices/ja/${voiceKey}.wav`;
    const audio = new Audio(src);
    currentAudioEl = audio;
    audio.onended = () => {
      if (currentAudioEl === audio) currentAudioEl = null;
    };
    audio.play().catch((err) => {
      // 自発の pause()（連打・画面遷移）による AbortError は正常停止なのでログしない
      if (currentAudioEl === audio) {
        currentAudioEl = null;
        console.error("[battleTts] voice play failed:", src, err);
      }
    });
    return;
  }
  const text = LOCALES[lang]?.voice?.[voiceKey] ?? jaLocale.voice?.[voiceKey];
  if (text) speak(text, { interrupt });
}

// 動的パラメータ付きテキスト（ポケモン名等）を現在言語の voiceDynamic テンプレートで読み上げる
export function speakDynamic(dynamicKey, params, { interrupt = true, rate = 1.05, pitch = 1.15 } = {}) {
  const lang = getLang();
  const template =
    LOCALES[lang]?.voiceDynamic?.[dynamicKey] ?? jaLocale.voiceDynamic?.[dynamicKey];
  if (!template) return;
  let text = template;
  for (const [name, value] of Object.entries(params ?? {})) {
    text = text.split(`{${name}}`).join(String(value));
  }
  speak(text, { interrupt, rate, pitch });
}

let ttsUnlocked = false;
export function unlockTts() {
  if (ttsUnlocked) return;
  if (!canSpeak()) return;
  ttsUnlocked = true;
  try {
    const uttr = new SpeechSynthesisUtterance("。");
    uttr.lang = "ja-JP";
    uttr.volume = 0;
    uttr.rate = 1;
    window.speechSynthesis.speak(uttr);
  } catch (e) {
  }
}
