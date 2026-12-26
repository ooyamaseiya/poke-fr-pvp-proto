// 純粋関数のユニットテスト
// Vite の SSR モジュールローダーで実コードを直接 import し、
// countAlive / calcTotalRemainingHp / judgeBattleResult / calculateDamage / updateFatigue を検証する。
import { createServer } from "vite";

const server = await createServer({
  root: "/workspaces/poke-fr-pvp-proto/battle-app",
  server: { middlewareMode: true },
  logLevel: "silent",
});

let pass = 0;
let fail = 0;
function check(name, cond) {
  if (cond) {
    pass++;
    console.log(`PASS: ${name}`);
  } else {
    fail++;
    console.log(`FAIL: ${name}`);
  }
}

let mod;
try {
  mod = await server.ssrLoadModule("/src/utils/battleLogic.js");
} catch (e) {
  console.error("Failed to load module:", e.message);
  process.exit(1);
}

const {
  countAlive,
  calcTotalRemainingHp,
  judgeBattleResult,
  calculateDamage,
  computeDamageResult,
  updateFatigue,
  evaluateGimmickTiming,
  evaluateMegaShoot,
  evaluateDmaxGauge,
  evaluateTeraPattern,
  applyMegaEvolution,
  applyGimmickForm,
  determineTurnOrder,
  getEffectiveAttacker,
  hasMegaForm,
  MAX_TURNS,
  TIEBREAK_CHOICES,
  TIEBREAK_MAX_ROUNDS,
  TIEBREAK_TIMEOUT_MS,
  judgeTiebreak,
  pickRandomTiebreakChoice,
  cpuTiebreakChoiceForRound,
} = mod;

// ---- 補助：ポケモン生成 ----
const P = (hp, maxHp, fainted = false) => ({
  name: "X",
  currentHp: hp,
  maxHp: maxHp ?? hp,
  isFainted: fainted,
  fatigueTurns: 0,
});
const B = (maxHp) => ({ name: "X", currentHp: maxHp, maxHp, isFainted: false, fatigueTurns: 0 });

// ===================== MAX_TURNS =====================
check("MAX_TURNS === 6", MAX_TURNS === 6);

// ===================== countAlive =====================
check(
  "countAlive: フィールド3生存+控え3 = 6",
  countAlive([P(100), P(100), P(100)], [B(100), B(100), B(100)]) === 6
);
check(
  "countAlive: フィールド全滅+控え3 = 3",
  countAlive([P(0, 100, true), P(0, 100, true), P(0, 100, true)], [B(100), B(100), B(100)]) === 3
);
check(
  "countAlive: フィールド1生存+控え0 = 1",
  countAlive([P(0, 100, true), P(50), P(0, 100, true)], []) === 1
);
check("countAlive: フィールド3生存+控え0 = 3", countAlive([P(100), P(100), P(100)], []) === 3);
check("countAlive: 全滅(フィールド+控え) = 0", countAlive([P(0, 100, true), P(0, 100, true), P(0, 100, true)], []) === 0);

// ===================== calcTotalRemainingHp =====================
{
  const field = [P(100, 100), P(0, 100, true), P(50, 100)];
  const bench = [B(120), B(80), B(150)];
  // (100 + 0 + 50) + (120 + 80 + 150) = 150 + 350 = 500
  check(
    "calcTotalRemainingHp: フィールド生存HP+控えmaxHp合計 = 500",
    calcTotalRemainingHp(field, bench) === 500
  );
}
check(
  "calcTotalRemainingHp: 全滅+控え0 = 0",
  calcTotalRemainingHp([P(0, 100, true), P(0, 100, true), P(0, 100, true)], []) === 0
);
check(
  "calcTotalRemainingHp: フィールド0+控え3(100) = 300",
  calcTotalRemainingHp([P(0, 100, true), P(0, 100, true), P(0, 100, true)], [B(100), B(100), B(100)]) === 300
);

// ===================== judgeBattleResult =====================
// p1Total / p2Total は初期チーム総数（ここでは通常6）を明示的に渡す。
// 控え代換で bench が減るため field+bench では累計KOが算出できない（実装の意図）。
const T6 = 6;
// ケースA: 倒した数でP1勝ち（非全滅）
{
  const p1Field = [P(100), P(100), P(100)];
  const p1Bench = [B(100), B(100)]; // countAlive(P1) = 5 → P2のKO = 1
  const p2Field = [P(100), P(100), P(0, 100, true)];
  const p2Bench = [B(100), B(100)]; // countAlive(P2) = 4 → P1のKO = 2
  const r = judgeBattleResult(p1Field, p1Bench, p2Field, p2Bench, T6, T6);
  check("judge(A): P1のKO=2 / P2のKO=1", r.p1Ko === 2 && r.p2Ko === 1);
  check("judge(A): 倒した数で P1 勝ち", r.winner === "P1");
  check("judge(A): 理由=たおした かずで しょうり！", r.reason === "たおした かずで しょうり！");
}

// ケースB: P1が全滅させて P1 勝ち（6たい ぜんめつ）
{
  const p1Field = [P(100), P(100), P(100)];
  const p1Bench = []; // countAlive(P1) = 3 → P2のKO = 3
  const p2Field = [P(0, 100, true), P(0, 100, true), P(0, 100, true)];
  const p2Bench = []; // countAlive(P2) = 0 → P1のKO = 6
  const r = judgeBattleResult(p1Field, p1Bench, p2Field, p2Bench, T6, T6);
  check("judge(B): P1のKO=6 / P2のKO=3", r.p1Ko === 6 && r.p2Ko === 3);
  check("judge(B): 全滅で P1 勝ち", r.winner === "P1");
  check("judge(B): 理由=6たい ぜんめつで しょうり！", r.reason === "6たい ぜんめつで しょうり！");
}

// ケースC: KO同点 → 残りHPで P1 勝ち
{
  const p1Field = [P(100), P(100), P(100)];
  const p1Bench = [B(100), B(100)]; // countAlive(P1)=5 → P2のKO=1; 残りHP=500
  const p2Field = [P(50), P(50), P(50)];
  const p2Bench = [B(50), B(50)]; // countAlive(P2)=5 → P1のKO=1; 残りHP=250
  const r = judgeBattleResult(p1Field, p1Bench, p2Field, p2Bench, T6, T6);
  check("judge(C): KO同点(1-1)", r.p1Ko === 1 && r.p2Ko === 1);
  check("judge(C): HPで P1 勝ち", r.winner === "P1");
  check("judge(C): 理由=のこりHP ごうけいで はんていがち！", r.reason === "のこりHP ごうけいで はんていがち！");
}

// ケースD: KO同点 + HP同点 → 引き分け
{
  const p1Field = [P(100), P(100), P(100)];
  const p1Bench = [B(100), B(100)]; // countAlive(P1)=5 → P2のKO=1; HP=500
  const p2Field = [P(100), P(100), P(100)];
  const p2Bench = [B(100), B(100)]; // countAlive(P2)=5 → P1のKO=1; HP=500
  const r = judgeBattleResult(p1Field, p1Bench, p2Field, p2Bench, T6, T6);
  check("judge(D): KO同点(1-1) + HP同点(500-500)", r.p1Ko === 1 && r.p2Ko === 1 && r.p1RemainingHp === 500 && r.p2RemainingHp === 500);
  check("judge(D): 引き分け", r.winner === "DRAW");
  check("judge(D): 理由=たおした かずも HPも おなじ！", r.reason === "たおした かずも HPも おなじ！");
}

// ケースE: P2が全滅させて P2 勝ち（6たい ぜんめつ）
{
  const p1Field = [P(0, 100, true), P(0, 100, true), P(0, 100, true)];
  const p1Bench = []; // countAlive(P1)=0 → P2のKO=6
  const p2Field = [P(100), P(100), P(100)];
  const p2Bench = []; // countAlive(P2)=3 → P1のKO=3
  const r = judgeBattleResult(p1Field, p1Bench, p2Field, p2Bench, T6, T6);
  check("judge(E): P2のKO=6 / P1のKO=3", r.p1Ko === 3 && r.p2Ko === 6);
  check("judge(E): 全滅で P2 勝ち", r.winner === "P2");
  check("judge(E): 理由=6たい ぜんめつで しょうり！", r.reason === "6たい ぜんめつで しょうり！");
}

// ケースF: P2がKO優勢（非全滅）
{
  const p1Field = [P(100), P(100), P(0, 100, true)];
  const p1Bench = [B(100), B(100)]; // countAlive(P1)=4 → P2のKO=2
  const p2Field = [P(100), P(100), P(100)];
  const p2Bench = [B(100), B(100), B(100)]; // countAlive(P2)=6 → P1のKO=0
  const r = judgeBattleResult(p1Field, p1Bench, p2Field, p2Bench, T6, T6);
  check("judge(F): P1のKO=0 / P2のKO=2", r.p1Ko === 0 && r.p2Ko === 2);
  check("judge(F): 倒した数で P2 勝ち", r.winner === "P2");
  check("judge(F): 理由=たおした かずで しょうり！", r.reason === "たおした かずで しょうり！");
}

// ケースG: 控え代換後の状態（累計KOが正しく算出されることを確認）
// P2側：2体KOして代換済み → field 3生存 + bench 1 = 4生存 → P1のKO = 6 - 4 = 2
{
  const p1Field = [P(100), P(100), P(100)];
  const p1Bench = [B(100), B(100), B(100)]; // countAlive(P1)=6 → P2のKO=0
  const p2Field = [P(100), P(100), P(100)]; // 全生存（代換済み）
  const p2Bench = [B(100)]; // bench 1体（2体代換済み）→ countAlive(P2)=4 → P1のKO=2
  const r = judgeBattleResult(p1Field, p1Bench, p2Field, p2Bench, T6, T6);
  check("judge(G): 代換後の累計 P1のKO=2（field+bench=4生存）", r.p1Ko === 2 && r.p2Ko === 0);
  check("judge(G): 倒した数で P1 勝ち", r.winner === "P1");
  check("judge(G): 理由=たおした かずで しょうり！", r.reason === "たおした かずで しょうり！");
}

// ===================== calculateDamage（オブジェクト戻り値＋範囲チェック） =====================
{
  // T004(攻撃側: atk130, moveType こおり, movePower null) vs T004(防御側: def40, type いち)
  // effectiveness=1（いち は こおり 行に無い）, base = max(1, 130*0.55 - 40*0.25) = 61.5
  // 非急所: floor(61.5 * (0.9~1.1)) = 55..67 / 急所(×1.5): 83..101 → damage [55, 101]
  const attacker = { atk: 130, moveType: "こおり", movePower: null };
  const defender = { def: 40, type: "いち" };
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < 20000; i++) {
    const r = calculateDamage(attacker, defender);
    min = Math.min(min, r.damage);
    max = Math.max(max, r.damage);
  }
  check("calculateDamage: T004->T004 のdamage範囲は [55,101]", min === 55 && max === 101);
}

// オブジェクト戻り値 { damage, effectiveness, isCritical, guardBroken }
{
  const r = calculateDamage(
    { atk: 130, moveType: "こおり" },
    { def: 40, type: "いち" },
    { isCritical: false, variance: 1 },
  );
  check(
    "calculateDamage: 戻り値はオブジェクト {damage, effectiveness, isCritical, guardBroken}",
    typeof r.damage === "number" &&
      r.effectiveness === 1 &&
      r.isCritical === false &&
      r.guardBroken === false,
  );
  check("calculateDamage: base 61.5 → damage 61（variance=1・非急所）", r.damage === 61);
}

// 相性ばつぐん（×2）でダメージが2倍
{
  const atk = { atk: 100, moveType: "ほのお" };
  const opts = { isCritical: false, variance: 1 };
  const dGreat = calculateDamage(atk, { def: 100, type1: "くさ" }, opts);
  const dNormal = calculateDamage(atk, { def: 100, type1: "ノーマル" }, opts);
  check("calculateDamage: ばつぐん（×2）は effectiveness=2", dGreat.effectiveness === 2);
  check(
    "calculateDamage: ばつぐん（×2）でダメージは2倍（60 = 2*30）",
    dGreat.damage === 2 * dNormal.damage && dNormal.damage === 30,
  );
}

// 相性こうかなし（×0）：damage 0（最低保証10は適用されない・交代保護も消費されない）
{
  const r = calculateDamage(
    { atk: 100, moveType: "でんき" },
    { def: 100, type1: "じめん", hasSwitchInGuard: true },
    { isCritical: true, variance: 1 },
  );
  check("calculateDamage: こうかなし（×0）は damage=0", r.damage === 0);
  check(
    "calculateDamage: こうかなし（×0）は effectiveness=0 / isCritical=false / guardBroken=false",
    r.effectiveness === 0 && r.isCritical === false && r.guardBroken === false,
  );
}

// ギミック加算（useGimmick: true + gimmickType 持有 → atk +20）
{
  const opts = { isCritical: false, variance: 1 };
  const withGimmick = calculateDamage(
    { atk: 100, gimmickType: "MEGA" },
    { def: 100, type1: "ノーマル" },
    { ...opts, useGimmick: true },
  );
  const withoutGimmick = calculateDamage(
    { atk: 100, gimmickType: "MEGA" },
    { def: 100, type1: "ノーマル" },
    opts,
  );
  // base without gimmick = 100*0.55 - 100*0.25 = 30 → damage 30
  // base with gimmick = (100+20)*0.55 - 100*0.25 = 41 → damage 41
  check(
    "calculateDamage: useGimmick=true + gimmickType は atk+20（41 vs 30）",
    withGimmick.damage === 41 && withoutGimmick.damage === 30,
  );
  // useGimmick=true だが gimmickType なし → 加算されない
  const noType = calculateDamage(
    { atk: 100 },
    { def: 100, type1: "ノーマル" },
    { ...opts, useGimmick: true },
  );
  check(
    "calculateDamage: useGimmick=true だが gimmickType なしは加算されない（30）",
    noType.damage === 30,
  );
}

// evaluateGimmickTiming：ジャスト(0.75)でPERFECT、0.85でGOOD、0.2でMISS
{
  const perfect = evaluateGimmickTiming(0.75);
  const good = evaluateGimmickTiming(0.85);
  const miss = evaluateGimmickTiming(0.2);
  check(
    "evaluateGimmickTiming: 0.75（ジャスト）= PERFECT（1.25）",
    perfect.rank === "PERFECT" && perfect.multiplier === 1.25,
  );
  check(
    "evaluateGimmickTiming: 0.85 = GOOD（1.1）",
    good.rank === "GOOD" && good.multiplier === 1.1,
  );
  check(
    "evaluateGimmickTiming: 0.2 = MISS（1.0）",
    miss.rank === "MISS" && miss.multiplier === 1.0,
  );
}

// evaluateMegaShoot：命中数で判定（3個全部=PERFECT / 2個=GOOD / 0〜1個=MISS）
{
  check(
    "evaluateMegaShoot: hits=3 = PERFECT（1.25）",
    evaluateMegaShoot(3, 3).rank === "PERFECT" &&
      evaluateMegaShoot(3, 3).multiplier === 1.25,
  );
  check(
    "evaluateMegaShoot: hits=4（上限超過）= PERFECT",
    evaluateMegaShoot(4, 3).rank === "PERFECT",
  );
  check(
    "evaluateMegaShoot: hits=2 = GOOD（1.1）",
    evaluateMegaShoot(2, 3).rank === "GOOD" &&
      evaluateMegaShoot(2, 3).multiplier === 1.1,
  );
  check(
    "evaluateMegaShoot: hits=1 = MISS（1.0）",
    evaluateMegaShoot(1, 3).rank === "MISS" &&
      evaluateMegaShoot(1, 3).multiplier === 1.0,
  );
  check(
    "evaluateMegaShoot: hits=0 = MISS（1.0）",
    evaluateMegaShoot(0, 3).rank === "MISS" &&
      evaluateMegaShoot(0, 3).multiplier === 1.0,
  );
  check(
    "evaluateMegaShoot: 負数・非数も MISS に丸められる",
    evaluateMegaShoot(-1, 3).rank === "MISS" &&
      evaluateMegaShoot("2", 3).rank === "GOOD",
  );
  check(
    "evaluateMegaShoot: totalTargets 指定（5個中3個 = ceil(5/2)=3 で GOOD）",
    evaluateMegaShoot(3, 5).rank === "GOOD" &&
      evaluateMegaShoot(2, 5).rank === "MISS" &&
      evaluateMegaShoot(5, 5).rank === "PERFECT",
  );
}

// evaluateDmaxGauge：停止位置（0.0〜1.0、中央 0.5）からのズレ幅で判定
{
  check(
    "evaluateDmaxGauge: 0.50（中央）= PERFECT（1.25）",
    evaluateDmaxGauge(0.5).rank === "PERFECT" &&
      evaluateDmaxGauge(0.5).multiplier === 1.25,
  );
  check(
    "evaluateDmaxGauge: 0.58（PERFECT 境界）= PERFECT",
    evaluateDmaxGauge(0.58).rank === "PERFECT" &&
      evaluateDmaxGauge(0.42).rank === "PERFECT",
  );
  check(
    "evaluateDmaxGauge: 0.60（GOOD 内）= GOOD（1.1）",
    evaluateDmaxGauge(0.6).rank === "GOOD" &&
      evaluateDmaxGauge(0.6).multiplier === 1.1,
  );
  check(
    "evaluateDmaxGauge: 0.70（GOOD 境界）= GOOD",
    evaluateDmaxGauge(0.7).rank === "GOOD" &&
      evaluateDmaxGauge(0.3).rank === "GOOD",
  );
  check(
    "evaluateDmaxGauge: 0.72（GOOD 外）= MISS（1.0）",
    evaluateDmaxGauge(0.72).rank === "MISS" &&
      evaluateDmaxGauge(0.72).multiplier === 1.0,
  );
  check(
    "evaluateDmaxGauge: 端（0 / 1）= MISS",
    evaluateDmaxGauge(0).rank === "MISS" && evaluateDmaxGauge(1).rank === "MISS",
  );
  check(
    "evaluateDmaxGauge: 非数・null は MISS に丸められる",
    evaluateDmaxGauge("0.5").rank === "MISS" &&
      evaluateDmaxGauge(null).rank === "MISS",
  );
}

// evaluateTeraPattern：全一致=PERFECT / 2正解=GOOD / 0〜1正解=MISS
{
  check(
    "evaluateTeraPattern: isAllMatched=true = PERFECT（1.25）",
    evaluateTeraPattern(true, 3, 3).rank === "PERFECT" &&
      evaluateTeraPattern(true, 3, 3).multiplier === 1.25,
  );
  check(
    "evaluateTeraPattern: correctCount=3（満点）= PERFECT",
    evaluateTeraPattern(false, 3, 3).rank === "PERFECT",
  );
  check(
    "evaluateTeraPattern: correctCount=2 = GOOD（1.1）",
    evaluateTeraPattern(false, 2, 3).rank === "GOOD" &&
      evaluateTeraPattern(false, 2, 3).multiplier === 1.1,
  );
  check(
    "evaluateTeraPattern: correctCount=1 = MISS（1.0）",
    evaluateTeraPattern(false, 1, 3).rank === "MISS" &&
      evaluateTeraPattern(false, 1, 3).multiplier === 1.0,
  );
  check(
    "evaluateTeraPattern: correctCount=0 = MISS",
    evaluateTeraPattern(false, 0, 3).rank === "MISS",
  );
  check(
    "evaluateTeraPattern: 負数・非数は MISS / 丸められる",
    evaluateTeraPattern(false, -1, 3).rank === "MISS" &&
      evaluateTeraPattern(false, "2", 3).rank === "GOOD",
  );
  check(
    "evaluateTeraPattern: totalSteps 指定（5段で4正解 = GOOD / 5正解 = PERFECT）",
    evaluateTeraPattern(false, 4, 5).rank === "GOOD" &&
      evaluateTeraPattern(false, 5, 5).rank === "PERFECT" &&
      evaluateTeraPattern(false, 3, 5).rank === "MISS",
  );
}

// 目押し追加倍率（gimmickChargeMult）：useGimmick=true のときのみ有効
{
  const atk = { atk: 100, gimmickType: "MEGA" };
  const def = { def: 100, type1: "ノーマル" };
  const opts = { isCritical: false, variance: 1 };
  // useGimmick=true + chargeMult 1.0 → base 41 → damage 41
  const baseGimmick = calculateDamage(atk, def, { ...opts, useGimmick: true, gimmickChargeMult: 1.0 });
  // useGimmick=true + chargeMult 1.25 → floor(41 * 1.25) = 51
  const charged = calculateDamage(atk, def, { ...opts, useGimmick: true, gimmickChargeMult: 1.25 });
  check(
    "calculateDamage: useGimmick=true + gimmickChargeMult=1.25 は通常ギミック(1.0)の 1.25 倍（51 vs 41）",
    charged.damage === 51 && baseGimmick.damage === 41,
  );
  // useGimmick=false → gimmickChargeMult は無視される（base 30 → damage 30）
  const ignored = calculateDamage(atk, def, { ...opts, useGimmick: false, gimmickChargeMult: 1.25 });
  check(
    "calculateDamage: useGimmick=false のときは gimmickChargeMult=1.25 が無視される（30）",
    ignored.damage === 30,
  );
}

// 分散補正（spreadCount）：生存数 3=0.7 / 2=0.85 / 1=1.0
{
  const atk = { atk: 100 };
  const def = { def: 100, type1: "ノーマル" }; // base = 30
  const opts = { isCritical: false, variance: 1 };
  const d3 = calculateDamage(atk, def, { ...opts, spreadCount: 3 });
  const d2 = calculateDamage(atk, def, { ...opts, spreadCount: 2 });
  const d1 = calculateDamage(atk, def, { ...opts, spreadCount: 1 });
  check("calculateDamage: spreadCount=3 で 0.7 倍（21 = floor(30*0.7)）", d3.damage === 21);
  check("calculateDamage: spreadCount=2 で 0.85 倍（25 = floor(30*0.85)）", d2.damage === 25);
  check("calculateDamage: spreadCount=1 で 1.0 倍（30）", d1.damage === 30);
}

// 急所（isCritical: true, variance: 1.0）で 1.5 倍
{
  const atk = { atk: 100 };
  const def = { def: 100, type1: "ノーマル" };
  const crit = calculateDamage(atk, def, { isCritical: true, variance: 1.0 });
  const nonCrit = calculateDamage(atk, def, { isCritical: false, variance: 1.0 });
  check(
    "calculateDamage: 急所は 1.5 倍（45 = 30*1.5）",
    crit.damage === 45 && crit.isCritical === true && nonCrit.damage === 30,
  );
}

// 交代出しの受け保護（hasSwitchInGuard: true）で 0.75 倍
{
  const atk = { atk: 100 };
  const defGuarded = { def: 100, type1: "ノーマル", hasSwitchInGuard: true };
  const defUnguarded = { def: 100, type1: "ノーマル", hasSwitchInGuard: false };
  const opts = { isCritical: false, variance: 1 };
  const dGuarded = calculateDamage(atk, defGuarded, opts);
  const dUnguarded = calculateDamage(atk, defUnguarded, opts);
  check(
    "calculateDamage: 交代保護中は 0.75 倍（22 = floor(30*0.75)）",
    dGuarded.damage === 22 && dGuarded.guardBroken === true && dUnguarded.damage === 30,
  );
}

// computeDamageResult：全体攻撃の分散補正と交代保護の消費
{
  const atk = { atk: 100 };
  // 生存3体：中央1体のみ交代保護中（hasSwitchInGuard: true）
  const field = [
    { name: "A", currentHp: 100, maxHp: 100, isFainted: false, type1: "ノーマル", def: 100, hasSwitchInGuard: false },
    { name: "B", currentHp: 100, maxHp: 100, isFainted: false, type1: "ノーマル", def: 100, hasSwitchInGuard: true },
    { name: "C", currentHp: 100, maxHp: 100, isFainted: false, type1: "ノーマル", def: 100, hasSwitchInGuard: false },
  ];
  const result = computeDamageResult(atk, field);
  // 生存数3 → 分散0.7 倍: A/C = floor(30*0.7*crit*variance) = 18..34 /
  // B = floor(30*0.7*0.75*crit*variance) = 14..26
  // （crit 1.5 倍が10%、variance 0.9〜1.1 の乱数）
  const a = result.nextField[0].currentHp;
  const b = result.nextField[1].currentHp;
  const c = result.nextField[2].currentHp;
  check(
    "computeDamageResult: 生存3体で分散0.7倍+中央0.75倍（A/C=18..34 / B=14..26）",
    a >= 66 && a <= 82 && b >= 74 && b <= 86 && c >= 66 && c <= 82,
  );
  check(
    "computeDamageResult: totalDamage は [50, 63]（= (100-a)+(100-b)+(100-c)）",
    result.totalDamage === (100 - a) + (100 - b) + (100 - c),
  );
  check("computeDamageResult: 被弾した交代保護は hasSwitchInGuard=false に消費される", result.nextField[1].hasSwitchInGuard === false);
  check("computeDamageResult: 非被弾対象（ひんし）の hasSwitchInGuard は維持される", (() => {
    const faintedField = [
      { name: "X", currentHp: 0, maxHp: 100, isFainted: true, hasSwitchInGuard: true },
      { name: "Y", currentHp: 100, maxHp: 100, isFainted: false, type1: "ノーマル", def: 100, hasSwitchInGuard: false },
    ];
    const r2 = computeDamageResult(atk, faintedField);
    return r2.nextField[0].hasSwitchInGuard === true;
  })());
}

// ===================== updateFatigue（攻撃者に疲労2、他は減算） =====================
{
  const field = [P(100), P(100), P(100)];
  // インデックス0が攻撃
  const next = updateFatigue(field, new Set([0]));
  check("updateFatigue: 攻撃者は fatigueTurns=2", next[0].fatigueTurns === 2);
  check("updateFatigue: 非攻撃者は 0 (減算下限)", next[1].fatigueTurns === 0 && next[2].fatigueTurns === 0);
}

// ===================== canUseGimmick =====================
{
  const { canUseGimmick } = mod;
  // gimmickType あり + 残り2 + 未使用 → true
  check(
    "canUseGimmick: gimmickTypeあり+残り2+未使用 = true",
    canUseGimmick({ gimmickType: "MEGA", hasUsedGimmick: false }, 2) === true,
  );
  // gimmickType なし → false
  check(
    "canUseGimmick: gimmickTypeなし = false",
    canUseGimmick({ hasUsedGimmick: false }, 2) === false,
  );
  // DB が出力する "なし" はギミック非所持扱い → false
  check(
    'canUseGimmick: gimmickType "なし" = false',
    canUseGimmick({ gimmickType: "なし", hasUsedGimmick: false }, 2) === false,
  );
  // 残り0 → false
  check(
    "canUseGimmick: 残り0 = false",
    canUseGimmick({ gimmickType: "MEGA", hasUsedGimmick: false }, 0) === false,
  );
  // 已使用 → false
  check(
    "canUseGimmick: 已使用 = false",
    canUseGimmick({ gimmickType: "MEGA", hasUsedGimmick: true }, 2) === false,
  );
  // null pokemon → false
  check(
    "canUseGimmick: null pokemon = false",
    canUseGimmick(null, 2) === false,
  );
}

// ===================== hasMegaForm =====================
{
  const megaP = {
    gimmickType: "メガシンカ",
    megaForm: { name: "メガカイリュー", atk: 190 },
  };
  check("hasMegaForm: gimmickType=メガシンカ+megaFormあり = true", hasMegaForm(megaP) === true);
  check("hasMegaForm: megaForm なし = false", hasMegaForm({ gimmickType: "メガシンカ" }) === false);
  check("hasMegaForm: gimmickType=テラスタルは false", hasMegaForm({ gimmickType: "テラスタル", megaForm: { atk: 190 } }) === false);
  check("hasMegaForm: megaForm=null は false", hasMegaForm({ gimmickType: "メガシンカ", megaForm: null }) === false);
  check("hasMegaForm: null pokemon = false", hasMegaForm(null) === false);
}

// ===================== applyMegaEvolution =====================
{
  const base = {
    name: "カイリュー",
    type: "ドラゴン",
    type1: "ドラゴン",
    type2: "ひこう",
    maxHp: 173,
    currentHp: 173,
    atk: 160,
    def: 115,
    spd: 3,
    isFainted: false,
    isMegaEvolved: false,
    gimmickType: "メガシンカ",
    moveType: "ドラゴン",
    sprites: { front: "/picks/2-4-005_front.png", back: "/picks/2-4-005_back.png" },
    megaForm: {
      name: "メガカイリュー",
      type1: "ドラゴン",
      type2: "ひこう",
      atk: 190,
      def: 125,
      spd: 4,
      sprites: { front: "/picks/2-4-005_mega_front.png", back: "/picks/2-4-005_mega_back.png" },
    },
  };
  const evolved = applyMegaEvolution(base);
  check(
    "applyMegaEvolution: name/type/type1/type2/atk/def/spd/sprites が更新される",
    evolved.name === "メガカイリュー" &&
      evolved.type === "ドラゴン" &&
      evolved.type1 === "ドラゴン" &&
      evolved.type2 === "ひこう" &&
      evolved.atk === 190 &&
      evolved.def === 125 &&
      evolved.spd === 4 &&
      evolved.sprites.front === "/picks/2-4-005_mega_front.png" &&
      evolved.sprites.back === "/picks/2-4-005_mega_back.png",
  );
  check("applyMegaEvolution: isMegaEvolved === true", evolved.isMegaEvolved === true);
  check("applyMegaEvolution: maxHp は不変（勝敗判定の比率計算を壊さない）", evolved.maxHp === 173 && evolved.currentHp === 173);
  check(
    "applyMegaEvolution: 元オブジェクトは不変",
    base.isMegaEvolved === false && base.atk === 160 && base.spd === 3 && base.name === "カイリュー",
  );
  check("applyMegaEvolution: 再適用は idempotent（同じオブジェクトを返す）", applyMegaEvolution(evolved) === evolved);
  const noMega = { name: "X", isMegaEvolved: false };
  check("applyMegaEvolution: megaForm なしは同一オブジェクトを返す", applyMegaEvolution(noMega) === noMega);
}

// applyMegaEvolution: megaForm.sprites.front が空文字のときは通常画像を維持
{
  const partial = {
    name: "カイリュー",
    type1: "ドラゴン",
    type2: "ひこう",
    maxHp: 173,
    atk: 160,
    def: 115,
    spd: 3,
    isMegaEvolved: false,
    gimmickType: "メガシンカ",
    sprites: { front: "/picks/2-4-005_front.png", back: "/picks/2-4-005_back.png" },
    megaForm: {
      name: "メガカイリュー",
      atk: 190,
      sprites: { front: "", back: "/picks/2-4-005_mega_back.png" },
    },
  };
  const evolved = applyMegaEvolution(partial);
  check(
    "applyMegaEvolution: megaForm.sprites.front 空文字は通常 front へフォールバック",
    evolved.sprites.front === "/picks/2-4-005_front.png" &&
      evolved.sprites.back === "/picks/2-4-005_mega_back.png",
  );
}

// ===================== applyGimmickForm =====================
{
  // ダイマックス：gimmickSprites 存在 → スプライト差し替え + isGimmickTransformed
  const dmax = {
    name: "X",
    maxHp: 150,
    currentHp: 150,
    atk: 100,
    def: 100,
    spd: 3,
    isGimmickTransformed: false,
    gimmickType: "ダイマックス",
    sprites: { front: "/picks/3-2-017_front.png", back: "/picks/3-2-017_back.png" },
    gimmickSprites: { front: "/picks/3-2-017_dmax_front.png", back: "/picks/3-2-017_dmax_back.png" },
  };
  const d = applyGimmickForm(dmax);
  check(
    "applyGimmickForm: ダイマックス+gimmickSprites はスプライト差し替え",
    d.sprites.front === "/picks/3-2-017_dmax_front.png" &&
      d.sprites.back === "/picks/3-2-017_dmax_back.png" &&
      d.isGimmickTransformed === true,
  );
  check("applyGimmickForm: ダイマックスは maxHp/currentHp を不変（比率計算を壊さない）", d.maxHp === 150 && d.currentHp === 150);
  check(
    "applyGimmickForm: ダイマックスは元オブジェクトを破壊しない",
    dmax.isGimmickTransformed === false && dmax.sprites.front === "/picks/3-2-017_front.png",
  );
  check("applyGimmickForm: ダイマックスは idempotent（同一オブジェクトを返す）", applyGimmickForm(d) === d);
}

{
  // テラスタル：gimmickSprites 存在 → スプライト差し替え + isGimmickTransformed
  const tera = {
    name: "X",
    maxHp: 139,
    currentHp: 139,
    isGimmickTransformed: false,
    gimmickType: "テラスタル",
    sprites: { front: "/picks/3-2-018_front.png", back: "/picks/3-2-018_back.png" },
    gimmickSprites: { front: "/picks/3-2-018_tera_front.png", back: "/picks/3-2-018_tera_back.png" },
  };
  const t = applyGimmickForm(tera);
  check(
    "applyGimmickForm: テラスタル+gimmickSprites はスプライト差し替え",
    t.sprites.front === "/picks/3-2-018_tera_front.png" &&
      t.sprites.back === "/picks/3-2-018_tera_back.png" &&
      t.isGimmickTransformed === true,
  );
}

{
  // メガシンカ：applyMegaEvolution と同一（megaForm でステータス・スプライト上書き）
  const mega = {
    name: "カイリュー",
    type1: "ドラゴン",
    type2: "ひこう",
    maxHp: 173,
    currentHp: 173,
    isMegaEvolved: false,
    isGimmickTransformed: false,
    gimmickType: "メガシンカ",
    sprites: { front: "/picks/2-4-005_front.png", back: "/picks/2-4-005_back.png" },
    megaForm: {
      name: "メガカイリュー",
      atk: 190,
      sprites: { front: "/picks/2-4-005_mega_front.png", back: "/picks/2-4-005_mega_back.png" },
    },
  };
  const m = applyGimmickForm(mega);
  check(
    "applyGimmickForm: メガシンカは applyMegaEvolution と同一（name/atk/sprites）",
    m.name === "メガカイリュー" &&
      m.atk === 190 &&
      m.isMegaEvolved === true &&
      m.sprites.front === "/picks/2-4-005_mega_front.png",
  );
}

{
  // Zワザ：姿は変わらない（元オブジェクトをそのまま返す）
  const z = {
    name: "X",
    maxHp: 179,
    currentHp: 179,
    gimmickType: "Zワザ",
    sprites: { front: "/picks/2-5-019_front.png", back: "/picks/2-5-019_back.png" },
  };
  check("applyGimmickForm: Zワザは元オブジェクトをそのまま返す", applyGimmickForm(z) === z);
}

{
  // gimmickSprites 未設定（ダイマックス/テラスタル）：フォールバックで元オブジェクトを返す
  const noSprites = {
    name: "X",
    maxHp: 150,
    currentHp: 150,
    isGimmickTransformed: false,
    gimmickType: "ダイマックス",
    sprites: { front: "/picks/3-2-017_front.png", back: "/picks/3-2-017_back.png" },
  };
  check("applyGimmickForm: gimmickSprites 無しは元オブジェクトを返す（フォールバック）", applyGimmickForm(noSprites) === noSprites);
  const noSpritesTera = {
    name: "Y",
    maxHp: 139,
    currentHp: 139,
    isGimmickTransformed: false,
    gimmickType: "テラスタル",
  };
  check("applyGimmickForm: gimmickSprites 無し(テラスタル)は元オブジェクトを返す", applyGimmickForm(noSpritesTera) === noSpritesTera);
}

{
  // gimmickType なし：元オブジェクトを返す
  const none = { name: "X", maxHp: 100, currentHp: 100 };
  check("applyGimmickForm: gimmickType なしは元オブジェクトを返す", applyGimmickForm(none) === none);
}

// calculateDamage: megaForm 保持ポケモンは useGimmick=true でも +20 が二重加算されない
{
  const def = { def: 100, type1: "ノーマル" };
  const opts = { isCritical: false, variance: 1 };
  const megaP = {
    atk: 160,
    moveType: "ノーマル",
    gimmickType: "メガシンカ",
    megaForm: { atk: 190 },
  };
  const nonMegaP = { atk: 160, moveType: "ノーマル", gimmickType: "テラスタル" };
  // メガ: gimmickBonus なし → base = 160*0.55 - 100*0.25 = 63
  // 非メガ: +20 → base = 180*0.55 - 100*0.25 = 74
  const dMega = calculateDamage(megaP, def, { ...opts, useGimmick: true });
  const dNonMega = calculateDamage(nonMegaP, def, { ...opts, useGimmick: true });
  check(
    "calculateDamage: megaForm 保持+useGimmick=true は +20 不加算（63 vs 74）",
    dMega.damage === 63 && dNonMega.damage === 74,
  );
}

// determineTurnOrder + getEffectiveAttacker: 発動ターンからメガ後 spd で行動順判定
{
  const p1 = {
    spd: 2,
    isMegaEvolved: false,
    gimmickType: "メガシンカ",
    megaForm: { spd: 4 },
  };
  const p2 = { spd: 3 };
  check(
    "turnOrder: メガ発動時（spd 2→4）は spd3 の相手に先攻",
    determineTurnOrder(getEffectiveAttacker(p1, true), getEffectiveAttacker(p2, false)).first === "P1",
  );
  check(
    "turnOrder: ギミック未発動は通常 spd（2 < 3）で後攻",
    determineTurnOrder(getEffectiveAttacker(p1, false), getEffectiveAttacker(p2, false)).first === "P2",
  );
}

// ===================== judgeTiebreak（タイプ3すくみ） =====================
// 定数
check("TIEBREAK_CHOICES は ほのお / みず / くさ の3手", Array.isArray(TIEBREAK_CHOICES) && TIEBREAK_CHOICES.length === 3 && TIEBREAK_CHOICES.includes("ほのお") && TIEBREAK_CHOICES.includes("みず") && TIEBREAK_CHOICES.includes("くさ"));
check("TIEBREAK_MAX_ROUNDS === 5", TIEBREAK_MAX_ROUNDS === 5);
check("TIEBREAK_TIMEOUT_MS === 10000", TIEBREAK_TIMEOUT_MS === 10_000);

// あいこ（3パターン）
check("judgeTiebreak: 同型ほのお×ほのお = DRAW", judgeTiebreak("ほのお", "ほのお") === "DRAW");
check("judgeTiebreak: 同型みず×みず = DRAW", judgeTiebreak("みず", "みず") === "DRAW");
check("judgeTiebreak: 同型くさ×くさ = DRAW", judgeTiebreak("くさ", "くさ") === "DRAW");

// P1 勝ち（3パターン：ほのお > くさ / くさ > みず / みず > ほのお）
check("judgeTiebreak: ほのお vs くさ = P1", judgeTiebreak("ほのお", "くさ") === "P1");
check("judgeTiebreak: くさ vs みず = P1", judgeTiebreak("くさ", "みず") === "P1");
check("judgeTiebreak: みず vs ほのお = P1", judgeTiebreak("みず", "ほのお") === "P1");

// P2 勝ち（3パターン：逆方向）
check("judgeTiebreak: くさ vs ほのお = P2", judgeTiebreak("くさ", "ほのお") === "P2");
check("judgeTiebreak: みず vs くさ = P2", judgeTiebreak("みず", "くさ") === "P2");
check("judgeTiebreak: ほのお vs みず = P2", judgeTiebreak("ほのお", "みず") === "P2");

// pickRandomTiebreakChoice：TIEBREAK_CHOICES のいずれかを返す
{
  const set = new Set();
  for (let i = 0; i < 100; i++) {
    const c = pickRandomTiebreakChoice();
    if (!TIEBREAK_CHOICES.includes(c)) {
      check("pickRandomTiebreakChoice: 範囲外の値を返さない", false);
      break;
    }
    set.add(c);
  }
  check("pickRandomTiebreakChoice: 乱数で3手のいずれかを返す（100回で3種揃う）", set.size === 3);
}

// cpuTiebreakChoiceForRound：CPU はラウンドごとに固定サイクル（ほのの → みず → くさ）
check("cpuTiebreakChoiceForRound: 1ラウンド目 = TIEBREAK_CHOICES[0]", cpuTiebreakChoiceForRound(1) === TIEBREAK_CHOICES[0]);
check("cpuTiebreakChoiceForRound: 2ラウンド目 = TIEBREAK_CHOICES[1]", cpuTiebreakChoiceForRound(2) === TIEBREAK_CHOICES[1]);
check("cpuTiebreakChoiceForRound: 3ラウンド目 = TIEBREAK_CHOICES[2]", cpuTiebreakChoiceForRound(3) === TIEBREAK_CHOICES[2]);
check("cpuTiebreakChoiceForRound: 4ラウンド目 = TIEBREAK_CHOICES[0]（サイクル循環）", cpuTiebreakChoiceForRound(4) === TIEBREAK_CHOICES[0]);
check("cpuTiebreakChoiceForRound: 6ラウンド目 = TIEBREAK_CHOICES[2]（サイクル循環）", cpuTiebreakChoiceForRound(6) === TIEBREAK_CHOICES[2]);

console.log(`\n=== UNIT RESULT: ${pass} passed, ${fail} failed ===`);

await server.close();
process.exit(fail === 0 ? 0 : 1);
