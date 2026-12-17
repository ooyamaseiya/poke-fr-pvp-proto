// フェーズ別 BGM 再生モジュール（HTMLAudioElement）：著作権フリーの .mp3 / .wav を public/bgm/ に配置するだけで自動切り替え
// 自動再生ポリシー対策（Safari / スマホ）：NotAllowedError で reject されたら pendingPlay とし、
// window への { once: true } pointerdown / keydown リスナー経由でユーザー操作の瞬間に自動再生
// .mp3 → .wav 自動フォールバック：.mp3 が失敗（404 等）したら .wav を再試行、それも失敗なら未配置とみなして静かに終了
// 世代トークン：オーディオ要素の生成は非同期なので、ロード中の playBgm() の繰り返し呼び出しで
// 二個目の <audio> を作り古い要素が pause されないまま残ると BGM が重なって再生する。
// そこでロード中のトラックを pendingTrack として追跡し、stale な解決の <audio> は破棄して
// 最新世代のみ audioEl に採用する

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
let pendingEl = null;
let pendingTrack = null;
let pendingPlay = false;
let unlockRegistered = false;
let generation = 0;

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

// play() は canplay（デコード成功の確認）の後に呼ぶこと。
// 未配置ファイルを SPA フォールバックで index.html(200) として返す静的サーバーでは、
// 早期 play() が NotAllowedError としてのみ失敗し、Promise が resolved されてしまい
// .mp3→.wav フォールバックが永遠に発火しないため
function loadAndPlay(trackName, ext, { loop, volume, gen }) {
  return new Promise((resolve, reject) => {
    const src = `/bgm/${trackName}.${ext}`;
    const el = new Audio(src);
    el.loop = loop;
    el.volume = volume;
    pendingEl = el;

    let settled = false;
    const settle = (fn) => {
      if (!settled) {
        settled = true;
        fn();
      }
    };
    const onError = () => {
      cleanup();
      settle(() => reject(new Error(`BGM load failed: ${src}`)));
    };
    const onCanPlay = () => {
      cleanup();
      settle(() => {
        el.play()
          .then(() => {
            // 成功時も resolve しないと同 <audio> が未追跡（audioEl null）のまま
            // stopBgm() の到達範囲外となり、BGM が永久再生される
            resolve(el);
          })
          .catch((err) => {
            if (err && err.name === "NotAllowedError") {
              pendingPlay = true;
              registerOneShotUnlock();
              resolve(el);
              return;
            }
            reject(err);
          });
      });
    };
    const cleanup = () => {
      el.removeEventListener("error", onError);
      el.removeEventListener("canplay", onCanPlay);
      if (pendingEl === el) pendingEl = null;
    };

    el.addEventListener("error", onError);
    el.addEventListener("canplay", onCanPlay);

    el.load();
  });
}

function discardEl(el) {
  if (!el) return;
  try {
    el.pause();
    el.currentTime = 0;
    el.src = "";
  } catch (e) {
  }
}

// 再生中・ロード中の <audio> を両方破棄し、世代を上げることで
// in-flight な解決を stale と見なして無視できるようにする
function teardownAudio() {
  discardEl(audioEl);
  discardEl(pendingEl);
  audioEl = null;
  pendingEl = null;
  currentTrack = null;
  pendingTrack = null;
  pendingPlay = false;
  generation += 1;
}

// 最新世代のみ audioEl に採用し、stale な <audio> は即破棄（重なり防止）
function adopt(el, gen, trackName) {
  if (gen !== generation) {
    discardEl(el);
    return;
  }
  audioEl = el;
  currentTrack = trackName;
  pendingTrack = null;
  if (bgmMuted) {
    try {
      el.pause();
    } catch (e) {
    }
  }
}

export function playBgm(trackName, { loop = true, volume = 0.3 } = {}) {
  if (bgmMuted) return;

  // 途切れ防止：同じトラックが既に再生中、またはロード中のまま継続。
  // 再生中の audioEl だけで判定すると、非同期ロード中は audioEl が null のため
  // 繰り返し playBgm() で二個目の <audio> が作られ BGM が重なる
  if (
    (audioEl && currentTrack === trackName) ||
    pendingTrack === trackName
  ) {
    if (audioEl) {
      try {
        audioEl.loop = loop;
        audioEl.volume = volume;
      } catch (e) {
      }
    }
    return;
  }

  teardownAudio();

  const gen = generation;
  pendingTrack = trackName;

  loadAndPlay(trackName, "mp3", { loop, volume, gen })
    .then((el) => adopt(el, gen, trackName))
    .catch(() => {
      if (gen !== generation) return;
      loadAndPlay(trackName, "wav", { loop, volume, gen })
        .then((el) => adopt(el, gen, trackName))
        .catch(() => {
          if (gen !== generation) return;
          audioEl = null;
          currentTrack = null;
          pendingTrack = null;
        });
    });
}

export function stopBgm() {
  teardownAudio();
}

export function cleanupBgm() {
  teardownAudio();
}
