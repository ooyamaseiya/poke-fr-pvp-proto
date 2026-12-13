// フェーズ別 BGM 再生モジュール（HTMLAudioElement）：著作権フリーの .mp3 / .wav を public/bgm/ に配置するだけで自動切り替え
// 自動再生ポリシー対策（Safari / スマホ）：NotAllowedError で reject されたら pendingPlay とし、
// window への { once: true } pointerdown / keydown リスナー経由でユーザー操作の瞬間に自動再生
// .mp3 → .wav 自動フォールバック：.mp3 が失敗（404 等）したら .wav を再試行、それも失敗なら未配置とみなして静かに終了

const BGM_MUTED_KEY = "pokemon_battle_bgm_muted";

let bgmMuted = false;
try {
  const saved = window.localStorage.getItem(BGM_MUTED_KEY);
  if (saved === "1" || saved === "true") bgmMuted = true;
} catch (e) {
}

export function getBgmMuted() {
  return bgmMuted;
}

export function setBgmMuted(muted) {
  bgmMuted = !!muted;
  try {
    window.localStorage.setItem(BGM_MUTED_KEY, bgmMuted ? "1" : "0");
  } catch (e) {
  }
  if (bgmMuted) {
    if (audioEl) {
      try {
        audioEl.pause();
      } catch (e) {
      }
    }
  } else {
    if (currentTrack && audioEl) {
      try {
        audioEl.play().catch(() => {
          pendingPlay = true;
          registerOneShotUnlock();
        });
      } catch (e) {
      }
    }
  }
}

let audioEl = null;
let currentTrack = null;
let pendingPlay = false;
let unlockRegistered = false;

// 自動再生制限：初回の play() 拒否時に、ワンショット pointerdown / keydown
// リスナー経由でユーザー操作の瞬間に pending 再生を開始
function registerOneShotUnlock() {
  if (unlockRegistered) return;
  unlockRegistered = true;
  const handler = () => {
    if (!pendingPlay) return;
    pendingPlay = false;
    if (currentTrack && audioEl) {
      try {
        audioEl.play().catch(() => {
          pendingPlay = false;
        });
      } catch (e) {
      }
    }
  };
  window.addEventListener("pointerdown", handler, { once: true });
  window.addEventListener("keydown", handler, { once: true });
}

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

    el.load();
    el.play().catch((err) => {
      if (err && err.name === "NotAllowedError") {
        cleanup();
        pendingPlay = true;
        registerOneShotUnlock();
        audioEl = el;
        currentTrack = trackName;
        resolve(el);
        return;
      }
      cleanup();
      el.src = "";
      reject(err);
    });
  });
}

function teardownAudio() {
  if (audioEl) {
    try {
      audioEl.pause();
      audioEl.currentTime = 0;
      audioEl.src = "";
    } catch (e) {
    }
    audioEl = null;
  }
  currentTrack = null;
  pendingPlay = false;
}

export function playBgm(trackName, { loop = true, volume = 0.3 } = {}) {
  if (bgmMuted) return;

  // 途切れ防止：同じトラックが既に再生中（または待機中）ならそのまま継続
  if (currentTrack === trackName && audioEl) {
    try {
      audioEl.loop = loop;
      audioEl.volume = volume;
    } catch (e) {
    }
    return;
  }

  teardownAudio();

  loadAndPlay(trackName, "mp3", { loop, volume })
    .then((el) => {
      audioEl = el;
      currentTrack = trackName;
    })
    .catch(() => {
      loadAndPlay(trackName, "wav", { loop, volume })
        .then((el) => {
          audioEl = el;
          currentTrack = trackName;
        })
        .catch(() => {
          audioEl = null;
          currentTrack = null;
        });
    });
}

export function stopBgm() {
  teardownAudio();
}

export function cleanupBgm() {
  teardownAudio();
}
