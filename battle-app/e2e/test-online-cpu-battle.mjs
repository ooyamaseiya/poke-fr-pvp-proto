// E2E：モックサーバー使用 CPU対戦完走・再戦 ＋ オンラインロビー異常系
// ============================================================
// 実サーバー（3001 / 8001）を一切起動しない状態で、
// モックサーバー（battle-app/e2e/mocks）経由でフロントエンドが完走できることを検証する。
// 3つのシナリオ：
//   1. 存在しないルーム（9999）への参加 → 404 エラー表示
//   2. /__mock/config で POST /api/rooms に 500 を注入 → エラー表示（クラッシュしない）
//   3. CPU対戦 1試合完走（fixedDamage=200 で高速決着）→ リザルト → 再戦（TURN 1/6 復帰）
// - ESM（package.json の "type": "module" に合わせる）
// - Node.js 標準モジュール + Playwright のみ使用
// - 実サーバー（battle-app/server/**、ocr_server/**）への import 禁止

import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { startAllMocks } from "./mocks/startMocks.js";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BATTLE_APP_DIR = path.resolve(__dirname, "..");

// 既存 verify-mock-e2e（4174 / 18001 / 13001）とポート衝突しない番号を使う
const VITE_PORT = 4175;
const VITE_BASE = `http://127.0.0.1:${VITE_PORT}`;
const OCR_PORT = 18002;
const BATTLE_PORT = 13002;
const OCR_BASE = `http://127.0.0.1:${OCR_PORT}`;
const BATTLE_BASE = `http://127.0.0.1:${BATTLE_PORT}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// 1. モックサーバー起動（プロセス内）
// ---------------------------------------------------------------------------
const mocks = await startAllMocks({
  ocrPort: OCR_PORT,
  battlePort: BATTLE_PORT,
});

let viteServer = null;
let browser = null;

const pageErrors = []; // pageerror（JS 未捕捉例外）：クラッシュ判定用
const consoleErrors = []; // console.error：デバッグ用（リソース読み込みエラーは除外）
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

try {
  // -----------------------------------------------------------------------
  // 2. Vite preview サーバー起動（API_PROXY_TARGET でモック battle へ転送）
  // npx 経由だとラッパー子プロセスが残存するため、vite バインダリを直接 spawn する。
  // -----------------------------------------------------------------------
  const viteBin = path.join(BATTLE_APP_DIR, "node_modules", "vite", "bin", "vite.js");
  viteServer = spawn("node", [viteBin, "preview", "--port", String(VITE_PORT), "--strictPort", "--host", "127.0.0.1"], {
    cwd: BATTLE_APP_DIR,
    stdio: "ignore",
    env: {
      ...process.env,
      CI: "1",
      API_PROXY_TARGET: BATTLE_BASE,
    },
  });

  // Vite サーバー起動待ち
  let viteUp = false;
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(VITE_BASE);
      if (res.ok) {
        viteUp = true;
        break;
      }
    } catch {}
    await sleep(500);
  }
  check("VITE: サーバー起動", viteUp);

  // -----------------------------------------------------------------------
  // 3. モック API 単体チェック（fetch）
  // -----------------------------------------------------------------------
  const j = async (url, options) => (await fetch(url, options)).json();

  // 3a. health / pokemons
  try {
    const health = await j(`${BATTLE_BASE}/api/health`);
    check("MOCK /api/health: 200", health.mock === true);
    const pokemons = await j(`${BATTLE_BASE}/api/pokemons`);
    check("MOCK /api/pokemons: 6体以上", Array.isArray(pokemons) && pokemons.length >= 6);
  } catch (e) {
    check("MOCK /api/health: 200", false);
  }

  // 3b. /__mock/config で固定ダメージ設定 → /__mock/reset で復旧
  try {
    const cfgRes = await fetch(`${BATTLE_BASE}/__mock/config`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fixedDamage: 200 }),
    });
    check("MOCK config: 200", cfgRes.status === 200);
    const resetRes = await fetch(`${BATTLE_BASE}/__mock/reset`, { method: "POST" });
    check("MOCK reset: 200", resetRes.status === 200);
  } catch (e) {
    check("MOCK config/reset flow", false);
  }

  // -----------------------------------------------------------------------
  // 4. Playwright ブラウザ起動
  // -----------------------------------------------------------------------
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || "/opt/ms-playwright/chromium-1254/chrome-linux64/chrome",
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });

  const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
  page.on("pageerror", (e) => pageErrors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") {
      const text = m.text();
      // 期待されるリソース読み込みエラー（BGM/画像ファイル未配置等）は除外
      if (text.includes("Failed to load resource")) {
        return;
      }
      consoleErrors.push(`console.error: ${text}`);
    }
  });

  // タイトル → オンラインロビー（.lobby-code-input 表示）まで移動する共通ヘルパー
  const gotoLobby = async () => {
    await page.goto(VITE_BASE, { waitUntil: "networkidle" });
    await page.getByText("2だいで つうしんたいせん（オンライン）").click();
    await page.waitForSelector(".lobby-code-input", { timeout: 10000 });
  };

  // =========================================================================
  // シナリオ 1：存在しないルーム（9999）への参加 → 404 エラー表示
  // =========================================================================
  console.log("\n--- シナリオ 1：404（存在しないルーム） ---");
  await gotoLobby();
  await page.locator(".lobby-code-input").fill("9999");
  await page.getByRole("button", { name: "さんか する" }).click();
  await page.waitForSelector(".lobby-error", { timeout: 10000 });
  const errText = (await page.locator(".lobby-error").innerText()).trim();
  check("S1: エラーメッセージ表示（非空）", errText.length > 0);
  // モックサーバーの 404 文案：「ルームが見つかりません」
  check("S1: エラーに『見つかりません』を含む", errText.includes("見つかりません"));
  check("S1: pageerror 0 件", pageErrors.length === 0);

  // =========================================================================
  // シナリオ 2：/__mock/config で POST /api/rooms に 500 を注入
  // =========================================================================
  console.log("\n--- シナリオ 2：500 エラー注入 ---");
  const cfg2 = await fetch(`${BATTLE_BASE}/__mock/config`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      forceErrors: {
        "POST /api/rooms": { status: 500, body: { error: "mock forced 500" } },
      },
    }),
  });
  check("S2: 500 注入設定 200", cfg2.status === 200);

  await gotoLobby();
  await page.getByRole("button", { name: "CPUと たいせん" }).click();
  await page.waitForSelector(".lobby-error", { timeout: 10000 });
  const err2Text = (await page.locator(".lobby-error").innerText()).trim();
  check("S2: エラーメッセージ表示（非空）", err2Text.length > 0);
  check("S2: 注入メッセージ『mock forced 500』表示", err2Text.includes("mock forced 500"));
  check("S2: pageerror 0 件", pageErrors.length === 0);

  // 注入解除
  const reset2 = await fetch(`${BATTLE_BASE}/__mock/reset`, { method: "POST" });
  check("S2: 注入解除（reset 200）", reset2.status === 200);

  // =========================================================================
  // シナリオ 3：CPU対戦 1試合完走 → リザルト → 再戦
  // =========================================================================
  console.log("\n--- シナリオ 3：CPU対戦 完走〜再戦 ---");

  // fixedDamage=200：KO 数での速決で数ターン内にリザルトへ（テスト所要時間の抑制）
  const cfg3 = await fetch(`${BATTLE_BASE}/__mock/config`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fixedDamage: 200 }),
  });
  check("S3: fixedDamage=200 設定 200", cfg3.status === 200);

  await gotoLobby();

  // 3a. CPUルーム作成
  await page.getByRole("button", { name: "CPUと たいせん" }).click();
  await page.waitForSelector("text=パーティを とうろくする", { timeout: 10000 });
  check("S3: CPUルーム作成完了（待機画面表示）", true);

  // 3b. パーティ（6体）登録
  await page.getByRole("button", { name: "パーティを とうろくする" }).click();
  await page.waitForSelector(".pokemon-card", { timeout: 10000 });
  for (let i = 0; i < 6; i++) {
    await page.locator(".pokemon-card").nth(i).click();
  }
  check("S3: 6枠埋まる", (await page.locator(".slot-filled").count()) === 6);
  await page.getByRole("button", { name: "これで けつい！" }).click();

  // 3c. オンラインバトル画面到達（SELECT フェーズ）
  await page.waitForSelector(".battle-message", { timeout: 15000 });
  const turnText0 = (await page.locator(".battle-turn").innerText()).trim();
  check("S3: バトル画面表示（TURN 1/6）", turnText0.includes("TURN 1/6"));

  // 3d. バトル進行ループ（安全ガード付き）
  // 1ターン：SELECT → カード選択 → OK → 演出 → （REPLACE / SELECT / RESULT）
  // 決定論的モック（fixedDamage=200）では P1 のみが行動し、CPU は自動応答。
  const MAX_ITER = 40;
  let reachedResult = false;
  for (let i = 0; i < MAX_ITER; i++) {
    // リザルト到達 → 終了
    if (await page.locator(".result-modal").isVisible()) {
      reachedResult = true;
      break;
    }

    // 控え交代モーダル：先頭の控えで交代。
    // 複数ひんし時は交代ごとにモーダルが再表示されるため、
    // 行が1減るかモーダル消滅・リザルト到達まで待機する。
    const benchModal = page.locator(".bench-select-modal");
    if (await benchModal.isVisible()) {
      const rowsBefore = await benchModal.locator(".bench-select-modal-row").count();
      await benchModal.locator(".bench-select-modal-row").first().click();
      await page
        .waitForFunction(
          (before) => {
            const modal = document.querySelector(".bench-select-modal");
            const rows = modal ? modal.querySelectorAll(".bench-select-modal-row").length : 0;
            return !!document.querySelector(".result-modal") || !modal || rows < before;
          },
          rowsBefore,
          { timeout: 10000 },
        )
        .catch(() => {});
      continue;
    }

    // SELECT：選択可能なポケモンを選択し、攻撃を確定
    const selectable = page.locator(".battle-card-selectable");
    if ((await selectable.count()) > 0) {
      await selectable.first().click();
      await page.locator(".battle-confirm-ok").waitFor({ timeout: 5000 });
      await page.locator(".battle-confirm-ok").click();
      // 攻撃演出完了 → 次ターン SELECT（選択カード出現）または RESULT まで待機
      await page
        .waitForFunction(
          () => {
            const result = document.querySelector(".result-modal");
            const cards = document.querySelectorAll(".battle-card-selectable");
            const confirm = document.querySelector(".battle-confirm-ok");
            return !!result || (cards.length > 0 && !confirm);
          },
          null,
          { timeout: 15000 },
        )
        .catch(() => {});
      continue;
    }

    // いずれの状態にもない（演出中など）：短待機して次ループへ
    await sleep(500);
  }
  check("S3: リザルト到達", reachedResult);

  // 3e. リザルト画面の検証
  check(
    "S3: .result-modal 表示",
    await page.locator(".result-modal").isVisible(),
  );
  const resultTitle = (await page.locator(".result-modal-title").innerText()).trim();
  const winTexts = ["P1 の かち！", "P2 の かち！", "ひきわけ！"];
  check("S3: 勝敗テキスト表示", winTexts.some((t) => resultTitle.includes(t)));
  check(
    "S3: .result-modal-score 表示",
    await page.locator(".result-modal-score").isVisible(),
  );

  // 3f. 再戦（rematch）の検証
  await page.getByRole("button", { name: "おなじ チームで もういちど" }).click();
  await page.locator(".result-modal").waitFor({ state: "hidden", timeout: 10000 });
  check("S3: 再戦後 .result-modal 非表示", true);
  const turnText1 = (await page.locator(".battle-turn").innerText()).trim();
  check("S3: 再戦後 TURN 1/6 復帰", turnText1.includes("TURN 1/6"));
  check("S3: pageerror 0 件（全シナリオ通し）", pageErrors.length === 0);

  // -----------------------------------------------------------------------
  // 5. 結果集計
  // -----------------------------------------------------------------------
  console.log(`\n=== RESULT: ${pass} passed, ${fail} failed ===`);
  if (pageErrors.length) {
    console.log("Page errors:");
    pageErrors.forEach((e) => console.log("  " + e));
  }
  if (consoleErrors.length) {
    console.log("Console errors (debug):");
    consoleErrors.forEach((e) => console.log("  " + e));
  }
} finally {
  // -----------------------------------------------------------------------
  // 6. クリーンアップ（try/finally で確実に終了）
  // -----------------------------------------------------------------------
  if (browser) await browser.close().catch(() => {});
  if (viteServer) { try { viteServer.kill(); } catch {} }
  await mocks.close().catch(() => {});
  await sleep(300);
}

process.exit(fail === 0 ? 0 : 1);
