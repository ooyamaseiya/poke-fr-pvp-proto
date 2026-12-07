// E2E：オンライン対戦 UI フロウ（@playwright/test 版）
// ============================================================
// 元：battle-app/e2e/verify-mock-e2e.mjs §4（Playwright ブラウザ E2E チェック）。
// 実サーバー（3001 / 8001）を一切起動しない状態で、モックサーバー経由で
// フロントエンドが完走できることを UI 操作レベルで検証する。
// モックサーバーと Vite は playwright.config.js の webServer により自動起動される。
// 各テストケース開始前にモック状態を初期化するため、テスト間は独立に実行できる。

import { test, expect } from "@playwright/test";

const BATTLE_BASE = "http://127.0.0.1:13001";
const OCR_BASE = "http://127.0.0.1:18001";

// 共通ヘルパー：pageerror（JS 未捕捉例外）を監視し、クラッシュ判定に使う
function trackPageErrors(page) {
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  return pageErrors;
}

// 共通ヘルパー：タイトル → オンラインロビー（.lobby-code-input 表示）
async function gotoLobby(page) {
  await page.goto("/", { waitUntil: "networkidle" });
  await page.getByText("2だいで つうしんたいせん（オンライン）").click();
  await expect(page.locator(".lobby-code-input")).toBeVisible();
}

// 共通ヘルパー：CPUルーム作成 → パーティ登録 → バトル開始（SELECT フェーズ）
async function setupCpuBattle(page) {
  await gotoLobby(page);
  await page.getByRole("button", { name: "CPUと たいせん" }).click();
  // ルーム作成後：待機画面で「パーティを とうろくする」ボタンが表示される
  await expect(page.getByText("パーティを とうろくする")).toBeVisible();

  await page.getByText("パーティを とうろくする").click();
  await expect(page.locator(".pokemon-card").first()).toBeVisible();
  for (let i = 0; i < 6; i++) {
    await page.locator(".pokemon-card").nth(i).click();
  }
  await page.getByText("これで けつい！").click();
  // CPUモード：パーティ登録 → 即 SELECT → OnlineBattleScreen
  await expect(page.locator(".battle-message")).toBeVisible();
}

test.beforeEach(async ({ request }) => {
  // 各テストケース開始前にモック状態を初期化
  await request.post(`${BATTLE_BASE}/__mock/reset`);
  await request.post(`${OCR_BASE}/__mock/reset`);
});

test("タイトル画面表示", async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.getByText("POKE BATTLE")).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test("オンラインロビー画面表示", async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await page.goto("/", { waitUntil: "networkidle" });
  await page.getByText("2だいで つうしんたいせん（オンライン）").click();
  await expect(page.getByText("つうしんたいせん")).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test("CPU対戦ルーム作成完了（待機画面表示）", async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await gotoLobby(page);
  await page.getByRole("button", { name: "CPUと たいせん" }).click();
  await expect(page.getByText("パーティを とうろくする")).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test("パーティ登録（6体）→ バトル開始（SELECT フェーズ）", async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await gotoLobby(page);
  await page.getByRole("button", { name: "CPUと たいせん" }).click();
  await expect(page.getByText("パーティを とうろくする")).toBeVisible();

  // エントリー画面：6スロット表示
  await page.getByText("パーティを とうろくする").click();
  await expect(page.locator(".pokemon-card").first()).toBeVisible();
  expect(await page.locator(".slot").count()).toBe(6);

  // 6体のポケモンをタップで選択
  for (let i = 0; i < 6; i++) {
    await page.locator(".pokemon-card").nth(i).click();
  }
  expect(await page.locator(".slot-filled").count()).toBe(6);

  // けつい！ → バトル開始
  await page.getByText("これで けつい！").click();
  await expect(page.locator(".battle-message")).toBeVisible();
  // ターンメッセージ確認：あなたのターン
  const msgText = await page.locator(".battle-message p").innerText();
  expect(msgText).toContain("あなたの ターン");
  expect(pageErrors).toEqual([]);
});

test("攻撃選択 → 確認 → 演出完了", async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await setupCpuBattle(page);

  // 選択可能なカード3体
  const selectableCards = page.locator(".battle-card-selectable");
  expect(await selectableCards.count()).toBe(3);

  // 先頭の選択可能カードをタップ → 確認ボックス表示 → OK
  await selectableCards.first().click();
  await expect(page.locator(".battle-confirm-ok")).toBeVisible();
  await page.locator(".battle-confirm-ok").click();

  // 攻撃演出が完了し次ターン（SELECT）へ：デフォルト fixedDamage=50 で
  // 誰もひんししないため、確認ボタンが消えた後にメッセージが更新されていることを確認
  await expect(page.locator(".battle-confirm-ok")).toBeHidden({ timeout: 15_000 });
  const postMsg = await page.locator(".battle-message p").innerText();
  expect(postMsg.length).toBeGreaterThan(0);
  expect(pageErrors).toEqual([]);
});
