// E2E：オンライン CPU 対戦 完走・再戦 ＋ ロビー異常系（@playwright/test 版）
// ============================================================
// 実サーバー（3001 / 8001）を一切起動しない状態で、モックサーバー経由で
// フロントエンドが完走できることを検証する。
//   1. 存在しないルーム（9999）への参加 → 404 エラー表示
//   2. /__mock/config で POST /api/rooms に 500 を注入 → エラー表示（クラッシュしない）
//   3. CPU対戦 1試合完走（fixedDamage=200 で高速決着）→ リザルト → 再戦（TURN 1/6 復帰）
// モックサーバーと Vite は playwright.config.js の webServer により自動起動される。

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

// 共通ヘルパー：タイトル → CPUロビー（.lobby-cpu 表示）
async function gotoCpuLobby(page) {
  await page.goto("/", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "CPUと たいせん" }).click();
  await expect(page.locator(".lobby-cpu")).toBeVisible();
}

test.beforeEach(async ({ request }) => {
  // 各テストケース開始前にモック状態を初期化（Battle / OCR 双方）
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

  await gotoCpuLobby(page);
  await page.getByRole("button", { name: "CPUと たいせん" }).click();
  await expect(page.locator(".lobby-error")).toBeVisible();
  const errText = (await page.locator(".lobby-error").innerText()).trim();
  expect(errText.length).toBeGreaterThan(0);
  expect(errText).toContain("mock forced 500");
  expect(pageErrors).toEqual([]);
});

// 完走テストは固定ダメージ（200）で4ターン決着：
// ターンごとの演出（約5秒）＋リザルト＋再戦を合わせると60秒を超えるため
// テスト単体のタイムアウトを緩和する。
test.setTimeout(180_000);
test("CPU対戦 1試合完走 → リザルト → 再戦", async ({ page, request }) => {
  const pageErrors = trackPageErrors(page);

  // fixedDamage=200：KO 数での速決で数ターン内にリザルトへ（テスト所要時間の抑制）
  const cfgRes = await request.post(`${BATTLE_BASE}/__mock/config`, {
    data: { fixedDamage: 200 },
  });
  expect(cfgRes.status()).toBe(200);

  await gotoCpuLobby(page);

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
  await page.getByRole("button", { name: "これで けつい！" }).click();

  // オンラインバトル画面到達（SELECT フェーズ）
  await expect(page.locator(".battle-message")).toBeVisible();
  await expect(page.locator(".battle-turn")).toContainText("TURN 1/6");

  // バトル進行ループ（安全ガード付き）
  // 1ターン：SELECT → カード選択 → OK → 演出 → （REPLACE / SELECT / RESULT）
  // 決定論的モック（fixedDamage=200）では P1 のみが行動し、CPU は自動応答。
  const resultModal = page.locator(".result-modal");
  const benchModal = page.locator(".bench-select-modal");
  const selectable = page.locator(".battle-card-selectable");
  const confirmOk = page.locator(".battle-confirm-ok");
  // 状態遷移（リザルト / 控え交代 / 次ターン選択）を固定 sleep なしで待機する関数
  const stateTransition = () => {
    const result = document.querySelector(".result-modal");
    const bench = document.querySelector(".bench-select-modal");
    const cards = document.querySelectorAll(".battle-card-selectable");
    return !!result || !!bench || cards.length > 0;
  };

  const MAX_ITER = 40;
  for (let i = 0; i < MAX_ITER; i++) {
    // リザルト到達 → 終了
    if (await resultModal.isVisible()) {
      break;
    }

    // 控え交代モーダル：先頭の控えで交代。
    // 複数ひんし時は交代ごとにモーダルが再表示されるため、
    // 行が1減るかモーダルが閉じるまで待機する。
    if (await benchModal.isVisible()) {
      const rowsBefore = await benchModal.locator(".bench-select-modal-row").count();
      await benchModal.locator(".bench-select-modal-row").first().click();
      await page
        .waitForFunction(
          (before) => {
            const modal = document.querySelector(".bench-select-modal");
            const rows = modal ? modal.querySelectorAll(".bench-select-modal-row").length : 0;
            return !modal || rows < before;
          },
          rowsBefore,
          { timeout: 10_000 },
        )
        .catch(() => {});
      continue;
    }

    // SELECT：選択可能なポケモンを選択し、攻撃を確定
    if ((await selectable.count()) > 0) {
      await selectable.first().click();
      await expect(confirmOk).toBeVisible({ timeout: 5_000 });
      await confirmOk.click();
      // 回帰：攻撃演出中の sprite が BASE_URL 配下（/poke-fr-pvp/）で解決されること。
      // submitSelect のラッパー経由で lastTurnResult が未正規化だと /picks/... で
      // 404（「？」表示）になるため、ここで相対パス残存を検知する
      if (i === 0) {
        await page.waitForFunction(
          () => document.querySelectorAll(".battle-sprite").length >= 3,
          null,
          { timeout: 5_000 },
        );
        const srcs = await page.$$eval(".battle-sprite", (imgs) =>
          imgs.map((img) => img.getAttribute("src") || ""),
        );
        expect(srcs.every((s) => s.includes("/poke-fr-pvp/"))).toBe(true);
      }
      // 攻撃演出完了 → 次ターン SELECT（選択カード出現）または RESULT まで待機
      await page.waitForFunction(stateTransition, null, { timeout: 30_000 });
      continue;
    }

    // いずれの状態にもない（演出中など）：状態遷移まで待機
    await page.waitForFunction(stateTransition, null, { timeout: 30_000 });
  }

  // リザルト画面の検証
  await expect(resultModal).toBeVisible();
  const resultTitle = (await page.locator(".result-modal-title").innerText()).trim();
  expect(["P1 の かち！", "P2 の かち！", "ひきわけ！"].some((t) => resultTitle.includes(t))).toBe(true);
  await expect(page.locator(".result-modal-score")).toBeVisible();

  // 再戦（rematch）の検証
  await page.getByRole("button", { name: "おなじ チームで もういちど" }).click();
  await expect(resultModal).toBeHidden();
  await expect(page.locator(".battle-turn")).toContainText("TURN 1/6");

  // 全シナリオ通しで pageerror 0 件
  expect(pageErrors).toEqual([]);
});
