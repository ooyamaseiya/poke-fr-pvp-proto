// Step 1 機能不能検証：全体攻撃の多点ヒット演出 ＆ 3スロット座標対応
// オフライン対戦で実際に攻撃を発生させ、
// ① effect フェーズ中の多点着弾エフェクト（targets 3点）
// ② hit フェーズ中の生存相手3体同時の被弾リアクション（data-anim-role="defender"）
// を検証する。
import { chromium } from "playwright";

const PORT = 4173;
const BASE = `http://127.0.0.1:${PORT}`;

const browser = await chromium.launch({
  executablePath: "/opt/ms-playwright/chromium-1254/chrome-linux64/chrome",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

let pass = 0;
let fail = 0;
const check = (name, cond) => {
  if (cond) {
    pass++;
    console.log(`PASS: ${name}`);
  } else {
    fail++;
    console.log(`FAIL: ${name}`);
  }
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- 1. タイトル → オフライン ----
await page.goto(BASE, { waitUntil: "networkidle" });
await page.getByText("1だいで たいせん（オフライン）").click();

// ---- 2. P1 エントリー（ランダム6体） ----
await page.getByText("ランダムで6たい えらぶ").click();
await page.getByText("これで けつい！").click();

// ---- 3. 手渡し（2.5秒で自動遷移）→ P2 エントリー ----
// 注: EntryScreen のタイトルは既存のテンプレートリテラル不変換バグのため
// 「プレイヤー{player} の選び方」のまま表示される（本タスク範囲外）。
await page.waitForSelector("text=手渡し");
await page.waitForTimeout(3200); // 手渡しの自動遷移（2.5s）+ 余裕

// ---- 4. P2 エントリー（ランダム6体） ----
await page.getByText("ランダムで6たい えらぶ").click();
await page.getByText("これで けつい！").click();

// ---- 5. バトル画面 ----
await page.waitForSelector("text=TURN 1/6");
check("BATTLE: 画面表示", true);

// ---- 6. P1 選択（左スロット先発） → 確認 OK ----
await page.locator(".battle-row-p1 .battle-card").nth(0).click();
await page.locator(".battle-confirm-ok").click();

// ---- 7. 手渡しウィンドウ → P2 じゅんび OK ----
await page.locator(".battle-handover-btn").click();
await page.waitForSelector("text=P2の ターン！");

// ---- 8. P2 選択（左スロット先発） → 確認 OK → 攻撃開始 ----
await page.locator(".battle-row-p2 .battle-card").nth(0).click();
await page.locator(".battle-confirm-ok").click();

// ---- 9. 攻撃シーケンス中の状態をポーリング ----
// effect フェーズ（450ms）: 多点着弾エフェクト
// hit フェーズ（350ms）: 生存相手3体の被弾リアクション
// 注: 先攻はランダム（すばやさ同速の場合）なので、防御側 row は動的に判定する。
let effectSnapshot = null;
let hitSnapshot = null;
const deadline = Date.now() + 15000;
while (Date.now() < deadline) {
  const phase = await page.getAttribute(".battle-field", "data-battle-phase");
  if (phase === "effect" && !effectSnapshot) {
    effectSnapshot = await page.evaluate(() => {
      const svg = document.querySelector(".fx-svg");
      const overlay = document.querySelector(".fx-overlay");
      const rootGroups = svg ? Array.from(svg.children) : [];
      return {
        hasOverlay: !!overlay,
        template: overlay?.dataset.fxTemplate ?? null,
        rootGroups: rootGroups.length,
        innerTargetGroups: rootGroups.reduce(
          (n, g) => n + g.querySelectorAll(":scope > g").length,
          0,
        ),
        rings: document.querySelectorAll(".fx-ring").length,
        defenderCards: document.querySelectorAll(
          '.battle-card[data-anim-role="defender"]',
        ).length,
        attackerCards: document.querySelectorAll(
          '.battle-card[data-anim-role="attacker"]',
        ).length,
      };
    });
  } else if (phase === "hit" && !hitSnapshot) {
    hitSnapshot = await page.evaluate(() => {
      const defenders = Array.from(
        document.querySelectorAll(
          '.battle-card[data-anim-role="defender"][data-anim-phase="hit"]',
        ),
      );
      // 被弾リアクションは .battle-sprite-wrap（カードの子要素）に適用される
      const anims = defenders.map((c) => {
        const wrap = c.querySelector(".battle-sprite-wrap");
        return wrap ? getComputedStyle(wrap).animationName : "";
      });
      const field = document.querySelector(".battle-field");
      return {
        defenderHitCards: defenders.length,
        totalDefenderRole: document.querySelectorAll(
          '.battle-card[data-anim-role="defender"]',
        ).length,
        animationNames: anims,
        fieldPhase: field?.dataset.battlePhase ?? "",
        fieldHitIntensity: field?.dataset.hitIntensity ?? "",
      };
    });
  }
  if (effectSnapshot && hitSnapshot) break;
  await sleep(40);
}

// ---- 10. 判定 ----
check("EFFECT: オーバーレイ表示", effectSnapshot?.hasOverlay === true);
check(
  "EFFECT: slash/beam/burst/sparkle は targets 3点（内側 g 3グループ）",
  (["slash", "beam", "burst", "sparkle"].includes(effectSnapshot?.template) &&
    effectSnapshot?.rootGroups === 1 &&
    effectSnapshot?.innerTargetGroups === 3) ||
    effectSnapshot?.template === "aura" ||
    effectSnapshot?.template === "blizzard",
);
check(
  "EFFECT: 被弾リングが 3点以上に配置（slash/beam/burst/blizzard）",
  ["sparkle", "aura"].includes(effectSnapshot?.template) ||
    effectSnapshot?.rings >= 3,
);
check(
  "EFFECT: 攻撃者1体だけ attacker ロール",
  effectSnapshot?.attackerCards === 1,
);
check(
  "HIT: 生存相手3体すべてに defender ロール付与（同時）",
  hitSnapshot?.totalDefenderRole === 3 && hitSnapshot?.defenderHitCards === 3,
);
check(
  "HIT: 被弾リアクション（点滅・シェイク）アニメーション適用（生存3体すべて）",
  (hitSnapshot?.animationNames ?? []).every(
    (a) => a !== "" && a !== "none",
  ),
);
check(
  "HIT: 画面シェイク（data-hit-intensity 付与）",
  ["strong", "normal"].includes(hitSnapshot?.fieldHitIntensity),
);
check("PAGE: コンソールエラーなし", errors.length === 0);

console.log(`\neffect: ${JSON.stringify(effectSnapshot)}`);
console.log(`hit: ${JSON.stringify(hitSnapshot)}`);
console.log(`errors: ${JSON.stringify(errors)}`);
console.log(`\n=== STEP1 FUNCTIONAL: ${pass} passed, ${fail} failed ===`);
await browser.close();
process.exit(fail === 0 ? 0 : 1);
