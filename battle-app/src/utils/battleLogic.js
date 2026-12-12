// バトル用純粋関数・定数モジュール（BattleScreen / OnlineBattleScreen 共通）
import { LEAD_COUNT, POKEMON_MASTER } from "../data/pokemonMaster.js";

export const MAX_TURNS = 6;
export const FALLBACK_TEAM = POKEMON_MASTER.slice(0, LEAD_COUNT);

// 演出状態の初期値（AttackEffectOverlay / SpecialCutInOverlay が参照）
export const INITIAL_ANIM_STATE = {
  phase: "idle",
  attackerSide: null,
  defenderSide: null,
  attackerIndex: null,
  defenderIndex: null,
  targetIndices: [],
  moveName: "",
  moveType: "",
  moveCategory: "",
  isSpecial: false,
  effectiveness: 1,
  damage: 0,
  gimmickType: "",
  attackerName: "",
  // Step 3: 技登録コンソールの演出レシピ（/api/moves から解決）
  fxColorType: "",
  fxLayers: [],
  fxDurationMs: 450,
  sfxAttackId: "",
  sfxHitId: "",
};

// props を受けて先発3体の配列に正規化（未定義・空配列はフォールバック）
export function normalizeTeam(team) {
  if (!Array.isArray(team) || team.length === 0) return FALLBACK_TEAM;
  return team.slice(0, LEAD_COUNT);
}

// フィールド上の状態を初期化
export function makeField(team) {
  return team.map((p) => ({
    ...p,
    currentHp: p.maxHp,
    isFainted: false,
    fatigueTurns: 0,
  }));
}

// 攻撃側1体 → 防御側1体のダメージ計算（最低保証 15）
export function calculateDamage(attacker, defender) {
  const base = Math.floor(attacker.atk * 0.65 - defender.def * 0.25);
  const variance = 0.9 + Math.random() * 0.2;
  return Math.max(15, Math.floor(base * variance));
}

// 全体攻撃の結果だけを事前計算
export function computeDamageResult(attacker, defenderField) {
  let totalDamage = 0;
  const nextField = defenderField.map((p) => {
    if (p.isFainted) return p;
    const dmg = calculateDamage(attacker, p);
    const nextHp = Math.max(0, p.currentHp - dmg);
    totalDamage += dmg;
    return { ...p, currentHp: nextHp, isFainted: nextHp <= 0 };
  });
  return { nextField, totalDamage };
}

// 詰み防止ルール：生存ポケモン全員が疲労中なら最小疲労値を差し引く
export function preventSoftlock(field) {
  const survivors = field.filter((p) => !p.isFainted);
  if (survivors.length === 0) return field;
  if (!survivors.every((p) => p.fatigueTurns > 0)) return field;
  const minFatigue = Math.min(...survivors.map((p) => p.fatigueTurns));
  return field.map((p) =>
    p.isFainted
      ? p
      : { ...p, fatigueTurns: Math.max(0, p.fatigueTurns - minFatigue) },
  );
}

// 疲労状態の更新（非攻撃 -1 / 攻撃 2 / 詰み防止）
export function updateFatigue(field, attacked) {
  const decremented = field.map((p, i) => {
    const wasAttacker = attacked.has(i);
    let fatigue = p.fatigueTurns;
    if (!wasAttacker && fatigue > 0) fatigue = Math.max(0, fatigue - 1);
    if (wasAttacker) fatigue = 2;
    return { ...p, fatigueTurns: fatigue };
  });
  return preventSoftlock(decremented);
}

// すばやさ比較による先攻・後攻の決定（同速はランダム）
export function determineTurnOrder(p1Pokemon, p2Pokemon) {
  if (p1Pokemon.spd > p2Pokemon.spd) {
    return { first: "P1", second: "P2", isTie: false };
  }
  if (p2Pokemon.spd > p1Pokemon.spd) {
    return { first: "P2", second: "P1", isTie: false };
  }
  const first = Math.random() < 0.5 ? "P1" : "P2";
  return {
    first,
    second: first === "P1" ? "P2" : "P1",
    isTie: true,
  };
}

// 生存ポケモン数（フィールド生存数 + 控え数）
export function countAlive(field, bench) {
  const fieldAlive = field.filter((p) => !p.isFainted).length;
  return fieldAlive + bench.length;
}

// 残りHP合計（場の生存HP + 控えmaxHp）
export function calcTotalRemainingHp(field, bench) {
  const fieldHp = field.reduce(
    (sum, p) => sum + (p.isFainted ? 0 : Math.max(0, p.currentHp)),
    0,
  );
  const benchHp = bench.reduce((sum, p) => sum + p.maxHp, 0);
  return fieldHp + benchHp;
}

// 勝敗判定（KO数 → 残りHP合計 → 引き分け）
export function judgeBattleResult(
  p1Field,
  p1Bench,
  p2Field,
  p2Bench,
  p1InitialTotal = 6,
  p2InitialTotal = 6,
) {
  const p1Alive = countAlive(p1Field, p1Bench);
  const p2Alive = countAlive(p2Field, p2Bench);
  const p1Ko = Math.max(0, p2InitialTotal - p2Alive);
  const p2Ko = Math.max(0, p1InitialTotal - p1Alive);
  const p1RemainingHp = calcTotalRemainingHp(p1Field, p1Bench);
  const p2RemainingHp = calcTotalRemainingHp(p2Field, p2Bench);

  let winner;
  let reason;
  if (p1Ko > p2Ko) {
    winner = "P1";
    reason =
      p2Alive === 0
        ? `${p1Ko}たい ぜんめつで しょうり！`
        : "たおした かずで しょうり！";
  } else if (p2Ko > p1Ko) {
    winner = "P2";
    reason =
      p1Alive === 0
        ? `${p2Ko}たい ぜんめつで しょうり！`
        : "たおした かずで しょうり！";
  } else if (p1RemainingHp > p2RemainingHp) {
    winner = "P1";
    reason = "のこりHP ごうけいで はんていがち！";
  } else if (p2RemainingHp > p1RemainingHp) {
    winner = "P2";
    reason = "のこりHP ごうけいで はんていがち！";
  } else {
    winner = "DRAW";
    reason = "たおした かずも HPも おなじ！";
  }

  return { winner, reason, p1Ko, p2Ko, p1RemainingHp, p2RemainingHp };
}

// HPバーの色（>50% 緑 / 21〜50% 黄 / <=20% 赤）
export function hpBarColor(p) {
  const ratio = p.currentHp / p.maxHp;
  if (ratio > 0.5) return "#30B830";
  if (ratio >= 0.21) return "#F8C028";
  return "#E83030";
}

// ===== 攻撃相性・評価ヘルパー（BattleConfirmBox の相手データ表示用）=====

// 18タイプの相性表（攻撃タイプ → 防御タイプ → 倍率）
// 未記載の組み合わせは 1倍（通常）。0 は「こうかがない」（無効）。
export const TYPE_CHART = {
  "ノーマル": { "いわ": 0.5, "はがね": 0.5, "ゴースト": 0 },
  "ほのお": { "くさ": 2, "こおり": 2, "むし": 2, "はがね": 2, "みず": 0.5, "いわ": 0.5, "ドラゴン": 0.5, "ほのお": 0.5 },
  "みず": { "ほのお": 2, "じめん": 2, "いわ": 2, "みず": 0.5, "くさ": 0.5, "でんき": 0.5, "ドラゴン": 0.5 },
  "でんき": { "みず": 2, "ひこう": 2, "くさ": 0.5, "じめん": 0, "でんき": 0.5, "ドラゴン": 0.5 },
  "くさ": { "みず": 2, "じめん": 2, "いわ": 2, "ほのお": 0.5, "みず": 0.5, "くさ": 0.5, "ドラゴン": 0.5, "どく": 0.5, "むし": 0.5, "はがね": 0.5, "ひこう": 0.5 },
  "こおり": { "くさ": 2, "じめん": 2, "ひこう": 2, "ドラゴン": 2, "ほのお": 0.5, "みず": 0.5, "こおり": 0.5, "はがね": 0.5 },
  "かくとう": { "ノーマル": 2, "こおり": 2, "いわ": 2, "あく": 2, "はがね": 2, "どく": 0.5, "ひこう": 0.5, "エスパー": 0.5, "むし": 0.5, "フェアリー": 0.5, "ゴースト": 0 },
  "どく": { "くさ": 2, "どく": 2, "フェアリー": 2, "じめん": 0.5, "いわ": 0.5, "はがね": 0.5, "どく": 0.5, "ゴースト": 0 },
  "じめん": { "ほのお": 2, "いわ": 2, "でんき": 2, "はがね": 2, "どく": 2, "くさ": 0.5, "むし": 0, "ひこう": 0, "じめん": 0.5 },
  "ひこう": { "くさ": 2, "かくとう": 2, "むし": 2, "でんき": 0.5, "いわ": 0.5, "はがね": 0.5 },
  "エスパー": { "どく": 2, "かくとう": 2, "はがね": 0.5, "エスパー": 0.5, "あく": 0 },
  "むし": { "くさ": 2, "エスパー": 2, "あく": 2, "ほのお": 0.5, "かくとう": 0.5, "どく": 0.5, "ひこう": 0.5, "はがね": 0.5, "ゴースト": 0.5, "いわ": 0.5, "みず": 0.5 },
  "いわ": { "ほのお": 2, "こおり": 2, "むし": 2, "ひこう": 2, "かくとう": 0.5, "じめん": 0.5, "はがね": 0.5 },
  "ゴースト": { "エスパー": 2, "ゴースト": 2, "どく": 0.5, "あく": 0.5, "ノーマル": 0 },
  "ドラゴン": { "ドラゴン": 2, "はがね": 0.5, "こおり": 0, "ドラゴン": 0.5 },
  "あく": { "エスパー": 2, "ゴースト": 2, "かくとう": 0.5, "あく": 0.5, "フェアリー": 0 },
  "はがね": { "こおり": 2, "いわ": 2, "はがね": 2, "フェアリー": 2, "ほのお": 0.5, "みず": 0.5, "でんき": 0.5, "はがね": 0.5, "いわ": 0.5 },
  "フェアリー": { "かくとう": 2, "ドラゴン": 2, "あく": 2, "どく": 0.5, "はがね": 0.5, "フェアリー": 0.5 },
};

// 未設定のタイプのフォールバック
export const DEFAULT_TYPE = "ノーマル";

/**
 * 攻撃技タイプ × 防御側タイプ1/タイプ2 の相性倍率を計算する。
 * どちらかの防御タイプが未設定（空・null）の場合は残りの1タイプだけで算出。
 * 攻撃タイプが未設定（空・null）の場合は「ノーマル」でフォールバック。
 * 未知のタイプの組み合わせは 1倍（通常）を返す（クラッシュしない）。
 * @param {string} moveType - 攻撃技のタイプ
 * @param {string} targetType1 - 防御側のメインタイプ
 * @param {string} targetType2 - 防御側のサブタイプ（任意）
 * @returns {number} 相性倍率（0 / 0.5 / 1 / 2 / 4 など）
 */
export function getTypeEffectiveness(moveType, targetType1, targetType2) {
  const attackType = moveType || DEFAULT_TYPE;
  const chartRow = TYPE_CHART[attackType];
  if (!chartRow) return 1;
  const defenderTypes = [targetType1, targetType2].filter(Boolean);
  let multiplier = 1;
  for (const t of defenderTypes) {
    const m = chartRow[t];
    if (m !== undefined) multiplier *= m;
  }
  return multiplier;
}

/**
 * 攻撃側ポケモン1体と相手ポケモン1体を受け取り、
 * 相性ラベル・先攻目安・ダメージ目安を返す。
 * データ欠損（空文字・null・undefined）はデフォルト値で安全に計算する。
 * @param {object} attacker - 攻撃側ポケモン（moveType / atk / spd など）
 * @param {object} defender - 相手ポケモン（type1 / type2 / def / spd / maxHp など）
 * @returns {{
 *   effectiveness: number,
 *   label: string,
 *   tier: string,
 *   speedLabel: string,
 *   speedTier: string,
 *   damageHint: string,
 * }}
 */
export function evaluateAttackTarget(attacker, defender) {
  const atk = attacker || {};
  const def = defender || {};

  // タイプ相性（未設定は「ノーマル」でフォールバック）
  const moveType = atk.moveType || DEFAULT_TYPE;
  const targetType1 = def.type1 || def.type || DEFAULT_TYPE;
  const targetType2 = def.type2 || null;
  const effectiveness = getTypeEffectiveness(moveType, targetType1, targetType2);

  const label =
    effectiveness > 1
      ? "ばつぐん！"
      : effectiveness === 1
        ? "ふつう"
        : effectiveness > 0
          ? "いまひとつ"
          : "こうかなし";
  const tier =
    effectiveness > 1
      ? "great"
      : effectiveness === 1
        ? "normal"
        : effectiveness > 0
          ? "weak"
          : "none";

  // 先攻・後攻の目安（すばやさ比較。未設定は 0 で扱い）
  const atkSpd = Number(atk.spd) || 0;
  const defSpd = Number(def.spd) || 0;
  const speedLabel =
    atkSpd > defSpd ? "せんこう有利" : atkSpd === defSpd ? "どうそく" : "こうこう";
  const speedTier = atkSpd > defSpd ? "fast" : atkSpd === defSpd ? "tie" : "slow";

  // ダメージ目安（calculateDamage のベース値 × 相性倍率。乱数なしの概算）
  const atkStat = Number(atk.atk) || 100;
  const defStat = Number(def.def) || 100;
  const base = Math.floor(atkStat * 0.65 - defStat * 0.25);
  const estDamage = Math.max(0, base) * effectiveness;
  const maxHp = Number(def.maxHp) || 100;
  const ratio = maxHp > 0 ? estDamage / maxHp : 0;
  const damageHint =
    estDamage <= 0
      ? "なし"
      : ratio >= 0.5
        ? "大"
        : ratio >= 0.2
          ? "中"
          : "小";

  return {
    effectiveness,
    label,
    tier,
    speedLabel,
    speedTier,
    damageHint,
  };
}
