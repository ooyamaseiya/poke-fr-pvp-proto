// E2E：オンライン 2人対戦（2コンテキスト同期）（@playwright/test 版）
// ============================================================
// 実サーバー（3001 / 8001）を一切起動しない状態で、モックサーバー経由で
// P1 / P2 の 2 ブラウザコンテキストを同時操作し、通信対戦の同期動作を
// UI 操作レベルで検証する。
//   1. P1 がルーム作成（P1）→ 4桁ルームコード取得
//   2. P2 がルームコードで「さんか する」→ 入室成功
//   3. API で同じルームへの 3人目参加 → 409
//   4. P1・P2 それぞれパーティ 6 体登録 → 双方 OnlineBattleScreen
//   5. P1 が先に攻撃確定 → P1「あいての せんたくを まwaiting…」/
//      P2「あいては せんたくずみ！」
//   6. P2 も攻撃確定 → 両画面でターン演出完走 → TURN 2/6 同期遷移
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

// 共通ヘルパー：エントリー画面で手動 6 体選択 →「これで けつい！」
async function registerTeam(page) {
  await page.getByText("パーティを とうろくする").click();
  await expect(page.locator(".pokemon-card").first()).toBeVisible();
  for (let i = 0; i < 6; i++) {
    await page.locator(".pokemon-card").nth(i).click();
  }
  expect(await page.locator(".slot-filled").count()).toBe(6);
  await page.getByRole("button", { name: "これで けつい！" }).click();
}

test.beforeEach(async ({ request }) => {
  // 各テストケース開始前にモック状態を初期化（Battle / OCR 双方）
  await request.post(`${BATTLE_BASE}/__mock/reset`);
  await request.post(`${OCR_BASE}/__mock/reset`);
});

test("オンライン 2人対戦：2コンテキスト同期（入室・3人目409・攻撃・ターン同期）", async ({
  browser,
  request,
}) => {
  // P1 / P2 の 2 コンテキスト（独立したブラウザセッション）
  const ctxP1 = await browser.newContext();
  const ctxP2 = await browser.newContext();
  const p1 = await ctxP1.newPage();
  const p2 = await ctxP2.newPage();
  const p1Errors = trackPageErrors(p1);
  const p2Errors = trackPageErrors(p2);

  // ---- 1. P1 がルーム作成（P1）→ 4桁ルームコード取得 ----
  await gotoLobby(p1);
  await p1.getByRole("button", { name: "ルームを つくる（P1）" }).click();
  const roomCodeEl = p1.locator(".lobby-room-code");
  await expect(roomCodeEl).toBeVisible();
  const roomCode = (await roomCodeEl.innerText()).replace(/[^0-9]/g, "");
  expect(roomCode).toMatch(/^\d{4}$/);

  // ---- 2. P2 がルームコードで「さんか する」→ 入室成功 ----
  await gotoLobby(p2);
  await p2.locator(".lobby-code-input").fill(roomCode);
  await p2.getByRole("button", { name: "さんか する" }).click();
  await expect(p2.locator(".lobby-info-bar")).toBeVisible();
  await expect(p2.getByText("パーティを とうろくする")).toBeVisible();

  // ---- 3. API で同じルームへの 3人目参加 → 409（満員） ----
  const thirdJoin = await request.post(`${BATTLE_BASE}/api/rooms/${roomCode}/join`);
  expect(thirdJoin.status()).toBe(409);

  // ---- 4. P1・P2 それぞれパーティ 6 体登録 → 双方 OnlineBattleScreen ----
  await registerTeam(p1);
  await registerTeam(p2);

  await expect(p1.locator(".battle-turn")).toBeVisible();
  await expect(p1.locator(".battle-turn")).toContainText("TURN 1/6");
  await expect(p1.locator(".online-me-badge")).toContainText("あなた: P1");
  await expect(p2.locator(".battle-turn")).toContainText("TURN 1/6");
  await expect(p2.locator(".online-me-badge")).toContainText("あなた: P2");

  // ---- 5. P1 が先に攻撃確定 ----
  await p1.locator(".battle-card-selectable").first().click();
  await expect(p1.locator(".battle-confirm-ok")).toBeVisible();
  await p1.locator(".battle-confirm-ok").click();
  // P1 側：「あいての せんたくを まwaiting…」
  await expect(p1.locator(".battle-message p")).toContainText(
    "あいての せんたくを まっています…",
  );
  // P2 側：「あいては せんたくずみ！」が反映される（1秒ポーリングで検知）
  await expect(p2.locator(".battle-message p")).toContainText("あいては せんたくずみ！");

  // ---- 6. P2 も攻撃確定 → 両画面で TURN 2/6 へ同期遷移 ----
  await p2.locator(".battle-card-selectable").first().click();
  await expect(p2.locator(".battle-confirm-ok")).toBeVisible();
  await p2.locator(".battle-confirm-ok").click();
  await expect(p1.locator(".battle-turn")).toContainText("TURN 2/6", {
    timeout: 30_000,
  });
  await expect(p2.locator(".battle-turn")).toContainText("TURN 2/6", {
    timeout: 30_000,
  });

  // 両画面通しで pageerror 0 件
  expect(p1Errors).toEqual([]);
  expect(p2Errors).toEqual([]);
});
