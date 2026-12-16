// ブラウザなしで Node 単体対戦を高速に繰り返し、現在の POKEMON_MASTER の
// 勝率ランキング・1ターン目先攻勝率・平均決着ターンを出力する基本シミュレーター。
import { POKEMON_MASTER, TEAM_SIZE, LEAD_COUNT } from "../src/data/pokemonMaster.js";
import {
  MAX_TURNS,
  MAX_GIMMICK_USES,
  makeField,
  canUseGimmick,
  computeDamageResult,
  determineTurnOrder,
  updateFatigue,
  countAlive,
  judgeBattleResult,
} from "../src/utils/battleLogic.js";

const DEFAULT_MATCHES = 3000;
const GIMMICK_USE_PROB = 0.4;
const TIMING_PROBS = { PERFECT: 0.2, GOOD: 0.5, MISS: 0.3 };
const TIMING_MULT = { PERFECT: 1.25, GOOD: 1.1, MISS: 1.0 };

// 先攻勝率 KPI 閾値（超過で [WARN]）
const FIRST_ATTACK_WARN_THRESHOLD = 62;
const POKEMON_WIN_WARN_HIGH = 60;
const POKEMON_WIN_WARN_LOW = 40;

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function makeTeam() {
  return shuffle(POKEMON_MASTER).slice(0, TEAM_SIZE);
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

// ひんしスロットを控え先頭から補充（初回被弾軽減ガード付き）
function replenish(field, bench) {
  for (let i = 0; i < field.length; i++) {
    if (field[i].isFainted && bench.length > 0) {
      const next = bench.shift();
      field[i] = {
        ...next,
        currentHp: next.maxHp,
        isFainted: false,
        fatigueTurns: 0,
        hasSwitchInGuard: true,
        hasUsedGimmick: false,
      };
    }
  }
}

// 1試合の対戦。勝者・1ターン目先攻・決着ターン・撃破貢献ポケモンを返す。
function simulateBattle() {
  const p1Team = makeTeam();
  const p2Team = makeTeam();

  let p1Field = makeField(p1Team.slice(0, LEAD_COUNT));
  let p2Field = makeField(p2Team.slice(0, LEAD_COUNT));
  const p1Bench = p1Team.slice(LEAD_COUNT, TEAM_SIZE);
  const p2Bench = p2Team.slice(LEAD_COUNT, TEAM_SIZE);

  let p1GimmickUses = MAX_GIMMICK_USES;
  let p2GimmickUses = MAX_GIMMICK_USES;

  const knockoutContributors = new Set();
  let firstPlayerTurn1 = null;
  let resolutionTurn = MAX_TURNS;
  let winner = null;

  for (let turn = 1; turn <= MAX_TURNS; turn++) {
    const p1Sel = pickActionable(p1Field);
    const p2Sel = pickActionable(p2Field);

    const p1UseGimmick =
      canUseGimmick(p1Field[p1Sel], p1GimmickUses) && Math.random() < GIMMICK_USE_PROB;
    const p2UseGimmick =
      canUseGimmick(p2Field[p2Sel], p2GimmickUses) && Math.random() < GIMMICK_USE_PROB;
    const p1ChargeMult = p1UseGimmick ? rollTiming() : 1;
    const p2ChargeMult = p2UseGimmick ? rollTiming() : 1;

    const turnOrder = determineTurnOrder(p1Field[p1Sel], p2Field[p2Sel]);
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

    const beforeFirst = firstDefenderField.map((p) => p.isFainted);
    const firstRes = computeDamageResult(firstPokemon, firstDefenderField, {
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

    // 後攻の攻撃（ひんしならスキップ、ギミックは消費しない）
    const secondSel = secondPlayer === "P1" ? p1Sel : p2Sel;
    const secondPokemon = secondPlayer === "P1" ? p1Field[p1Sel] : p2Field[p2Sel];
    if (!secondPokemon.isFainted && secondPokemon.currentHp > 0) {
      if (secondPlayer === "P1") p1Attacked.add(p1Sel);
      else p2Attacked.add(p2Sel);
      const secondDefenderField = firstPlayer === "P1" ? p1Field : p2Field;
      const secondUseGimmick = secondPlayer === "P1" ? p2UseGimmick : p1UseGimmick;
      const secondChargeMult = secondPlayer === "P1" ? p2ChargeMult : p1ChargeMult;

      const beforeSecond = secondDefenderField.map((p) => p.isFainted);
      const secondRes = computeDamageResult(secondPokemon, secondDefenderField, {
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

    // 疲労更新
    p1Field = updateFatigue(p1Field, p1Attacked);
    p2Field = updateFatigue(p2Field, p2Attacked);

    // 補充
    replenish(p1Field, p1Bench);
    replenish(p2Field, p2Bench);

    // 勝敗判定
    const p1Alive = countAlive(p1Field, p1Bench);
    const p2Alive = countAlive(p2Field, p2Bench);
    if (p1Alive === 0 || p2Alive === 0 || turn === MAX_TURNS) {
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

  return {
    winner,
    firstPlayerTurn1,
    resolutionTurn,
    p1Team,
    p2Team,
    knockoutContributors,
  };
}

function parseMatches() {
  const args = process.argv.slice(2);
  const idx = args.indexOf("--matches");
  if (idx !== -1 && args[idx + 1]) {
    const n = parseInt(args[idx + 1], 10);
    if (!Number.isFinite(n) || n <= 0) {
      console.error(`エラー: --matches の値が不正です: ${args[idx + 1]}`);
      process.exit(1);
    }
    return n;
  }
  return DEFAULT_MATCHES;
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
  const matches = parseMatches();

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

  let firstAttackWins = 0;
  let draws = 0;
  let totalResolutionTurns = 0;

  for (let i = 0; i < matches; i++) {
    const result = simulateBattle();
    const { winner, firstPlayerTurn1, resolutionTurn, p1Team, p2Team, knockoutContributors } = result;

    totalResolutionTurns += resolutionTurn;
    if (winner === firstPlayerTurn1) firstAttackWins++;
    if (winner === "DRAW") draws++;

    const appearedIds = new Set([...p1Team, ...p2Team].map((p) => p.id));
    for (const id of appearedIds) stats[id].appearances++;

    if (winner === "P1") {
      for (const p of p1Team) stats[p.id].wins++;
    } else if (winner === "P2") {
      for (const p of p2Team) stats[p.id].wins++;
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
  console.log("==========================================");
  console.log("");
  console.log("【全体サマリ】");
  console.log(`  総試合数:            ${matches}`);
  console.log(`  平均決着ターン数:    ${avgResolutionTurn.toFixed(2)}`);
  console.log(`  1ターン目先攻勝率:   ${firstAttackWinRate.toFixed(2)}%${firstWarn}`);
  console.log(`  引き分け率:          ${drawRate.toFixed(2)}%`);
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
        r.knockoutRate.toFixed(1) + "%" +
        (warn ? "  [WARN]" : ""),
    );
  }
}

run();
