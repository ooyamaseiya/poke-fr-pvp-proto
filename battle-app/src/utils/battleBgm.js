// ===== Step BGM-1: フェーズ別 BGM 再生モジュール（HTMLAudioElement）=====
// 著作権フリーの .mp3 / .wav ファイルを public/bgm/ に配置するだけで、
// ゲームのフェーズごとに BGM が自動切り替え再生される。
//
// ブラウザの自動再生ポリシー（Safari / スマホ）対策：
//   - audio.play() が NotAllowedError で reject された場合、pendingPlay = true として記憶
//   - window に { once: true } の pointerdown / keydown リスナーを 1 回だけ登録し、
//     ユーザーが画面をタップ・クリックした瞬間に自動で再生を開始
//
// .mp3 → .wav 自動フォールバック：
//   - まず /bgm/<track>.mp3 で再生を試みる
//   - error イベント（404 等）が発生したら /bgm/<track>.wav に切り替えて再試行
//   - .wav も失敗した場合は、そのトラックは未配置とみなして静かに終了
//
// 全処理は try/catch で安全に囲む。ファイル未配置時は静かに無音で動作し続ける
// （絶対にコンソールに未処理エラーを出さない）。

// ---- ① ミュート状態管理 ----

// localStorage キー（デフォルトは false ＝ BGM ON）
const BGM_MUTED_KEY = "pokemon_battle_bgm_muted";

// ミュート状態（初期値 false。localStorage から復元を試みる）
let bgmMuted = false;
try {
  const saved = window.localStorage.getItem(BGM_MUTED_KEY);
  if (saved === "1" || saved === "true") bgmMuted = true;
} catch (e) {
  // localStorage 非対応（Privateモード等）は無視
}

export function getBgmMuted() {
  return bgmMuted;
}

// ミュート状態の setter：再生中の Audio を即座に停止 / 再開
export function setBgmMuted(muted) {
  bgmMuted = !!muted;
  try {
    window.localStorage.setItem(BGM_MUTED_KEY, bgmMuted ? "1" : "0");
  } catch (e) {
    // localStorage 非対応は無視
  }
  if (bgmMuted) {
    // 再生中の Audio を即座に停止
    if (audioEl) {
      try {
        audioEl.pause();
      } catch (e) {
        // 例外は無視
      }
    }
  } else {
    // ミュート解除：現在指定されているトラックがあれば再生を再開
    if (currentTrack && audioEl) {
      try {
        audioEl.play().catch(() => {
          // 再開失敗（自動再生制限等）：pendingPlay として記憶
          pendingPlay = true;
          registerOneShotUnlock();
        });
      } catch (e) {
        // 例外は無視
      }
    }
  }
}

// ---- ② 再生・切替・停止 ----

// 現在の Audio 要素（シングルトン：1 つしか持たない）
let audioEl = null;
// 現在再生中（または待機中）のトラック名（null = 未再生）
let currentTrack = null;
// 自動再生制限で play() が拒否されたときのフラグ
let pendingPlay = false;
// 1 回だけ再生する unlock リスナーが登録済みフラグ
let unlockRegistered = false;

// ブラウザ自動再生制限対策：
// 初回の play() 拒否時に window へ { once: true } の
// pointerdown / keydown リスナーを 1 回だけ登録し、
// ユーザー操作の瞬間に pending の再生を開始する。
function registerOneShotUnlock() {
  if (unlockRegistered) return;
  unlockRegistered = true;
  const handler = () => {
    if (!pendingPlay) return;
    pendingPlay = false;
    if (currentTrack && audioEl) {
      try {
        audioEl.play().catch(() => {
          // 再拒授：もう何もしない（無限ループ防止）
          pendingPlay = false;
        });
      } catch (e) {
        // 例外は無視
      }
    }
  };
  window.addEventListener("pointerdown", handler, { once: true });
  window.addEventListener("keydown", handler, { once: true });
}

// 内部的に Audio 要素を生成・設定する
// ext: 'mp3' | 'wav'
// 成功したら resolve、失敗したら reject
function loadAndPlay(trackName, ext, { loop, volume }) {
  return new Promise((resolve, reject) => {
    const src = `/bgm/${trackName}.${ext}`;
    const el = new Audio(src);
    el.loop = loop;
    el.volume = volume;

    const onError = () => {
      cleanup();
      reject(new Error(`BGM load failed: ${src}`));
    };
    const onCanPlay = () => {
      cleanup();
      resolve(el);
    };
    const cleanup = () => {
      el.removeEventListener("error", onError);
      el.removeEventListener("canplay", onCanPlay);
    };

    el.addEventListener("error", onError);
    el.addEventListener("canplay", onCanPlay);

    // 読み込みを開始（canplay が発火するまで待たないで play() も呼ぶ）
    el.load();
    el.play().catch((err) => {
      // NotAllowedError（自動再生制限）：pendingPlay として記憶
      if (err && err.name === "NotAllowedError") {
        cleanup();
        pendingPlay = true;
        registerOneShotUnlock();
        // 解決はしない（reject でもない）：pending 状態
        // el を保持しておき、unlock 時に play() を再開する
        audioEl = el;
        currentTrack = trackName;
        resolve(el);
        return;
      }
      // その他のエラー（404 等）：フォールバック用 reject
      cleanup();
      el.src = "";
      reject(err);
    });
  });
}

// 前の Audio を停止して破棄する
function teardownAudio() {
  if (audioEl) {
    try {
      audioEl.pause();
      audioEl.currentTime = 0;
      audioEl.src = "";
    } catch (e) {
      // 例外は無視
    }
    audioEl = null;
  }
  currentTrack = null;
  pendingPlay = false;
}

// 指定トラックの再生（.mp3 → .wav フォールバック付き）
export function playBgm(trackName, { loop = true, volume = 0.3 } = {}) {
  // ミュート中は再生しない
  if (bgmMuted) return;

  // 途切れ防止：同じトラックが既に再生中（または待機中）ならそのまま継続
  if (currentTrack === trackName && audioEl) {
    // loop / volume の変更は反映
    try {
      audioEl.loop = loop;
      audioEl.volume = volume;
    } catch (e) {
      // 例外は無視
    }
    return;
  }

  // 前のトラックを停止
  teardownAudio();

  // .mp3 をまず試行
  loadAndPlay(trackName, "mp3", { loop, volume })
    .then((el) => {
      audioEl = el;
      currentTrack = trackName;
    })
    .catch(() => {
      // .mp3 が見つからない・読み込めない：.wav にフォールバック
      loadAndPlay(trackName, "wav", { loop, volume })
        .then((el) => {
          audioEl = el;
          currentTrack = trackName;
        })
        .catch(() => {
          // .wav も失敗：未配置とみなして静かに終了
          // （無限ループさせない）
          audioEl = null;
          currentTrack = null;
        });
    });
}

// 再生中の Audio を停止し、currentTrack を null に戻す
export function stopBgm() {
  teardownAudio();
}

// アンマウント時等のクリーンアップ用（stopBgm と同じ処理）
export function cleanupBgm() {
  teardownAudio();
}
