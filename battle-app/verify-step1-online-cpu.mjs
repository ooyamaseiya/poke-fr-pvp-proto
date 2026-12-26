// オンライン/CPU 対戦の演出機能不能検証：FX レイヤーモデル ＆ 3スロット同時被弾
// モックサーバー（e2e/mocks）経由で CPU 対戦を実行し、
// ① effect フェーズ中の FX オーバーレイ（技マスタ由来 fxLayers のレイヤー数 + TargetFrame）
// ② hit フェーズ中の生存相手3体同時の被弾リアクション（data-anim-role="defender"）
// を OnlineBattleScreen（playTurnResultSequence 経由）で検証する。
// 実サーバー（battle-app/server/**）は起動しない。
// dev サーバー（vite dev）で現行 src を検証するため、npm run build は不要。
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { startMockBattleServer } from "./e2e/mocks/mockBattleServer.js";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BATTLE_APP_DIR = __dirname;

const VITE_PORT = 4176;
const VITE_BASE = `http://127.0.0.1:${VITE_PORT}`;
const BATTLE_PORT = 13003;
const BATTLE_BASE = `http://127.0.0.1:${BATTLE_PORT}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const mock = await startMockBattleServer({ port: BATTLE_PORT, host: "127.0.0.1" });

const viteBin = path.join(BATTLE_APP_DIR, "node_modules", "vite", "bin", "vite.js");
const viteServer = spawn("node", [viteBin, "--port", String(VITE_PORT), "--strictPort", "--host", "127.0.0.1"], {
  cwd: BATTLE_APP_DIR,
  stdio: "ignore",
  env: { ...process.env, CI: "1", API_PROXY_TARGET: BATTLE_BASE },
});

let browser = null;
let fail = 0;
try {
  // Vite サーバー起動待ち
  let viteUp = false;
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(VITE_BASE);
      if (res.ok) { viteUp = true; break; }
    } catch {}
    await sleep(500);
  }
  if (!viteUp) throw new Error("Vite did not start.");

  // 技マスタから先頭ポケモンの fxLayers 数を導出し、
  // FX の期待構造（レイヤー数 + TargetFrame）をマスタ追従で検証する
  const [pokemons, moves] = await Promise.all([
    fetch(`${BATTLE_BASE}/api/pokemons`).then((r) => r.json()),
    fetch(`${BATTLE_BASE}/api/moves`).then((r) => r.json()),
  ]);
  const firstMove = pokemons[0].moveName;
  const recipe = moves.find((m) => m.name === firstMove);
  const expectedLayers = (recipe?.fxLayers ?? []).filter((l) => typeof l === "string" && l.trim() !== "").length;

  browser = await chromium.launch({
    executablePath: "/opt/ms-playwright/chromium-1254/chrome-linux64/chrome",
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

  let pass = 0;
  const check = (name, cond) => {
    if (cond) { pass++; console.log(`PASS: ${name}`); }
    else { fail++; console.log(`FAIL: ${name}`); }
  };

  // ---- 1. タイトル ----
  await page.goto(VITE_BASE, { waitUntil: "networkidle" });

  // ---- 2. タイトル → CPUと たいせん → CPUロビー ----
  await page.getByRole("button", { name: "CPUと たいせん" }).click();

  // ---- 2.5 CPUロビー → CPUルーム作成 ----
  await page.getByRole("button", { name: "CPUと たいせん" }).click();

  // ---- 3. ロビー待機（myTeam 未登録）→ パーティを とうろくする ----
  await page.getByRole("button", { name: "パーティを とうろくする" }).click();

  // ---- 4. P1 エントリー（ランダム6体） → 送信 ----
  await page.getByText("ランダムで6たい えらぶ").click();
  await page.getByText("これで けつい！").click();

  // ---- 5. バトル画面（CPUモードは即 SELECT） ----
  await page.waitForSelector("text=TURN 1/6");
  check("BATTLE: 画面表示", true);

  // ---- 6. P1 選択（左スロット先発） → 確認 OK → サーバーがターン解決 ----
  await page.locator(".battle-row-p1 .battle-card").nth(0).click();
  await page.locator(".battle-confirm-ok").click();

  // ---- 7. 攻撃シーケンス中の状態をポーリング ----
  let effectSnapshot = null;
  let hitSnapshot = null;
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    const phase = await page.getAttribute(".battle-field", "data-battle-phase");
    if (phase === "effect" && !effectSnapshot) {
      effectSnapshot = await page.evaluate(() => {
        const svg = document.querySelector(".fx-svg");
        const overlay = document.querySelector(".fx-overlay");
        const rootGroups = svg ? Array.from(svg.children) : [];
        const targetFrame = document.querySelector(".fx8-target-frame");
        return {
          hasOverlay: !!overlay,
          template: overlay?.dataset.fxTemplate ?? null,
          rootGroups: rootGroups.length,
          targetFrameGroups: targetFrame ? targetFrame.querySelectorAll(":scope > g").length : 0,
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
          fieldHitIntensity: field?.dataset.hitIntensity ?? "",
        };
      });
    }
    if (effectSnapshot && hitSnapshot) break;
    await sleep(40);
  }

  // ---- 8. 判定 ----
  check("EFFECT: オーバーレイ表示", effectSnapshot?.hasOverlay === true);
  check(
    `EFFECT: レイヤー駆動（template=layers）でルート g = レイヤー数(${expectedLayers}) + TargetFrame 1`,
    expectedLayers > 0 &&
      effectSnapshot?.template === "layers" &&
      effectSnapshot?.rootGroups === expectedLayers + 1,
  );
  check(
    "EFFECT: TargetFrame が生存3体ずつのターゲットフレームを配置",
    effectSnapshot?.targetFrameGroups === 3,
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
    (hitSnapshot?.animationNames ?? []).every((a) => a !== "" && a !== "none"),
  );
  check(
    "HIT: 画面シェイク（data-hit-intensity 付与）",
    ["strong", "normal"].includes(hitSnapshot?.fieldHitIntensity),
  );
  check("PAGE: コンソールエラーなし", errors.length === 0);

  console.log(`\neffect: ${JSON.stringify(effectSnapshot)}`);
  console.log(`hit: ${JSON.stringify(hitSnapshot)}`);
  console.log(`errors: ${JSON.stringify(errors)}`);
  console.log(`\n=== STEP1 ONLINE-CPU FUNCTIONAL: ${pass} passed, ${fail} failed ===`);
} finally {
  if (browser) await browser.close();
  viteServer.kill();
  await mock.close();
}

process.exit(fail === 0 ? 0 : 1);
