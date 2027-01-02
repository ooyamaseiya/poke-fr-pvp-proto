// ブラウザなしで Node 単体対戦を高速に繰り返し、現在の POKEMON_MASTER の
// 勝率ランキング・1ターン目先攻勝率・平均決着ターン・戦術別勝率を出力する基本シミュレーター。
import { parseArgs } from "node:util";
import { POKEMON_MASTER, TEAM_SIZE, LEAD_COUNT } from "../src/data/pokemonMaster.js";
import {
  BALANCE_CONFIG,
  applyMegaEvolution,
  canUseGimmick,
  computeDamageResult,
  determineTurnOrder,
  getEffectiveAttacker,
  makeField,
  updateFatigue,
  countAlive,
  judgeBattleResult,
  evaluateAttackTarget,
} from "../src/utils/battleLogic.js";

const DEFAULT_MATCHES = 3000;
const GIMMICK_USE_PROB = 0.4;
const TIMING_PROBS = { PERFECT: 0.2, GOOD: 0.5, MISS: 0.3 };
const TIMING_MULT = { PERFECT: 1.25, GOOD: 1.1, MISS: 1.0 };

// 先攻勝率・ポケモン勝率・戦術勝率の KPI 閾値（超過で [WARN]）
const FIRST_ATTACK_WARN_THRESHOLD = 62;
const POKEMON_WIN_WARN_HIGH = 58;
const POKEMON_WIN_WARN_LOW = 38;
const TACTIC_WIN_WARN_THRESHOLD = 58;

const TACTIC_NAMES = ["random", "type-speed", "gimmick-rush", "gimmick-finisher"];

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function makeTeam(focusPokemon = null) {
  if (!focusPokemon) return shuffle(POKEMON_MASTER).slice(0, TEAM_SIZE);
  // 仮説検証用：指定ポケモンを先発1番目に固定し、残り枠を他ポケモンで埋める
  const rest = POKEMON_MASTER.filter((p) => p.id !== focusPokemon.id);
  return [focusPokemon, ...shuffle(rest).slice(0, TEAM_SIZE - 1)];
}

// 疲労 0・生存ポケモンからランダムに1体を選ぶ。
// preventSoftlock が生存ポケモンに選択可能を必ず残すため candidates は空にならない。
function pickActionable(field) {
  const candidates = [];
  for (let i = 0; i < field.length; i++) {
    if (!field[i].isFainted && field[i].fatigueTurns === 0) candidates.push(i);
  }
  return candidates[Math.floor(Math.random() * candidates.length)];
}

// 目押し倍率抽選：PERFECT 20% / GOOD 50% / MISS 30%
function rollTiming() {
  const r = Math.random();
  if (r < TIMING_PROBS.PERFECT) return TIMING_MULT.PERFECT;
  if (r < TIMING_PROBS.PERFECT + TIMING_PROBS.GOOD) return TIMING_MULT.GOOD;
  return TIMING_MULT.MISS;
}

// 相手フィールド生存ポケモン全員に対する相性スコア。
// 各被弾先を effectiveness（速攻なら +0.5）で合計し、
// maxEffectiveness はギミック発動タイミングの判定に使う。
function scoreAgainstField(attacker, defenderField) {
  let score = 0;
  let maxEffectiveness = 0;
  for (const def of defenderField) {
    if (def.isFainted) continue;
    const ev = evaluateAttackTarget(attacker, def);
    score += ev.effectiveness + (ev.speedTier === "fast" ? 0.5 : 0);
    maxEffectiveness = Math.max(maxEffectiveness, ev.effectiveness);
  }
  return { score, maxEffectiveness };
}

// type-speed 系戦術：相手フィールドに対する相性スコア最大の行動可能ポケモンを選ぶ
function pickTactical(field, oppField) {
  let best = -1;
  let bestScore = -Infinity;
  for (let i = 0; i < field.length; i++) {
    if (field[i].isFainted || field[i].fatigueTurns > 0) continue;
    const { score } = scoreAgainstField(field[i], oppField);
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best === -1 ? pickActionable(field) : best;
}

// 戦術ごとのギミック発動判定
function decideGimmick(tactic, pokemon, oppField, turn, gimmickUses) {
  if (!canUseGimmick(pokemon, gimmickUses)) return false;
  const { maxEffectiveness } = scoreAgainstField(pokemon, oppField);
  switch (tactic) {
    case "random":
      return Math.random() < GIMMICK_USE_PROB;
    case "type-speed":
      // ばつぐん対象がいないと温存し、火力集中の仮説を検証する
      return maxEffectiveness > 1 && Math.random() < 0.7;
    case "gimmick-rush":
      return turn <= 2;
    case "gimmick-finisher":
      return (
        oppField.filter((p) => !p.isFainted).length <= 2 ||
        (turn >= 4 && maxEffectiveness >= 2)
      );
  }
  return false;
}

// ひんしスロットを控え先頭から補充（初回被弾軽減ガード付き）
function replenish(field, bench, tactic, oppField) {
  for (let i = 0; i < field.length; i++) {
    if (field[i].isFainted && bench.length > 0) {
      let next;
      if (tactic === "random") {
        next = bench.shift();
      } else {
        // type-speed 系戦術：相手フィールドの相性評価最大の控えを優先して出す
        let bi = 0;
        let best = -Infinity;
        for (let j = 0; j < bench.length; j++) {
          const s = scoreAgainstField(bench[j], oppField).score;
          if (s > best) {
            best = s;
            bi = j;
          }
        }
        next = bench.splice(bi, 1)[0];
      }
      field[i] = {
        ...next,
        currentHp: next.maxHp,
        isFainted: false,
        fatigueTurns: 0,
        hasSwitchInGuard: true,
        hasUsedGimmick: false,
        isMegaEvolved: false,
      };
    }
  }
}

// 1試合の対戦。勝者・1ターン目先攻・決着ターン・撃破貢献ポケモンを返す。
function simulateBattle(tacticP1, tacticP2, focusPokemon) {
  const p1Team = makeTeam(focusPokemon);
  const p2Team = makeTeam();

  let p1Field = makeField(p1Team.slice(0, LEAD_COUNT));
  let p2Field = makeField(p2Team.slice(0, LEAD_COUNT));
  const p1Bench = p1Team.slice(LEAD_COUNT, TEAM_SIZE);
  const p2Bench = p2Team.slice(LEAD_COUNT, TEAM_SIZE);

  let p1GimmickUses = BALANCE_CONFIG.maxGimmickUses;
  let p2GimmickUses = BALANCE_CONFIG.maxGimmickUses;

  const knockoutContributors = new Set();
  let firstPlayerTurn1 = null;
  let resolutionTurn = null;
  let winner = null;

  const SAFETY_CAP = 200;
  for (let turn = 1; turn <= SAFETY_CAP; turn++) {
    const p1Sel =
      tacticP1 === "random" ? pickActionable(p1Field) : pickTactical(p1Field, p2Field);
    const p2Sel =
      tacticP2 === "random" ? pickActionable(p2Field) : pickTactical(p2Field, p1Field);

    const p1UseGimmick = decideGimmick(
      tacticP1,
      p1Field[p1Sel],
      p2Field,
      turn,
      p1GimmickUses,
    );
    const p2UseGimmick = decideGimmick(
      tacticP2,
      p2Field[p2Sel],
      p1Field,
      turn,
      p2GimmickUses,
    );
    const p1ChargeMult = p1UseGimmick ? rollTiming() : 1;
    const p2ChargeMult = p2UseGimmick ? rollTiming() : 1;

    const turnOrder = determineTurnOrder(
      getEffectiveAttacker(p1Field[p1Sel], p1UseGimmick),
      getEffectiveAttacker(p2Field[p2Sel], p2UseGimmick),
    );
    if (turn === 1) firstPlayerTurn1 = turnOrder.first;

    const firstPlayer = turnOrder.first;
    const secondPlayer = turnOrder.second;
    const p1Attacked = new Set();
    const p2Attacked = new Set();

    // 先攻の攻撃
    const firstSel = firstPlayer === "P1" ? p1Sel : p2Sel;
    const firstPokemon = firstPlayer === "P1" ? p1Field[p1Sel] : p2Field[p2Sel];
    const firstDefenderField = secondPlayer === "P1" ? p1Field : p2Field;
    const firstUseGimmick = firstPlayer === "P1" ? p1UseGimmick : p2UseGimmick;
    const firstChargeMult = firstPlayer === "P1" ? p1ChargeMult : p2ChargeMult;

    if (firstPlayer === "P1") p1Attacked.add(p1Sel);
    else p2Attacked.add(p2Sel);

    // メガシンカはダメージ計算前に攻撃側フィールドへ即反映し、
    // 後攻の攻撃が変身後の def/type を対した形で計算されるようにする
    let firstAtk = firstPokemon;
    if (firstUseGimmick) {
      const atkField = firstPlayer === "P1" ? p1Field : p2Field;
      firstAtk = {
        ...applyMegaEvolution(atkField[firstSel]),
        hasUsedGimmick: true,
      };
      atkField[firstSel] = firstAtk;
    }

    const beforeFirst = firstDefenderField.map((p) => p.isFainted);
    const firstRes = computeDamageResult(firstAtk, firstDefenderField, {
      useGimmick: firstUseGimmick,
      gimmickChargeMult: firstUseGimmick ? firstChargeMult : 1,
    });
    let firstKnockouts = 0;
    firstRes.nextField.forEach((p, i) => {
      if (!beforeFirst[i] && p.isFainted) firstKnockouts++;
    });
    if (firstPlayer === "P1") p1Field = firstRes.nextField;
    else p2Field = firstRes.nextField;

    if (firstUseGimmick) {
      if (firstPlayer === "P1") p1GimmickUses--;
      else p2GimmickUses--;
      const field = firstPlayer === "P1" ? p1Field : p2Field;
      field[firstSel] = { ...field[firstSel], hasUsedGimmick: true };
    }
    if (firstKnockouts > 0) knockoutContributors.add(firstPokemon.id);

    // 先攻攻撃直後の KO 判定：3 KO（または相手全滅）なら後攻をスキップ
    const firstDefenderAlive = countAlive(
      secondPlayer === "P1" ? p1Field : p2Field,
      secondPlayer === "P1" ? p1Bench : p2Bench,
    );
    const firstKo = (secondPlayer === "P1" ? p1Team.length : p2Team.length) - firstDefenderAlive;
    const finishedAfterFirst = firstKo >= 3 || firstDefenderAlive === 0;

    // 後攻の攻撃（ひんしならスキップ、ギミックは消費しない。先攻で決着済みなら実行しない）
    if (!finishedAfterFirst) {
      const secondSel = secondPlayer === "P1" ? p1Sel : p2Sel;
      const secondPokemon = secondPlayer === "P1" ? p1Field[p1Sel] : p2Field[p2Sel];
      if (!secondPokemon.isFainted && secondPokemon.currentHp > 0) {
        if (secondPlayer === "P1") p1Attacked.add(p1Sel);
        else p2Attacked.add(p2Sel);
        const secondDefenderField = firstPlayer === "P1" ? p1Field : p2Field;
        const secondUseGimmick = secondPlayer === "P1" ? p2UseGimmick : p1UseGimmick;
        const secondChargeMult = secondPlayer === "P1" ? p2ChargeMult : p1ChargeMult;

        // 後攻も同様にダメージ計算前に変身を即反映する
        let secondAtk = secondPokemon;
        if (secondUseGimmick) {
          const atkField = secondPlayer === "P1" ? p1Field : p2Field;
          secondAtk = {
            ...applyMegaEvolution(atkField[secondSel]),
            hasUsedGimmick: true,
          };
          atkField[secondSel] = secondAtk;
        }

        const beforeSecond = secondDefenderField.map((p) => p.isFainted);
        const secondRes = computeDamageResult(secondAtk, secondDefenderField, {
          useGimmick: secondUseGimmick,
          gimmickChargeMult: secondUseGimmick ? secondChargeMult : 1,
        });
        let secondKnockouts = 0;
        secondRes.nextField.forEach((p, i) => {
          if (!beforeSecond[i] && p.isFainted) secondKnockouts++;
        });
        if (secondPlayer === "P1") p1Field = secondRes.nextField;
        else p2Field = secondRes.nextField;

        if (secondUseGimmick) {
          if (secondPlayer === "P1") p1GimmickUses--;
          else p2GimmickUses--;
          const field = secondPlayer === "P1" ? p1Field : p2Field;
          field[secondSel] = { ...field[secondSel], hasUsedGimmick: true };
        }
        if (secondKnockouts > 0) knockoutContributors.add(secondPokemon.id);
      }
    }

    // 疲労更新
    p1Field = updateFatigue(p1Field, p1Attacked);
    p2Field = updateFatigue(p2Field, p2Attacked);

    // 補充
    replenish(p1Field, p1Bench, tacticP1, p2Field);
    replenish(p2Field, p2Bench, tacticP2, p1Field);

    // 勝敗判定：後攻攻撃後（または先攻で決着済み）に KO / 全滅をチェック
    const secondDefenderAlive = countAlive(
      firstPlayer === "P1" ? p1Field : p2Field,
      firstPlayer === "P1" ? p1Bench : p2Bench,
    );
    const secondKo = (firstPlayer === "P1" ? p1Team.length : p2Team.length) - secondDefenderAlive;
    const finishedAfterSecond =
      finishedAfterFirst || (secondKo >= 3 || secondDefenderAlive === 0);
    if (finishedAfterSecond) {
      resolutionTurn = turn;
      winner = judgeBattleResult(
        p1Field,
        p1Bench,
        p2Field,
        p2Bench,
        p1Team.length,
        p2Team.length,
      ).winner;
      break;
    }
  }

  // 安全上限到達で未決着の場合は統計上の引き分け扱い
  if (winner === null) winner = "DRAW";

  return {
    winner,
    firstPlayerTurn1,
    resolutionTurn,
    p1Team,
    p2Team,
    knockoutContributors,
  };
}

function parseCli() {
  let values;
  try {
    ({ values } = parseArgs({
      options: {
        matches: { type: "string" },
        "focus-pokemon": { type: "string" },
        override: { type: "string" },
      },
      strict: true,
    }));
  } catch (e) {
    console.error(`エラー: ${e.message}`);
    process.exit(1);
  }

  let matches = DEFAULT_MATCHES;
  if (values.matches !== undefined) {
    matches = parseInt(values.matches, 10);
    if (!Number.isFinite(matches) || matches <= 0) {
      console.error(`エラー: --matches の値が不正です: ${values.matches}`);
      process.exit(1);
    }
  }

  let focusPokemon = null;
  if (values["focus-pokemon"] !== undefined) {
    focusPokemon = POKEMON_MASTER.find((p) => p.name === values["focus-pokemon"]);
    if (!focusPokemon) {
      console.error(`エラー: --focus-pokemon が見つかりません: ${values["focus-pokemon"]}`);
      console.error(`使用可能: ${POKEMON_MASTER.map((p) => p.name).join(", ")}`);
      process.exit(1);
    }
  }

  // --override はメモリ上の BALANCE_CONFIG だけを上書きし、
  // calculateDamage 系が呼び出し時に参照するため反映される（ファイルは書き換えない）
  let overrideApplied = null;
  if (values.override !== undefined) {
    let parsed;
    try {
      parsed = JSON.parse(values.override);
    } catch (e) {
      console.error(`エラー: --override が不正な JSON です: ${e.message}`);
      process.exit(1);
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      console.error("エラー: --override は JSON オブジェクトを指定してください");
      process.exit(1);
    }
    const unknown = Object.keys(parsed).filter((k) => !(k in BALANCE_CONFIG));
    if (unknown.length > 0) {
      console.error(`エラー: --override に不明なキーがあります: ${unknown.join(", ")}`);
      console.error(`有効なキー: ${Object.keys(BALANCE_CONFIG).join(", ")}`);
      process.exit(1);
    }
    // ネストしたオブジェクト（spreadMultipliers 等）はキー単位でマージして
    // 未指定キーを消さない。SPREAD_MULTIPLIERS 等の参照を無効化しないよう
    // 同一オブジェクトを in-place 更新する
    for (const [k, v] of Object.entries(parsed)) {
      const cur = BALANCE_CONFIG[k];
      if (
        v !== null &&
        typeof v === "object" &&
        !Array.isArray(v) &&
        cur !== null &&
        typeof cur === "object" &&
        !Array.isArray(cur)
      ) {
        Object.assign(cur, v);
      } else {
        BALANCE_CONFIG[k] = v;
      }
    }
    overrideApplied = parsed;
  }

  return { matches, focusPokemon, overrideApplied };
}

// 全角文字は等幅フォントで2セル占めるため、可視幅で揃える
function padDisplay(str, width) {
  let visual = 0;
  for (const ch of str) {
    visual += ch.charCodeAt(0) > 0xff ? 2 : 1;
  }
  return str + " ".repeat(Math.max(0, width - visual));
}

function run() {
  const { matches, focusPokemon, overrideApplied } = parseCli();

  const stats = {};
  for (const p of POKEMON_MASTER) {
    stats[p.id] = {
      name: p.name,
      type: p.type1 + (p.type2 ? `・${p.type2}` : ""),
      gimmick: p.gimmickType,
      appearances: 0,
      wins: 0,
      knockoutMatches: 0,
    };
  }

  const tacticStats = {};
  for (const t of TACTIC_NAMES) tacticStats[t] = { appearances: 0, wins: 0 };

  let firstAttackWins = 0;
  let draws = 0;
  let totalResolutionTurns = 0;

  for (let i = 0; i < matches; i++) {
    const tacticP1 = TACTIC_NAMES[Math.floor(Math.random() * TACTIC_NAMES.length)];
    const tacticP2 = TACTIC_NAMES[Math.floor(Math.random() * TACTIC_NAMES.length)];
    tacticStats[tacticP1].appearances++;
    tacticStats[tacticP2].appearances++;

    const result = simulateBattle(tacticP1, tacticP2, focusPokemon);
    const { winner, firstPlayerTurn1, resolutionTurn, p1Team, p2Team, knockoutContributors } = result;

    totalResolutionTurns += resolutionTurn;
    if (winner === firstPlayerTurn1) firstAttackWins++;
    if (winner === "DRAW") draws++;

    const p1Ids = new Set(p1Team.map((p) => p.id));
    const p2Ids = new Set(p2Team.map((p) => p.id));
    const appearedIds = new Set([...p1Team, ...p2Team].map((p) => p.id));
    // ミラーマッチ（双方チームに同一ポケモン）ではそのポケモンを
    // 「採用側 vs 未採用側」の比較から外して勝率を正しく保つ
    const mirrorIds = new Set([...p1Ids].filter((id) => p2Ids.has(id)));
    for (const id of appearedIds) {
      if (!mirrorIds.has(id)) stats[id].appearances++;
    }

    if (winner === "P1") {
      for (const p of p1Team) {
        if (!mirrorIds.has(p.id)) stats[p.id].wins++;
      }
      tacticStats[tacticP1].wins++;
    } else if (winner === "P2") {
      for (const p of p2Team) {
        if (!mirrorIds.has(p.id)) stats[p.id].wins++;
      }
      tacticStats[tacticP2].wins++;
    }

    for (const id of knockoutContributors) stats[id].knockoutMatches++;
  }

  const firstAttackWinRate = (firstAttackWins / matches) * 100;
  const drawRate = (draws / matches) * 100;
  const avgResolutionTurn = totalResolutionTurns / matches;

  const rows = Object.values(stats)
    .map((s) => ({
      ...s,
      winRate: s.appearances > 0 ? (s.wins / s.appearances) * 100 : 0,
      knockoutRate: s.appearances > 0 ? (s.knockoutMatches / s.appearances) * 100 : 0,
    }))
    .sort((a, b) => b.winRate - a.winRate);

  const firstWarn = firstAttackWinRate > FIRST_ATTACK_WARN_THRESHOLD ? "  [WARN]" : "";

  console.log("==========================================");
  console.log(` バトルシミュレーション結果（${matches} 戦）`);
  if (focusPokemon) {
    console.log(` フォーカスポケモン: ${focusPokemon.name}（P1 先発1番目固定）`);
  }
  if (overrideApplied) {
    console.log(` パラメータ上書き: ${JSON.stringify(overrideApplied)}`);
  }
  console.log("==========================================");
  console.log("");
  console.log("【全体サマリ】");
  console.log(`  総試合数:            ${matches}`);
  console.log(`  平均決着ターン数:    ${avgResolutionTurn.toFixed(2)}`);
  console.log(`  1ターン目先攻勝率:   ${firstAttackWinRate.toFixed(2)}%${firstWarn}`);
  console.log(`  引き分け率:          ${drawRate.toFixed(2)}%`);
  console.log("");
  console.log("【戦術別成績】");
  console.log(
    "  " +
      padDisplay("戦術", 22) +
      padDisplay("出場", 10) +
      "勝率%",
  );
  console.log("  " + "-".repeat(44));
  for (const t of TACTIC_NAMES) {
    const s = tacticStats[t];
    const winRate = s.appearances > 0 ? (s.wins / s.appearances) * 100 : 0;
    const warn = winRate > TACTIC_WIN_WARN_THRESHOLD;
    console.log(
      "  " +
        padDisplay(t, 22) +
        padDisplay(String(s.appearances), 10) +
        winRate.toFixed(1) +
        "%" +
        (warn ? "  [WARN]" : ""),
    );
  }
  console.log("");
  console.log("【ポケモン別成績】（勝率降順）");
  console.log(
    "  " +
      padDisplay("名前", 14) +
      padDisplay("タイプ", 20) +
      padDisplay("ギミック", 14) +
      padDisplay("選出", 8) +
      padDisplay("勝率%", 10) +
      "撃破貢献%",
  );
  console.log("  " + "-".repeat(84));
  for (const r of rows) {
    const warn = r.winRate > POKEMON_WIN_WARN_HIGH || r.winRate < POKEMON_WIN_WARN_LOW;
    console.log(
      "  " +
        padDisplay(r.name, 14) +
        padDisplay(r.type, 20) +
        padDisplay(r.gimmick, 14) +
        padDisplay(String(r.appearances), 8) +
        padDisplay(r.winRate.toFixed(1) + "%", 10) +
        r.knockoutRate.toFixed(1) +
        "%" +
        (warn ? "  [WARN]" : ""),
    );
  }
}

run();
