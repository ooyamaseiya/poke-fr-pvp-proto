// 純粋関数のユニットテスト（Step 2-4b）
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
  mod = await server.ssrLoadModule("/src/components/BattleScreen.jsx");
} catch (e) {
  console.error("Failed to load module:", e.message);
  process.exit(1);
}

const {
  countAlive,
  calcTotalRemainingHp,
  judgeBattleResult,
  calculateDamage,
  updateFatigue,
  MAX_TURNS,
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

// ===================== calculateDamage（範囲チェック） =====================
{
  // T004(atk130,def40) vs T004(def40): base = floor(130*0.65 - 40*0.25) = floor(84.5-10) = 74
  // dmg = max(15, floor(74 * (0.9~1.1))) = [66, 81]
  const attacker = { atk: 130, def: 40 };
  const defender = { def: 40 };
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < 2000; i++) {
    const d = calculateDamage(attacker, defender);
    min = Math.min(min, d);
    max = Math.max(max, d);
  }
  check("calculateDamage: T004->T004 の範囲は [66,81]", min === 66 && max === 81);
}

// ===================== updateFatigue（攻撃者に疲労2、他は減算） =====================
{
  const field = [P(100), P(100), P(100)];
  // インデックス0が攻撃
  const next = updateFatigue(field, new Set([0]));
  check("updateFatigue: 攻撃者は fatigueTurns=2", next[0].fatigueTurns === 2);
  check("updateFatigue: 非攻撃者は 0 (減算下限)", next[1].fatigueTurns === 0 && next[2].fatigueTurns === 0);
}

console.log(`\n=== UNIT RESULT: ${pass} passed, ${fail} failed ===`);

await server.close();
process.exit(fail === 0 ? 0 : 1);
