// E2E モックサーバー専用：固定ポケモンデータ・初期レスポンス定義
// ============================================================
// 実サーバー（battle-app/server / ocr_server）には一切 import しない。
// フロントエンド（EntryScreen / BattleStage / OnlineBattleScreen）が必要とする
// 全フィールド（id, name, maxHp, atk, def, spd, moveName, moveType,
// moveCategory, isSpecial, gimmickType, type1, type2, sprites）を必ず含める。
// スプライトは既存の静的アセット（/assets/0383_*, /assets/0483_*）を指定する。
// ESM（package.json の "type": "module" に合わせる）。

// 固定ポケモンマスタ（最低 6〜10 体）。
// 値は src/data/pokemonMaster.js と同一の順・同一の基礎ステータスであり、
// 決定論的なテスト結果（E2E での先発3体の一致確認）を保証する。
export const MOCK_POKEMONS = [
  {
    id: "0383",
    name: "グラードン",
    maxHp: 180,
    atk: 110,
    def: 95,
    spd: 3,
    moveName: "だんがいのつるぎ",
    moveType: "じめん",
    moveCategory: "物理",
    isSpecial: false,
    gimmickType: "",
    type1: "じめん",
    type2: "",
    sprites: { front: "/assets/0383_front.png", back: "/assets/0383_back.png" },
  },
  {
    id: "0483",
    name: "ディアルガ",
    maxHp: 180,
    atk: 110,
    def: 100,
    spd: 5,
    moveName: "ダイアウール",
    moveType: "ひんしゅう",
    moveCategory: "物理",
    isSpecial: false,
    gimmickType: "",
    type1: "ひんしゅう",
    type2: "",
    sprites: { front: "/assets/0483_front.png", back: "/assets/0483_back.png" },
  },
  {
    id: "T001",
    name: "テストポケモン1",
    maxHp: 120,
    atk: 90,
    def: 70,
    spd: 2,
    moveName: "イワヤブ",
    moveType: "いけい",
    moveCategory: "物理",
    isSpecial: false,
    gimmickType: "",
    type1: "いけい",
    type2: "",
    sprites: { front: "/assets/0383_front.png", back: "/assets/0383_back.png" },
  },
  {
    id: "T002",
    name: "テストポケモン2",
    maxHp: 100,
    atk: 120,
    def: 55,
    spd: 4,
    moveName: "かまあき",
    moveType: "むす",
    moveCategory: "物理",
    isSpecial: false,
    gimmickType: "",
    type1: "むす",
    type2: "",
    sprites: { front: "/assets/0483_front.png", back: "/assets/0483_back.png" },
  },
  {
    id: "T003",
    name: "テストポケモン3",
    maxHp: 150,
    atk: 70,
    def: 100,
    spd: 1,
    moveName: "にわあひ",
    moveType: "ほし",
    moveCategory: "物理",
    isSpecial: false,
    gimmickType: "",
    type1: "ほし",
    type2: "",
    sprites: { front: "/assets/0383_front.png", back: "/assets/0383_back.png" },
  },
  {
    id: "T004",
    name: "テストポケモン4",
    maxHp: 80,
    atk: 130,
    def: 40,
    spd: 5,
    moveName: "ふぶき",
    moveType: "いち",
    moveCategory: "特殊",
    isSpecial: true,
    gimmickType: "",
    type1: "いち",
    type2: "",
    sprites: { front: "/assets/0483_front.png", back: "/assets/0483_back.png" },
  },
  {
    id: "T005",
    name: "テストポケモン5",
    maxHp: 160,
    atk: 85,
    def: 110,
    spd: 2,
    moveName: "かべおろし",
    moveType: "ぞく",
    moveCategory: "物理",
    isSpecial: false,
    gimmickType: "",
    type1: "ぞく",
    type2: "",
    sprites: { front: "/assets/0383_front.png", back: "/assets/0383_back.png" },
  },
  {
    id: "T006",
    name: "テストポケモン6",
    maxHp: 90,
    atk: 100,
    def: 60,
    spd: 3,
    moveName: "でんげきつは",
    moveType: "かた",
    moveCategory: "特殊",
    isSpecial: true,
    gimmickType: "",
    type1: "かた",
    type2: "",
    sprites: { front: "/assets/0483_front.png", back: "/assets/0483_back.png" },
  },
  {
    id: "T007",
    name: "テストポケモン7",
    maxHp: 110,
    atk: 95,
    def: 80,
    spd: 3,
    moveName: "おはるはな",
    moveType: "ほえん",
    moveCategory: "物理",
    isSpecial: false,
    gimmickType: "",
    type1: "ほえん",
    type2: "",
    sprites: { front: "/assets/0383_front.png", back: "/assets/0383_back.png" },
  },
  {
    id: "T008",
    name: "テストポケモン8",
    maxHp: 140,
    atk: 75,
    def: 90,
    spd: 4,
    moveName: "かまのつな",
    moveType: "いけい",
    moveCategory: "物理",
    isSpecial: false,
    gimmickType: "",
    type1: "いけい",
    type2: "",
    sprites: { front: "/assets/0483_front.png", back: "/assets/0483_back.png" },
  },
];

// ---------------------------------------------------------------------------
// 固定技マスタ（mock battle server の GET /api/moves 返却値）
// ============================================================
// src/utils/moveApi.js が期待するスキーマに準拠：
//   name / fxColorType / fxLayers / fxDurationMs / sfxAttackId / sfxHitId
// MOCK_POKEMONS の全 moveName を網羅することで、バトル演出時に
// 必ず演出レシピが解決される（レイヤー演出の検証にも使える）。
// 決定論的：Math.random() 不使用。
// ---------------------------------------------------------------------------
export const MOCK_MOVES = [
  {
    name: "だんがいのつるぎ",
    fxColorType: "じめん",
    fxLayers: ["aura_rise", "ground_wave", "burst_ring"],
    fxDurationMs: 450,
    sfxAttackId: "default",
    sfxHitId: "default",
  },
  {
    name: "ふぶき",
    fxColorType: "こおり",
    fxLayers: ["aura_rise", "wind_storm", "ice_crystals"],
    fxDurationMs: 700,
    sfxAttackId: "blizzard_wind",
    sfxHitId: "ice_shatter",
  },
  {
    name: "ダイアウール",
    fxColorType: "",
    fxLayers: ["charge_orb", "beam_ray", "burst_ring"],
    fxDurationMs: 450,
    sfxAttackId: "beam_laser",
    sfxHitId: "impact_heavy",
  },
  {
    name: "イワヤブ",
    fxColorType: "",
    fxLayers: ["charge_orb", "ground_wave", "slash_cross"],
    fxDurationMs: 400,
    sfxAttackId: "slash_sharp",
    sfxHitId: "impact_heavy",
  },
  {
    name: "かまあき",
    fxColorType: "",
    fxLayers: ["aura_rise", "ground_wave", "burst_ring"],
    fxDurationMs: 450,
    sfxAttackId: "default",
    sfxHitId: "default",
  },
  {
    name: "にわあひ",
    fxColorType: "",
    fxLayers: ["aura_rise", "beam_ray", "burst_ring"],
    fxDurationMs: 450,
    sfxAttackId: "default",
    sfxHitId: "default",
  },
  {
    name: "かべおろし",
    fxColorType: "",
    fxLayers: ["charge_orb", "ground_wave", "slash_cross"],
    fxDurationMs: 400,
    sfxAttackId: "slash_sharp",
    sfxHitId: "impact_heavy",
  },
  {
    name: "でんげきつは",
    fxColorType: "",
    fxLayers: ["charge_orb", "beam_ray", "bolt_strike"],
    fxDurationMs: 450,
    sfxAttackId: "thunder_zap",
    sfxHitId: "impact_heavy",
  },
  {
    name: "おはるはな",
    fxColorType: "",
    fxLayers: ["aura_rise", "beam_ray", "burst_ring"],
    fxDurationMs: 450,
    sfxAttackId: "aura_chime",
    sfxHitId: "default",
  },
  {
    name: "かまのつな",
    fxColorType: "",
    fxLayers: ["charge_orb", "ground_wave", "burst_ring"],
    fxDurationMs: 400,
    sfxAttackId: "default",
    sfxHitId: "default",
  },
];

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
    { text: "グラードン", score: 0.98, lang: "jp", box: [[10, 10], [120, 10], [120, 34], [10, 34]] },
    { text: "180", score: 0.95, lang: "en", box: [[140, 10], [200, 10], [200, 34], [140, 34]] },
    { text: "だんがいのつるぎ", score: 0.92, lang: "jp", box: [[10, 44], [220, 44], [220, 68], [10, 68]] },
  ],
};

// ---------------------------------------------------------------------------
// デフォルトのピック認識結果（battle-app/server /api/recognize-pick の返却値）
// 同一の JSON スキーマ（pokemonId / name / confidence / pokemon /
// matchedDetails / orientation / extractedTexts / isMock）で返す。
// ---------------------------------------------------------------------------
export const DEFAULT_RECOGNIZE_RESPONSE = {
  pokemonId: "0383",
  name: "グラードン",
  confidence: 0.98,
  pokemon: { ...MOCK_POKEMONS[0] },
  matchedDetails: { bestName: "グラードン", bestHp: "180", score: 0.98 },
  orientation: DEFAULT_OCR_RESPONSE.orientation,
  extractedTexts: DEFAULT_OCR_RESPONSE.texts,
  isMock: true,
};
