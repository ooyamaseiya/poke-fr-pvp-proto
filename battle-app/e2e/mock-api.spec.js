// E2E：モックサーバー API 契約テスト（@playwright/test 版）
// ============================================================
// 元：battle-app/e2e/verify-mock-e2e.mjs §3（モック API 単体チェック）。
// 実サーバー（3001 / 8001）を一切起動しない状態で、モックサーバーの
// 各エンドポイントと /__mock/config ・ /__mock/reset の仕様が期待通り
// であることを request フィクスチャ（APIRequestContext）で検証する。
//   - OCR:    GET /health ・ POST /extract ・ POST /ocr-upright
//   - Battle: GET /api/health ・ GET /api/pokemons ・ GET /api/moves
//   - エラー注入（forceErrors）→ 強制 500 → reset で正常復帰
//   - isPlayer バグ修正の回帰（不正 player "P3" → 400）
// モックサーバーと Vite は playwright.config.js の webServer により自動起動される。

import { test, expect } from "@playwright/test";

const OCR_BASE = "http://127.0.0.1:18001";
const BATTLE_BASE = "http://127.0.0.1:13001";

test.beforeEach(async ({ request }) => {
  // 各テストケース開始前にモック状態を初期化（Battle / OCR 双方）
  await request.post(`${BATTLE_BASE}/__mock/reset`);
  await request.post(`${OCR_BASE}/__mock/reset`);
});

// ---------------------------------------------------------------------------
// OCR モックサーバー
// ---------------------------------------------------------------------------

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

test("OCR /ocr-upright", async ({ request }) => {
  const res = await request.post(`${OCR_BASE}/ocr-upright`);
  expect(res.status()).toBe(200);
  const data = await res.json();
  expect(Array.isArray(data.texts)).toBe(true);
  expect(data.texts.length).toBeGreaterThan(0);
});

// ---------------------------------------------------------------------------
// Battle モックサーバー
// ---------------------------------------------------------------------------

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

test("Battle /api/moves（技マスタ：配列かつ必須プロパティ）", async ({ request }) => {
  const res = await request.get(`${BATTLE_BASE}/api/moves`);
  expect(res.status()).toBe(200);
  const data = await res.json();
  expect(Array.isArray(data)).toBe(true);
  expect(data.length).toBeGreaterThan(0);
  // moveApi.js が期待するスキーマの網羅性確認
  for (const m of data) {
    expect(typeof m.name).toBe("string");
    expect(m.name.trim().length).toBeGreaterThan(0);
    expect(typeof m.fxColorType).toBe("string");
    expect(Array.isArray(m.fxLayers)).toBe(true);
    expect(m.fxLayers.every((l) => typeof l === "string" && l.trim() !== "")).toBe(true);
    expect(typeof m.fxDurationMs).toBe("number");
    expect(typeof m.sfxAttackId).toBe("string");
    expect(typeof m.sfxHitId).toBe("string");
  }
  // レイヤー演出の検証に使う必須技（POKEMON_MASTER の moveName 由来）
  expect(data.some((m) => m.name === "れいとうビーム")).toBe(true);
  expect(data.some((m) => m.name === "ふぶき")).toBe(true);
});

// ---------------------------------------------------------------------------
// /__mock/config によるエラー注入 → reset で正常復帰
// ---------------------------------------------------------------------------

test("forceErrors POST /api/recognize-pick → 500 → reset で正常復帰", async ({ request }) => {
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

test("forceErrors GET /api/moves → 500 → reset で正常復帰", async ({ request }) => {
  const configRes = await request.post(`${BATTLE_BASE}/__mock/config`, {
    data: {
      forceErrors: {
        "GET /api/moves": { status: 500, body: { error: "mock forced 500" } },
      },
    },
  });
  expect(configRes.status()).toBe(200);

  const forcedRes = await request.get(`${BATTLE_BASE}/api/moves`);
  expect(forcedRes.status()).toBe(500);
  expect((await forcedRes.json()).error).toBe("mock forced 500");

  const resetRes = await request.post(`${BATTLE_BASE}/__mock/reset`);
  expect(resetRes.status()).toBe(200);

  const normalRes = await request.get(`${BATTLE_BASE}/api/moves`);
  expect(normalRes.status()).toBe(200);
  expect(Array.isArray(await normalRes.json())).toBe(true);
});

// ---------------------------------------------------------------------------
// isPlayer バグ修正の回帰テスト（不正 player "P3" → 400）
// ---------------------------------------------------------------------------

test("不正 player（P3）で POST /api/rooms/:code/team → 400", async ({ request }) => {
  const createRes = await request.post(`${BATTLE_BASE}/api/rooms`);
  expect(createRes.status()).toBe(201);
  const { roomCode } = await createRes.json();
  expect(roomCode).toMatch(/^\d{4}$/);

  const teamRes = await request.post(`${BATTLE_BASE}/api/rooms/${roomCode}/team`, {
    data: { player: "P3", team: [] },
  });
  expect(teamRes.status()).toBe(400);
});

test("不正 player（P3）で POST /api/rooms/:code/select → 400", async ({ request }) => {
  const createRes = await request.post(`${BATTLE_BASE}/api/rooms`);
  expect(createRes.status()).toBe(201);
  const { roomCode } = await createRes.json();

  const selectRes = await request.post(`${BATTLE_BASE}/api/rooms/${roomCode}/select`, {
    data: { player: "P3", index: 0 },
  });
  expect(selectRes.status()).toBe(400);
});
