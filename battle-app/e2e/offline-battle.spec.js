// E2E：オフライン 2人対戦 フロウ完走（@playwright/test 版）
// ============================================================
// 実サーバー（3001 / 8001）を一切起動しない状態で、フロントエンドが
// オフライン2人対戦を完走できることを UI 操作レベルで検証する。
//   1. タイトル →「1だいで たいせん（オフライン）」→ P1 エントリー
//   2. P1 エントリー：手動 6 体選択 →「これで けつい！」
//      → 手渡し画面（「P2に スマホを わたしてね！」）
//   3. P2 エントリー（手渡し画面から約2.5秒後に自動遷移）：
//      6 体選択 →「これで けつい！」→ バトル画面 TURN 1/6
//   4. P1 の仮選択 → 確認ボックス（名・わざ・こうげき・すばやさ）→ OK
//      → バトル内手渡し（「P2 じゅんび OK！」）
//   5. P2 の仮選択（相手側カード）→ OK → すばやさ先攻判定 → ターン演出完走
//      → TURN 2/6
//   6. 攻撃した両ポケモンに疲労バッジ（💦2）・選択不可
//   7.「HPリセット」→ TURN 1/6 復帰・疲労消滅・HP 全回復
// モックサーバーと Vite は playwright.config.js の webServer により自動起動される。
// オフラインモードは API を使わないが、统一ルールとして
// beforeEach で両モックサーバー（Battle / OCR）をリセットする。

import { test, expect } from "@playwright/test";

const BATTLE_BASE = "http://127.0.0.1:13001";
const OCR_BASE = "http://127.0.0.1:18001";

// 共通ヘルパー：pageerror（JS 未捕捉例外）を監視し、クラッシュ判定に使う
function trackPageErrors(page) {
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  return pageErrors;
}

// 共通ヘルパー：エントリー画面で手動 6 体選択 →「これで けつい！」
async function registerSix(page) {
  await expect(page.locator(".pokemon-card").first()).toBeVisible();
  for (let i = 0; i < 6; i++) {
    await page.locator(".pokemon-card").nth(i).click();
  }
  expect(await page.locator(".slot-filled").count()).toBe(6);
  await page.getByRole("button", { name: "これで けつい！" }).click();
}

// 共通ヘルパー：タイトル → オフライン → P1 エントリー → 手渡し →
// P2 エントリー → バトル画面（TURN 1/6）到達
async function gotoOfflineBattle(page) {
  await page.goto("/", { waitUntil: "networkidle" });
  await page.getByText("1だいで たいせん（オフライン）").click();

  // P1 エントリー（6スロット初期表示）
  expect(await page.locator(".slot").count()).toBe(6);
  expect(await page.locator(".slot-filled").count()).toBe(0);
  await registerSix(page);

  // 手渡し画面（P1 → P2）
  // 注意：JSX の多行テキストは空白が折りたたまれるため DOM 上は
  // 「P2にスマホをわたしてね！」（スペースなし）で描画される
  await expect(page.locator(".handover-message")).toContainText(
    "P2にスマホをわたしてね！",
  );

  // 手渡し画面は約2.5秒後に P2 エントリーへ自動遷移
  await expect(page.locator(".slot").first()).toBeVisible({ timeout: 10_000 });
  expect(await page.locator(".slot-filled").count()).toBe(0);
  await registerSix(page);

  // バトル画面到達（TURN 1/6）
  await expect(page.locator(".battle-turn")).toBeVisible();
  await expect(page.locator(".battle-turn")).toContainText("TURN 1/6");
}

test.beforeEach(async ({ request }) => {
  // 各テストケース開始前にモック状態を初期化（Battle / OCR 双方）
  await request.post(`${BATTLE_BASE}/__mock/reset`);
  await request.post(`${OCR_BASE}/__mock/reset`);
});

// ---------------------------------------------------------------------------
// 画面遷移：タイトル → P1 → 手渡し → P2 → バトル
// ---------------------------------------------------------------------------

test("オフライン：P1エントリー → 手渡し → P2エントリー → バトル画面（HUD両側3体）", async ({
  page,
}) => {
  const pageErrors = trackPageErrors(page);
  await gotoOfflineBattle(page);

  // 敵側 HUD：.hud-enemy .hud-card が 3 体（スプライト+HPバー）
  const enemyCards = page.locator(".hud-enemy .hud-card");
  expect(await enemyCards.count()).toBe(3);
  for (let i = 0; i < 3; i++) {
    expect(await enemyCards.nth(i).locator(".hud-sprite").count()).toBe(1);
    expect(await enemyCards.nth(i).locator(".hp-bar").count()).toBe(1);
  }

  // 味方側 HUD：.battle-player-hud-area .hud-player .hud-card が 3 体（HP数値）
  const playerCards = page.locator(".battle-player-hud-area .hud-player .hud-card");
  expect(await playerCards.count()).toBe(3);
  for (let i = 0; i < 3; i++) {
    expect(await playerCards.nth(i).locator(".battle-hp").count()).toBe(1);
  }

  // P1 のターンメッセージ
  await expect(page.locator(".battle-message p")).toContainText(
    "P1の ターン！",
  );

  // 先頭カード（グラードン）は選択可能
  expect(await page.locator(".battle-card-selectable").count()).toBe(3);
  expect(pageErrors).toEqual([]);
});

// ---------------------------------------------------------------------------
// 1ターン完走：P1仮選択 → 手渡し → P2仮選択 → 演出 → TURN 2/6 ＋ 疲労
// ---------------------------------------------------------------------------

test("オフライン：P1選択 → 手渡し → P2選択 → TURN 2/6・疲労バッジ（💦2）・選択不可", async ({
  page,
}) => {
  const pageErrors = trackPageErrors(page);
  await gotoOfflineBattle(page);

  // ---- P1 の仮選択（味方側先頭：グラードン atk110 / spd3）----
  await page.locator(".battle-card-selectable").first().click();
  const confirmBox = page.locator(".battle-confirm-box");
  await expect(confirmBox).toBeVisible();
  await expect(page.locator(".battle-confirm-name")).toContainText("グラードン");
  await expect(page.locator(".battle-confirm-move")).toContainText("だんがいのつるぎ");
  await expect(confirmBox).toContainText("こうげき: 110");
  await expect(confirmBox).toContainText("すばやさ: 3");

  // ---- 確認 → バトル内手渡し画面 ----
  // 注意：BattleScreen 側の手渡しタイトルは1行テキストのため
  // スペース付き「P2に スマホを わたしてね！」で描画される
  // （HandoverScreen の多行テキストは空白折りたたまれで別）
  await page.locator(".battle-confirm-ok").click();
  await expect(page.locator(".battle-handover")).toBeVisible();
  await expect(page.locator(".battle-handover-title")).toContainText(
    "P2に スマホを わたしてね！",
  );
  await expect(page.locator(".battle-handover")).toContainText(
    "P1の せんたくは かくされているよ",
  );

  // ---- P2 じゅんび OK → P2 のターン ----
  await page.getByRole("button", { name: "P2 じゅんび OK！" }).click();
  await expect(page.locator(".battle-message p")).toContainText(
    "P2の ターン！",
  );

  // ---- P2 の仮選択（相手側2体目：ディアルガ spd5）----
  const selectable = page.locator(".battle-card-selectable");
  expect(await selectable.count()).toBe(3); // 相手側の3体のみ選択可能
  await selectable.nth(1).click();
  await expect(page.locator(".battle-confirm-name")).toContainText("ディアルガ");
  await expect(page.locator(".battle-confirm-move")).toContainText("ダイアウール");
  await expect(confirmBox).toContainText("すばやさ: 5");
  await page.locator(".battle-confirm-ok").click();

  // ---- すばやさ先攻判定（P1▲3 vs P2▲5 → P2 先攻）→ 演出完走 ----
  await expect(page.locator(".battle-message p")).toContainText(
    "せんこうは P2",
  );
  await expect(page.locator(".battle-turn")).toContainText("TURN 2/6", {
    timeout: 30_000,
  });

  // ---- 疲労：攻撃した2体（味方グラードン / 敵ディアルガ）に 💦2 ----
  expect(await page.locator(".battle-fatigue-badge").count()).toBe(2);
  await expect(page.locator(".battle-fatigue-badge").first()).toHaveText("💦2");
  expect(await page.locator(".hud-fatigue").count()).toBe(1);
  await expect(page.locator(".hud-fatigue")).toHaveText("💦2");

  // ---- 疲労中のカードは選択不可 ----
  // SELECT_P1 フェーズでは味方側のみ選択可能（P2側は P2 のターンで有効）：
  // 疲労中のグラードンを除く2体
  expect(await page.locator(".battle-card-selectable").count()).toBe(2);
  expect(await page.locator(".hud-card-selectable").count()).toBe(2);
  expect(pageErrors).toEqual([]);
});

// ---------------------------------------------------------------------------
// HPリセット：TURN 1/6 復帰・疲労消滅・HP 全回復
// ---------------------------------------------------------------------------

test("オフライン：HPリセット → TURN 1/6・疲労消滅・HP全回復", async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await gotoOfflineBattle(page);

  // 1ターン実行（前テストと同一の決定論的操作列）
  await page.locator(".battle-card-selectable").first().click();
  await page.locator(".battle-confirm-ok").click();
  await page.getByRole("button", { name: "P2 じゅんび OK！" }).click();
  await page.locator(".battle-card-selectable").nth(1).click();
  await page.locator(".battle-confirm-ok").click();
  await expect(page.locator(".battle-turn")).toContainText("TURN 2/6", {
    timeout: 30_000,
  });
  expect(await page.locator(".battle-fatigue-badge").count()).toBe(2);

  // ---- HPリセット（ヘッダーボタン）----
  await page.getByRole("button", { name: "HPリセット" }).click();

  // TURN 1/6 復帰
  await expect(page.locator(".battle-turn")).toContainText("TURN 1/6");

  // 疲労バッジ消滅
  expect(await page.locator(".battle-fatigue-badge").count()).toBe(0);
  expect(await page.locator(".hud-fatigue").count()).toBe(0);

  // HP 全回復（先頭カード：180/180）
  await expect(
    page.locator(".battle-player-hud-area .hud-player .hud-card").first().locator(".battle-hp"),
  ).toHaveText("180/180");

  // 全カードが再び選択可能（P1 のターン）
  expect(await page.locator(".battle-card-selectable").count()).toBe(3);
  expect(pageErrors).toEqual([]);
});
