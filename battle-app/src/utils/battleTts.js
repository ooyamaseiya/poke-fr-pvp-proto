// 音声ガイドモジュール：ja の固定ガイダンスは VOICEVOX 生成 wav（/voices/ja/*.wav）を
// 優先再生し、ファイル欠如・再生失敗時は Web Speech API にフォールバック。
// en などは Web Speech API のみ（locales[lang].voice / voiceDynamic のテキストを読む）。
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

// ja の固定ガイダンスは voicevox 生成 wav を優先再生、失敗時は ja テキストの TTS にフォールバック。
// en などの非 ja 言語は locales[lang].voice のテキストを Web Speech API で読む
export function speakKey(voiceKey, { interrupt = true } = {}) {
  if (ttsMuted) return;
  if (interrupt) stopSpeaking();
  const lang = getLang();
  if (lang === "ja") {
    const audio = new Audio(`/voices/ja/${voiceKey}.wav`);
    currentAudioEl = audio;
    audio.onended = () => {
      if (currentAudioEl === audio) currentAudioEl = null;
    };
    // ファイル欠如・自動再生ブロック等で play() が拒否されても pageerror 化させず TTS 補完
    audio.play().catch(() => {
      if (currentAudioEl === audio) currentAudioEl = null;
      const text = jaLocale.voice?.[voiceKey];
      if (text) speak(text);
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
