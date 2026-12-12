// タイプ相性・攻撃評価ヘルパーのユニット検証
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

const { getTypeEffectiveness, evaluateAttackTarget, TYPE_CHART } = mod;

// ---- TYPE_CHART 基本 ----
check("TYPE_CHART: 18タイプ定義", Object.keys(TYPE_CHART).length === 18);

// ---- getTypeEffectiveness ----
check("火 vs 水 = 0.5", getTypeEffectiveness("ほのお", "みず") === 0.5);
check("火 vs 草 = 2", getTypeEffectiveness("ほのお", "くさ") === 2);
check("火 vs 草/火 = 1 (2*0.5)", getTypeEffectiveness("ほのお", "くさ", "ほのお") === 1);
check("水 vs 地 = 2", getTypeEffectiveness("みず", "じめん") === 2);
check("電気 vs 地 = 0", getTypeEffectiveness("でんき", "じめん") === 0);
check("ノーマル vs ゴースト = 0", getTypeEffectiveness("ノーマル", "ゴースト") === 0);
check("ドラゴン vs こおり = 0", getTypeEffectiveness("ドラゴン", "こおり") === 0);
check("ドラゴン vs 鋼 = 0.5", getTypeEffectiveness("ドラゴン", "はがね") === 0.5);
check("フェアリー vs あく = 2", getTypeEffectiveness("フェアリー", "あく") === 2);
// 未知タイプ → 1
check("未知攻撃タイプ vs 何か = 1", getTypeEffectiveness("ふしょく", "みず") === 1);
// 防御タイプ未設定（2つ目 null）
check("火 vs 草(null) = 2", getTypeEffectiveness("ほのお", "くさ", null) === 2);
// 攻撃タイプ未設定 → ノーマルでフォールバック
check("null攻撃 vs ゴースト = 0", getTypeEffectiveness(null, "ゴースト") === 0);

// ---- evaluateAttackTarget ----
// 攻撃: 火タイプ技・速さ5・攻撃130 / 相手: 水タイプ・速さ3・防御40
{
  const atk = { moveType: "ほのお", spd: 5, atk: 130 };
  const def = { type1: "みず", spd: 3, def: 40, maxHp: 100 };
  const r = evaluateAttackTarget(atk, def);
  check("eval: 火vs水 倍率0.5", r.effectiveness === 0.5);
  check("eval: 火vs水 ラベル=いまひとつ", r.label === "いまひとつ");
  check("eval: 火vs水 tier=weak", r.tier === "weak");
  check("eval: 先攻有利 (5>3)", r.speedLabel === "せんこう有利" && r.speedTier === "fast");
}

// ばつぐん
{
  const atk = { moveType: "ほのお", spd: 1, atk: 130 };
  const def = { type1: "くさ", spd: 5, def: 40, maxHp: 100 };
  const r = evaluateAttackTarget(atk, def);
  check("eval: 火vs草 倍率2", r.effectiveness === 2);
  check("eval: 火vs草 ラベル=ばつぐん！", r.label === "ばつぐん！");
  check("eval: 火vs草 tier=great", r.tier === "great");
  check("eval: 後攻 (1<5)", r.speedLabel === "こうこう" && r.speedTier === "slow");
}

// こうかなし
{
  const atk = { moveType: "でんき", spd: 3, atk: 100 };
  const def = { type1: "じめん", spd: 3, def: 50, maxHp: 100 };
  const r = evaluateAttackTarget(atk, def);
  check("eval: 電気vs地 倍率0", r.effectiveness === 0);
  check("eval: 電気vs地 ラベル=こうかなし", r.label === "こうかなし");
  check("eval: 電気vs地 tier=none", r.tier === "none");
  check("eval: 電気vs地 ダメージ=なし", r.damageHint === "なし");
  check("eval: どうそく (3=3)", r.speedLabel === "どうそく" && r.speedTier === "tie");
}

// データ欠損（type1/atk/def 未設定）でクラッシュしない
{
  const atk = { moveName: "x" }; // moveType / atk / spd なし
  const def = { name: "x" }; // type1 / type2 / def / spd / maxHp なし
  const r = evaluateAttackTarget(atk, def);
  check("eval: 欠損でもクラッシュしない(倍率数値)", typeof r.effectiveness === "number");
  check("eval: 欠損はノーマルvsノーマル=1", r.effectiveness === 1);
  check("eval: 欠損はラベル=ふつう", r.label === "ふつう");
  check("eval: 欠損はdamageHintが文字列", typeof r.damageHint === "string");
}

// 両方null
{
  const r = evaluateAttackTarget(null, null);
  check("eval: 双方nullでもクラッシュしない", typeof r.effectiveness === "number");
}

console.log(`\n=== EFFECTIVENESS RESULT: ${pass} passed, ${fail} failed ===`);

await server.close();
process.exit(fail === 0 ? 0 : 1);
