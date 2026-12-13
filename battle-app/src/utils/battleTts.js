// Web Speech API 音声ガイドモジュール：外部ライブラリ・音声ファイル不使用
// 自動再生ポリシー対策（iOS / Safari）：未解除時のみ unlockTts() により空文字・
// 非常に短い無音発話を 1 回だけ実行して音声エンジンを起こす
// 全処理は try/catch で囲む：非対応環境・例外・ミュート中は静かに無視する（絶対にアプリをクラッシュさせない）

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

// interrupt=true のとき cancel() してから新しい発話を再生（連打による渋滞防止）
export function speak(text, { interrupt = true, rate = 1.05, pitch = 1.15 } = {}) {
  if (!canSpeak()) return;
  if (ttsMuted) return;
  const normalized = normalizeSpeechText(text);
  if (!normalized) return;
  try {
    if (interrupt) {
      window.speechSynthesis.cancel();
    }
    const uttr = new SpeechSynthesisUtterance(normalized);
    uttr.lang = "ja-JP";
    uttr.rate = rate;
    uttr.pitch = pitch;
    try {
      const voices = window.speechSynthesis.getVoices();
      const jaVoice = voices.find(
        (v) => v.lang && v.lang.toLowerCase().startsWith("ja")
      );
      if (jaVoice) uttr.voice = jaVoice;
    } catch (e) {
    }
    window.speechSynthesis.speak(uttr);
  } catch (e) {
  }
}

export function stopSpeaking() {
  if (!canSpeak()) return;
  try {
    window.speechSynthesis.cancel();
  } catch (e) {
  }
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
