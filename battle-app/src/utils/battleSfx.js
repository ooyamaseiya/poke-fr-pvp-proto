// 金銀風 8bit 効果音モジュール（Web Audio API）：外部音声ファイル（.mp3 / .wav）不使用
// 自動再生ポリシー対策：AudioContext は遅延生成、suspended なら resume()、
// 非対応環境・例外時は null を返し静かに無視する（絶対にアプリをクラッシュさせない）
// 音量は MASTER_GAIN で控えめに抑え、各音の終わりに短いエンベロープをかけてプチノイズを防止する

let audioCtx = null;

let isMuted = false;

try {
  const saved = window.localStorage.getItem("sfxMuted");
  if (saved === "1" || saved === "true") isMuted = true;
} catch (e) {
}

function getAudioContext() {
  try {
    if (!audioCtx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return null;
      audioCtx = new Ctor();
    }
    if (audioCtx.state === "suspended") {
      Promise.resolve(audioCtx.resume()).catch(() => {});
    }
    if (audioCtx.state === "closed") return null;
    return audioCtx;
  } catch (e) {
    audioCtx = null;
    return null;
  }
}

export function setSfxMuted(muted) {
  isMuted = !!muted;
  try {
    window.localStorage.setItem("sfxMuted", isMuted ? "1" : "0");
  } catch (e) {
  }
}

export function getSfxMuted() {
  return isMuted;
}

const MASTER_GAIN = 0.15;

let noiseBuffer = null;
function getNoiseBuffer(ctx) {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) return noiseBuffer;
  const length = Math.max(1, Math.floor(ctx.sampleRate * 0.3));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  noiseBuffer = buffer;
  return buffer;
}

// type: 'square' | 'triangle' 等 / from・to: 周波数 / start: 開始オフセット(sec)
// duration: 長さ(sec) / gain: 相対音量（0〜1）
function playTone(ctx, { type, from, to, start, duration, gain = 1 }) {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  const t0 = ctx.currentTime + start;
  const t1 = t0 + duration;
  osc.frequency.setValueAtTime(Math.max(1, from), t0);
  if (to !== from) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), t1);
  }
  g.gain.setValueAtTime(Math.max(0.0001, gain * MASTER_GAIN), t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t1);
  osc.connect(g).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t1);
}

function playNoise(ctx, { start = 0, duration, gain = 0.5, lowpass = null }) {
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  const g = ctx.createGain();
  const t0 = ctx.currentTime + start;
  const t1 = t0 + duration;
  g.gain.setValueAtTime(Math.max(0.0001, gain * MASTER_GAIN), t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t1);
  let node = src;
  if (lowpass) {
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = lowpass;
    src.connect(filter);
    node = filter;
  }
  node.connect(g).connect(ctx.destination);
  src.start(t0);
  src.stop(t1);
}

// 内部共通ガード：ミュート中・非対応環境は無視、例外はすべて吞んでクラッシュさせない
function withCtx(fn) {
  if (isMuted) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    fn(ctx);
  } catch (e) {
    // 例外は無視（アプリをクラッシュさせない）
  }
}

export function playCutInSfx() {
  withCtx((ctx) => {
    const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 E5 G5 C6
    const step = 0.09; // 約350ms / 4
    notes.forEach((freq, i) => {
      playTone(ctx, {
        type: "square",
        from: freq,
        to: freq,
        start: i * step,
        duration: 0.12,
        gain: 0.9,
      });
    });
    playNoise(ctx, { start: 0, duration: 0.18, gain: 0.5, lowpass: 3000 });
  });
}

// SE プリセットID（sfxAttackId）が指定されていれば優先再生し、
// 未指定（空文字・"default"）なら分類自動ロジックにフォールバックする
export function playAttackSfx(moveCategory, sfxAttackId = "") {
  withCtx((ctx) => {
    const preset =
      typeof sfxAttackId === "string" ? sfxAttackId.trim() : "";
    if (preset !== "" && preset !== "default") {
      switch (preset) {
        case "slash_sharp": {
          playTone(ctx, { type: "square", from: 1400, to: 200, start: 0, duration: 0.08, gain: 1 });
          playNoise(ctx, { start: 0, duration: 0.06, gain: 0.4, lowpass: 4000 });
          return;
        }
        case "beam_laser": {
          playTone(ctx, { type: "square", from: 300, to: 2400, start: 0, duration: 0.4, gain: 0.9 });
          return;
        }
        case "blizzard_wind": {
          playNoise(ctx, { start: 0, duration: 0.7, gain: 0.7, lowpass: 2200 });
          playTone(ctx, { type: "triangle", from: 330, to: 220, start: 0.1, duration: 0.5, gain: 0.3 });
          return;
        }
        case "fire_roar": {
          playNoise(ctx, { start: 0, duration: 0.5, gain: 0.8, lowpass: 400 });
          playTone(ctx, { type: "triangle", from: 220, to: 60, start: 0, duration: 0.5, gain: 0.9 });
          return;
        }
        case "thunder_zap": {
          const notes = [660, 990, 1320, 1760, 1980];
          notes.forEach((freq, i) => {
            playTone(ctx, { type: "square", from: freq, to: freq, start: i * 0.045, duration: 0.05, gain: 0.8 });
          });
          playNoise(ctx, { start: 0, duration: 0.1, gain: 0.4, lowpass: 3000 });
          return;
        }
        case "aura_chime": {
          const notes = [523.25, 659.25, 783.99, 1046.5];
          notes.forEach((freq, i) => {
            playTone(ctx, { type: "triangle", from: freq, to: freq, start: i * 0.06, duration: 0.28, gain: 0.8 });
          });
          return;
        }
        default:
          break;
      }
    }
    if (moveCategory === "特殊") {
      playTone(ctx, {
        type: "square",
        from: 880,
        to: 320,
        start: 0,
        duration: 0.18,
        gain: 1,
      });
    } else if (moveCategory === "変化") {
      playTone(ctx, {
        type: "triangle",
        from: 440,
        to: 660,
        start: 0,
        duration: 0.11,
        gain: 0.9,
      });
      playTone(ctx, {
        type: "triangle",
        from: 660,
        to: 880,
        start: 0.11,
        duration: 0.11,
        gain: 0.9,
      });
    } else {
      playNoise(ctx, { start: 0, duration: 0.1, gain: 0.6, lowpass: 1500 });
      playTone(ctx, {
        type: "square",
        from: 260,
        to: 110,
        start: 0,
        duration: 0.14,
        gain: 1,
      });
    }
  });
}

// SE プリセットID（sfxHitId）が指定されていれば優先再生し、
// 未指定（空文字・"default"）なら相性自動ロジックにフォールバックする
export function playHitSfx(effectiveness, sfxHitId = "") {
  withCtx((ctx) => {
    const preset =
      typeof sfxHitId === "string" ? sfxHitId.trim() : "";
    if (preset !== "" && preset !== "default") {
      switch (preset) {
        case "impact_heavy": {
          playTone(ctx, { type: "square", from: 120, to: 40, start: 0, duration: 0.2, gain: 1 });
          playNoise(ctx, { start: 0, duration: 0.15, gain: 0.8, lowpass: 500 });
          return;
        }
        case "ice_shatter": {
          playNoise(ctx, { start: 0, duration: 0.1, gain: 0.6, lowpass: 6000 });
          playTone(ctx, { type: "square", from: 2200, to: 900, start: 0, duration: 0.15, gain: 0.8 });
          playTone(ctx, { type: "square", from: 1800, to: 1400, start: 0.12, duration: 0.12, gain: 0.7 });
          return;
        }
        case "explosion_boom": {
          playNoise(ctx, { start: 0, duration: 0.5, gain: 1, lowpass: 150 });
          playTone(ctx, { type: "square", from: 90, to: 40, start: 0, duration: 0.45, gain: 0.9 });
          return;
        }
        default:
          break;
      }
    }
    if (effectiveness > 1) {
      playNoise(ctx, { start: 0, duration: 0.12, gain: 0.8, lowpass: 2500 });
      playTone(ctx, {
        type: "square",
        from: 600,
        to: 300,
        start: 0,
        duration: 0.12,
        gain: 1,
      });
      playTone(ctx, {
        type: "square",
        from: 500,
        to: 250,
        start: 0.13,
        duration: 0.13,
        gain: 1,
      });
    } else if (effectiveness < 1) {
      playTone(ctx, {
        type: "triangle",
        from: 180,
        to: 120,
        start: 0,
        duration: 0.13,
        gain: 0.8,
      });
    } else {
      playNoise(ctx, { start: 0, duration: 0.08, gain: 0.4, lowpass: 2000 });
      playTone(ctx, {
        type: "square",
        from: 330,
        to: 180,
        start: 0,
        duration: 0.14,
        gain: 0.9,
      });
    }
  });
}

export function playFaintSfx() {
  withCtx((ctx) => {
    playTone(ctx, {
      type: "square",
      from: 440,
      to: 110,
      start: 0,
      duration: 0.38,
      gain: 0.9,
    });
  });
}

// UI 操作SE（ボタンタップ等のフィードバック用）：
// 音量は絶対値 0.08〜0.12 程度（MASTER_GAIN 乗算は使わず、BGM・バトルSEに邪魔にならない）
// クリックノイズ（プチッ）防止：開始は gain.setValueAtTime(peak, t0)（0 から急上昇させない）、
// 終了は 0.001 まで減衰して osc.stop()（減衰が終わった時刻に停止）

function playUiTone(ctx, { type, from, to, start = 0, duration, freqDuration = duration, peakGain }) {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  const t0 = ctx.currentTime + start;
  const t1 = t0 + duration;
  const tFreq = t0 + Math.min(freqDuration, duration);
  osc.frequency.setValueAtTime(Math.max(1, from), t0);
  if (to !== from) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), tFreq);
  }
  g.gain.setValueAtTime(Math.max(0.001, peakGain), t0);
  g.gain.exponentialRampToValueAtTime(0.001, t1);
  osc.connect(g).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t1);
}

// type: 'click' | 'confirm' | 'cancel' | 'select'
export function playUiSfx(type = "click") {
  withCtx((ctx) => {
    switch (type) {
      case "confirm":
        playUiTone(ctx, { type: "square", from: 880, to: 880, start: 0, duration: 0.05, peakGain: 0.1 });
        playUiTone(ctx, { type: "square", from: 1320, to: 1320, start: 0.05, duration: 0.09, peakGain: 0.1 });
        break;
      case "cancel":
        playUiTone(ctx, { type: "triangle", from: 440, to: 260, start: 0, duration: 0.09, peakGain: 0.1 });
        break;
      case "select":
        playUiTone(ctx, { type: "square", from: 523, to: 784, start: 0, duration: 0.07, freqDuration: 0.05, peakGain: 0.08 });
        break;
      case "click":
      default:
        playUiTone(ctx, { type: "square", from: 660, to: 880, start: 0, duration: 0.06, freqDuration: 0.04, peakGain: 0.08 });
        break;
    }
  });
}
