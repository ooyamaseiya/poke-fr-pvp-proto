// E2E モックサーバー専用：ポケモンマスタ参照・初期レスポンス定義
// ============================================================
// ポケモンマスタは src/data/pokemonMaster.js を直接 import して単一情報源
// とする（SQLite からの再生成でモックがズレないため）。
// フロントエンド（EntryScreen / BattleStage / OnlineBattleScreen）が必要とする
// 全フィールド（id, name, maxHp, atk, def, spd, moveName, moveType,
// moveCategory, isSpecial, gimmickType, type1, type2, sprites）を必ず含める。
// ESM（package.json の "type": "module" に合わせる）。

import { POKEMON_MASTER } from "../../src/data/pokemonMaster.js";

export const MOCK_POKEMONS = POKEMON_MASTER;

// ---------------------------------------------------------------------------
// 固定技マスタ（mock battle server の GET /api/moves 返却値）
// ============================================================
// src/utils/moveApi.js が期待するスキーマに準拠：
//   name / fxColorType / fxLayers / fxDurationMs / sfxAttackId / sfxHitId
// POKEMON_MASTER の moveName から動的に生成し、マスタの再生成で
// 演出レシピが未解決にならないようにする。
// 決定論的：Math.random() 不使用。
// ---------------------------------------------------------------------------
const MOVE_FX_RECIPES = {
  "れいとうビーム": {
    fxColorType: "こおり",
    fxLayers: ["aura_rise", "beam_ray", "ice_crystals"],
    fxDurationMs: 450,
    sfxAttackId: "ice_beam",
    sfxHitId: "ice_shatter",
  },
  "ふぶき": {
    fxColorType: "こおり",
    fxLayers: ["aura_rise", "wind_storm", "ice_crystals"],
    fxDurationMs: 700,
    sfxAttackId: "blizzard_wind",
    sfxHitId: "ice_shatter",
  },
  "マジカルシャイン": {
    fxColorType: "フェアリー",
    fxLayers: ["aura_rise", "beam_ray", "burst_ring"],
    fxDurationMs: 450,
    sfxAttackId: "beam_laser",
    sfxHitId: "impact_heavy",
  },
  "きょじゅうざん": {
    fxColorType: "はがね",
    fxLayers: ["charge_orb", "slash_cross", "burst_ring"],
    fxDurationMs: 400,
    sfxAttackId: "slash_sharp",
    sfxHitId: "impact_heavy",
  },
  "きょじゅうだん": {
    fxColorType: "はがね",
    fxLayers: ["charge_orb", "ground_wave", "slash_cross"],
    fxDurationMs: 400,
    sfxAttackId: "slash_sharp",
    sfxHitId: "impact_heavy",
  },
  "シャドーダイブ": {
    fxColorType: "ゴースト",
    fxLayers: ["aura_rise", "charge_orb", "burst_ring"],
    fxDurationMs: 450,
    sfxAttackId: "dark_pulse",
    sfxHitId: "impact_heavy",
  },
  "アームハンマー": {
    fxColorType: "かくとう",
    fxLayers: ["charge_orb", "ground_wave", "burst_ring"],
    fxDurationMs: 400,
    sfxAttackId: "strike_heavy",
    sfxHitId: "impact_heavy",
  },
  "ドラゴンダイブ": {
    fxColorType: "ドラゴン",
    fxLayers: ["charge_orb", "beam_ray", "burst_ring"],
    fxDurationMs: 450,
    sfxAttackId: "dragon_roar",
    sfxHitId: "impact_heavy",
  },
  "ストーンエッジ": {
    fxColorType: "いわ",
    fxLayers: ["charge_orb", "ground_wave", "slash_cross"],
    fxDurationMs: 400,
    sfxAttackId: "slash_sharp",
    sfxHitId: "impact_heavy",
  },
  "インファイト": {
    fxColorType: "かくとう",
    fxLayers: ["charge_orb", "ground_wave", "burst_ring"],
    fxDurationMs: 400,
    sfxAttackId: "strike_heavy",
    sfxHitId: "impact_heavy",
  },
};

const FALLBACK_MOVE_FX = {
  fxColorType: "",
  fxLayers: ["aura_rise", "burst_ring"],
  fxDurationMs: 450,
  sfxAttackId: "default",
  sfxHitId: "default",
};

export const MOCK_MOVES = [...new Set(POKEMON_MASTER.map((p) => p.moveName))].map(
  (name) => ({ name, ...(MOVE_FX_RECIPES[name] ?? FALLBACK_MOVE_FX) }),
);

// ---------------------------------------------------------------------------
// デフォルトの OCR 抽出結果（ocr_server /extract ・ /ocr-upright の返却値）
// ---------------------------------------------------------------------------
export const DEFAULT_OCR_RESPONSE = {
  orientation: {
    predicted_class: 0,
    confidence: 1.0,
    fallback_used: false,
  },
  texts: [
    { text: "ラプラス", score: 0.98, lang: "jp", box: [[10, 10], [120, 10], [120, 34], [10, 34]] },
    { text: "236", score: 0.95, lang: "en", box: [[140, 10], [200, 10], [200, 34], [140, 34]] },
    { text: "れいとうビーム", score: 0.92, lang: "jp", box: [[10, 44], [220, 44], [220, 68], [10, 68]] },
  ],
};

// ---------------------------------------------------------------------------
// デフォルトのピック認識結果（battle-app/server /api/recognize-pick の返却値）
// 同一の JSON スキーマ（pokemonId / name / confidence / pokemon /
// matchedDetails / orientation / extractedTexts / isMock）で返す。
// マスタ先頭（POKEMON_MASTER[0]）を認識結果にする。
// ---------------------------------------------------------------------------
export const DEFAULT_RECOGNIZE_RESPONSE = {
  pokemonId: POKEMON_MASTER[0].id,
  name: POKEMON_MASTER[0].name,
  confidence: 0.98,
  pokemon: { ...POKEMON_MASTER[0] },
  matchedDetails: {
    bestName: POKEMON_MASTER[0].name,
    bestHp: String(POKEMON_MASTER[0].maxHp),
    score: 0.98,
  },
  orientation: DEFAULT_OCR_RESPONSE.orientation,
  extractedTexts: DEFAULT_OCR_RESPONSE.texts,
  isMock: true,
};
