// ===== Step UI-4: 金銀風 8bit 効果音モジュール（Web Audio API）=====
// 外部音声ファイル（.mp3 / .wav）不使用：矩形波・三角波・ホワイトノイズのみで生成。
//
// ブラウザの自動再生ポリシー（Autoplay Policy）対策：
//   - AudioContext は遅延生成（初回再生呼び出し時）
//   - state === 'suspended' なら resume() を試みる
//   - 非対応環境・例外時は null を返し、静かに無視する（絶対にアプリをクラッシュさせない）
//
// 音量は MASTER_GAIN（0.12〜0.18）で控えめに抑え、各音の終わりに
// exponentialRampToValueAtTime の短いエンベロープをかけてプチノイズを防止する。

// ---- ① AudioContext 管理とミュート制御 ----

let audioCtx = null;

// ミュート状態（初期値 false。localStorage に保存・復元してもよい）
let isMuted = false;

// 初期化時に localStorage からの復元を試みる（非対応環境は無視）
try {
  const saved = window.localStorage.getItem("sfxMuted");
  if (saved === "1" || saved === "true") isMuted = true;
} catch (e) {
  // localStorage 非対応（Privateモード等）は無視
}

// AudioContext を遅延生成。未作成なら生成、suspended なら resume()。
// 非対応環境・例外時は null を返して静かに無視する。
function getAudioContext() {
  try {
    if (!audioCtx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return null;
      audioCtx = new Ctor();
    }
    if (audioCtx.state === "suspended") {
      // resume は Promise だが失敗しても問題ない（catch で無視）
      Promise.resolve(audioCtx.resume()).catch(() => {});
    }
    if (audioCtx.state === "closed") return null;
    return audioCtx;
  } catch (e) {
    audioCtx = null;
    return null;
  }
}

// ミュート状態の setter / getter
export function setSfxMuted(muted) {
  isMuted = !!muted;
  try {
    window.localStorage.setItem("sfxMuted", isMuted ? "1" : "0");
  } catch (e) {
    // localStorage 非対応は無視
  }
}

export function getSfxMuted() {
  return isMuted;
}

// ---- ② 音響ヘルパー（すべて音量控えめ・クリッピング防止）----

// マスターゲイン（控えめ：0.15）
const MASTER_GAIN = 0.15;

// ホワイトノイズバッファ（サンプルレートごとに 1 回だけキャッシュ）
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

// オシレーター1本を鳴らす（エンベロープ付き：プチノイズ防止）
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

// ホワイトノイズを鳴らす（エンベロープ付き）
// lowpass: 低域フィルタ周波数（Hz、指定時だけ適用）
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

// ---- ③ 6 種類の 8bit 効果音 ----

// 1) playCutInSfx()（特殊技カットイン）
// 矩形波の低音から高音へ駆け上がるアルペジオ（C5 → E5 → G5 → C6、約350ms）
// ＋ 短いノイズフラッシュ。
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

// 2) playAttackSfx(moveCategory, sfxAttackId)（攻撃発動・effect フェーズ開始時）
// 技登録コンソール（Step 3）の SE プリセットID が指定されていれば優先再生し、
// 未指定（空文字・"default"）なら従来の分類自動ロジックにフォールバックする。
//
// プリセット辞書（sfxAttackId）：
//   default      分類自動（特殊：矩形波スイープ 880→320Hz / 物理：ノイズ+矩形波 260→110Hz / 変化：三角波上昇）
//   slash_sharp  鋭い斬撃（高域矩形波の急降下 + 短ノイズ）
//   beam_laser   高音スイープ（矩形波 300→2400Hz の上昇ビーム）
//   blizzard_wind ホワイトノイズ吹雪（低域フィルタの長いノイズ風切り音）
//   fire_roar    低域ノイズ＋下降波（低域フィルタノイズ + 三角波 220→60Hz）
//   thunder_zap  高速矩形波アルペジオ（660/990/1320/1760/1980Hz の速い連打）
//   aura_chime   上昇和音（三角波 C5/E5/G5/C6 の弦進行）
export function playAttackSfx(moveCategory, sfxAttackId = "") {
  withCtx((ctx) => {
    const preset =
      typeof sfxAttackId === "string" ? sfxAttackId.trim() : "";
    if (preset !== "" && preset !== "default") {
      switch (preset) {
        case "slash_sharp": {
          // 鋭い斬撃：高域矩形波の一閃 + 短ノイズ
          playTone(ctx, { type: "square", from: 1400, to: 200, start: 0, duration: 0.08, gain: 1 });
          playNoise(ctx, { start: 0, duration: 0.06, gain: 0.4, lowpass: 4000 });
          return;
        }
        case "beam_laser": {
          // 高音スイープ：矩形波の上昇ビーム
          playTone(ctx, { type: "square", from: 300, to: 2400, start: 0, duration: 0.4, gain: 0.9 });
          return;
        }
        case "blizzard_wind": {
          // ホワイトノイズ吹雪：長い低域フィルタノイズ風切り音
          playNoise(ctx, { start: 0, duration: 0.7, gain: 0.7, lowpass: 2200 });
          playTone(ctx, { type: "triangle", from: 330, to: 220, start: 0.1, duration: 0.5, gain: 0.3 });
          return;
        }
        case "fire_roar": {
          // 低域ノイズ＋下降波：低域ノイズの唸り + 低域三角波の下降
          playNoise(ctx, { start: 0, duration: 0.5, gain: 0.8, lowpass: 400 });
          playTone(ctx, { type: "triangle", from: 220, to: 60, start: 0, duration: 0.5, gain: 0.9 });
          return;
        }
        case "thunder_zap": {
          // 高速矩形波アルペジオ：速い高音の連打 + ノイズフラッシュ
          const notes = [660, 990, 1320, 1760, 1980];
          notes.forEach((freq, i) => {
            playTone(ctx, { type: "square", from: freq, to: freq, start: i * 0.045, duration: 0.05, gain: 0.8 });
          });
          playNoise(ctx, { start: 0, duration: 0.1, gain: 0.4, lowpass: 3000 });
          return;
        }
        case "aura_chime": {
          // 上昇和音：三角波の C5→E5→G5→C6 弦進行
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
      // 物理（または未指定）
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

// 3) playHitSfx(effectiveness, sfxHitId)（被弾・hit フェーズ開始時）
// 技登録コンソール（Step 3）の SE プリセットID が指定されていれば優先再生し、
// 未指定（空文字・"default"）なら従来の相性自動ロジックにフォールバックする。
//
// プリセット辞書（sfxHitId）：
//   default       相性自動（こうかばつぐん：強ノイズ+2連ヒット / 通常：「バシッ！」/ いまひとつ：低域三角波）
//   impact_heavy  重打撃（低域矩形波 120→40Hz + 低域ノイズ）
//   ice_shatter   高音ノイズ＋結晶音（高域ノイズ + 高音矩形波の連続）
//   explosion_boom 低音爆発ノイズ（低域フィルタノイズ + 超低域矩形波）
export function playHitSfx(effectiveness, sfxHitId = "") {
  withCtx((ctx) => {
    const preset =
      typeof sfxHitId === "string" ? sfxHitId.trim() : "";
    if (preset !== "" && preset !== "default") {
      switch (preset) {
        case "impact_heavy": {
          // 重打撃：低域矩形波の強い一撃 + 低域ノイズ
          playTone(ctx, { type: "square", from: 120, to: 40, start: 0, duration: 0.2, gain: 1 });
          playNoise(ctx, { start: 0, duration: 0.15, gain: 0.8, lowpass: 500 });
          return;
        }
        case "ice_shatter": {
          // 高音ノイズ＋結晶音：高域ノイズの割れ + 高音矩形波の連打
          playNoise(ctx, { start: 0, duration: 0.1, gain: 0.6, lowpass: 6000 });
          playTone(ctx, { type: "square", from: 2200, to: 900, start: 0, duration: 0.15, gain: 0.8 });
          playTone(ctx, { type: "square", from: 1800, to: 1400, start: 0.12, duration: 0.12, gain: 0.7 });
          return;
        }
        case "explosion_boom": {
          // 低音爆発ノイズ：低域フィルタの爆発 + 超低域矩形波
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

// 4) playFaintSfx()（ひんし時）
// 矩形波の下降スライド（440→110Hz、380ms）でレトロなダウン音。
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

// ---- ④ UI 操作SE（ボタンタップ等のフィードバック用） ----
//
// バトルSEと違い、音量は絶対値で 0.08〜0.12 程度に抑え、BGM・バトルSEに
// 邪魔にならないようにする。MASTER_GAIN 乗算は使わない。
//
// クリックノイズ（プチッ）防止対策：
//   - 開始は gain.setValueAtTime(peak, t0)（0 から急上昇させない）
//   - 終了は exponentialRampToValueAtTime で 0 ではなく 0.001 まで減衰
//   - その後 osc.stop()（減衰が終わった時刻に停止）

// UI用トーン1本を鳴らす（絶対音量 peakGain：0.08〜0.12 程度）
// freqDuration: 周波数スイープの長さ（duration より短い場合がある）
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

// 5) playUiSfx(type)（ボタン操作SE：Web Audio API のみ・外部ファイル不使用）
// type: 'click' | 'confirm' | 'cancel' | 'select'
// withCtx 経由でミュート判定・suspended→resume()・例外時クラッシュ防止を担保。
export function playUiSfx(type = "click") {
  withCtx((ctx) => {
    switch (type) {
      case "confirm":
        // 2音構成：880Hz (0.00〜0.05s) → 1320Hz (0.05〜0.14s)
        playUiTone(ctx, { type: "square", from: 880, to: 880, start: 0, duration: 0.05, peakGain: 0.1 });
        playUiTone(ctx, { type: "square", from: 1320, to: 1320, start: 0.05, duration: 0.09, peakGain: 0.1 });
        break;
      case "cancel":
        // 三角波の下降：440Hz → 260Hz（0.09s）
        playUiTone(ctx, { type: "triangle", from: 440, to: 260, start: 0, duration: 0.09, peakGain: 0.1 });
        break;
      case "select":
        // 矩形波の上昇：523Hz → 784Hz（0.05s）、全体 0.07s
        playUiTone(ctx, { type: "square", from: 523, to: 784, start: 0, duration: 0.07, freqDuration: 0.05, peakGain: 0.08 });
        break;
      case "click":
      default:
        // 矩形波の上昇：660Hz → 880Hz（0.04s）、全体 0.06s
        playUiTone(ctx, { type: "square", from: 660, to: 880, start: 0, duration: 0.06, freqDuration: 0.04, peakGain: 0.08 });
        break;
    }
  });
}
