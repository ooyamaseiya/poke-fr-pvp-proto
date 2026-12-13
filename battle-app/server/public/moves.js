// =======================================================================
// 技登録コンソール（Vanilla JS・外部依存なし）
// API: GET/POST /api/admin/moves、DELETE /api/admin/moves/:id、
//      POST /api/admin/lookup-meta（PokeAPI 補完）
// 演出プレビュー：ミニバトルステージ SVG（#previewSvg）＋ Web Audio API SE。
// 配色・レイヤー・SE はバトル画面（src/components/AttackEffectOverlay.jsx /
// src/utils/battleSfx.js）と同一のパーツID・プリセットIDを参照する。
// =======================================================================
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);

  // ---- 定数：18タイプ・レイヤー・SE プリセット ----

  const TYPE_LIST = [
    'ノーマル', 'ほのお', 'みず', 'でんき', 'くさ', 'こおり',
    'かくとう', 'どく', 'じめん', 'ひこう', 'エスパー', 'むし',
    'いわ', 'ゴースト', 'ドラゴン', 'あく', 'はがね', 'フェアリー',
  ];

  const TYPE_COLORS = {
    'ノーマル': '#a8a77a',
    'ほのお': '#ff8034',
    'みず': '#3d8cf9',
    'でんき': '#eed135',
    'くさ': '#63bc50',
    'こおり': '#90dcfb',
    'かくとう': '#c03038',
    'どく': '#a33e93',
    'じめん': '#e0b060',
    'ひこう': '#88c53e',
    'エスパー': '#f85888',
    'むし': '#96a832',
    'いわ': '#b8a038',
    'ゴースト': '#705898',
    'ドラゴン': '#f09658',
    'あく': '#707070',
    'はがね': '#78909c',
    'フェアリー': '#eeb0eb',
  };

  // タイプ配色テーマ（React 版 AttackEffectOverlay と同一）
  const TYPE_THEME_MAP = {
    'ノーマル': { primary: '#E2E8F0', secondary: '#94A3B8', glow: '#FFFFFF' },
    'ほのお': { primary: '#F97316', secondary: '#EF4444', glow: '#FDE047' },
    'みず': { primary: '#38BDF8', secondary: '#2563EB', glow: '#BAE6FD' },
    'でんき': { primary: '#FACC15', secondary: '#F59E0B', glow: '#FEF9C3' },
    'くさ': { primary: '#4ADE80', secondary: '#16A34A', glow: '#BBF7D0' },
    'こおり': { primary: '#67E8F9', secondary: '#06B6D4', glow: '#ECFEFF' },
    'かくとう': { primary: '#EA580C', secondary: '#B91C1C', glow: '#FDBA74' },
    'どく': { primary: '#C084FC', secondary: '#7E22CE', glow: '#E9D5FF' },
    'じめん': { primary: '#D97706', secondary: '#92400E', glow: '#FDE68A' },
    'ひこう': { primary: '#93C5FD', secondary: '#3B82F6', glow: '#EFF6FF' },
    'エスパー': { primary: '#F472B6', secondary: '#DB2777', glow: '#FCE7F3' },
    'むし': { primary: '#A3E635', secondary: '#65A30D', glow: '#ECFCCB' },
    'いわ': { primary: '#CA8A04', secondary: '#78716C', glow: '#FEF08A' },
    'ゴースト': { primary: '#818CF8', secondary: '#4338CA', glow: '#C7D2FE' },
    'ドラゴン': { primary: '#6366F1', secondary: '#4F46E5', glow: '#A5B4FC' },
    'あく': { primary: '#64748B', secondary: '#1E293B', glow: '#CBD5E1' },
    'はがね': { primary: '#CBD5E1', secondary: '#64748B', glow: '#F8FAFC' },
    'フェアリー': { primary: '#F9A8D4', secondary: '#EC4899', glow: '#FDF2F8' },
  };

  const FALLBACK_THEME = TYPE_THEME_MAP['ノーマル'];

  function resolveTheme(type) {
    return TYPE_THEME_MAP[type] || FALLBACK_THEME;
  }

  // レイヤー別パーツ選択肢（[value, label]）：fxCatalog.js の全 17 パーツ
  const LAYER1_OPTIONS = [
    ['', 'なし'],
    ['aura_rise', 'aura_rise（足元オーラ上昇）'],
    ['charge_orb', 'charge_orb（光球チャージ）'],
    ['ground_stomp', 'ground_stomp（踏み込み波紋）'],
    ['dark_mist', 'dark_mist（暗黒・毒のモヤ）'],
  ];
  const LAYER2_OPTIONS = [
    ['', 'なし'],
    ['beam_ray', 'beam_ray（直線ビーム）'],
    ['wind_storm', 'wind_storm（吹雪・疾風）'],
    ['ground_wave', 'ground_wave（地走り衝撃波）'],
    ['meteor_rain', 'meteor_rain（流星・弾幕降り）'],
    ['wave_surge', 'wave_surge（波濤・炎の壁）'],
  ];
  const LAYER3_OPTIONS = [
    ['', 'なし'],
    ['slash_cross', 'slash_cross（交差斬撃）'],
    ['burst_ring', 'burst_ring（衝撃波リング）'],
    ['sparkle_star', 'sparkle_star（十字星フラッシュ）'],
    ['ice_crystals', 'ice_crystals（氷晶散乱）'],
    ['bolt_strike', 'bolt_strike（稲妻ストライク）'],
    ['rock_drop', 'rock_drop（岩石落とし）'],
    ['pillar_erupt', 'pillar_erupt（エネルギー柱噴出）'],
    ['claw_triple', 'claw_triple（3本爪の引っかき）'],
  ];
  const LAYER_LABELS = {};
  for (const [v, l] of LAYER1_OPTIONS.concat(LAYER2_OPTIONS, LAYER3_OPTIONS)) {
    if (v !== '') LAYER_LABELS[v] = l.split('（')[0];
  }

  // SE プリセット選択肢（battleSfx.js と同一ID）
  const ATTACK_SFX_OPTIONS = [
    ['default', 'default（分類自動）'],
    ['slash_sharp', 'slash_sharp（鋭い斬撃）'],
    ['beam_laser', 'beam_laser（高音スイープ）'],
    ['blizzard_wind', 'blizzard_wind（ホワイトノイズ吹雪）'],
    ['fire_roar', 'fire_roar（低域ノイズ＋下降波）'],
    ['thunder_zap', 'thunder_zap（高速矩形波アルペジオ）'],
    ['aura_chime', 'aura_chime（上昇和音）'],
  ];
  const HIT_SFX_OPTIONS = [
    ['default', 'default（相性自動）'],
    ['impact_heavy', 'impact_heavy（重打撃）'],
    ['ice_shatter', 'ice_shatter（高音ノイズ＋結晶音）'],
    ['explosion_boom', 'explosion_boom（低音爆発ノイズ）'],
  ];

  // 演出調整4項目の初期・クリア・未入力補完で共有する標準値
  const MOVE_FX_DEFAULTS = {
    fxDurationMs: 450,
    fxIntervalMs: 350,
    fxScale: 0.7,
    fxShake: 'normal',
  };

  // ---- ① Web Audio API SE ミニシンセ（battleSfx.js と同設計）----
  // 外部音声ファイル不使用：矩形波・三角波・ホワイトノイズのみで生成。
  // AudioContext は遅延生成（初回再生呼び出し時）+ suspended なら resume()。
  // 非対応環境・例外時は静かに無視（絶対にアプリをクラッシュさせない）。

  const MASTER_GAIN = 0.15;
  let audioCtx = null;
  let noiseBuffer = null;

  function getAudioContext() {
    try {
      if (!audioCtx) {
        const Ctor = window.AudioContext || window.webkitAudioContext;
        if (!Ctor) return null;
        audioCtx = new Ctor();
      }
      if (audioCtx.state === 'suspended') {
        Promise.resolve(audioCtx.resume()).catch(() => {});
      }
      if (audioCtx.state === 'closed') return null;
      return audioCtx;
    } catch (e) {
      audioCtx = null;
      return null;
    }
  }

  function getNoiseBuffer(ctx) {
    if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) return noiseBuffer;
    const length = Math.max(1, Math.floor(ctx.sampleRate * 0.3));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffer = buffer;
    return buffer;
  }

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
      filter.type = 'lowpass';
      filter.frequency.value = lowpass;
      src.connect(filter);
      node = filter;
    }
    node.connect(g).connect(ctx.destination);
    src.start(t0);
    src.stop(t1);
  }

  // 攻撃SE：プリセットIDが指定されていれば優先再生、未指定なら分類自動ロジック
  function playAttackSfx(moveCategory, sfxAttackId) {
    const ctx = getAudioContext();
    if (!ctx) return;
    try {
      const preset = (sfxAttackId || '').trim();
      if (preset !== '' && preset !== 'default') {
        switch (preset) {
          case 'slash_sharp':
            playTone(ctx, { type: 'square', from: 1400, to: 200, start: 0, duration: 0.08, gain: 1 });
            playNoise(ctx, { start: 0, duration: 0.06, gain: 0.4, lowpass: 4000 });
            return;
          case 'beam_laser':
            playTone(ctx, { type: 'square', from: 300, to: 2400, start: 0, duration: 0.4, gain: 0.9 });
            return;
          case 'blizzard_wind':
            playNoise(ctx, { start: 0, duration: 0.7, gain: 0.7, lowpass: 2200 });
            playTone(ctx, { type: 'triangle', from: 330, to: 220, start: 0.1, duration: 0.5, gain: 0.3 });
            return;
          case 'fire_roar':
            playNoise(ctx, { start: 0, duration: 0.5, gain: 0.8, lowpass: 400 });
            playTone(ctx, { type: 'triangle', from: 220, to: 60, start: 0, duration: 0.5, gain: 0.9 });
            return;
          case 'thunder_zap':
            [660, 990, 1320, 1760, 1980].forEach((freq, i) => {
              playTone(ctx, { type: 'square', from: freq, to: freq, start: i * 0.045, duration: 0.05, gain: 0.8 });
            });
            playNoise(ctx, { start: 0, duration: 0.1, gain: 0.4, lowpass: 3000 });
            return;
          case 'aura_chime':
            [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
              playTone(ctx, { type: 'triangle', from: freq, to: freq, start: i * 0.06, duration: 0.28, gain: 0.8 });
            });
            return;
          default:
            break;
        }
      }
      if (moveCategory === '特殊') {
        playTone(ctx, { type: 'square', from: 880, to: 320, start: 0, duration: 0.18, gain: 1 });
      } else if (moveCategory === '変化') {
        playTone(ctx, { type: 'triangle', from: 440, to: 660, start: 0, duration: 0.11, gain: 0.9 });
        playTone(ctx, { type: 'triangle', from: 660, to: 880, start: 0.11, duration: 0.11, gain: 0.9 });
      } else {
        playNoise(ctx, { start: 0, duration: 0.1, gain: 0.6, lowpass: 1500 });
        playTone(ctx, { type: 'square', from: 260, to: 110, start: 0, duration: 0.14, gain: 1 });
      }
    } catch (e) {
      // 例外は無視（アプリをクラッシュさせない）
    }
  }

  // 被弾SE：プリセットIDが指定されていれば優先再生、未指定なら相性自動ロジック
  function playHitSfx(effectiveness, sfxHitId) {
    const ctx = getAudioContext();
    if (!ctx) return;
    try {
      const preset = (sfxHitId || '').trim();
      if (preset !== '' && preset !== 'default') {
        switch (preset) {
          case 'impact_heavy':
            playTone(ctx, { type: 'square', from: 120, to: 40, start: 0, duration: 0.2, gain: 1 });
            playNoise(ctx, { start: 0, duration: 0.15, gain: 0.8, lowpass: 500 });
            return;
          case 'ice_shatter':
            playNoise(ctx, { start: 0, duration: 0.1, gain: 0.6, lowpass: 6000 });
            playTone(ctx, { type: 'square', from: 2200, to: 900, start: 0, duration: 0.15, gain: 0.8 });
            playTone(ctx, { type: 'square', from: 1800, to: 1400, start: 0.12, duration: 0.12, gain: 0.7 });
            return;
          case 'explosion_boom':
            playNoise(ctx, { start: 0, duration: 0.5, gain: 1, lowpass: 150 });
            playTone(ctx, { type: 'square', from: 90, to: 40, start: 0, duration: 0.45, gain: 0.9 });
            return;
          default:
            break;
        }
      }
      if (effectiveness > 1) {
        playNoise(ctx, { start: 0, duration: 0.12, gain: 0.8, lowpass: 2500 });
        playTone(ctx, { type: 'square', from: 600, to: 300, start: 0, duration: 0.12, gain: 1 });
        playTone(ctx, { type: 'square', from: 500, to: 250, start: 0.13, duration: 0.13, gain: 1 });
      } else if (effectiveness < 1) {
        playTone(ctx, { type: 'triangle', from: 180, to: 120, start: 0, duration: 0.13, gain: 0.8 });
      } else {
        playNoise(ctx, { start: 0, duration: 0.08, gain: 0.4, lowpass: 2000 });
        playTone(ctx, { type: 'square', from: 330, to: 180, start: 0, duration: 0.14, gain: 0.9 });
      }
    } catch (e) {
      // 例外は無視（アプリをクラッシュさせない）
    }
  }

  // ---- ② ミニバトルステージ SVG プレビュー ----
  // AttackEffectOverlay.jsx と同構造：2×2 ドットグリッド（<rect>）＋直角折線、
  // 起点(origin)/着弾点(targets)基準で scale(fxScale) を適用する。
  // CSS アニメーションは moves.html の pv-* クラス。

  const PV_DOT = 2;
  const PV_INK = '#181818';

  // ピクセルグリッド整列（2 ドット単位スナップ）
  function pvSnap(v) {
    return Math.round(v / PV_DOT) * PV_DOT;
  }

  // 2×2 の1ドット（<rect>）
  function pvDot(x, y, fill, cls, style) {
    const c = cls ? ` class="${cls}"` : '';
    const s = style ? ` style="${style}"` : '';
    return `<rect x="${pvSnap(x)}" y="${pvSnap(y)}" width="${PV_DOT}" height="${PV_DOT}" fill="${fill}"${c}${s}/>`;
  }

  // w×h の矩形ドット枠（外周のみ）
  function pvFrameDots(x, y, w, h, fill) {
    const dots = [];
    for (let c = 0; c < w / PV_DOT; c++) {
      dots.push([x + c * PV_DOT, y]);
      dots.push([x + c * PV_DOT, y + h - PV_DOT]);
    }
    for (let r = 1; r < h / PV_DOT; r++) {
      dots.push([x, y + r * PV_DOT]);
      dots.push([x + w - PV_DOT, y + r * PV_DOT]);
    }
    return dots.map(([dx, dy]) => pvDot(dx, dy, fill)).join('');
  }

  // 基準点中心でスケーリング（位置ズレなく縮小・拡大。scale===1 は素通し）
  function pvScaleGroup(center, scale, inner) {
    if (scale === 1) return `<g>${inner}</g>`;
    const { x, y } = center;
    return `<g transform="translate(${x} ${y}) scale(${scale}) translate(${-x} ${-y})">${inner}</g>`;
  }

  // 起点→終点の直角階段折線（x 方向4 / y 方向2 のステップ）
  function pvStairPoints(x0, y0, x1, y1) {
    const tx = pvSnap(x1), ty = pvSnap(y1);
    const pts = [[pvSnap(x0), pvSnap(y0)]];
    let x = pts[0][0], y = pts[0][1];
    while (x !== tx || y !== ty) {
      const dx = tx - x, dy = ty - y;
      if (Math.abs(dx) >= Math.abs(dy)) x += Math.sign(dx) * Math.min(4, Math.abs(dx));
      else y += Math.sign(dy) * Math.min(2, Math.abs(dy));
      pts.push([x, y]);
    }
    return pts.map((p) => p.join(',')).join(' ');
  }

  // 起点→着弾点のビームドット列（中心コア＋左右2ドットの太さ）
  function pvBeamDots(origin, target) {
    const dx = target.x - origin.x, dy = target.y - origin.y;
    const len = Math.hypot(dx, dy) || 1;
    const n = Math.max(8, Math.round(len / 2.5));
    const px = -dy / len, py = dx / len;
    const seen = new Map();
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const cx = origin.x + dx * t, cy = origin.y + dy * t;
      for (const [off, core] of [[-2, false], [0, true], [2, false]]) {
        const x = pvSnap(cx + px * off), y = pvSnap(cy + py * off);
        const key = x + ',' + y;
        const prev = seen.get(key);
        if (!prev || (core && !prev.core)) seen.set(key, { x, y, core });
      }
    }
    return [...seen.values()];
  }

  // 17 パーツの SVG 文字列生成（origin/targets/scale/isPlayerAttack を受ける）
  const PV_PARTS = {
    aura_rise(origin, targets, scale, isPlayerAttack) {
      const rows = [
        { dy: 6, half: 7, color: 'var(--fx-primary)', delay: 0 },
        { dy: 4, half: 4, color: 'var(--fx-secondary)', delay: 60 },
        { dy: 2, half: 2, color: 'var(--fx-glow)', delay: 120 },
      ];
      const particles = [
        { x: -6, y: 0, delay: 0 },
        { x: 0, y: 1, delay: 50 },
        { x: 6, y: 0, delay: 100 },
        { x: 0, y: 3, delay: 150 },
      ];
      let inner = '';
      for (const row of rows) {
        let dots = '';
        for (let k = 0; k < row.half * 2 + 1; k++) {
          dots += pvDot(origin.x - row.half * PV_DOT + k * PV_DOT, origin.y + row.dy, row.color);
        }
        inner += `<g class="pv-aura-row" style="animation-delay:${row.delay}ms">${dots}</g>`;
      }
      for (const p of particles) {
        inner += pvDot(origin.x + p.x, origin.y + p.y, 'var(--fx-glow)', 'pv-aura-particle', `animation-delay:${p.delay}ms`);
      }
      return pvScaleGroup(origin, scale, inner);
    },
    charge_orb(origin, targets, scale, isPlayerAttack) {
      const dots = [
        { dx: -12, dy: 0, delay: 0 },
        { dx: 12, dy: 0, delay: 0 },
        { dx: 0, dy: -12, delay: 40 },
        { dx: 0, dy: 12, delay: 40 },
        { dx: -12, dy: -12, delay: 80 },
        { dx: 12, dy: -12, delay: 80 },
        { dx: -12, dy: 12, delay: 120 },
        { dx: 12, dy: 12, delay: 120 },
      ];
      const coreRing = [[-3, -3], [-1, -3], [1, -3], [-3, -1], [1, -1], [-3, 1], [-1, 1], [1, 1]];
      let inner = '';
      for (const d of dots) {
        inner += pvDot(origin.x + d.dx - 1, origin.y + d.dy - 1, 'var(--fx-glow)', 'pv-charge-dot',
          `--charge-dx:${-d.dx}px;--charge-dy:${-d.dy}px;animation-delay:${d.delay}ms`);
      }
      let core = '';
      for (const [ox, oy] of coreRing) core += pvDot(origin.x + ox, origin.y + oy, 'var(--fx-primary)');
      core += pvDot(origin.x - 1, origin.y - 1, 'var(--fx-glow)');
      inner += `<g class="pv-charge-core">${core}</g>`;
      return pvScaleGroup(origin, scale, inner);
    },
    ground_stomp(origin, targets, scale, isPlayerAttack) {
      const cy = origin.y + 6;
      const frames = [{ w: 14, h: 4, delay: 0 }, { w: 24, h: 6, delay: 70 }, { w: 34, h: 8, delay: 140 }];
      const dust = [
        { x: -14, y: 4, dx: -8, delay: 0 },
        { x: 14, y: 4, dx: 8, delay: 60 },
        { x: -10, y: 8, dx: -6, delay: 120 },
        { x: 10, y: 8, dx: 6, delay: 180 },
      ];
      let inner = '';
      for (const f of frames) {
        inner += `<g class="pv-stomp-frame" style="animation-delay:${f.delay}ms">${pvFrameDots(origin.x - f.w / 2, cy - f.h / 2, f.w, f.h, 'var(--fx-primary)')}</g>`;
      }
      for (const d of dust) {
        inner += pvDot(origin.x + d.x, cy + d.y, 'var(--fx-secondary)', 'pv-stomp-dust',
          `--dust-dx:${d.dx}px;--dust-dy:-4px;animation-delay:${d.delay}ms`);
      }
      return pvScaleGroup(origin, scale, inner);
    },
    dark_mist(origin, targets, scale, isPlayerAttack) {
      const SQUARE = [[0, 0], [2, 0], [0, 2], [2, 2]];
      const CROSS = [[2, 0], [0, 0], [4, 0], [2, -2], [2, 2]];
      const chunks = [
        { x: -10, y: 2, shape: 'square', color: 'var(--fx-secondary)', delay: 0 },
        { x: -4, y: -6, shape: 'cross', color: 'var(--fx-primary)', delay: 50 },
        { x: 2, y: 0, shape: 'square', color: 'var(--fx-primary)', delay: 100 },
        { x: 8, y: 4, shape: 'cross', color: 'var(--fx-secondary)', delay: 150 },
        { x: 0, y: 6, shape: 'cross', color: 'var(--fx-primary)', delay: 200 },
      ];
      let inner = '';
      for (const c of chunks) {
        let dots = '';
        for (const [ox, oy] of (c.shape === 'square' ? SQUARE : CROSS)) {
          dots += pvDot(origin.x + c.x + ox, origin.y + c.y + oy, c.color);
        }
        inner += `<g class="pv-mist-chunk" style="animation-delay:${c.delay}ms">${dots}</g>`;
      }
      return pvScaleGroup(origin, scale, inner);
    },
    beam_ray(origin, targets, scale, isPlayerAttack) {
      let inner = '';
      for (const target of targets) {
        let d = '';
        for (const p of pvBeamDots(origin, target)) {
          d += pvDot(p.x, p.y, p.core ? 'var(--fx-glow)' : 'var(--fx-primary)', 'pv-beam-dot');
        }
        const dx = target.x - origin.x, dy = target.y - origin.y;
        const len = Math.hypot(dx, dy) || 1;
        const px = -dy / len, py = dx / len;
        [0.3, 0.55, 0.8].forEach((t, i) => {
          d += pvDot(pvSnap(origin.x + dx * t + px * 4), pvSnap(origin.y + dy * t + py * 4),
            i % 2 === 0 ? 'var(--fx-glow)' : 'var(--fx-primary)', 'pv-beam-energy', `animation-delay:${i * 40}ms`);
        });
        inner += pvScaleGroup(target, scale, d);
      }
      return `<g>${inner}</g>`;
    },
    wind_storm(origin, targets, scale, isPlayerAttack) {
      // 画面全体を覆うフィールド系はサイズをそのまま維持（scale 不使用）
      const area = isPlayerAttack ? { top: 12, height: 36 } : { top: 52, height: 36 };
      const dir = isPlayerAttack ? 1 : -1;
      const xStart = dir > 0 ? -24 : 112;
      const streaks = [
        { y: 4, len: 8, delay: 0, color: 'primary' },
        { y: 8, len: 10, delay: 40, color: 'glow' },
        { y: 12, len: 12, delay: 80, color: 'primary' },
        { y: 16, len: 10, delay: 120, color: 'primary' },
        { y: 20, len: 8, delay: 0, color: 'glow' },
        { y: 24, len: 12, delay: 40, color: 'secondary' },
        { y: 28, len: 10, delay: 80, color: 'primary' },
        { y: 32, len: 8, delay: 120, color: 'glow' },
      ];
      let inner = `<rect class="pv-wind-curtain" x="0" y="${area.top}" width="100" height="${area.height}" fill="var(--fx-secondary)"/>`;
      for (const s of streaks) {
        let dots = '';
        for (let k = 0; k < s.len; k++) dots += pvDot(xStart + k * PV_DOT, area.top + s.y, `var(--fx-${s.color})`);
        inner += `<g class="pv-wind-streak" style="--wind-run:${120 * dir}px;animation-delay:${s.delay}ms">${dots}</g>`;
      }
      return `<g>${inner}</g>`;
    },
    ground_wave(origin, targets, scale, isPlayerAttack) {
      const start = { x: origin.x, y: origin.y + 6 };
      let inner = '';
      for (const target of targets) {
        const points = pvStairPoints(start.x, start.y, target.x, target.y + 6);
        inner += pvScaleGroup(target, scale,
          `<polyline class="pv-wave-edge" points="${points}" pathLength="100"/>` +
          `<polyline class="pv-wave-body" points="${points}" pathLength="100"/>`);
      }
      return `<g>${inner}</g>`;
    },
    meteor_rain(origin, targets, scale, isPlayerAttack) {
      const corners = [[0, 0], [4, 0], [0, 4], [4, 4]];
      const edges = [[2, 0], [0, 2], [4, 2], [2, 4]];
      let inner = '';
      for (const target of targets) {
        const x = target.x - 3, y = target.y - 3;
        let rock = '';
        for (const [ox, oy] of corners) rock += pvDot(x + ox, y + oy, PV_INK);
        for (const [ox, oy] of edges) rock += pvDot(x + ox, y + oy, 'var(--fx-primary)');
        rock += pvDot(x + 2, y + 2, 'var(--fx-glow)');
        inner += pvScaleGroup(target, scale, `<g class="pv-meteor">${rock}</g>`);
      }
      return `<g>${inner}</g>`;
    },
    wave_surge(origin, targets, scale, isPlayerAttack) {
      // 画面全体を覆うフィールド系はサイズをそのまま維持（scale 不使用）
      const area = isPlayerAttack ? { top: 12, height: 36 } : { top: 52, height: 36 };
      const dy = isPlayerAttack ? -10 : 10;
      const heights = [3, 2, 4, 3, 2, 4, 3, 2, 4, 3, 2, 4, 3, 2, 4, 3, 2, 4, 3, 2, 4, 3, 2, 4, 3];
      const rows = [{ top: area.top + 6, delay: 0 }, { top: area.top + area.height - 14, delay: 60 }];
      let inner = '';
      for (const row of rows) {
        let wall = '';
        for (let i = 0; i < heights.length; i++) {
          const h = heights[i];
          for (let r = 0; r < h; r++) {
            const fill = r === 0 ? 'var(--fx-glow)' : r === h - 1 ? 'var(--fx-secondary)' : 'var(--fx-primary)';
            wall += pvDot(i * 4, row.top + r * PV_DOT, fill);
          }
        }
        inner += `<g class="pv-surge-wall" style="--surge-dy:${dy}px;animation-delay:${row.delay}ms">${wall}</g>`;
      }
      return `<g>${inner}</g>`;
    },
    slash_cross(origin, targets, scale, isPlayerAttack) {
      const sparks = [
        { x: 12, y: 0, delay: 0 }, { x: -12, y: 0, delay: 30 }, { x: 0, y: 12, delay: 60 },
        { x: 0, y: -12, delay: 90 }, { x: 8, y: -8, delay: 120 }, { x: -8, y: 8, delay: 150 },
      ];
      let inner = '';
      for (const target of targets) {
        let slash = '';
        for (let i = 0; i < 9; i++) {
          const off = -8 + i * PV_DOT;
          const core = i >= 3 && i <= 5;
          const fill = core ? 'var(--fx-glow)' : 'var(--fx-primary)';
          slash += pvDot(target.x + off - 1, target.y - off - 1, fill);
          slash += pvDot(target.x + off - 1, target.y + off - 1, fill);
        }
        let d = `<g class="pv-slash-x">${slash}</g>`;
        for (const s of sparks) {
          d += pvDot(target.x + s.x - 1, target.y + s.y - 1, 'var(--fx-glow)', 'pv-slash-spark',
            `--spark-dx:${s.x * 0.8}px;--spark-dy:${s.y * 0.8}px;animation-delay:${s.delay}ms`);
        }
        inner += pvScaleGroup(target, scale, d);
      }
      return `<g>${inner}</g>`;
    },
    burst_ring(origin, targets, scale, isPlayerAttack) {
      const sparks = [
        { x: 14, y: 0 }, { x: 7, y: 12 }, { x: -7, y: 12 }, { x: -14, y: 0 },
        { x: -7, y: -12 }, { x: 7, y: -12 }, { x: 0, y: 14 }, { x: 0, y: -14 },
      ];
      let inner = '';
      for (const target of targets) {
        const frame = pvFrameDots(target.x - 3, target.y - 3, 6, 6, 'var(--fx-primary)') +
          pvFrameDots(target.x - 2, target.y - 2, 4, 4, 'var(--fx-glow)');
        let d = `<g class="pv-burst-frame">${frame}</g>`;
        sparks.forEach((s, i) => {
          d += pvDot(target.x + s.x - 1, target.y + s.y - 1, 'var(--fx-glow)', 'pv-burst-spark',
            `--spark-dx:${s.x}px;--spark-dy:${s.y}px;animation-delay:${i * 25}ms`);
        });
        inner += pvScaleGroup(target, scale, d);
      }
      return `<g>${inner}</g>`;
    },
    sparkle_star(origin, targets, scale, isPlayerAttack) {
      const offsets = [
        { x: -11, y: -9, delay: 0 }, { x: 11, y: -7, delay: 100 },
        { x: -9, y: 9, delay: 0 }, { x: 10, y: 8, delay: 100 },
      ];
      const PLUS = [[-2, -1], [0, -1], [2, -1], [-1, -3], [-1, 1], [1, -3], [1, 1]];
      const XMARK = [[-3, -3], [3, -3], [-3, 3], [3, 3]];
      let inner = '';
      for (const target of targets) {
        let d = '';
        for (const o of offsets) {
          let plus = '', mark = '';
          for (const [ox, oy] of PLUS) plus += pvDot(target.x + o.x + ox, target.y + o.y + oy, 'var(--fx-glow)');
          for (const [ox, oy] of XMARK) mark += pvDot(target.x + o.x + ox, target.y + o.y + oy, 'var(--fx-primary)');
          d += `<g class="pv-star-plus" style="animation-delay:${o.delay}ms">${plus}</g>`;
          d += `<g class="pv-star-x" style="animation-delay:${o.delay}ms">${mark}</g>`;
        }
        inner += pvScaleGroup(target, scale, d);
      }
      return `<g>${inner}</g>`;
    },
    ice_crystals(origin, targets, scale, isPlayerAttack) {
      const offsets = [
        { x: -10, y: -8, delay: 0 }, { x: 10, y: -6, delay: 40 },
        { x: -7, y: 8, delay: 80 }, { x: 8, y: 7, delay: 120 },
      ];
      const ARMS = [[-2, 0], [2, 0], [0, -2], [0, 2], [-4, 0], [4, 0], [0, -4], [0, 4]];
      const DIAGONALS = [[-2, -2], [2, -2], [-2, 2], [2, 2]];
      let inner = '';
      for (const target of targets) {
        let d = '';
        for (const o of offsets) {
          const cx = target.x + o.x, cy = target.y + o.y;
          let crystal = pvDot(cx - 1, cy - 1, 'var(--fx-primary)');
          for (const [ox, oy] of ARMS) crystal += pvDot(cx - 1 + ox, cy - 1 + oy, 'var(--fx-glow)');
          for (const [ox, oy] of DIAGONALS) crystal += pvDot(cx - 1 + ox, cy - 1 + oy, 'var(--fx-glow)');
          d += `<g class="pv-crystal" style="--crystal-dx:${o.x * 0.7}px;--crystal-dy:${o.y * 0.7}px;animation-delay:${o.delay}ms">${crystal}</g>`;
        }
        inner += pvScaleGroup(target, scale, d);
      }
      return `<g>${inner}</g>`;
    },
    bolt_strike(origin, targets, scale, isPlayerAttack) {
      let inner = '';
      for (const target of targets) {
        const x = target.x, y = target.y;
        const points = [
          [x - 4, y - 26], [x - 4, y - 14], [x + 4, y - 14], [x + 4, y - 4],
          [x - 2, y - 4], [x - 2, y + 2], [x, y + 2],
        ].map((p) => p.join(',')).join(' ');
        inner += pvScaleGroup(target, scale,
          `<polyline class="pv-bolt-edge" points="${points}"/>` +
          `<polyline class="pv-bolt-primary" points="${points}"/>` +
          `<polyline class="pv-bolt-core" points="${points}"/>`);
      }
      return `<g>${inner}</g>`;
    },
    rock_drop(origin, targets, scale, isPlayerAttack) {
      const rockDots = [
        [2, -6, PV_INK], [4, -6, PV_INK], [6, -6, PV_INK], [0, -4, PV_INK],
        [2, -4, 'var(--fx-secondary)'], [4, -4, 'var(--fx-primary)'], [6, -4, 'var(--fx-secondary)'],
        [0, -2, PV_INK], [2, -2, 'var(--fx-secondary)'], [4, -2, 'var(--fx-primary)'], [6, -2, 'var(--fx-secondary)'],
        [0, 0, 'var(--fx-secondary)'], [2, 0, 'var(--fx-secondary)'], [4, 0, 'var(--fx-secondary)'], [6, 0, PV_INK],
      ];
      const shards = [
        { x: -14, y: -8, dx: -8, dy: -6 }, { x: 12, y: -8, dx: 8, dy: -6 },
        { x: -14, y: 4, dx: -8, dy: 6 }, { x: 12, y: 4, dx: 8, dy: 6 },
      ];
      let inner = '';
      for (const target of targets) {
        let rock = '';
        for (const [ox, oy, fill] of rockDots) rock += pvDot(target.x + ox, target.y + oy, fill);
        let d = `<g class="pv-rock">${rock}</g>`;
        for (const s of shards) {
          let sh = '';
          for (let k = 0; k < 9; k++) {
            const ox = (k % 3) * PV_DOT, oy = Math.floor(k / 3) * PV_DOT;
            sh += pvDot(target.x + s.x + ox, target.y + s.y + oy, k === 4 ? 'var(--fx-primary)' : PV_INK);
          }
          d += `<g class="pv-rock-shard" style="--shard-dx:${s.dx}px;--shard-dy:${s.dy}px">${sh}</g>`;
        }
        inner += pvScaleGroup(target, scale, d);
      }
      return `<g>${inner}</g>`;
    },
    pillar_erupt(origin, targets, scale, isPlayerAttack) {
      let inner = '';
      for (const target of targets) {
        let pillar = '';
        for (let r = 0; r < 13; r++) {
          pillar += pvDot(target.x - 4, target.y - 24 + r * PV_DOT, PV_INK);
          pillar += pvDot(target.x - 2, target.y - 24 + r * PV_DOT, 'var(--fx-primary)');
          pillar += pvDot(target.x, target.y - 24 + r * PV_DOT, 'var(--fx-glow)');
          pillar += pvDot(target.x + 2, target.y - 24 + r * PV_DOT, PV_INK);
        }
        inner += pvScaleGroup(target, scale, `<g class="pv-pillar">${pillar}</g>`);
      }
      return `<g>${inner}</g>`;
    },
    claw_triple(origin, targets, scale, isPlayerAttack) {
      const lines = [{ ox: -8, oy: -8, delay: 0 }, { ox: -8, oy: -4, delay: 50 }, { ox: -8, oy: 0, delay: 100 }];
      let inner = '';
      for (const target of targets) {
        let d = '';
        for (const line of lines) {
          let cl = '';
          for (let i = 0; i < 5; i++) {
            cl += pvDot(target.x + line.ox + i * PV_DOT - 1, target.y + line.oy + i * PV_DOT - 1,
              i % 2 === 0 ? 'var(--fx-glow)' : 'var(--fx-primary)');
          }
          d += `<g class="pv-claw" style="animation-delay:${line.delay}ms">${cl}</g>`;
        }
        inner += pvScaleGroup(target, scale, d);
      }
      return `<g>${inner}</g>`;
    },
  };

  // 全パーツは一律の (origin, targets, scale, isPlayerAttack) シグネチャを持つ。
  // 位置引数で渡されるため、各パーツは必要な引数だけ参照する（混同防止）。
  function renderPvPart(partId, ctx) {
    const fn = PV_PARTS[partId];
    return fn ? fn(ctx.origin, ctx.targets, ctx.scale, ctx.isPlayerAttack) : '';
  }

  // スロット座標：指示書と一致（味方=手前・左下寄り / 敵=奥・右上寄り）
  const PLAYER_SLOTS = [{ x: 20, y: 74 }, { x: 50, y: 74 }, { x: 80, y: 74 }];
  const ENEMY_SLOTS = [{ x: 24, y: 30 }, { x: 50, y: 30 }, { x: 76, y: 30 }];

  function getPreviewAttacker() {
    return $('pvAttackerEnemy').checked ? 'enemy' : 'player';
  }

  function getPreviewTargetMode() {
    return $('pvTargetSingle').checked ? 'single' : 'all';
  }

  // 攻撃側・対象数から起点(origin)と着弾点(targets)を解決
  function getPreviewGeometry() {
    const isPlayerAttack = getPreviewAttacker() === 'player';
    const all = getPreviewTargetMode() === 'all';
    // P1 攻撃：origin=左下寄り(20,74)、対象=敵。P2 攻撃：origin=右上寄り(76,30)、対象=味方
    const attackerIndex = isPlayerAttack ? 0 : 2;
    const defenderSlots = isPlayerAttack ? ENEMY_SLOTS : PLAYER_SLOTS;
    const targetIndices = all ? [0, 1, 2] : (isPlayerAttack ? [2] : [0]);
    const targets = targetIndices.map((i) => defenderSlots[i]);
    const origin = isPlayerAttack ? PLAYER_SLOTS[attackerIndex] : ENEMY_SLOTS[attackerIndex];
    return { isPlayerAttack, origin, targets, attackerIndex, targetIndices };
  }

  // 被弾側（対象）のポケモン枠要素リスト
  function getDefenderFrameEls(geom) {
    const els = [];
    for (const i of geom.targetIndices) {
      els.push(geom.isPlayerAttack ? $('pvMonE' + i) : $('pvMonP' + i));
    }
    return els;
  }

  // 攻撃側・対象に応じてポケモン枠のアクティブ表示を切り替え
  function updateActiveFrames(geom) {
    for (let i = 0; i < 3; i++) {
      const pEl = $('pvMonP' + i);
      const eEl = $('pvMonE' + i);
      const pActive = (geom.isPlayerAttack && i === geom.attackerIndex) ||
        (!geom.isPlayerAttack && geom.targetIndices.includes(i));
      const eActive = (!geom.isPlayerAttack && i === geom.attackerIndex) ||
        (geom.isPlayerAttack && geom.targetIndices.includes(i));
      if (pEl) pEl.classList.toggle('active', pActive);
      if (eEl) eEl.classList.toggle('active', eActive);
    }
  }

  function getFormScale() {
    const raw = Number($('fieldFxScale').value);
    if (!Number.isFinite(raw) || raw < 0.1) return MOVE_FX_DEFAULTS.fxScale;
    return Math.min(2.0, raw);
  }

  function getFormInterval() {
    const raw = Number($('fieldFxIntervalMs').value);
    if (!Number.isFinite(raw) || !Number.isInteger(raw) || raw < 0) return MOVE_FX_DEFAULTS.fxIntervalMs;
    return Math.min(2000, raw);
  }

  function getFormShake() {
    const v = $('fieldFxShake').value;
    return (v === 'none' || v === 'normal' || v === 'strong') ? v : MOVE_FX_DEFAULTS.fxShake;
  }

  function getFormLayers() {
    return [
      $('fieldLayer1').value,
      $('fieldLayer2').value,
      $('fieldLayer3').value,
    ].filter((v) => v !== '');
  }

  function getFormColorType() {
    return $('fieldFxColorType').value || $('fieldMoveType').value;
  }

  function getFormDuration() {
    const raw = Number($('fieldFxDurationMs').value);
    if (!Number.isFinite(raw) || !Number.isInteger(raw)) return MOVE_FX_DEFAULTS.fxDurationMs;
    return Math.min(2000, Math.max(150, raw));
  }

  function applyFxDefaults() {
    $('fieldFxDurationMs').value = String(MOVE_FX_DEFAULTS.fxDurationMs);
    $('fieldFxIntervalMs').value = String(MOVE_FX_DEFAULTS.fxIntervalMs);
    $('fieldFxScale').value = String(MOVE_FX_DEFAULTS.fxScale);
    $('fieldFxShake').value = MOVE_FX_DEFAULTS.fxShake;
  }

  // フォームの現在値（配色・レイヤー・サイズ倍率・攻撃側・対象）でプレビューをリアルタイム更新
  function renderPreview() {
    const svg = $('previewSvg');
    const theme = resolveTheme(getFormColorType());
    svg.style.setProperty('--fx-primary', theme.primary);
    svg.style.setProperty('--fx-secondary', theme.secondary);
    svg.style.setProperty('--fx-glow', theme.glow);
    const geom = getPreviewGeometry();
    const scale = getFormScale();
    const layers = getFormLayers();
    $('previewFx').innerHTML = layers
      .map((id) => renderPvPart(id, { ...geom, scale }))
      .join('');
    updateActiveFrames(geom);
  }

  // ▶ テスト再生：playAttackSequence と同フローのタイムライン再生
  // フェーズ1（エフェクト+攻撃SE）→ フェーズ2（揺れ+被弾点滅+被弾SE）→ 間隔でリセット
  // 連打時は前のタイマーを安全にキャンセルして頭から再生し直す。
  let playTimers = [];

  function clearPlayTimers() {
    for (const t of playTimers) window.clearTimeout(t);
    playTimers = [];
  }

  function testPlay() {
    clearPlayTimers();
    const geom = getPreviewGeometry();
    const stage = $('previewStage');
    // 直前の揺れ・点滅クラスを落として頭から
    stage.classList.remove('pv-shake-normal', 'pv-shake-strong');
    for (const el of getDefenderFrameEls(geom)) el.classList.remove('pv-hit');

    renderPreview(); // fx を innerHTML 差し替えで再発火
    const category = $('fieldMoveCategory').value;
    const presetAttack = $('fieldSfxAttack').value;
    const presetHit = $('fieldSfxHit').value;
    const duration = getFormDuration();
    const interval = getFormInterval();
    const shake = getFormShake();

    // フェーズ1：エフェクト描画＋攻撃SE
    playAttackSfx(category, presetAttack);

    // フェーズ2（duration 経過後）：エフェクト消去＋揺れ＋被弾点滅＋被弾SE
    playTimers.push(window.setTimeout(() => {
      $('previewFx').innerHTML = '';
      if (shake === 'strong') stage.classList.add('pv-shake-strong');
      else if (shake === 'normal') stage.classList.add('pv-shake-normal');
      for (const el of getDefenderFrameEls(geom)) el.classList.add('pv-hit');
      playHitSfx(1, presetHit);

      // フェーズ3（interval 経過後）：揺れ・点滅を解除して待機状態へ
      playTimers.push(window.setTimeout(() => {
        stage.classList.remove('pv-shake-normal', 'pv-shake-strong');
        for (const el of getDefenderFrameEls(geom)) el.classList.remove('pv-hit');
      }, interval));
    }, duration));
  }

  // ---- ③ 技一覧 CRUD ----

  const notificationBar = $('notificationBar');
  const countBadge = $('countBadge');
  const reloadBtn = $('reloadBtn');
  const lookupBtn = $('lookupBtn');
  const testPlayBtn = $('testPlayBtn');
  const submitBtn = $('submitBtn');
  const clearBtn = $('clearBtn');
  const resetFxParamsBtn = $('resetFxParamsBtn');
  const searchInput = $('searchInput');
  const moveList = $('moveList');
  const formEl = $('moveForm');
  const modeBadge = $('modeBadge');

  let editingId = null;
  let moves = [];
  let notifyTimer = null;

  function setNotification(type, message) {
    notificationBar.textContent = message;
    notificationBar.className = 'notification show ' + type;
    if (notifyTimer) clearTimeout(notifyTimer);
    notifyTimer = setTimeout(() => {
      notificationBar.className = 'notification';
      notificationBar.textContent = '';
    }, 8000);
  }

  function setSelectValue(select, value) {
    value = value == null ? '' : String(value);
    let has = false;
    for (const o of select.options) {
      if (o.value === value) {
        has = true;
        break;
      }
    }
    if (!has && value !== '') {
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = value;
      select.appendChild(opt);
    }
    select.value = value;
  }

  function populateSelect(select, options, keepFirst) {
    select.textContent = '';
    for (const [value, label] of options) {
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = label;
      select.appendChild(opt);
    }
    if (keepFirst) select.selectedIndex = 0;
  }

  async function loadMoves() {
    try {
      const res = await fetch('/api/admin/moves');
      const data = await res.json();
      moves = Array.isArray(data) ? data : [];
      countBadge.textContent = `登録件数: ${moves.length} 件`;
      renderCards();
    } catch (err) {
      setNotification('error', `技一覧の取得に失敗しました（${err.message}）`);
    }
  }

  function makeTypeBadge(type) {
    const b = document.createElement('span');
    b.className = 'type-badge';
    b.textContent = type;
    if (TYPE_COLORS[type]) b.style.background = TYPE_COLORS[type];
    return b;
  }

  function makeCard(m) {
    const card = document.createElement('div');
    card.className = 'pokemon-card';
    card.dataset.id = m.id;

    const body = document.createElement('div');
    body.className = 'card-body';

    const titleRow = document.createElement('div');
    titleRow.className = 'card-title-row';
    const nameEl = document.createElement('span');
    nameEl.className = 'card-name';
    nameEl.textContent = m.name;
    titleRow.appendChild(nameEl);
    if (m.nameEn) {
      const ne = document.createElement('span');
      ne.className = 'card-name-en';
      ne.textContent = m.nameEn;
      titleRow.appendChild(ne);
    }
    body.appendChild(titleRow);

    const badgeRow = document.createElement('div');
    badgeRow.className = 'card-badges';
    if (m.moveType) badgeRow.appendChild(makeTypeBadge(m.moveType));
    if (m.moveCategory) {
      const c = document.createElement('span');
      c.className = 'rank-badge';
      c.textContent = m.moveCategory;
      badgeRow.appendChild(c);
    }
    if (m.movePower != null) {
      const p = document.createElement('span');
      p.className = 'tag-badge';
      p.textContent = `威力 ${m.movePower}`;
      badgeRow.appendChild(p);
    }
    body.appendChild(badgeRow);

    const layers = Array.isArray(m.fxLayers) ? m.fxLayers : [];
    const shakeLabels = { none: 'なし', normal: 'ふつう', strong: 'つよい' };
    const stats = document.createElement('div');
    stats.className = 'card-stats';
    stats.textContent =
      `レイヤー: ${layers.length > 0 ? layers.join(' → ') : '（未指定：自動エフェクト）'} / ` +
      `サイズ: ${m.fxScale ?? MOVE_FX_DEFAULTS.fxScale}x / ` +
      `時間: ${m.fxDurationMs ?? MOVE_FX_DEFAULTS.fxDurationMs}ms / ` +
      `間隔: ${m.fxIntervalMs ?? MOVE_FX_DEFAULTS.fxIntervalMs}ms / ` +
      `揺れ: ${shakeLabels[m.fxShake] ?? shakeLabels[MOVE_FX_DEFAULTS.fxShake]}`;
    body.appendChild(stats);

    const sfx = document.createElement('div');
    sfx.className = 'card-move';
    sfx.innerHTML =
      `<span class="sfx-label">攻撃SE: ${m.sfxAttackId || 'default'}</span>` +
      `<span class="sfx-label">被弾SE: ${m.sfxHitId || 'default'}</span>`;
    body.appendChild(sfx);

    const actions = document.createElement('div');
    actions.className = 'card-actions';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn btn-mini btn-edit';
    editBtn.textContent = '編集';
    editBtn.addEventListener('click', () => startEdit(m));
    actions.appendChild(editBtn);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-mini btn-delete';
    delBtn.textContent = '削除';
    delBtn.addEventListener('click', () => deleteMove(m));
    actions.appendChild(delBtn);

    body.appendChild(actions);
    card.appendChild(body);
    return card;
  }

  function renderCards() {
    const q = (searchInput.value || '').trim().toLowerCase();
    const rows = moves.filter((m) => {
      if (!q) return true;
      const layers = Array.isArray(m.fxLayers) ? m.fxLayers : [];
      const haystack = [
        m.name,
        m.nameEn,
        m.moveType,
        m.moveCategory,
        m.fxColorType,
        layers.join(' '),
        m.sfxAttackId,
        m.sfxHitId,
      ]
        .map((v) => (v == null ? '' : String(v).toLowerCase()))
        .join(' ');
      return haystack.includes(q);
    });

    moveList.textContent = '';

    if (rows.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-list';
      empty.textContent = q ? '該当する技が見つかりません' : '登録済み技はまだありません';
      moveList.appendChild(empty);
      return;
    }

    for (const m of rows) {
      moveList.appendChild(makeCard(m));
    }
  }

  function setEditingMode(id) {
    editingId = id;
    if (id == null) {
      modeBadge.textContent = '新規登録モード';
      modeBadge.className = 'mode-badge mode-new';
    } else {
      modeBadge.textContent = `編集中（ID: ${id}）`;
      modeBadge.className = 'mode-badge mode-edit';
    }
  }

  function startEdit(m) {
    setEditingMode(m.id);
    $('fieldId').value = m.id || '';
    $('fieldName').value = m.name || '';
    $('fieldNameEn').value = m.nameEn || '';
    setSelectValue($('fieldMoveType'), m.moveType || '');
    setSelectValue($('fieldMoveCategory'), m.moveCategory || '');
    $('fieldMovePower').value = m.movePower != null ? String(m.movePower) : '';
    setSelectValue($('fieldFxColorType'), m.fxColorType || '');
    const layers = Array.isArray(m.fxLayers) ? m.fxLayers : [];
    $('fieldLayer1').value = layers[0] || '';
    $('fieldLayer2').value = layers[1] || '';
    $('fieldLayer3').value = layers[2] || '';
    $('fieldFxDurationMs').value = String(m.fxDurationMs ?? MOVE_FX_DEFAULTS.fxDurationMs);
    $('fieldFxIntervalMs').value = String(m.fxIntervalMs ?? MOVE_FX_DEFAULTS.fxIntervalMs);
    $('fieldFxScale').value = String(m.fxScale ?? MOVE_FX_DEFAULTS.fxScale);
    $('fieldFxShake').value = m.fxShake || MOVE_FX_DEFAULTS.fxShake;
    setSelectValue($('fieldSfxAttack'), m.sfxAttackId || 'default');
    setSelectValue($('fieldSfxHit'), m.sfxHitId || 'default');
    renderPreview();
    $('panelForm').scrollIntoView({ behavior: 'smooth', block: 'start' });
    setNotification(
      'success',
      `「${m.name}」（${m.id}）を編集中にしました。値を変更して「DBに登録 / 更新」を押してください。`,
    );
  }

  async function deleteMove(m) {
    const ok = window.confirm(`${m.name}（${m.id}）を削除しますか？`);
    if (!ok) return;
    try {
      const res = await fetch(
        `/api/admin/moves/${encodeURIComponent(m.id)}`,
        { method: 'DELETE' },
      );
      const data = await res.json();
      if (res.ok) {
        setNotification('success', `「${m.name}」を削除しました。`);
        if (editingId === m.id) clearForm(true);
        loadMoves();
      } else {
        setNotification('error', data.error || `削除に失敗しました（HTTP ${res.status}）`);
      }
    } catch (err) {
      setNotification('error', `削除に失敗しました（${err.message}）`);
    }
  }

  // PokeAPI による英語名からのタイプ・威力補完（既存 /api/admin/lookup-meta を利用）
  async function handleLookupMeta() {
    const nameEn = $('fieldNameEn').value.trim();
    if (nameEn === '') {
      setNotification('error', '先に英語名を入力してください');
      return;
    }
    lookupBtn.disabled = true;
    const oldLabel = lookupBtn.textContent;
    lookupBtn.textContent = '補完中...';
    try {
      const res = await fetch('/api/admin/lookup-meta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ moveNameEn: nameEn }),
      });
      const data = await res.json();
      if (res.ok) {
        const mm = data.moveMeta;
        let applied = false;
        if (mm?.moveType) { setSelectValue($('fieldMoveType'), mm.moveType); applied = true; }
        if (mm?.moveCategory) { setSelectValue($('fieldMoveCategory'), mm.moveCategory); applied = true; }
        if (mm?.movePower != null) {
          $('fieldMovePower').value = String(mm.movePower);
          applied = true;
        }
        renderPreview();
        setNotification(
          applied ? 'success' : 'error',
          applied ? '技タイプ・分類・威力を補完しました' : '該当データが見つかりませんでした',
        );
      } else {
        setNotification('error', data.error || `補完に失敗しました（HTTP ${res.status}）`);
      }
    } catch (err) {
      setNotification('error', `補完に失敗しました（${err.message}）`);
    } finally {
      lookupBtn.disabled = false;
      lookupBtn.textContent = oldLabel;
    }
  }

  function handleFormSubmit(e) {
    e.preventDefault();

    const name = $('fieldName').value.trim();
    if (name === '') {
      setNotification('error', '技名は必須です');
      return;
    }

    const rawPower = $('fieldMovePower').value.trim();
    let movePower = null;
    if (rawPower !== '') {
      const n = Number(rawPower);
      if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) {
        setNotification('error', '技威力は 0 以上の整数で入力してください');
        return;
      }
      movePower = n;
    }

    const rawDuration = $('fieldFxDurationMs').value.trim();
    let fxDurationMs = MOVE_FX_DEFAULTS.fxDurationMs;
    if (rawDuration !== '') {
      const d = Number(rawDuration);
      if (!Number.isInteger(d) || d <= 0) {
        setNotification('error', '演出時間は正の整数（ms）で入力してください');
        return;
      }
      fxDurationMs = d;
    }

    const rawInterval = $('fieldFxIntervalMs').value.trim();
    let fxIntervalMs = MOVE_FX_DEFAULTS.fxIntervalMs;
    if (rawInterval !== '') {
      const iv = Number(rawInterval);
      if (!Number.isInteger(iv) || iv < 0) {
        setNotification('error', '技ごとの間隔は 0 以上の整数（ms）で入力してください');
        return;
      }
      fxIntervalMs = iv;
    }

    const rawScale = $('fieldFxScale').value.trim();
    let fxScale = MOVE_FX_DEFAULTS.fxScale;
    if (rawScale !== '') {
      const sc = Number(rawScale);
      if (!Number.isFinite(sc) || sc < 0.1) {
        setNotification('error', 'エフェクトサイズ倍率は 0.1 以上の数値で入力してください');
        return;
      }
      fxScale = sc;
    }

    const fxShake = $('fieldFxShake').value || MOVE_FX_DEFAULTS.fxShake;

    const payload = {
      name,
      nameEn: $('fieldNameEn').value.trim(),
      moveType: $('fieldMoveType').value,
      moveCategory: $('fieldMoveCategory').value,
      movePower,
      fxColorType: $('fieldFxColorType').value,
      fxLayers: getFormLayers(),
      fxDurationMs,
      fxIntervalMs,
      fxScale,
      fxShake,
      sfxAttackId: $('fieldSfxAttack').value,
      sfxHitId: $('fieldSfxHit').value,
    };
    const id = $('fieldId').value.trim();
    if (id !== '') payload.id = id;

    submitBtn.disabled = true;
    fetch('/api/admin/moves', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
      .then((res) =>
        res.json().then((data) => ({ ok: res.ok, data, status: res.status })),
      )
      .then(({ ok, data, status }) => {
        if (ok) {
          setNotification('success', `「${data.name}」を技マスタに登録しました。`);
          clearForm(true);
          loadMoves();
        } else {
          setNotification('error', data.error || `登録に失敗しました（HTTP ${status}）`);
        }
      })
      .catch((err) => {
        setNotification('error', `登録に失敗しました（${err.message}）`);
      })
      .finally(() => {
        submitBtn.disabled = false;
      });
  }

  function clearForm(silent) {
    formEl.reset();
    $('fieldId').value = '';
    $('fieldMoveType').value = '';
    $('fieldMoveCategory').value = '特殊';
    $('fieldFxColorType').value = '';
    $('fieldLayer1').value = '';
    $('fieldLayer2').value = '';
    $('fieldLayer3').value = '';
    applyFxDefaults();
    $('fieldSfxAttack').value = 'default';
    $('fieldSfxHit').value = 'default';
    setEditingMode(null);
    renderPreview();
    if (!silent) setNotification('success', 'フォームをクリアしました。');
  }

  function init() {
    populateSelect($('fieldMoveType'), [['', '（未設定）']].concat(TYPE_LIST.map((t) => [t, t])), true);
    populateSelect($('fieldFxColorType'), [['', '（未指定：技タイプと同じ）']].concat(TYPE_LIST.map((t) => [t, t])), true);
    populateSelect($('fieldLayer1'), LAYER1_OPTIONS, true);
    populateSelect($('fieldLayer2'), LAYER2_OPTIONS, true);
    populateSelect($('fieldLayer3'), LAYER3_OPTIONS, true);
    populateSelect($('fieldSfxAttack'), ATTACK_SFX_OPTIONS, true);
    populateSelect($('fieldSfxHit'), HIT_SFX_OPTIONS, true);

    reloadBtn.addEventListener('click', loadMoves);
    lookupBtn.addEventListener('click', handleLookupMeta);
    testPlayBtn.addEventListener('click', testPlay);
    formEl.addEventListener('submit', handleFormSubmit);
    clearBtn.addEventListener('click', () => clearForm(false));
    resetFxParamsBtn.addEventListener('click', () => {
      applyFxDefaults();
      renderPreview();
      setNotification('success', 'エフェクト数値を標準値にセットしました。');
    });
    searchInput.addEventListener('input', renderCards);

    // フォーム変更でプレビューをリアルタイム更新
    const previewFields = [
      'fieldMoveType',
      'fieldFxColorType',
      'fieldLayer1',
      'fieldLayer2',
      'fieldLayer3',
      'fieldFxDurationMs',
      'fieldFxIntervalMs',
      'fieldFxScale',
      'fieldFxShake',
      'pvAttackerPlayer',
      'pvAttackerEnemy',
      'pvTargetAll',
      'pvTargetSingle',
    ];
    for (const id of previewFields) {
      $(id).addEventListener('change', renderPreview);
    }

    loadMoves();
    renderPreview();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
