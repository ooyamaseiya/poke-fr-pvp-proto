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

  // レイヤー別パーツ選択肢（[value, label]）
  const LAYER1_OPTIONS = [
    ['', 'なし'],
    ['aura_rise', 'aura_rise（足元オーラ上昇）'],
    ['charge_orb', 'charge_orb（光球収束）'],
  ];
  const LAYER2_OPTIONS = [
    ['', 'なし'],
    ['beam_ray', 'beam_ray（ビーム）'],
    ['wind_storm', 'wind_storm（吹雪・疾風ストリーク）'],
    ['ground_wave', 'ground_wave（地走り衝撃波）'],
  ];
  const LAYER3_OPTIONS = [
    ['', 'なし'],
    ['slash_cross', 'slash_cross（交差斬撃）'],
    ['burst_ring', 'burst_ring（衝撃波リング）'],
    ['sparkle_star', 'sparkle_star（十字星）'],
    ['ice_crystals', 'ice_crystals（氷晶散乱）'],
    ['bolt_strike', 'bolt_strike（稲妻）'],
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
  // 攻撃起点：味方中央スロット (50,74) / 着弾点：敵中央スロット (50,30)
  // 各パーツの SVG 文字列を返す関数マップ（pv-* クラスの CSS アニメーション）

  const STAR_POINTS =
    '0,-5 1.25,-1.25 5,0 1.25,1.25 0,5 -1.25,1.25 -5,0 -1.25,-1.25';
  const SNOW_POINTS =
    '4,0 0.9,0.5 2,3.5 0,1 -2,3.5 -0.9,0.5 -4,0 -0.9,-0.5 -2,-3.5 0,-1 2,-3.5 0.9,-0.5';

  const BURST_DOTS = [
    { dx: 14, dy: 0 },
    { dx: 7, dy: 12 },
    { dx: -7, dy: 12 },
    { dx: -14, dy: 0 },
    { dx: -7, dy: -12 },
    { dx: 7, dy: -12 },
    { dx: 0, dy: 14 },
    { dx: 0, dy: -14 },
  ];

  const SPARKLE_OFFSETS = [
    { x: -11, y: -9, delay: 0 },
    { x: 11, y: -7, delay: 60 },
    { x: -9, y: 9, delay: 120 },
    { x: 10, y: 8, delay: 180 },
  ];

  const PREVIEW_PARTS = {
    aura_rise: () => `<g>
      <ellipse class="pv-aura-ring" cx="50" cy="74" rx="9" ry="3.2"/>
      <ellipse class="pv-aura-ring pv-aura-ring-b" cx="50" cy="74" rx="7" ry="2.6" style="animation-delay:90ms"/>
      <ellipse class="pv-aura-ring pv-aura-ring-c" cx="50" cy="74" rx="5" ry="2" style="animation-delay:180ms"/>
      <circle class="pv-aura-particle" cx="44" cy="74" r="1.4"/>
      <circle class="pv-aura-particle" cx="50" cy="76" r="1.4" style="animation-delay:90ms"/>
      <circle class="pv-aura-particle" cx="56" cy="74" r="1.4" style="animation-delay:180ms"/>
    </g>`,
    charge_orb: () => `<g>
      <circle class="pv-charge-dot" cx="36" cy="74" r="1.8" style="--charge-dx:14px;--charge-dy:0px"/>
      <circle class="pv-charge-dot" cx="64" cy="74" r="1.8" style="--charge-dx:-14px;--charge-dy:0px"/>
      <circle class="pv-charge-dot" cx="50" cy="60" r="1.8" style="--charge-dx:0px;--charge-dy:14px;animation-delay:40ms"/>
      <circle class="pv-charge-dot" cx="50" cy="88" r="1.8" style="--charge-dx:0px;--charge-dy:-14px;animation-delay:40ms"/>
      <circle class="pv-charge-core" cx="50" cy="74" r="4"/>
    </g>`,
    beam_ray: () => `<g>
      <line class="pv-beam-outer" x1="50" y1="74" x2="50" y2="30" pathLength="100"/>
      <line class="pv-beam-core" x1="50" y1="74" x2="50" y2="30" pathLength="100"/>
      <circle class="pv-ring" cx="50" cy="30" r="6"/>
      <circle class="pv-ring pv-ring-b" cx="50" cy="30" r="6"/>
    </g>`,
    wind_storm: () => `<g>
      <rect class="pv-wind-curtain" x="0" y="14" width="100" height="34"/>
      <line class="pv-wind-streak" x1="0" y1="16" x2="100" y2="22" pathLength="100" style="stroke-width:1.8"/>
      <line class="pv-wind-streak pv-wind-streak-glow" x1="0" y1="26" x2="100" y2="30" pathLength="100" style="stroke-width:2.2;animation-delay:40ms"/>
      <line class="pv-wind-streak" x1="0" y1="34" x2="100" y2="42" pathLength="100" style="stroke-width:1.5;animation-delay:20ms"/>
      <line class="pv-wind-streak pv-wind-streak-glow" x1="0" y1="22" x2="100" y2="32" pathLength="100" style="stroke-width:1.2;animation-delay:60ms"/>
      <line class="pv-wind-streak pv-wind-streak-secondary" x1="0" y1="40" x2="100" y2="45" pathLength="100" style="stroke-width:1.8;animation-delay:90ms"/>
      <circle class="pv-ring" cx="50" cy="30" r="6"/>
    </g>`,
    ground_wave: () => `<g>
      <ellipse class="pv-ground-wave" cx="50" cy="78" rx="14" ry="4"/>
      <ellipse class="pv-ground-wave pv-ground-wave-b" cx="50" cy="78" rx="10" ry="3" style="animation-delay:60ms"/>
      <line class="pv-ground-line" x1="30" y1="83" x2="70" y2="83"/>
    </g>`,
    slash_cross: () => `<g>
      <line class="pv-slash" x1="34" y1="46" x2="66" y2="14"/>
      <line class="pv-slash pv-slash-b" x1="34" y1="14" x2="66" y2="46"/>
      <circle class="pv-ring" cx="50" cy="30" r="7"/>
      ${BURST_DOTS.slice(0, 6).map((d, i) =>
        `<circle class="pv-dot" cx="50" cy="30" r="1.6" style="--fx-dx:${d.dx}px;--fx-dy:${d.dy}px;animation-delay:${i * 30}ms"/>`
      ).join('')}
    </g>`,
    burst_ring: () => `<g>
      <circle class="pv-ring" cx="50" cy="30" r="7"/>
      <circle class="pv-ring pv-ring-b" cx="50" cy="30" r="7"/>
      ${BURST_DOTS.map((d, i) =>
        `<circle class="pv-dot" cx="50" cy="30" r="1.7" style="--fx-dx:${d.dx}px;--fx-dy:${d.dy}px;animation-delay:${i * 20}ms"/>`
      ).join('')}
    </g>`,
    sparkle_star: () => `<g>
      ${SPARKLE_OFFSETS.map((o) =>
        `<g transform="translate(${50 + o.x} ${30 + o.y})"><polygon class="pv-sparkle" points="${STAR_POINTS}" style="animation-delay:${o.delay}ms"/></g>`
      ).join('')}
      <line class="pv-spark-flash" x1="38" y1="42" x2="62" y2="18"/>
    </g>`,
    ice_crystals: () => {
      const offsets = [
        { x: -10, y: -8, scale: 1.0, delay: 0 },
        { x: 10, y: -6, scale: 0.8, delay: 50 },
        { x: -7, y: 8, scale: 0.9, delay: 20 },
        { x: 8, y: 7, scale: 0.7, delay: 70 },
        { x: 0, y: -11, scale: 0.6, delay: 40 },
      ];
      return `<g>
      ${offsets.map((o) =>
        `<g transform="translate(${50 + o.x} ${30 + o.y}) scale(${o.scale})"><polygon class="pv-ice-crystal" points="${SNOW_POINTS}" style="animation-delay:${o.delay}ms"/></g>`
      ).join('')}
      <circle class="pv-ring" cx="50" cy="30" r="6"/>
    </g>`;
    },
    bolt_strike: () => `<g>
      <polyline class="pv-bolt" points="56,6 46,16 53,24 48,30"/>
      <circle class="pv-ring" cx="50" cy="30" r="5"/>
    </g>`,
  };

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

  // フォームの現在値でプレビュー（配色・レイヤー）をリアルタイム更新
  function renderPreview() {
    const svg = $('previewSvg');
    const theme = resolveTheme(getFormColorType());
    svg.style.setProperty('--fx-primary', theme.primary);
    svg.style.setProperty('--fx-secondary', theme.secondary);
    svg.style.setProperty('--fx-glow', theme.glow);
    const layers = getFormLayers();
    $('previewFx').innerHTML = layers
      .map((id) => (PREVIEW_PARTS[id] ? PREVIEW_PARTS[id]() : ''))
      .join('');
  }

  // ▶ テスト再生：エフェクト（innerHTML 差し替えで再発火）＋ Web Audio SE
  function testPlay() {
    renderPreview();
    const category = $('fieldMoveCategory').value;
    const presetAttack = $('fieldSfxAttack').value;
    const presetHit = $('fieldSfxHit').value;
    const duration = getFormDuration();
    playAttackSfx(category, presetAttack);
    window.setTimeout(() => {
      playHitSfx(1, presetHit);
    }, duration);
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
    ];
    for (const id of previewFields) {
      $(id).addEventListener('change', renderPreview);
    }

    loadMoves();
    renderPreview();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
