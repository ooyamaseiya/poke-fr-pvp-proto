// バトル計算エンジン：クライアント（src/utils/battleLogic.js）と同一ルールを
// Single Source of Truth として実装する純粋関数群。
// ESM（package.json の "type": "module" に合わせる）。

export const GIMMICK_ATK_BONUS = 20;

// ---------------------------------------------------------------------------
// ① チーム初期化
// ---------------------------------------------------------------------------

/**
 * 場ポケモン1体分のバトル状態を初期化する共通ヘルパー。
 * 出撃時（initSideState）と交代出し（roomManager の performReplace）の両方で
 * 同一の既定値補完が必要になるため、ここに集約する。
 * @param {object} pokemon
 * @param {object} [opts]
 * @param {boolean} [opts.switchInGuard] - 交代出しなら true（初回被弾軽減）
 * @param {boolean} [opts.isMegaEvolved] - 出撃初期化のみ false を明示（後方互換の形状維持）
 */
export function initFieldPokemon(pokemon, { switchInGuard = false, isMegaEvolved = false } = {}) {
  return {
    ...pokemon,
    atk: typeof pokemon.atk === 'number' ? pokemon.atk : 100,
    def: typeof pokemon.def === 'number' ? pokemon.def : 100,
    spd: typeof pokemon.spd === 'number' ? pokemon.spd : 3,
    currentHp: pokemon.maxHp,
    isFainted: false,
    fatigueTurns: 0,
    hasSwitchInGuard: switchInGuard,
    hasUsedGimmick: false,
    isMegaEvolved,
  };
}

/**
 * 6体のポケモン配列（最小1体〜最大6体）を受け取り、
 * 先頭3体を field、残り（index 3〜5）を bench に分ける。
 * field の各ポケモンに initFieldPokemon でバトル状態を付与する。
 *
 * @param {Array<object>} team6 - ポケモン配列（1〜6体）
 * @returns {{field: Array, bench: Array, initialTotal: number}}
 */
export function initSideState(team6) {
  const field = team6.slice(0, 3).map((p) => initFieldPokemon(p));
  const bench = team6.slice(3, 6);
  return { field, bench, initialTotal: field.length + bench.length };
}

// ---------------------------------------------------------------------------
// ② すばやさ比較（BattleScreen.jsx の determineTurnOrder と同一仕様）
// ---------------------------------------------------------------------------

/**
 * 先攻・後攻を決定する。同速の場合はランダムで先攻を決め、isTie = true を返す。
 */
export function determineTurnOrder(p1Pokemon, p2Pokemon) {
  if (p1Pokemon.spd > p2Pokemon.spd) {
    return { first: 'P1', second: 'P2', isTie: false };
  }
  if (p2Pokemon.spd > p1Pokemon.spd) {
    return { first: 'P2', second: 'P1', isTie: false };
  }
  const first = Math.random() < 0.5 ? 'P1' : 'P2';
  return {
    first,
    second: first === 'P1' ? 'P2' : 'P1',
    isTie: true,
  };
}

// ---------------------------------------------------------------------------
// ②-b メガシンカ（フロントの battleLogic.js と同一仕様）
// ---------------------------------------------------------------------------

/** gimmickType === 'メガシンカ' かつ megaForm オブジェクト保持で true */
export function hasMegaForm(pokemon) {
  return (
    pokemon?.gimmickType === 'メガシンカ' &&
    Boolean(pokemon?.megaForm && typeof pokemon.megaForm === 'object')
  );
}

/**
 * メガシンカ発動：name / type / type1 / type2 / atk / def / spd / sprites を
 * megaForm の値で上書きし isMegaEvolved: true を付与する。
 * maxHp は変更しない（勝敗判定と HPバー比率を壊さないため）。
 * megaForm の個別項目が未設定（null / 空文字）のときは通常値を維持する。
 */
export function applyMegaEvolution(pokemon) {
  if (!hasMegaForm(pokemon) || pokemon.isMegaEvolved) return pokemon;
  const mf = pokemon.megaForm;
  const nextType1 = mf.type1 || pokemon.type1 || pokemon.type || DEFAULT_TYPE;
  const nextType2 =
    mf.type2 !== undefined && mf.type2 !== null && mf.type2 !== ''
      ? mf.type2
      : pokemon.type2 || '';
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
      front: mf.sprites?.front || pokemon.sprites?.front || '',
      back: mf.sprites?.back || pokemon.sprites?.back || '',
    },
    isMegaEvolved: true,
  };
}

/**
 * 行動順判定・相性予測で、発動ターンからメガ後ステータスを参照するためのヘルパー。
 */
export function getEffectiveAttacker(pokemon, useGimmick) {
  if (useGimmick && hasMegaForm(pokemon) && !pokemon?.isMegaEvolved) {
    return applyMegaEvolution(pokemon);
  }
  return pokemon;
}

/**
 * ギミック発動時の変身（姿の変更）を適用する。
 * - メガシンカ：applyMegaEvolution と同一（ステータス・タイプ・スプライトを megaForm で上書き）
 * - ダイマックス/テラスタル：gimmickSprites が存在すればスプライトを差し替え、
 *   isGimmickTransformed: true を付与（maxHp 等の元オブジェクトは破壊しない）
 * - Zワザ / gimmickSprites 無し：元のポケモンをそのまま返す（姿は変えない）
 */
export function applyGimmickForm(pokemon) {
  if (pokemon?.gimmickType === 'メガシンカ') {
    return applyMegaEvolution(pokemon);
  }
  if (pokemon?.isGimmickTransformed) return pokemon;
  const g = pokemon?.gimmickType;
  if ((g === 'ダイマックス' || g === 'テラスタル') && pokemon?.gimmickSprites) {
    return {
      ...pokemon,
      sprites: {
        front: pokemon.gimmickSprites.front || pokemon.sprites?.front || '',
        back: pokemon.gimmickSprites.back || pokemon.sprites?.back || '',
      },
      isGimmickTransformed: true,
    };
  }
  return pokemon;
}

// ---------------------------------------------------------------------------
// ③ ダメージ計算・全体攻撃（BattleScreen.jsx の calculateDamage と同一仕様）
// ---------------------------------------------------------------------------

const CRITICAL_RATE = 0.1;
const CRITICAL_MULTIPLIER = 1.5;
const MIN_DAMAGE = 10;
const SPREAD_MULTIPLIERS = {
  1: 1.0,
  2: 0.85,
  3: 0.7,
};
const SWITCH_IN_GUARD_MULTIPLIER = 0.75;

const DEFAULT_TYPE = 'ノーマル';

// タイプ相性表（BattleScreen.jsx の TYPE_CHART と同一）。
// サーバー側の勝敗計算はフロントのダメージ計算と同一式でなければならない。
const TYPE_CHART = {
  'ノーマル': { 'いわ': 0.5, 'はがね': 0.5, 'ゴースト': 0 },
  'ほのお': { 'くさ': 2, 'こおり': 2, 'むし': 2, 'はがね': 2, 'みず': 0.5, 'いわ': 0.5, 'ドラゴン': 0.5, 'ほのお': 0.5 },
  'みず': { 'ほのお': 2, 'じめん': 2, 'いわ': 2, 'みず': 0.5, 'くさ': 0.5, 'でんき': 0.5, 'ドラゴン': 0.5 },
  'でんき': { 'みず': 2, 'ひこう': 2, 'くさ': 0.5, 'じめん': 0, 'でんき': 0.5, 'ドラゴン': 0.5 },
  'くさ': { 'みず': 2, 'じめん': 2, 'いわ': 2, 'ほのお': 0.5, 'みず': 0.5, 'くさ': 0.5, 'ドラゴン': 0.5, 'どく': 0.5, 'むし': 0.5, 'はがね': 0.5, 'ひこう': 0.5 },
  'こおり': { 'くさ': 2, 'じめん': 2, 'ひこう': 2, 'ドラゴン': 2, 'ほのお': 0.5, 'みず': 0.5, 'こおり': 0.5, 'はがね': 0.5 },
  'かくとう': { 'ノーマル': 2, 'こおり': 2, 'いわ': 2, 'あく': 2, 'はがね': 2, 'どく': 0.5, 'ひこう': 0.5, 'エスパー': 0.5, 'むし': 0.5, 'フェアリー': 0.5, 'ゴースト': 0 },
  'どく': { 'くさ': 2, 'どく': 2, 'フェアリー': 2, 'じめん': 0.5, 'いわ': 0.5, 'はがね': 0.5, 'どく': 0.5, 'ゴースト': 0 },
  'じめん': { 'ほのお': 2, 'いわ': 2, 'でんき': 2, 'はがね': 2, 'どく': 2, 'くさ': 0.5, 'むし': 0, 'ひこう': 0, 'じめん': 0.5 },
  'ひこう': { 'くさ': 2, 'かくとう': 2, 'むし': 2, 'でんき': 0.5, 'いわ': 0.5, 'はがね': 0.5 },
  'エスパー': { 'どく': 2, 'かくとう': 2, 'はがね': 0.5, 'エスパー': 0.5, 'あく': 0 },
  'むし': { 'くさ': 2, 'エスパー': 2, 'あく': 2, 'ほのお': 0.5, 'かくとう': 0.5, 'どく': 0.5, 'ひこう': 0.5, 'はがね': 0.5, 'ゴースト': 0.5, 'いわ': 0.5, 'みず': 0.5 },
  'いわ': { 'ほのお': 2, 'こおり': 2, 'むし': 2, 'ひこう': 2, 'かくとう': 0.5, 'じめん': 0.5, 'はがね': 0.5 },
  'ゴースト': { 'エスパー': 2, 'ゴースト': 2, 'どく': 0.5, 'あく': 0.5, 'ノーマル': 0 },
  'ドラゴン': { 'ドラゴン': 2, 'はがね': 0.5, 'こおり': 0, 'ドラゴン': 0.5 },
  'あく': { 'エスパー': 2, 'ゴースト': 2, 'かくとう': 0.5, 'あく': 0.5, 'フェアリー': 0 },
  'はがね': { 'こおり': 2, 'いわ': 2, 'はがね': 2, 'フェアリー': 2, 'ほのお': 0.5, 'みず': 0.5, 'でんき': 0.5, 'はがね': 0.5, 'いわ': 0.5 },
  'フェアリー': { 'かくとう': 2, 'ドラゴン': 2, 'あく': 2, 'どく': 0.5, 'はがね': 0.5, 'フェアリー': 0.5 },
};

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

// 乱数・急所・相性倍率を掛ける前の基礎値（BattleScreen.jsx の calculateBaseDamage と同一）。
export function calculateBaseDamage(attacker, defender, options = {}) {
  const atkStat = Number(attacker?.atk) || 100;
  const defStat = Number(defender?.def) || 80;
  const movePower = Number(attacker?.movePower) || 100;
  // メガシンカは megaForm.atk 自体で差し替わるため、GIMMICK_ATK_BONUS の二重加算をしない
  const gimmickBonus =
    options.useGimmick && attacker?.gimmickType && !hasMegaForm(attacker)
      ? GIMMICK_ATK_BONUS
      : 0;
  const statDiff = (atkStat + gimmickBonus) * 0.55 - defStat * 0.25;
  return Math.max(1, statDiff * (movePower / 100));
}

/**
 * 攻撃側1体 → 防御側1体のダメージを計算する。
 * 相性が 0（こうかなし）のときは最低保証を適用せず damage 0 を返す
 * （交代保護 hasSwitchInGuard も消費しない）。
 * @returns {{damage: number, effectiveness: number, isCritical: boolean, guardBroken: boolean}}
 */
export function calculateDamage(attacker, defender, options = {}) {
  const moveType = attacker?.moveType || DEFAULT_TYPE;
  const targetType1 = defender?.type1 || defender?.type || DEFAULT_TYPE;
  const targetType2 = defender?.type2 || null;
  const effectiveness = getTypeEffectiveness(moveType, targetType1, targetType2);
  if (effectiveness === 0) {
    return { damage: 0, effectiveness: 0, isCritical: false, guardBroken: false };
  }
  const isCritical =
    typeof options.isCritical === 'boolean'
      ? options.isCritical
      : Math.random() < CRITICAL_RATE;
  const variance =
    typeof options.variance === 'number' ? options.variance : 0.9 + Math.random() * 0.2;
  const baseDamage = calculateBaseDamage(attacker, defender, {
    useGimmick: options.useGimmick,
  });
  // 全体攻撃の分散補正：相手の生存数が多いほど一撃あたりのダメージを減衰させる
  const spreadMult = SPREAD_MULTIPLIERS[options.spreadCount] ?? 1.0;
  // 交代出しの初回被弾軽減（被弾後に hasSwitchInGuard は消費される）
  const guardBroken = Boolean(defender?.hasSwitchInGuard);
  const guardMult = guardBroken ? SWITCH_IN_GUARD_MULTIPLIER : 1.0;
  const critMult = isCritical ? CRITICAL_MULTIPLIER : 1;
  // 目押し結果の追加倍率：useGimmick が false のときは常に 1
  const chargeMult =
    options.useGimmick === true ? Number(options.gimmickChargeMult) || 1 : 1;
  const rawDamage = Math.floor(baseDamage * effectiveness * spreadMult * guardMult * critMult * chargeMult * variance);
  return { damage: Math.max(MIN_DAMAGE, rawDamage), effectiveness, isCritical, guardBroken };
}

/**
 * 全体攻撃：相手の生存ポケモン全員に calculateDamage を適用し、
 * 攻撃前の生存数に応じた分散補正を各被弾に反映する。
 *
 * @param {object} attacker - 攻撃側のポケモン
 * @param {Array} defenderField - 防御側のフィールド
 * @param {object} [options] - { useGimmick?: boolean }
 * @returns {{nextField: Array, perTargetDamages: Array<number>, totalDamage: number, effectiveness: number, isCritical: boolean, newlyFaintedIndices: Array<number>}}
 */
export function applyAoeAttack(attacker, defenderField, options = {}) {
  const aliveCount = defenderField.filter((p) => !p.isFainted).length;
  let totalDamage = 0;
  let maxEffectiveness = 1;
  let anyCritical = false;
  const perTargetDamages = [];
  const newlyFaintedIndices = [];
  const nextField = defenderField.map((p, i) => {
    if (p.isFainted) {
      perTargetDamages.push(0);
      return p;
    }
    const { damage, effectiveness, isCritical, guardBroken } = calculateDamage(attacker, p, {
      spreadCount: aliveCount,
      useGimmick: options.useGimmick,
      gimmickChargeMult: options.gimmickChargeMult,
    });
    const nextHp = Math.max(0, p.currentHp - damage);
    totalDamage += damage;
    perTargetDamages.push(damage);
    maxEffectiveness = Math.max(maxEffectiveness, effectiveness);
    anyCritical = anyCritical || isCritical;
    const fainted = nextHp <= 0;
    if (fainted) newlyFaintedIndices.push(i);
    return {
      ...p,
      currentHp: nextHp,
      isFainted: fainted,
      hasSwitchInGuard: guardBroken ? false : p.hasSwitchInGuard,
    };
  });
  return {
    nextField,
    perTargetDamages,
    totalDamage,
    effectiveness: maxEffectiveness,
    isCritical: anyCritical,
    newlyFaintedIndices,
  };
}

// ---------------------------------------------------------------------------
// ④ 疲労更新＆詰み防止（BattleScreen.jsx の updateFatigue / preventSoftlock と同一仕様）
// ---------------------------------------------------------------------------

/**
 * 詰み防止ルール：
 * 生存ポケモンが1体以上いるのに、生存ポケモン全員が fatigueTurns > 0 なら、
 * 生存ポケモンの中で最小の fatigueTurns (minFatigue) を全生存ポケモンに差し引き、
 * 最も回復が近いポケモンを 0（選択可能）にする。
 */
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

/**
 * 疲労状態の更新：
 * 1. このターン攻撃していないポケモンで fatigueTurns > 0 なら -1（下限 0）
 * 2. このターン攻撃したポケモン（attackedSet）は fatigueTurns = 1
 * 3. 詰み防止ルールを適用
 */
export function updateFatigue(field, attackedSet) {
  const decremented = field.map((p, i) => {
    const wasAttacker = attackedSet.has(i);
    let fatigue = p.fatigueTurns;
    // 1. 攻撃していないポケモンだけ減らす
    if (!wasAttacker && fatigue > 0) fatigue = Math.max(0, fatigue - 1);
    // 2. 攻撃したポケモンは 1 にセット
    if (wasAttacker) fatigue = 1;
    return { ...p, fatigueTurns: fatigue };
  });
  // 3. 詰み防止
  return preventSoftlock(decremented);
}

// ---------------------------------------------------------------------------
// 勝敗判定用ヘルパー（BattleScreen.jsx の countAlive / calcTotalRemainingHp と同一仕様）
// ---------------------------------------------------------------------------

/** 生存ポケモン数を数える（フィールドの生存数＋控え数） */
export function countAlive(field, bench) {
  const fieldAlive = field.filter((p) => !p.isFainted).length;
  return fieldAlive + bench.length;
}

/**
 * 残りHP合計：場の生存ポケモンの currentHp 合計と、
 * 控えに残っているポケモンの maxHp 合計を足し合わせる。
 */
export function calcTotalRemainingHp(field, bench) {
  const fieldHp = field.reduce(
    (sum, p) => sum + (p.isFainted ? 0 : Math.max(0, p.currentHp)),
    0,
  );
  const benchHp = bench.reduce((sum, p) => sum + p.maxHp, 0);
  return fieldHp + benchHp;
}

/**
 * 勝敗判定（BattleScreen.jsx の judgeBattleResult と同一仕様）：
 * 優先順位（KO数 → 残りHP合計 → 引き分け）で勝敗オブジェクトを返す。
 * initialTotal は各サイドの初期ポケモン総数（KO数計算用）。
 */
export function judgeBattleResult(
  p1Field,
  p1Bench,
  p2Field,
  p2Bench,
  p1InitialTotal,
  p2InitialTotal,
) {
  const p1Alive = countAlive(p1Field, p1Bench);
  const p2Alive = countAlive(p2Field, p2Bench);
  const p1Ko = Math.max(0, p2InitialTotal - p2Alive);
  const p2Ko = Math.max(0, p1InitialTotal - p1Alive);
  const p1RemainingHp = calcTotalRemainingHp(p1Field, p1Bench);
  const p2RemainingHp = calcTotalRemainingHp(p2Field, p2Bench);

  let winner;
  let reason;
  // 第1基準（KO数）
  if (p1Ko > p2Ko) {
    winner = 'P1';
    reason =
      p2Alive === 0 ? 'あいてを ぜんめつさせて しょうり！' : 'たおした かずで しょうり！';
  } else if (p2Ko > p1Ko) {
    winner = 'P2';
    reason =
      p1Alive === 0 ? 'あいてを ぜんめつさせて しょうり！' : 'たおした かずで しょうり！';
  } else if (p1RemainingHp > p2RemainingHp) {
    // 第2基準（KO数が同点 → 残りHP合計）
    winner = 'P1';
    reason = 'のこりHP ごうけいで はんていがち！';
  } else if (p2RemainingHp > p1RemainingHp) {
    winner = 'P2';
    reason = 'のこりHP ごうけいで はんていがち！';
  } else {
    // 第3基準（KO数も残りHP合計も同点）
    winner = 'DRAW';
    reason = 'たおした かずも HPも おなじ！';
  }

  return { winner, reason, p1Ko, p2Ko, p1RemainingHp, p2RemainingHp };
}

// ---------------------------------------------------------------------------
// ⑤ 1ターンの解決
// ---------------------------------------------------------------------------

/** 攻撃イベント（フロントのアニメーション再生用）を生成する */
function makeAttackEvent(attackerPlayer, defenderPlayer, attackerIndex, defenderIndex, pokemon, res, didUseGimmick, gimmickRank = '', didMegaEvolve = false, didGimmickTransform = false, attackerFieldAfterTransform = null) {
  return {
    attackerPlayer,
    defenderPlayer,
    attackerIndex,
    defenderIndex,
    attackerName: pokemon.name,
    moveName: pokemon.moveName || 'たいあたり',
    moveType: pokemon.moveType || 'ノーマル',
    moveCategory: pokemon.moveCategory || '物理',
    isSpecial: !!didUseGimmick,
    gimmickType: pokemon.gimmickType || '',
    gimmickRank: didUseGimmick ? gimmickRank : '',
    effectiveness: res.effectiveness,
    isCritical: res.isCritical,
    totalDamage: res.totalDamage,
    perTargetDamages: res.perTargetDamages,
    fieldAfterAttack: res.nextField, // アニメーションの hp_drop 反映用スナップショット
    newlyFaintedIndices: res.newlyFaintedIndices,
    // ギミック変身（メガ/ダイマックス/テラスタル）時はフロントが
    // mega_evolve タイミングで攻撃側フィールドを差し替える
    didMegaEvolve,
    didGimmickTransform,
    attackerFieldAfterTransform: didGimmickTransform ? attackerFieldAfterTransform : null,
  };
}

/**
 * 単一の攻撃者のターン処理：ギミック変身（メガ/ダイマックス/テラスタル）を
 * 攻撃側フィールドに即反映 → 全体攻撃 → 攻撃イベント生成 → ギミック消費。
 * 先攻・後攻で共通のため抽出する。
 * 変身・攻撃・消費の順序と乱数呼び出し箇所は元実装と同一に保つ。
 *
 * @param {object} args
 * @param {{P1: Array, P2: Array}} args.fields - 両サイドのフィールド参照（攻撃側はミュータブル）
 * @param {string} args.attackerPlayer - 'P1' / 'P2'
 * @param {string} args.defenderPlayer - 'P1' / 'P2'
 * @param {number} args.attackerSel
 * @param {number} args.defenderSel
 * @param {boolean} args.didUseGimmick - ギミック発動の有効性判定済みフラグ
 * @param {number} args.gimmickChargeMult
 * @param {string} args.gimmickRank
 * @param {Set<number>} args.attackedSet - 攻撃した側の fatigue 更新用 Set
 * @returns {{event: object, res: object}} - 攻撃イベントと applyAoeAttack の結果
 */
function resolveAttackerAction({
  fields,
  attackerPlayer,
  defenderPlayer,
  attackerSel,
  defenderSel,
  didUseGimmick,
  gimmickChargeMult,
  gimmickRank,
  attackedSet,
}) {
  const atkField = fields[attackerPlayer];
  let pokemon = atkField[attackerSel];
  let didMegaEvolve = false;
  let didGimmickTransform = false;
  // ギミック変身（メガ/ダイマックス/テラスタル）はダメージ計算前に攻撃側フィールドへ
  // 即反映し、後攻の攻撃が変身後の def/type を対した形で計算されるようにする。
  // Zワザは姿が変わらないため applyGimmickForm は元オブジェクトを返す。
  if (didUseGimmick) {
    const transformed = { ...applyGimmickForm(atkField[attackerSel]), hasUsedGimmick: true };
    const didTransform =
      Boolean(transformed.isMegaEvolved) || Boolean(transformed.isGimmickTransformed);
    if (didTransform) {
      atkField[attackerSel] = transformed;
      pokemon = transformed;
      didMegaEvolve = Boolean(transformed.isMegaEvolved);
      didGimmickTransform = true;
    }
  }
  attackedSet.add(attackerSel);
  const res = applyAoeAttack(pokemon, fields[defenderPlayer], {
    useGimmick: didUseGimmick,
    gimmickChargeMult: didUseGimmick ? gimmickChargeMult : 1,
  });
  // ギミック消費（実際に攻撃した場合は消費）
  if (didUseGimmick) {
    atkField[attackerSel] = { ...atkField[attackerSel], hasUsedGimmick: true };
  }
  return {
    event: makeAttackEvent(
      attackerPlayer,
      defenderPlayer,
      attackerSel,
      defenderSel,
      pokemon,
      res,
      didUseGimmick,
      gimmickRank,
      didMegaEvolve,
      didGimmickTransform,
      didGimmickTransform ? atkField : null,
    ),
    res,
  };
}

/**
 * 1ターンの解決：
 * すばやさ判定 → 先攻攻撃 → 後攻ひんしチェック＆後攻攻撃 →
 * 疲労更新 → 勝敗・交代フェーズ判定。
 *
 * @param {object} roomState - { p1Field, p2Field, p1Bench, p2Bench, p1InitialTotal, p2InitialTotal, turn }
 * @param {number} p1Sel - P1 の選択インデックス
 * @param {number} p2Sel - P2 の選択インデックス
 * @param {boolean} [p1UseGimmick] - P1 がギミックを発動するかどうか
 * @param {boolean} [p2UseGimmick] - P2 がギミックを発動するかどうか
 * @param {number} [p1GimmickChargeMult] - P1 の目押し追加倍率（1.0 / 1.1 / 1.25）
 * @param {number} [p2GimmickChargeMult] - P2 の目押し追加倍率（1.0 / 1.1 / 1.25）
 * @param {string} [p1GimmickRank] - P1 の目押し判定ランク（PERFECT / GOOD / MISS）
 * @param {string} [p2GimmickRank] - P2 の目押し判定ランク（PERFECT / GOOD / MISS）
 * @returns {{p1Field: Array, p2Field: Array, turnResult: object, nextTurn: number}}
 */
export function resolveTurn(
  roomState,
  p1Sel,
  p2Sel,
  p1UseGimmick = false,
  p2UseGimmick = false,
  p1GimmickChargeMult = 1,
  p2GimmickChargeMult = 1,
  p1GimmickRank = '',
  p2GimmickRank = '',
  forcedFirstPlayer = null,
) {
  let p1Field = roomState.p1Field;
  let p2Field = roomState.p2Field;
  const p1Bench = roomState.p1Bench;
  const p2Bench = roomState.p2Bench;
  const p1InitialTotal = roomState.p1InitialTotal;
  const p2InitialTotal = roomState.p2InitialTotal;
  const turn = roomState.turn;

   // 1. すばやさ比較で先攻・後攻を決定（発動ターンからメガ後 spd で判定）。
// forcedFirstPlayer（タイプ3すくみの勝者 / 最終ランダム）が指定されていれば
// すばやさ比較を無視してそのプレイヤーを先攻（isTie: true）にする。
  const turnOrder = forcedFirstPlayer
    ? {
        first: forcedFirstPlayer,
        second: forcedFirstPlayer === 'P1' ? 'P2' : 'P1',
        isTie: true,
      }
    : determineTurnOrder(
        getEffectiveAttacker(p1Field[p1Sel], p1UseGimmick),
        getEffectiveAttacker(p2Field[p2Sel], p2UseGimmick),
      );
  const firstPlayer = turnOrder.first;
  const secondPlayer = turnOrder.second;
  const firstSel = firstPlayer === 'P1' ? p1Sel : p2Sel;
  const secondSel = secondPlayer === 'P1' ? p1Sel : p2Sel;

  const fields = { P1: p1Field, P2: p2Field };
  const attacks = [];
  const p1Attacked = new Set();
  const p2Attacked = new Set();

  // ギミック発動の有効性判定（gimmickType 持有 + 未使用）
  const firstDidUseGimmick =
    firstPlayer === 'P1'
      ? Boolean(p1UseGimmick && p1Field[p1Sel].gimmickType && !p1Field[p1Sel].hasUsedGimmick)
      : Boolean(p2UseGimmick && p2Field[p2Sel].gimmickType && !p2Field[p2Sel].hasUsedGimmick);
  const secondDidUseGimmick =
    secondPlayer === 'P1'
      ? Boolean(p1UseGimmick && p1Field[p1Sel].gimmickType && !p1Field[p1Sel].hasUsedGimmick)
      : Boolean(p2UseGimmick && p2Field[p2Sel].gimmickType && !p2Field[p2Sel].hasUsedGimmick);

  // 2. 先攻の攻撃
  {
    const { event, res } = resolveAttackerAction({
      fields,
      attackerPlayer: firstPlayer,
      defenderPlayer: secondPlayer,
      attackerSel: firstSel,
      defenderSel: secondSel,
      didUseGimmick: firstDidUseGimmick,
      gimmickChargeMult: firstPlayer === 'P1' ? p1GimmickChargeMult : p2GimmickChargeMult,
      gimmickRank: firstPlayer === 'P1' ? p1GimmickRank : p2GimmickRank,
      attackedSet: firstPlayer === 'P1' ? p1Attacked : p2Attacked,
    });
    attacks.push(event);
    fields[secondPlayer] = res.nextField;
  }

  // 勝敗判定用：攻撃側の KO 数（相手 initialTotal - 相手生存数）と相手生存数を算出。
  // 終了条件は「3 体先に倒した側が勝利」。3 体未満の編成では KO=3 が到達不可なため、
  // 全滅（生存数 0）をフォールバック終了条件として併記する。
  const koInfo = (attackerPlayer) => {
    const defenderPlayer = attackerPlayer === 'P1' ? 'P2' : 'P1';
    const defenderBench = defenderPlayer === 'P1' ? p1Bench : p2Bench;
    const defenderInitial = defenderPlayer === 'P1' ? p1InitialTotal : p2InitialTotal;
    const alive = countAlive(fields[defenderPlayer], defenderBench);
    return { ko: Math.max(0, defenderInitial - alive), alive };
  };

  // 先攻攻撃の直後に勝敗を判定：先攻が 3 KO（または相手全滅）に達したら
  // 後攻の攻撃を実行せず即 RESULT（skippedSecond は null）。
  const firstKoInfo = koInfo(firstPlayer);
  const finishedAfterFirst = firstKoInfo.ko >= 3 || firstKoInfo.alive === 0;

  // 3. 後攻のひんしチェック＆後攻の攻撃（先攻攻撃で決着済みならスキップ）
  let skippedSecond = null;
  if (!finishedAfterFirst) {
    const secondPokemon = fields[secondPlayer][secondSel];
    if (secondPokemon.isFainted || secondPokemon.currentHp <= 0) {
      // たおれている：後攻の攻撃をスキップ（ギミックは消費されない）
      skippedSecond = {
        player: secondPlayer,
        pokemonName: secondPokemon.name,
        reason: 'FAINTED',
      };
    } else {
      const { event, res } = resolveAttackerAction({
        fields,
        attackerPlayer: secondPlayer,
        defenderPlayer: firstPlayer,
        attackerSel: secondSel,
        defenderSel: firstSel,
        didUseGimmick: secondDidUseGimmick,
        gimmickChargeMult: secondPlayer === 'P1' ? p1GimmickChargeMult : p2GimmickChargeMult,
        gimmickRank: secondPlayer === 'P1' ? p1GimmickRank : p2GimmickRank,
        attackedSet: secondPlayer === 'P1' ? p1Attacked : p2Attacked,
      });
      attacks.push(event);
      fields[firstPlayer] = res.nextField;
    }
  }

  // 4. 疲労更新（実際に攻撃した側のみ attackedSet に追加）
  p1Field = updateFatigue(fields.P1, p1Attacked);
  p2Field = updateFatigue(fields.P2, p2Attacked);

  // 5. 勝敗・交代フェーズ判定
  let nextStatus;
  let pendingReplaces;
  let battleResult = null;
  const secondKoInfo = finishedAfterFirst ? null : koInfo(secondPlayer);
  const finishedAfterSecond =
    finishedAfterFirst ||
    (secondKoInfo.ko >= 3 || secondKoInfo.alive === 0);
  if (finishedAfterSecond) {
    // 勝敗判定
    nextStatus = 'RESULT';
    pendingReplaces = { P1: false, P2: false };
    battleResult = judgeBattleResult(
      p1Field,
      p1Bench,
      p2Field,
      p2Bench,
      p1InitialTotal,
      p2InitialTotal,
    );
  } else {
    const p1NeedsReplace = p1Field.some((p) => p.isFainted) && p1Bench.length > 0;
    const p2NeedsReplace = p2Field.some((p) => p.isFainted) && p2Bench.length > 0;
    if (p1NeedsReplace || p2NeedsReplace) {
      nextStatus = 'REPLACE';
      pendingReplaces = { P1: p1NeedsReplace, P2: p2NeedsReplace };
    } else {
      nextStatus = 'SELECT';
      pendingReplaces = { P1: false, P2: false };
    }
  }

  const turnResult = {
    turnNumber: turn,
    turnOrder,
    attacks,
    skippedSecond,
    nextStatus,
    pendingReplaces,
    battleResult,
  };

  return {
    p1Field,
    p2Field,
    turnResult,
    nextTurn: nextStatus === 'SELECT' ? turn + 1 : turn,
  };
}
