// E2E：オンライン CPU 対戦 完走・再戦 ＋ ロビー異常系（@playwright/test 版）
// ============================================================
// 元：battle-app/e2e/test-online-cpu-battle.mjs。
// 実サーバー（3001 / 8001）を一切起動しない状態で、モックサーバー経由で
// フロントエンドが完走できることを検証する。
//   1. 存在しないルーム（9999）への参加 → 404 エラー表示
//   2. /__mock/config で POST /api/rooms に 500 を注入 → エラー表示（クラッシュしない）
//   3. CPU対戦 1試合完走（fixedDamage=200 で高速決着）→ リザルト → 再戦（TURN 1/6 復帰）
// モックサーバーと Vite は playwright.config.js の webServer により自動起動される。

import { test, expect } from "@playwright/test";

const BATTLE_BASE = "http://127.0.0.1:13001";
const OCR_BASE = "http://127.0.0.1:18001";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

test.beforeEach(async ({ request }) => {
  // 各テストケース開始前にモック状態を初期化
  await request.post(`${BATTLE_BASE}/__mock/reset`);
  await request.post(`${OCR_BASE}/__mock/reset`);
});

test("存在しないルーム（9999）への参加 → 404 エラー表示", async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await gotoLobby(page);
  await page.locator(".lobby-code-input").fill("9999");
  await page.getByRole("button", { name: "さんか する" }).click();
  await expect(page.locator(".lobby-error")).toBeVisible();
  const errText = (await page.locator(".lobby-error").innerText()).trim();
  // モックサーバーの 404 文案：「ルームが見つかりません」
  expect(errText.length).toBeGreaterThan(0);
  expect(errText).toContain("見つかりません");
  expect(pageErrors).toEqual([]);
});

test("POST /api/rooms 500 注入 → エラー表示（クラッシュしない）", async ({ page, request }) => {
  const pageErrors = trackPageErrors(page);

  // /__mock/config で POST /api/rooms に 500 を注入
  const cfgRes = await request.post(`${BATTLE_BASE}/__mock/config`, {
    data: {
      forceErrors: {
        "POST /api/rooms": { status: 500, body: { error: "mock forced 500" } },
      },
    },
  });
  expect(cfgRes.status()).toBe(200);

  await gotoLobby(page);
  await page.getByRole("button", { name: "CPUと たいせん" }).click();
  await expect(page.locator(".lobby-error")).toBeVisible();
  const errText = (await page.locator(".lobby-error").innerText()).trim();
  expect(errText.length).toBeGreaterThan(0);
  expect(errText).toContain("mock forced 500");
  expect(pageErrors).toEqual([]);
});

test("CPU対戦 1試合完走 → リザルト → 再戦", async ({ page, request }) => {
  const pageErrors = trackPageErrors(page);

  // fixedDamage=200：1回の攻撃でフィールド上の全ポケモン（maxHp ≤ 180）を倒せる
  const cfgRes = await request.post(`${BATTLE_BASE}/__mock/config`, {
    data: { fixedDamage: 200 },
  });
  expect(cfgRes.status()).toBe(200);

  await gotoLobby(page);

  // CPUルーム作成
  await page.getByRole("button", { name: "CPUと たいせん" }).click();
  await expect(page.getByText("パーティを とうろくする")).toBeVisible();

  // パーティ（6体）登録
  await page.getByText("パーティを とうろくする").click();
  await expect(page.locator(".pokemon-card").first()).toBeVisible();
  for (let i = 0; i < 6; i++) {
    await page.locator(".pokemon-card").nth(i).click();
  }
  expect(await page.locator(".slot-filled").count()).toBe(6);
  await page.getByText("これで けつい！").click();

  // オンラインバトル画面到達（SELECT フェーズ）
  await expect(page.locator(".battle-message")).toBeVisible();
  const turnText0 = (await page.locator(".battle-turn").innerText()).trim();
  expect(turnText0).toContain("TURN 1/6");

  // バトル進行ループ（安全ガード付き）
  // 1ターン：SELECT → カード選択 → OK → 演出 → （REPLACE / SELECT / RESULT）
  // 決定論的モック（fixedDamage=200）では P1 のみが行動し、CPU は自動応答。
  const MAX_ITER = 40;
  for (let i = 0; i < MAX_ITER; i++) {
    // リザルト到達 → 終了
    if (await page.locator(".result-modal").isVisible()) {
      break;
    }

    // 控え交代モーダル：先頭の控えで交代
    const benchModal = page.locator(".bench-select-modal");
    if (await benchModal.isVisible()) {
      await benchModal.locator(".bench-select-modal-row").first().click();
      // 交代完了（モーダル消滅）またはリザルト到達まで待機
      await page
        .waitForFunction(
          () =>
            !document.querySelector(".bench-select-modal") ||
            !!document.querySelector(".result-modal"),
          null,
          { timeout: 10_000 },
        )
        .catch(() => {});
      continue;
    }

    // SELECT：選択可能なポケモンを選択し、攻撃を確定
    const selectable = page.locator(".battle-card-selectable");
    if ((await selectable.count()) > 0) {
      await selectable.first().click();
      await page.locator(".battle-confirm-ok").waitFor({ timeout: 5_000 });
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
          { timeout: 15_000 },
        )
        .catch(() => {});
      continue;
    }

    // いずれの状態にもない（演出中など）：短待機して次ループへ
    await sleep(500);
  }

  // リザルト画面の検証
  await expect(page.locator(".result-modal")).toBeVisible();
  const resultTitle = (await page.locator(".result-modal-title").innerText()).trim();
  expect(["P1 の かち！", "P2 の かち！", "ひきわけ！"].some((t) => resultTitle.includes(t))).toBe(true);
  await expect(page.locator(".result-modal-score")).toBeVisible();

  // 再戦（rematch）の検証
  await page.getByRole("button", { name: "おなじ チームで もういちど" }).click();
  await expect(page.locator(".result-modal")).toBeHidden();
  const turnText1 = (await page.locator(".battle-turn").innerText()).trim();
  expect(turnText1).toContain("TURN 1/6");

  // 全シナリオ通しで pageerror 0 件
  expect(pageErrors).toEqual([]);
});
