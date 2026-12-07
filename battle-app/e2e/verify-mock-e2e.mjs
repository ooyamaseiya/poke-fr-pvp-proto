// E2E モックサーバー使用 Playwright 疎通確認テスト
// ============================================================
// 実サーバー（3001 / 8001）を一切起動しない状態で、
// モックサーバー経由でフロントエンドが完走できることを検証する。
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

const VITE_PORT = 4174;
const VITE_BASE = `http://127.0.0.1:${VITE_PORT}`;
const OCR_PORT = 18001;
const BATTLE_PORT = 13001;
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

const errors = [];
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
  // -----------------------------------------------------------------------
  viteServer = spawn("npx", ["vite", "preview", "--port", String(VITE_PORT), "--strictPort", "--host", "127.0.0.1"], {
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

  // 3a. OCR /health
  try {
    const res = await fetch(`${OCR_BASE}/health`);
    const data = await res.json();
    check("OCR /health: 200", res.status === 200);
    check("OCR /health: status=ok", data.status === "ok");
    check("OCR /health: mock=true", data.mock === true);
  } catch (e) {
    check("OCR /health: 200", false);
  }

  // 3b. OCR /extract
  try {
    const res = await fetch(`${OCR_BASE}/extract`, { method: "POST" });
    const data = await res.json();
    check("OCR /extract: 200", res.status === 200);
    check("OCR /extract: orientation 存在", data.orientation !== undefined);
    check("OCR /extract: texts 配列", Array.isArray(data.texts));
  } catch (e) {
    check("OCR /extract: 200", false);
  }

  // 3c. Battle /api/health
  try {
    const res = await fetch(`${BATTLE_BASE}/api/health`);
    const data = await res.json();
    check("BATTLE /api/health: 200", res.status === 200);
    check("BATTLE /api/health: status=ok", data.status === "ok");
    check("BATTLE /api/health: mock=true", data.mock === true);
  } catch (e) {
    check("BATTLE /api/health: 200", false);
  }

  // 3d. Battle /api/pokemons
  try {
    const res = await fetch(`${BATTLE_BASE}/api/pokemons`);
    const data = await res.json();
    check("BATTLE /api/pokemons: 200", res.status === 200);
    check("BATTLE /api/pokemons: 配列", Array.isArray(data));
    check("BATTLE /api/pokemons: 6体以上", data.length >= 6);
  } catch (e) {
    check("BATTLE /api/pokemons: 200", false);
  }

  // 3e. /__mock/config でエラー設定 → 期待どおりのエラー → /__mock/reset
  try {
    const configRes = await fetch(`${BATTLE_BASE}/__mock/config`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        forceErrors: { "POST /api/recognize-pick": { status: 500, body: { error: "mock error" } } },
      }),
    });
    check("MOCK config: 200", configRes.status === 200);

    const forcedRes = await fetch(`${BATTLE_BASE}/api/recognize-pick`, { method: "POST" });
    const forcedData = await forcedRes.json();
    check("MOCK forced error: 500", forcedRes.status === 500);
    check("MOCK forced error: body.error", forcedData.error === "mock error");

    const resetRes = await fetch(`${BATTLE_BASE}/__mock/reset`, { method: "POST" });
    check("MOCK reset: 200", resetRes.status === 200);

    // リセット後：正常復帰
    const normalRes = await fetch(`${BATTLE_BASE}/api/recognize-pick`, { method: "POST" });
    check("MOCK reset後: 200", normalRes.status === 200);
  } catch (e) {
    check("MOCK config/reset flow", false);
  }

  // -----------------------------------------------------------------------
  // 4. Playwright ブラウザ E2E チェック
  // -----------------------------------------------------------------------
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || "/opt/ms-playwright/chromium-1254/chrome-linux64/chrome",
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });

  const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") {
      const text = m.text();
      // 期待されるリソース読み込みエラー（BGM/画像ファイル未配置等）は除外
      if (text.includes("Failed to load resource")) {
        return;
      }
      errors.push(`console.error: ${text}`);
    }
  });

  // 4a. ページを開く
  await page.goto(VITE_BASE, { waitUntil: "networkidle" });
  await page.waitForSelector("text=POKE BATTLE");
  check("TITLE: タイトル画面表示", (await page.getByText("POKE BATTLE").count()) === 1);

  // 4b. オンラインロビーへ
  await page.getByText("2だいで つうしんたいせん（オンライン）").click();
  await page.waitForSelector("text=つうしんたいせん");
  check("LOBBY: ロビー画面表示", true);

  // 4c. CPU対戦ルーム作成
  await page.getByRole("button", { name: "CPUと たいせん" }).click();
  // ルーム作成後：待機画面で「パーティを とうろくする」ボタンが表示される
  await page.waitForSelector("text=パーティを とうろくする", { timeout: 10000 });
  check("LOBBY: CPUルーム作成完了", true);

  // 4d. パーティ登録（EntryScreen single player mode）
  await page.getByText("パーティを とうろくする").click();
  await page.waitForSelector(".pokemon-card", { timeout: 10000 });
  check("ENTRY: エントリー画面表示", true);
  check("ENTRY: 6スロット表示", (await page.locator(".slot").count()) === 6);

  // 6体のポケモンをタップで選択
  for (let i = 0; i < 6; i++) {
    await page.locator(".pokemon-card").nth(i).click();
  }
  check("ENTRY: 手動選択で6枠埋まる", (await page.locator(".slot-filled").count()) === 6);

  // けつい！
  await page.getByText("これで けつい！").click();

  // 4e. バトル開始（SELECTフェーズ）
  // CPUモード：パーティ登録 → 即 SELECT → onBattleReady → OnlineBattleScreen
  await page.waitForSelector(".battle-message", { timeout: 15000 });
  check("BATTLE: バトル画面表示", true);

  // メッセージ確認：あなたのターン
  const msgText = await page.locator(".battle-message p").innerText();
  check(
    "BATTLE: ターンメッセージ",
    msgText.includes("あなたの ターン")
  );

  // 4f. 攻撃選択（カードタップ）
  // 選択可能なカード（battle-card-selectable）をタップ
  const selectableCards = page.locator(".battle-card-selectable");
  const cardCount = await selectableCards.count();
  check("BATTLE: 選択可能カード3体", cardCount === 3);

  // 先頭の選択可能カードをタップ
  await selectableCards.first().click();

  // 確認ボックス表示 → OKボタン
  await page.waitForSelector(".battle-confirm-ok", { timeout: 5000 });
  check("BATTLE: 確認ボックス表示", true);
  await page.locator(".battle-confirm-ok").click();

  // 4g. 攻撃演出が再生されることを確認（演出が完了するまで待機）
  // 演出完了後：次の SELECT フェーズに戻るか、REPLACE/RESULT へ遷移
  // 10秒待機（演出 + サーバー応答）
  await sleep(10000);

  // 演出が完了したか確認：battle-message に何か表示されている
  const postMsg = await page.locator(".battle-message p").innerText();
  check("BATTLE: 攻撃演出後メッセージ更新", postMsg.length > 0);

  // -----------------------------------------------------------------------
  // 5. 結果集計
  // -----------------------------------------------------------------------
  console.log(`\n=== RESULT: ${pass} passed, ${fail} failed ===`);
  if (errors.length) {
    console.log("Console/page errors:");
    errors.forEach((e) => console.log("  " + e));
    fail++;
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
