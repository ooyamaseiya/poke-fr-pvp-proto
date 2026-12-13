// E2E：オンライン対戦 UI フロウ（最新バトル画面仕様）（@playwright/test 版）
// ============================================================
// 元：battle-app/e2e/verify-mock-e2e.mjs §4（Playwright ブラウザ E2E チェック）。
// 実サーバー（3001 / 8001）を一切起動しない状態で、モックサーバー経由で
// フロントエンドが完走できることを UI 操作レベルで検証する。
//   - 画面遷移・ロビー（AIレベルラジオ）
//   - エントリー画面（1プレイヤーモード：スロット追加・削除・おまかせ6たい）
//   - バトル画面（最新 HUD・仮選択・相手 HUD 連合表示・オーディオ・攻撃・疲労）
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
  await page.getByRole("button", { name: "これで けつい！" }).click();
  // CPUモード：パーティ登録 → 即 SELECT → OnlineBattleScreen
  await expect(page.locator(".battle-message")).toBeVisible();
}

test.beforeEach(async ({ request }) => {
  // 各テストケース開始前にモック状態を初期化（Battle / OCR 双方）
  await request.post(`${BATTLE_BASE}/__mock/reset`);
  await request.post(`${OCR_BASE}/__mock/reset`);
});

// ---------------------------------------------------------------------------
// 画面遷移・ロビー
// ---------------------------------------------------------------------------

test("タイトル画面表示", async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.getByText("POKE BATTLE")).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test("オンラインロビー：AIレベル ふつう（AI）で CPUルーム作成（待機画面）", async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await gotoLobby(page);

  // AIレベルラジオ：デフォルトは「ランダム（テスト用）」
  await expect(page.getByRole("radio", { name: "ランダム（テスト用）" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "ふつう（AI）" })).not.toBeChecked();

  // 「ふつう（AI）」に切り替え
  await page.getByRole("radio", { name: "ふつう（AI）" }).click();
  await expect(page.getByRole("radio", { name: "ふつう（AI）" })).toBeChecked();

  // CPUルーム作成 → 待機画面に CPU (ふつう) と「パーティを とうろくする」
  await page.getByRole("button", { name: "CPUと たいせん" }).click();
  await expect(page.locator(".lobby-info-bar")).toContainText("CPU (ふつう)");
  await expect(page.getByText("パーティを とうろくする")).toBeVisible();
  expect(pageErrors).toEqual([]);
});

// ---------------------------------------------------------------------------
// エントリー画面（1プレイヤーモード）
// ---------------------------------------------------------------------------

test("エントリー：6スロット・手動追加・削除・おまかせ6たい", async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await gotoLobby(page);
  await page.getByRole("button", { name: "CPUと たいせん" }).click();
  await expect(page.getByText("パーティを とうろくする")).toBeVisible();
  await page.getByText("パーティを とうろくする").click();

  // 6スロット表示
  expect(await page.locator(".slot").count()).toBe(6);
  expect(await page.locator(".slot-filled").count()).toBe(0);
  // 未達成時は「これで けつい！」無効
  const confirmBtn = page.getByRole("button", { name: "これで けつい！" });
  expect(await confirmBtn.isEnabled()).toBe(false);

  // 手動タップで追加
  await page.locator(".pokemon-card").first().click();
  expect(await page.locator(".slot-filled").count()).toBe(1);

  // 埋まったスロット（.slot-filled）のタップで削除
  await page.locator(".slot-filled").first().click();
  expect(await page.locator(".slot-filled").count()).toBe(0);

  // 「🎲 おまかせ6たい セット」で 6 枠が埋まり「これで けつい！」が有効化
  await page.getByRole("button", { name: /おまかせ6たい/ }).click();
  expect(await page.locator(".slot-filled").count()).toBe(6);
  expect(await confirmBtn.isEnabled()).toBe(true);
  expect(pageErrors).toEqual([]);
});

// ---------------------------------------------------------------------------
// バトル画面：最新 HUD
// ---------------------------------------------------------------------------

test("バトル HUD：敵3カード（スプライト+HPバー）・味方3カード（HP数値）", async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await setupCpuBattle(page);

  // 敵 HUD：.hud-enemy .hud-card が 3 体、各カードに .hud-sprite と .hp-bar
  const enemyCards = page.locator(".hud-enemy .hud-card");
  expect(await enemyCards.count()).toBe(3);
  for (let i = 0; i < 3; i++) {
    expect(await enemyCards.nth(i).locator(".hud-sprite").count()).toBe(1);
    expect(await enemyCards.nth(i).locator(".hp-bar").count()).toBe(1);
  }

  // 味方 HUD：.battle-player-hud-area .hud-player .hud-card が 3 体、各カードに .battle-hp
  const playerCards = page.locator(".battle-player-hud-area .hud-player .hud-card");
  expect(await playerCards.count()).toBe(3);
  for (let i = 0; i < 3; i++) {
    expect(await playerCards.nth(i).locator(".battle-hp").count()).toBe(1);
  }
  expect(pageErrors).toEqual([]);
});

// ---------------------------------------------------------------------------
// バトル画面：仮選択と相手 HUD 連合表示
// ---------------------------------------------------------------------------

test("仮選択：スプライトカード＋HUDカード、確認ボックス＋相手HUD連合表示", async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await setupCpuBattle(page);

  // 1) スプライトカード（.battle-card-selectable）での仮選択
  const selectable = page.locator(".battle-card-selectable");
  expect(await selectable.count()).toBe(3);
  await selectable.first().click();

  // 確認ボックス：ポケモン名・技名・こうげき・すばやさ・OKボタン
  const confirmBox = page.locator(".battle-confirm-box");
  await expect(confirmBox).toBeVisible();
  await expect(page.locator(".battle-confirm-name")).toContainText("グラードン");
  await expect(page.locator(".battle-confirm-move")).toContainText("だんがいのつるぎ");
  await expect(confirmBox).toContainText("こうげき: 110");
  await expect(confirmBox).toContainText("すばやさ: 3");
  await expect(page.locator(".battle-confirm-ok")).toBeVisible();
  // 旧 .battle-confirm-target は存在しないこと
  expect(await page.locator(".battle-confirm-target").count()).toBe(0);

  // 2) 仮選択中：相手側の生存 .hud-enemy .hud-card に .hud-eval
  //    （.hud-speed-badge と .hud-eval-badge を含む）
  const enemyEvals = page.locator(".hud-enemy .hud-eval");
  expect(await enemyEvals.count()).toBe(3);
  expect(await page.locator(".hud-enemy .hud-speed-badge").count()).toBe(3);
  expect(await page.locator(".hud-enemy .hud-eval-badge").count()).toBe(3);

  // 3) 味方 HUD カード（.hud-card-selectable）のクリックでも仮選択できる
  const hudSelectable = page.locator(".hud-card-selectable");
  expect(await hudSelectable.count()).toBe(3);
  await hudSelectable.nth(1).click();
  // 確認ボックスが選択変更された内容（2体目：ディアルガ）に更新される
  await expect(page.locator(".battle-confirm-name")).toContainText("ディアルガ");
  await expect(page.locator(".battle-confirm-move")).toContainText("ダイアウール");
  expect(pageErrors).toEqual([]);
});

// ---------------------------------------------------------------------------
// バトル画面：オーディオトグル
// ---------------------------------------------------------------------------

test("オーディオトグル：SE / こえ / BGM の aria-pressed 切り替え", async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await setupCpuBattle(page);

  // ヘッダーのトグル3つ
  const toggles = page.locator(".battle-sfx-toggle");
  expect(await toggles.count()).toBe(3);

  // 初期値（ミュート OFF）から各トグルで aria-pressed が切り替わる
  for (let i = 0; i < 3; i++) {
    expect(await toggles.nth(i).getAttribute("aria-pressed")).toBe("false");
    await toggles.nth(i).click();
    expect(await toggles.nth(i).getAttribute("aria-pressed")).toBe("true");
    await toggles.nth(i).click();
    expect(await toggles.nth(i).getAttribute("aria-pressed")).toBe("false");
  }
  expect(pageErrors).toEqual([]);
});

// ---------------------------------------------------------------------------
// バトル画面：攻撃実行・演出・疲労
// ---------------------------------------------------------------------------

test("攻撃実行：演出完了で TURN 2/6、疲労バッジ（💦2）と選択不可", async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await setupCpuBattle(page);

  // 先頭の選択可能カードを仮選択 → OK
  await page.locator(".battle-card-selectable").first().click();
  await expect(page.locator(".battle-confirm-ok")).toBeVisible();
  await page.locator(".battle-confirm-ok").click();

  // 演出が完了し次ターン（TURN 2/6）へ進む
  await expect(page.locator(".battle-turn")).toContainText("TURN 2/6", {
    timeout: 30_000,
  });

  // 攻撃した2体（味方グラードン + 敵=CPUのグラードン）に疲労バッジ（💦2）：
  // 演出完了まで待機：演出中の表示フィールドはダメージのみで疲労は 0。
  // 演出終了後の syncFieldsFromState で疲労付きフィールドが反映されバッジ出現。
  await expect(page.locator(".battle-fatigue-badge")).toHaveCount(2, {
    timeout: 30_000,
  });
  await expect(page.locator(".battle-fatigue-badge").first()).toHaveText("💦2");
  await expect(page.locator(".hud-fatigue")).toHaveCount(1, { timeout: 30_000 });
  await expect(page.locator(".hud-fatigue")).toHaveText("💦2");

  // 疲労中のカードが .battle-card-selectable / .hud-card-selectable から外れて選択不可
  await expect(page.locator(".battle-card-selectable")).toHaveCount(2, {
    timeout: 30_000,
  });
  await expect(page.locator(".hud-card-selectable")).toHaveCount(2, {
    timeout: 30_000,
  });
  expect(pageErrors).toEqual([]);
});
