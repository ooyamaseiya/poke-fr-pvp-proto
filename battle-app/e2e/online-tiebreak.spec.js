// E2E：タイプ3すくみ（同速先攻ミニゲーム）
// ============================================================
// 同速のポケモン同士で先攻を決めるミニゲームをモックサーバー経由で検証する。
//   1. enableTiebreak: true で同速時に TIEBREAK フェーズへ遷移すること
//   2. 手送信 → 勝者決定 → ターン進行すること
//   3. 引き分け → 次ラウンドへ進むこと
// モックサーバーと Vite は playwright.config.js の webServer により自動起動される。

import { test, expect } from "@playwright/test";

const BATTLE_BASE = "http://127.0.0.1:13001";
const OCR_BASE = "http://127.0.0.1:18001";

function trackPageErrors(page) {
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  return pageErrors;
}

// 共通ヘルパー：タイトル → CPUロビー（.lobby-cpu 表示）
async function gotoCpuLobby(page) {
  await page.goto("/", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "CPUと たいせん" }).click();
  await expect(page.locator(".lobby-cpu")).toBeVisible();
}

test.beforeEach(async ({ request }) => {
  await request.post(`${BATTLE_BASE}/__mock/reset`);
  await request.post(`${OCR_BASE}/__mock/reset`);
});

// 同速（spd: 3）のみのパーティで CPU 対戦し、TIEBREAK → 手送信 → ターン進行を完走する。
// cpuTiebreakChoice="ほのお" で CPU の手を固定し、P1="みず"（みず > ほのお）で P1 先攻を確定させる。
test.setTimeout(180_000);
test("同速ミニゲーム：TIEBREAK → 手送信 → ターン進行", async ({ page, request }) => {
  const pageErrors = trackPageErrors(page);

  // tiebreak 有効化 ＋ CPU の手を固定（決定論的テスト）
  const cfgRes = await request.post(`${BATTLE_BASE}/__mock/config`, {
    data: {
      enableTiebreak: true,
      cpuTiebreakChoice: "ほのお",
      fixedDamage: 200,
    },
  });
  expect(cfgRes.status()).toBe(200);

  await gotoCpuLobby(page);

  // CPUルーム作成
  await page.getByRole("button", { name: "CPUと たいせん" }).click();
  await expect(page.getByText("パーティを とうろくする")).toBeVisible();

  // パーティ登録：spd: 3 のポケモン（ラプラス idx0 / サーナイト idx2）を中心にする。
  // カードは POKEMON_MASTER の順に表示されるため、idx0 と idx2 を選ぶ。
  await page.getByText("パーティを とうろくする").click();
  await expect(page.locator(".pokemon-card").first()).toBeVisible();
  const cards = page.locator(".pokemon-card");
  await cards.nth(0).click(); // ラプラス (spd: 3)
  await cards.nth(2).click(); // サーナイト (spd: 3)
  await cards.nth(1).click(); // ユキノオー (spd: 2)
  await cards.nth(3).click(); // ザシアン (spd: 4)
  await cards.nth(4).click(); // ザマゼンタ (spd: 4)
  await cards.nth(5).click(); // ギラティナ (spd: 4)
  expect(await page.locator(".slot-filled").count()).toBe(6);
  await page.getByRole("button", { name: "これで けつい！" }).click();

  // SELECT フェーズ到達
  await expect(page.locator(".battle-message")).toBeVisible();
  await expect(page.locator(".battle-turn")).toContainText("TURN 1/6");

  // P1 選択：spd: 3 のラプラス（idx0）
  const selectable = page.locator(".battle-card-selectable");
  await expect(selectable.first()).toBeVisible({ timeout: 5_000 });
  await selectable.nth(0).click();
  await expect(page.locator(".battle-confirm-ok")).toBeVisible({ timeout: 5_000 });
  await page.locator(".battle-confirm-ok").click();

  // 同速 → TIEBREAK モーダル表示（CPU は自動で spd: 3 を選択）
  const tiebreakModal = page.locator(".tiebreak-modal");
  await expect(tiebreakModal).toBeVisible({ timeout: 5_000 });
  await expect(tiebreakModal.locator(".tiebreak-title")).toContainText("どうそく しょうぶ！");

  // TIEBREAK 中もフィールドは空白になってはいけない（すくみ中にポケモンが消えるバグ）
  await expect(page.locator(".battle-card")).toHaveCount(6);

  // 手送信：P1="みず"（みず > ほのお → P1 先攻）
  const tiebreakBtns = tiebreakModal.locator(".tiebreak-btn");
  await expect(tiebreakBtns).toHaveCount(3);
  // TypeBadge のラベルで識別：みず のボタン
  const mizuBtn = tiebreakBtns.filter({ hasText: "みず" });
  await mizuBtn.click();

  // 先攻決定＋ターン演出完了後もカードが舞台に残っていること
  await page
    .waitForFunction(
      () => {
        const f = document.querySelector(".battle-field");
        return f && f.dataset.battlePhase === "idle";
      },
      null,
      { timeout: 30_000 },
    )
    .catch(() => {});
  await expect(page.locator(".battle-card")).toHaveCount(6);

  // ターン進行：演出後 SELECT / REPLACE / RESULT へ
  const resultModal = page.locator(".result-modal");
  const benchModal = page.locator(".bench-select-modal");
  const selCards = page.locator(".battle-card-selectable");
  const confirmOk = page.locator(".battle-confirm-ok");
  const stateTransition = () => {
    const r = document.querySelector(".result-modal");
    const b = document.querySelector(".bench-select-modal");
    const c = document.querySelectorAll(".battle-card-selectable");
    return !!r || !!b || c.length > 0;
  };

  // バトル完走ループ（fixedDamage=200 で数ターンで決着）
  const MAX_ITER = 40;
  for (let i = 0; i < MAX_ITER; i++) {
    if (await resultModal.isVisible()) break;
    if (await benchModal.isVisible()) {
      await benchModal.locator(".bench-select-modal-row").first().click();
      await page
        .waitForFunction(
          (before) => {
            const m = document.querySelector(".bench-select-modal");
            const rows = m ? m.querySelectorAll(".bench-select-modal-row").length : 0;
            return !m || rows < before;
          },
          null,
          { timeout: 10_000 },
        )
        .catch(() => {});
      continue;
    }
    // TIEBREAK 中は selCards が空なので、ここで操作しないとサーバーの期限切れ
    // ランダム補完（あいこ 1/3 の揺らぎ）に依存して flake するため、
    // CPU 固定「ほのお」に対し「みず」を送信して確定的に先攻確定させる
    if (await tiebreakModal.isVisible()) {
      await tiebreakModal.locator(".tiebreak-btn").filter({ hasText: "みず" }).click();
      await page.waitForFunction(stateTransition, null, { timeout: 30_000 });
      continue;
    }
    if ((await selCards.count()) > 0) {
      await selCards.first().click();
      await expect(confirmOk).toBeVisible({ timeout: 5_000 });
      await confirmOk.click();
      await page.waitForFunction(stateTransition, null, { timeout: 30_000 });
      continue;
    }
    await page.waitForFunction(stateTransition, null, { timeout: 30_000 });
  }

  // 再戦（rematch）で TIEBREAK 状態がリセットされること
  await expect(resultModal).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "おなじ チームで もういちど" }).click();
  await expect(resultModal).toBeHidden();
  await expect(page.locator(".battle-turn")).toContainText("TURN 1/6");

  expect(pageErrors).toEqual([]);
});

// 引き分け → 次ラウンド：P1="ほのお"、CPU="ほのお" → DRAW → round 2
test("同速ミニゲーム：引き分け → 次ラウンド", async ({ page, request }) => {
  const pageErrors = trackPageErrors(page);

  const cfgRes = await request.post(`${BATTLE_BASE}/__mock/config`, {
    data: {
      enableTiebreak: true,
      cpuTiebreakChoice: "ほのお",
      fixedDamage: 200,
    },
  });
  expect(cfgRes.status()).toBe(200);

  await gotoCpuLobby(page);
  await page.getByRole("button", { name: "CPUと たいせん" }).click();
  await expect(page.getByText("パーティを とうろくする")).toBeVisible();

  await page.getByText("パーティを とうろくする").click();
  await expect(page.locator(".pokemon-card").first()).toBeVisible();
  const cards = page.locator(".pokemon-card");
  for (let i = 0; i < 6; i++) {
    await cards.nth(i).click();
  }
  expect(await page.locator(".slot-filled").count()).toBe(6);
  await page.getByRole("button", { name: "これで けつい！" }).click();

  await expect(page.locator(".battle-turn")).toContainText("TURN 1/6");

  // P1 選択（spd: 3 のラプラス）
  const selectable = page.locator(".battle-card-selectable");
  await expect(selectable.first()).toBeVisible({ timeout: 5_000 });
  await selectable.nth(0).click();
  await page.locator(".battle-confirm-ok").click();

  // TIEBREAK モーダル → P1="ほのお"（CPU="ほのお" → DRAW）
  const tiebreakModal = page.locator(".tiebreak-modal");
  await expect(tiebreakModal).toBeVisible({ timeout: 5_000 });
  // TIEBREAK 中もフィールドは空白になってはいけない
  await expect(page.locator(".battle-card")).toHaveCount(6);
  const honoBtn = tiebreakModal.locator(".tiebreak-btn").filter({ hasText: "ほのお" });
  await honoBtn.click();

  // 引き分け → round 2（モーダルが再表示され「2 / 5」表示）
  await expect(tiebreakModal).toBeVisible({ timeout: 5_000 });
  await expect(tiebreakModal.locator(".tiebreak-round")).toContainText("2 / 5");
  await expect(tiebreakModal.locator(".tiebreak-draw")).toContainText("あいこ");
  // round 2 中もフィールドは空白になってはいけない
  await expect(page.locator(".battle-card")).toHaveCount(6);

  // round 2：P1="みず"（みず > ほのお → P1 先攻）
  const mizuBtn = tiebreakModal.locator(".tiebreak-btn").filter({ hasText: "みず" });
  await mizuBtn.click();

  // 先攻決定＋ターン演出完了後もカードが舞台に残っていること
  await page
    .waitForFunction(
      () => {
        const f = document.querySelector(".battle-field");
        return f && f.dataset.battlePhase === "idle";
      },
      null,
      { timeout: 30_000 },
    )
    .catch(() => {});
  await expect(page.locator(".battle-card")).toHaveCount(6);

  // ターン進行
  await page
    .waitForFunction(
      () => {
        const r = document.querySelector(".result-modal");
        const b = document.querySelector(".bench-select-modal");
        const c = document.querySelectorAll(".battle-card-selectable");
        return !!r || !!b || c.length > 0;
      },
      null,
      { timeout: 30_000 },
    );

  expect(pageErrors).toEqual([]);
});
