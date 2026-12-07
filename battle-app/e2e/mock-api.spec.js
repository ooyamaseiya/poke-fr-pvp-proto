// E2E：モックサーバー API 疎通確認（@playwright/test 版）
// ============================================================
// 元：battle-app/e2e/verify-mock-e2e.mjs §3（モック API 単体チェック）。
// 実サーバー（3001 / 8001）を一切起動しない状態で、モックサーバーの
// 基本エンドポイントと /__mock/config ・ /__mock/reset の仕様が
// 期待通りであることを request フィクスチャ（APIRequestContext）で検証する。
// モックサーバーと Vite は playwright.config.js の webServer により自動起動される。

import { test, expect } from "@playwright/test";

const OCR_BASE = "http://127.0.0.1:18001";
const BATTLE_BASE = "http://127.0.0.1:13001";

test.beforeEach(async ({ request }) => {
  // 各テストケース開始前にモック状態を初期化
  await request.post(`${BATTLE_BASE}/__mock/reset`);
  await request.post(`${OCR_BASE}/__mock/reset`);
});

test("OCR /health", async ({ request }) => {
  const res = await request.get(`${OCR_BASE}/health`);
  expect(res.status()).toBe(200);
  const data = await res.json();
  expect(data.status).toBe("ok");
  expect(data.mock).toBe(true);
});

test("OCR /extract", async ({ request }) => {
  const res = await request.post(`${OCR_BASE}/extract`);
  expect(res.status()).toBe(200);
  const data = await res.json();
  expect(data.orientation).toBeDefined();
  expect(Array.isArray(data.texts)).toBe(true);
});

test("Battle /api/health", async ({ request }) => {
  const res = await request.get(`${BATTLE_BASE}/api/health`);
  expect(res.status()).toBe(200);
  const data = await res.json();
  expect(data.status).toBe("ok");
  expect(data.mock).toBe(true);
});

test("Battle /api/pokemons", async ({ request }) => {
  const res = await request.get(`${BATTLE_BASE}/api/pokemons`);
  expect(res.status()).toBe(200);
  const data = await res.json();
  expect(Array.isArray(data)).toBe(true);
  expect(data.length).toBeGreaterThanOrEqual(6);
});

test("config でエラー注入 → 強制 500 → reset で正常復帰", async ({ request }) => {
  // /api/recognize-pick が 500 を返すようにする
  const configRes = await request.post(`${BATTLE_BASE}/__mock/config`, {
    data: {
      forceErrors: {
        "POST /api/recognize-pick": { status: 500, body: { error: "mock error" } },
      },
    },
  });
  expect(configRes.status()).toBe(200);

  const forcedRes = await request.post(`${BATTLE_BASE}/api/recognize-pick`);
  expect(forcedRes.status()).toBe(500);
  expect((await forcedRes.json()).error).toBe("mock error");

  const resetRes = await request.post(`${BATTLE_BASE}/__mock/reset`);
  expect(resetRes.status()).toBe(200);

  // リセット後：正常復帰
  const normalRes = await request.post(`${BATTLE_BASE}/api/recognize-pick`);
  expect(normalRes.status()).toBe(200);
});
