// バランス係数の単一出力源。全バランス値はこのオブジェクトのみから参照する。
export const BALANCE_CONFIG = {
  maxTurns: 6,
  maxGimmickUses: 2,
  gimmickAtkBonus: 20,
  atkMultiplier: 0.55,
  defMultiplier: 0.25,
  minDamage: 10,
  criticalRate: 0.1,
  criticalMultiplier: 1.5,
  spreadMultipliers: {
    1: 1.0,
    2: 0.85,
    3: 0.7,
  },
  switchInGuardMultiplier: 0.75,
  timingMultipliers: {
    PERFECT: 1.25,
    GOOD: 1.1,
    MISS: 1.0,
  },
};

export const MAX_TURNS = BALANCE_CONFIG.maxTurns;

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
  gimmickRank: "",
  didMegaEvolve: false,
  didGimmickTransform: false,
  attackerName: "",
  fxColorType: "",
  fxLayers: [],
  fxDurationMs: 450,
  fxIntervalMs: 350,
  fxScale: 0.7,
  fxShake: "normal",
  sfxAttackId: "",
  sfxHitId: "",
};

// 目押しミニゲームの判定ランクと追加倍率。
// MISS・時間切れでも 1.0 倍で保証し、入力が苦手でも通常ギミック発動と
// 同じダメージを保つバランスにする。
export const GIMMICK_TIMING_RESULTS = {
  PERFECT: {
    rank: "PERFECT",
    label: "パーフェクト！",
    multiplier: BALANCE_CONFIG.timingMultipliers.PERFECT,
  },
  GOOD: {
    rank: "GOOD",
    label: "グッド！",
    multiplier: BALANCE_CONFIG.timingMultipliers.GOOD,
  },
  MISS: {
    rank: "MISS",
    label: "ミス…",
    multiplier: BALANCE_CONFIG.timingMultipliers.MISS,
  },
};

// ジャスト位置（0.75）からのズレ幅で判定する純粋関数
export function evaluateGimmickTiming(progress) {
  const p = typeof progress === "number" ? progress : 0;
  const diff = Math.abs(p - 0.75);
  if (diff <= 0.06) return GIMMICK_TIMING_RESULTS.PERFECT;
  if (diff <= 0.16) return GIMMICK_TIMING_RESULTS.GOOD;
  return GIMMICK_TIMING_RESULTS.MISS;
}

// メガシンカ（スワイプ射撃）：命中数で判定。時間切れ・ミスでも MISS(1.0) 保証。
export function evaluateMegaShoot(hits, totalTargets = 3) {
  const h = Math.max(0, Math.floor(Number(hits) || 0));
  if (h >= totalTargets) return GIMMICK_TIMING_RESULTS.PERFECT;
  if (h >= Math.ceil(totalTargets / 2)) return GIMMICK_TIMING_RESULTS.GOOD;
  return GIMMICK_TIMING_RESULTS.MISS;
}

// ダイマックス（ゲージ往復）：停止位置（0.0〜1.0、中央 0.5）からのズレ幅で判定。
// 浮点表現（0.58-0.5 = 0.08000000000000002 等）で境界が誤判定されないよう
// 微小公差を付ける
export function evaluateDmaxGauge(position) {
  const p =
    typeof position === "number" && Number.isFinite(position) ? position : 0;
  const diff = Math.abs(p - 0.5);
  if (diff <= 0.08 + 1e-9) return GIMMICK_TIMING_RESULTS.PERFECT;
  if (diff <= 0.20 + 1e-9) return GIMMICK_TIMING_RESULTS.GOOD;
  return GIMMICK_TIMING_RESULTS.MISS;
}

// テラスタル（パターン入力）：全一致または満点で PERFECT、
// 1つだけズレでも GOOD（入力ミス・時間切れでも MISS 以下は保証されない）
export function evaluateTeraPattern(isAllMatched, correctCount, totalSteps = 3) {
  const c = Math.max(0, Math.floor(Number(correctCount) || 0));
  if (isAllMatched || c >= totalSteps) return GIMMICK_TIMING_RESULTS.PERFECT;
  if (c >= Math.max(1, totalSteps - 1)) return GIMMICK_TIMING_RESULTS.GOOD;
  return GIMMICK_TIMING_RESULTS.MISS;
}

// DB はギミック非所持を "なし" という文字列で出力するため除外する
export function hasValidGimmick(pokemon) {
  const g =
    typeof pokemon?.gimmickType === "string"
      ? pokemon.gimmickType.trim()
      : "";
  return g !== "" && g !== "なし";
}

export function canUseGimmick(pokemon, remainingUses) {
  return (
    Number(remainingUses) > 0 &&
    hasValidGimmick(pokemon) &&
    !pokemon?.hasUsedGimmick
  );
}

export function hasMegaForm(pokemon) {
  return (
    pokemon?.gimmickType === "メガシンカ" &&
    Boolean(pokemon?.megaForm && typeof pokemon.megaForm === "object")
  );
}

// megaForm の未設定項目（'' / null）は通常値を維持したままフォールバックする
export function applyMegaEvolution(pokemon) {
  if (!hasMegaForm(pokemon) || pokemon.isMegaEvolved) return pokemon;
  const mf = pokemon.megaForm;
  const nextType1 =
    mf.type1 || pokemon.type1 || pokemon.type || DEFAULT_TYPE;
  const nextType2 =
    mf.type2 !== undefined && mf.type2 !== null && mf.type2 !== ""
      ? mf.type2
      : pokemon.type2 || "";
  return {
    ...pokemon,
    name: mf.name || pokemon.name,
    type: nextType1,
    type1: nextType1,
    type2: nextType2,
    atk: mf.atk ?? pokemon.atk,
    def: mf.def ?? pokemon.def,
    spd: mf.spd ?? pokemon.spd,
    sprites: {
      front: mf.sprites?.front || pokemon.sprites?.front || "",
      back: mf.sprites?.back || pokemon.sprites?.back || "",
    },
    isMegaEvolved: true,
  };
}

// 行動順判定・相性予測で、発動ターンからメガ後ステータスを参照するためのヘルパー
export function getEffectiveAttacker(pokemon, useGimmick) {
  if (useGimmick && hasMegaForm(pokemon) && !pokemon?.isMegaEvolved) {
    return applyMegaEvolution(pokemon);
  }
  return pokemon;
}

// ギミック発動時の変身（姿の変更）を適用する。
// - メガシンカ：applyMegaEvolution と同一（ステータス・タイプ・スプライトを megaForm で上書き）
// - ダイマックス/テラスタル：gimmickSprites が存在すればスプライトを差し替え、
//   isGimmickTransformed: true を付与（maxHp 等の元オブジェクトは破壊しない）
// - Zワザ / gimmickSprites 無し：元のポケモンをそのまま返す（姿は変えない）
export function applyGimmickForm(pokemon) {
  if (pokemon?.gimmickType === "メガシンカ") {
    return applyMegaEvolution(pokemon);
  }
  if (pokemon?.isGimmickTransformed) return pokemon;
  const g = pokemon?.gimmickType;
  if ((g === "ダイマックス" || g === "テラスタル") && pokemon?.gimmickSprites) {
    return {
      ...pokemon,
      sprites: {
        front: pokemon.gimmickSprites.front || pokemon.sprites?.front || "",
        back: pokemon.gimmickSprites.back || pokemon.sprites?.back || "",
      },
      isGimmickTransformed: true,
    };
  }
  return pokemon;
}

// 乱数・急所・相性倍率を掛ける前の基礎値。
// 防御が攻撃を上回る弱攻撃でも 1 以上を確保し、後段の最低保証と急所倍率の
// 掛け算を壊さない。
export function calculateBaseDamage(attacker, defender, options = {}) {
  const atkStat = Number(attacker?.atk) || 100;
  const defStat = Number(defender?.def) || 80;
  const movePower = Number(attacker?.movePower) || 100;
  // メガシンカは megaForm.atk 自体で差し替わるため、gimmickAtkBonus の二重加算をしない
  const gimmickBonus =
    options.useGimmick && hasValidGimmick(attacker) && !hasMegaForm(attacker)
      ? BALANCE_CONFIG.gimmickAtkBonus
      : 0;
  const statDiff =
    (atkStat + gimmickBonus) * BALANCE_CONFIG.atkMultiplier -
    defStat * BALANCE_CONFIG.defMultiplier;
  return Math.max(1, statDiff * (movePower / 100));
}

// 攻撃側1体 → 防御側1体のダメージ計算。
// 相性が 0（こうかなし）のときは最低保証を適用せず 0 ダメージで即時返す
// （交代保護 hasSwitchInGuard も消費しない）。
export function calculateDamage(attacker, defender, options = {}) {
  const moveType = attacker?.moveType || DEFAULT_TYPE;
  const targetType1 = defender?.type1 || defender?.type || DEFAULT_TYPE;
  const targetType2 = defender?.type2 || null;
  const effectiveness = getTypeEffectiveness(moveType, targetType1, targetType2);
  if (effectiveness === 0) {
    return { damage: 0, effectiveness: 0, isCritical: false, guardBroken: false };
  }
  const isCritical =
    typeof options.isCritical === "boolean"
      ? options.isCritical
      : Math.random() < BALANCE_CONFIG.criticalRate;
  const variance =
    typeof options.variance === "number"
      ? options.variance
      : 0.9 + Math.random() * 0.2;
  const base = calculateBaseDamage(attacker, defender, {
    useGimmick: options.useGimmick,
  });
  // 全体攻撃の分散補正：相手の生存数が多いほど一撃あたりのダメージを減衰させる
  const spreadMult = BALANCE_CONFIG.spreadMultipliers[options.spreadCount] ?? 1.0;
  // 交代出しの初回被弾軽減（被弾後に hasSwitchInGuard は消費される）
  const guardBroken = Boolean(defender?.hasSwitchInGuard);
  const guardMult = guardBroken ? BALANCE_CONFIG.switchInGuardMultiplier : 1.0;
  const critMult = isCritical ? BALANCE_CONFIG.criticalMultiplier : 1.0;
  // 目押し結果の追加倍率：useGimmick が false のときは常に 1.0
  const chargeMult =
    options.useGimmick === true
      ? Number(options.gimmickChargeMult) || 1.0
      : 1.0;
  const rawDamage = Math.floor(base * effectiveness * spreadMult * guardMult * critMult * chargeMult * variance);
  return {
    damage: Math.max(BALANCE_CONFIG.minDamage, rawDamage),
    effectiveness,
    isCritical,
    guardBroken,
  };
}

// 試合開始時の先発3体には交代保護をつけない（phase1 仕様）。
// 交代出しのみ hasSwitchInGuard: true になる
export function makeField(team) {
  return team.map((p) => ({
    ...p,
    currentHp: p.maxHp,
    isFainted: false,
    fatigueTurns: 0,
    hasSwitchInGuard: false,
    hasUsedGimmick: false,
    isMegaEvolved: false,
  }));
}

// 全体攻撃：相手の生存ポケモン全員に calculateDamage を適用し、
// 生存数に応じた分散補正を各被弾に反映する。
export function computeDamageResult(attacker, defenderField, options = {}) {
  const aliveCount = defenderField.filter((p) => !p.isFainted).length;
  let totalDamage = 0;
  let maxEffectiveness = 1;
  let anyCritical = false;
  const nextField = defenderField.map((p) => {
    if (p.isFainted) return p;
    const { damage, effectiveness, isCritical, guardBroken } = calculateDamage(
      attacker,
      p,
      {
        spreadCount: aliveCount,
        useGimmick: options.useGimmick,
        gimmickChargeMult: options.gimmickChargeMult,
      },
    );
    const nextHp = Math.max(0, p.currentHp - damage);
    totalDamage += damage;
    maxEffectiveness = Math.max(maxEffectiveness, effectiveness);
    anyCritical = anyCritical || isCritical;
    return {
      ...p,
      currentHp: nextHp,
      isFainted: nextHp <= 0,
      hasSwitchInGuard: guardBroken ? false : p.hasSwitchInGuard,
    };
  });
  return {
    nextField,
    totalDamage,
    effectiveness: maxEffectiveness,
    isCritical: anyCritical,
  };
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

// 疲労状態の更新（非攻撃 -1 / 攻撃 1 / 詰み防止）
export function updateFatigue(field, attacked) {
  const decremented = field.map((p, i) => {
    const wasAttacker = attacked.has(i);
    let fatigue = p.fatigueTurns;
    if (!wasAttacker && fatigue > 0) fatigue = Math.max(0, fatigue - 1);
    if (wasAttacker) fatigue = 1;
    return { ...p, fatigueTurns: fatigue };
  });
  return preventSoftlock(decremented);
}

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

// タイプ3すくみ（同速先攻ミニゲーム）：すばやさが同じ場合の先攻を
// 年齢差・通信ラグに頼らず決める。サーバー・モック・フロント・単体テスト
// で共有する純粋関数・定数。
export const TIEBREAK_CHOICES = ["ほのお", "みず", "くさ"];
export const TIEBREAK_MAX_ROUNDS = 5;
export const TIEBREAK_TIMEOUT_MS = 10_000;

// 相性：ほのお > くさ > みず > ほのお。同型なら引き分け。
export function judgeTiebreak(p1Choice, p2Choice) {
  if (p1Choice === p2Choice) return "DRAW";
  if (
    (p1Choice === "ほのお" && p2Choice === "くさ") ||
    (p1Choice === "くさ" && p2Choice === "みず") ||
    (p1Choice === "みず" && p2Choice === "ほのお")
  ) {
    return "P1";
  }
  return "P2";
}

export function pickRandomTiebreakChoice() {
  return TIEBREAK_CHOICES[Math.floor(Math.random() * TIEBREAK_CHOICES.length)];
}

// CPU（P2）のすくみの手：ほのの → みず → くさ の固定サイクルで、
// 乱数に頼らず再現可能・予測可能にしたいため。
export function cpuTiebreakChoiceForRound(round) {
  return TIEBREAK_CHOICES[(round - 1) % TIEBREAK_CHOICES.length];
}

export function countAlive(field, bench) {
  const fieldAlive = field.filter((p) => !p.isFainted).length;
  return fieldAlive + bench.length;
}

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

export function hpBarColor(p) {
  const ratio = p.currentHp / p.maxHp;
  if (ratio > 0.5) return "#30B830";
  if (ratio >= 0.21) return "#F8C028";
  return "#E83030";
}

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

export const DEFAULT_TYPE = "ノーマル";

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

export function evaluateAttackTarget(attacker, defender, options = {}) {
  const atk = attacker || {};
  const def = defender || {};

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

  const atkSpd = Number(atk.spd) || 0;
  const defSpd = Number(def.spd) || 0;
  const speedLabel =
    atkSpd > defSpd ? "せんこう有利" : atkSpd === defSpd ? "どうそく" : "こうこう";
  const speedTier = atkSpd > defSpd ? "fast" : atkSpd === defSpd ? "tie" : "slow";

  // UI予測値は calculateDamage と同一の基礎式（分散・交代保護の倍率込み）を使う
  const base = calculateBaseDamage(atk, def, {
    useGimmick: options.useGimmick,
  });
  const spreadMult = BALANCE_CONFIG.spreadMultipliers[options.spreadCount] ?? 1.0;
  const guardMult = def?.hasSwitchInGuard
    ? BALANCE_CONFIG.switchInGuardMultiplier
    : 1.0;
  const estDamage =
    effectiveness === 0
      ? 0
      : Math.max(
          BALANCE_CONFIG.minDamage,
          Math.floor(base * effectiveness * spreadMult * guardMult),
        );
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
