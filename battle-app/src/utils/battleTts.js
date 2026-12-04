// ===== Step TTS-1: Web Speech API 音声ガイドモジュール =====
// 外部ライブラリ・音声ファイル不使用：ブラウザ標準の window.speechSynthesis /
// SpeechSynthesisUtterance のみを使う。
//
// ブラウザの自動再生ポリシー（iOS / Safari 等）対策：
//   - unlockTts() を最初のボタンタップ時などに呼ぶと、未解除時のみ
//     空文字・ごく短い無音発話を 1 回だけ実行して音声エンジンを起こす。
//
// 全処理は try/catch で安全に囲む。非対応環境・例外・ミュート中は静かに無視する
// （絶対にアプリをクラッシュさせない）。

// ---- ① ミュート状態管理 ----

// localStorage キー（デフォルトは false ＝ 音声 ON）
const TTS_MUTED_KEY = "pokemon_battle_tts_muted";

// ミュート状態（初期値 false。localStorage から復元を試みる）
let ttsMuted = false;
try {
  const saved = window.localStorage.getItem(TTS_MUTED_KEY);
  if (saved === "1" || saved === "true") ttsMuted = true;
} catch (e) {
  // localStorage 非対応（Privateモード等）は無視
}

export function getTtsMuted() {
  return ttsMuted;
}

// ミュート状態の setter：現在再生中の音声を即座に停止する
export function setTtsMuted(muted) {
  ttsMuted = !!muted;
  try {
    window.localStorage.setItem(TTS_MUTED_KEY, ttsMuted ? "1" : "0");
  } catch (e) {
    // localStorage 非対応は無視
  }
  if (ttsMuted) {
    stopSpeaking();
  }
}

// ---- ② 読み上げテキストの簡易整形 ----

// 画面の分かち書きや英字略称が不自然に読まれないよう、読み上げ前に軽く整形する。
//  - P1 → プレイヤー1 / P2 → プレイヤー2 / CPU → コンピューター /
//        HP → エイチピー / OK → オッケー
//  - 連続する空白を短い区切りに整える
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

// ---- ③ 発話・停止・ロック解除関数 ----

// speechSynthesis が利用可能かどうか（SSR 等非 browser 環境で安全に判定）
function canSpeak() {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

// 発話：interrupt=true のとき cancel() してから新しい発話を再生（連打による渋滞防止）
// rate / pitch は少し高めで元気な声。例外・非対応環境・ミュート中は静かに無視する。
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
      // getVoices 失敗は無視（デフォルト音声で再生）
    }
    window.speechSynthesis.speak(uttr);
  } catch (e) {
    // 例外は無視（アプリをクラッシュさせない）
  }
}

// 停止：cancel() を安全に呼び出す（画面アンマウント時のクリーンアップ用）
export function stopSpeaking() {
  if (!canSpeak()) return;
  try {
    window.speechSynthesis.cancel();
  } catch (e) {
    // 例外は無視
  }
}

// iOS / Safari の自動再生制限対策：
// 最初のボタンタップ時などに呼び出すと、未解除時のみ空文字・
// 非常に短い無音発話を 1 回だけ実行して音声エンジンを起こす。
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
    // 例外は無視
  }
}
