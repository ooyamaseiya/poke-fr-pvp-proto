// E2E：オンラインバトル レジューム（同端末・同ブラウザの リロード → ロビー復帰）
// ============================================================
// 実サーバー（3001 / 8001）を一切起動しない状態で、モックサーバー経由で
// レジューム機能を検証する。
//   1. CPU対戦のリロード → ルームコード入力復帰：直前ターンの演出を
//      再再生せず TURN 2/6 から継続（localStorage にセッション保存）
//   2. PVP のチーム登録後のリロード → ロビー復帰：登録済みチームのため
//      「パーティを とうろくする」ボタンではなく待機メッセージ表示
//   3. 存在しないルーム（404）の復帰：エラー表示 ＋ localStorage からセッション削除
//   4. バトル画面の「もどる」（明示的な離脱）：localStorage からセッション削除
// モックサーバーと Vite は playwright.config.js の webServer により自動起動される。

import { test, expect } from "@playwright/test";

const BATTLE_BASE = "http://127.0.0.1:13001";

const SESSION_KEY = "pokemon_battle_online_sessions";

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

// localStorage のセッション（{ [roomCode]: { player, savedAt } }）を読む
function readSessions(page) {
  return page.evaluate((key) => {
    try {
      return JSON.parse(window.localStorage.getItem(key) ?? "{}");
    } catch (e) {
      return {};
    }
  }, SESSION_KEY);
}

// CPUルーム作成 → パーティ（6体）登録 → オンラインバトル画面到達（TURN 1/6）
async function createCpuRoomWithTeam(page) {
  await page.getByRole("button", { name: "CPUと たいせん" }).click();
  await page.getByText("パーティを とうろくする").click();
  await expect(page.locator(".pokemon-card").first()).toBeVisible();
  for (let i = 0; i < 6; i++) {
    await page.locator(".pokemon-card").nth(i).click();
  }
  await page.getByRole("button", { name: "これで けつい！" }).click();
  await expect(page.locator(".battle-turn")).toContainText("TURN 1/6");
}

test.beforeEach(async ({ request }) => {
  // 各テストケース開始前にモック状態を初期化（ルームも roomCodeCounter も）
  await request.post(`${BATTLE_BASE}/__mock/reset`);
});

// TURN 2/6 まで進めるため固定ダメージ 10（KO なし）で 1 ターン分（約10秒）＋
// リロード・復帰の待ちを含む所要時間を緩和する
test.setTimeout(180_000);

test("CPU対戦のリロード → ルームコード入力復帰（演出再再生なし）", async ({
  page,
  request,
}) => {
  const pageErrors = trackPageErrors(page);

  // fixedDamage=10：ターン1で KO せず TURN 2/6 へ継続
  await request.post(`${BATTLE_BASE}/__mock/config`, {
    data: { fixedDamage: 10 },
  });

  await gotoCpuLobby(page);
  await createCpuRoomWithTeam(page);
  const code = (await page.locator(".online-room-code").innerText()).match(
    /\d{4}/,
  )[0];

  // ターン1：P1 選択 → OK → CPU 自動応答 → TURN 2/6
  const selectable = page.locator(".battle-card-selectable");
  await expect(selectable.first()).toBeVisible();
  await selectable.first().click();
  await expect(page.locator(".battle-confirm-ok")).toBeVisible();
  await page.locator(".battle-confirm-ok").click();
  await expect(page.locator(".battle-turn")).toContainText("TURN 2/6");

  // リロード → ロビー：セッションがあるため復帰ボタン表示
  await page.reload({ waitUntil: "networkidle" });
  await gotoLobby(page);
  await expect(
    page.getByRole("button", { name: /まえの ルーム/ }),
  ).toBeVisible();

  // ルームコード入力で復帰（「さんか する」押下でレジューム分岐）
  await page.locator(".lobby-code-input").fill(code);
  await page.getByRole("button", { name: "さんか する" }).click();

  // TURN 2/6 に復帰し、直前ターン（TURN 1）の演出は再再生されない：
  // 再再生されるなら約10秒以上カードが選択不可になるため 5秒以内に選択可能
  await expect(page.locator(".battle-turn")).toContainText("TURN 2/6");
  await expect(selectable.first()).toBeVisible({ timeout: 5_000 });

  expect(pageErrors).toEqual([]);
});

test("PVP チーム登録後のリロード → ロビーで待機メッセージ表示", async ({
  page,
}) => {
  const pageErrors = trackPageErrors(page);

  await gotoLobby(page);
  await page.getByRole("button", { name: "ルームを つくる（P1）" }).click();
  const code = (await page.locator(".lobby-room-code").innerText()).match(
    /\d{4}/,
  )[0];

  // パーティ登録 → 登録済み待機画面（あいての入室待ち）
  await page.getByText("パーティを とうろくする").click();
  await expect(page.locator(".pokemon-card").first()).toBeVisible();
  for (let i = 0; i < 6; i++) {
    await page.locator(".pokemon-card").nth(i).click();
  }
  await page.getByRole("button", { name: "これで けつい！" }).click();
  await expect(page.getByText(/ルームコード/)).toBeVisible();

  // リロード：ローカルの myTeam は null になる
  await page.reload({ waitUntil: "networkidle" });
  await gotoLobby(page);
  await page.locator(".lobby-code-input").fill(code);
  await page.getByRole("button", { name: "さんか する" }).click();

  // サーバーにチームが登録済みのため待機メッセージ表示（登録ボタンでない）
  await expect(page.getByText(/ルームコード/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "パーティを とうろくする" }),
  ).toBeHidden();

  expect(pageErrors).toEqual([]);
});

test("存在しないルーム（404）の復帰 → エラー表示 ＋ セッション削除", async ({
  page,
  request,
}) => {
  const pageErrors = trackPageErrors(page);

  await gotoCpuLobby(page);
  await page.getByRole("button", { name: "CPUと たいせん" }).click();
  const code = (await page.locator(".lobby-room-code").innerText()).match(
    /\d{4}/,
  )[0];

  // セッションが localStorage に保存されていること
  const before = await readSessions(page);
  expect(before[code]?.player).toBe("P1");

  // サーバー側のルームを削除（復帰時に 404 になる）
  await request.post(`${BATTLE_BASE}/__mock/reset`);
  await page.reload({ waitUntil: "networkidle" });
  await gotoLobby(page);
  await page.locator(".lobby-code-input").fill(code);
  await page.getByRole("button", { name: "さんか する" }).click();

  await expect(page.locator(".lobby-error")).toBeVisible();
  const errText = (await page.locator(".lobby-error").innerText()).trim();
  expect(errText).toContain("みつかりませんでした");

  // 404 で該当ルームのセッションが削除されていること
  const after = await readSessions(page);
  expect(after[code]).toBeUndefined();

  expect(pageErrors).toEqual([]);
});

test("バトル画面の「もどる」（明示的な離脱）→ セッション削除", async ({
  page,
}) => {
  const pageErrors = trackPageErrors(page);

  await gotoCpuLobby(page);
  await createCpuRoomWithTeam(page);
  const code = (await page.locator(".online-room-code").innerText()).match(
    /\d{4}/,
  )[0];

  const before = await readSessions(page);
  expect(before[code]?.player).toBe("P1");

  // バトル画面の「もどる」で離脱 → ロビー初期画面へ
  await page.locator(".battle-back").click();
  await expect(page.locator(".lobby-code-input")).toBeVisible();

  const after = await readSessions(page);
  expect(after[code]).toBeUndefined();

  expect(pageErrors).toEqual([]);
});
