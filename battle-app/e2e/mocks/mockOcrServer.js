// E2E モック OCR サーバー（ocr_server 互換）
// ============================================================
// ocr_server/app.py の仕様に準拠した軽量 HTTP モックサーバー。
// - Express + Node.js 標準モジュールのみ使用
// - ESM（package.json の "type": "module" に合わせる）
// - 決定論的：Math.random() 不使用
// - 実サーバー（ocr_server/**）への import 禁止

import express from "express";
import http from "node:http";
import { DEFAULT_OCR_RESPONSE } from "./mockData.js";

/**
 * Express アプリを生成して返す。
 * @returns {import("express").Express}
 */
export function createMockOcrServer() {
  const app = express();
  app.use(express.json());

  // モック設定（/__mock/config で変更可能）
  let mockConfig = {
    extractResponse: null,
    uprightResponse: null,
    forceErrorStatus: null,
    forceErrorMessage: null,
    delayMs: 0,
  };

  // 遅延ヘルパー
  const delay = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

  // GET /health
  app.get("/health", async (_req, res) => {
    await delay(mockConfig.delayMs);
    res.status(200).json({
      status: "ok",
      orient_model_loaded: true,
      ocr_jp_loaded: true,
      ocr_en_loaded: true,
      mock: true,
    });
  });

  // POST /extract
  app.post("/extract", async (req, res) => {
    await delay(mockConfig.delayMs);
    if (mockConfig.forceErrorStatus) {
      res.status(mockConfig.forceErrorStatus).json({
        error: mockConfig.forceErrorMessage || "mock forced error",
      });
      return;
    }
    const response = mockConfig.extractResponse || DEFAULT_OCR_RESPONSE;
    res.status(200).json(response);
  });

  // POST /ocr-upright
  app.post("/ocr-upright", async (_req, res) => {
    await delay(mockConfig.delayMs);
    if (mockConfig.forceErrorStatus) {
      res.status(mockConfig.forceErrorStatus).json({
        error: mockConfig.forceErrorMessage || "mock forced error",
      });
      return;
    }
    const response = mockConfig.uprightResponse || {
      texts: DEFAULT_OCR_RESPONSE.texts,
    };
    res.status(200).json(response);
  });

  // POST /__mock/config
  app.post("/__mock/config", (req, res) => {
    const body = req.body || {};
    if (body.extractResponse !== undefined) mockConfig.extractResponse = body.extractResponse;
    if (body.uprightResponse !== undefined) mockConfig.uprightResponse = body.uprightResponse;
    if (body.forceErrorStatus !== undefined) mockConfig.forceErrorStatus = body.forceErrorStatus;
    if (body.forceErrorMessage !== undefined) mockConfig.forceErrorMessage = body.forceErrorMessage;
    if (body.delayMs !== undefined) mockConfig.delayMs = body.delayMs;
    res.status(200).json({ ok: true });
  });

  // POST /__mock/reset
  app.post("/__mock/reset", (_req, res) => {
    mockConfig = {
      extractResponse: null,
      uprightResponse: null,
      forceErrorStatus: null,
      forceErrorMessage: null,
      delayMs: 0,
    };
    res.status(200).json({ ok: true });
  });

  return app;
}

/**
 * モック OCR サーバーを起動する。
 * @param {{ port?: number, host?: string }} [opts]
 * @returns {Promise<{ server: http.Server, port: number, url: string, close: () => Promise<void> }>}
 */
export async function startMockOcrServer({
  port = Number(process.env.MOCK_OCR_PORT || 18001),
  host = "127.0.0.1",
} = {}) {
  const app = createMockOcrServer();
  const server = http.createServer(app);

  await new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(port, host, resolve);
  });

  const url = `http://${host}:${port}`;
  return {
    server,
    port,
    url,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

// CLI 直接実行時
if (import.meta.url === `file://${process.argv[1]}`) {
  startMockOcrServer().then(({ url }) => {
    console.log(`[mock-ocr] listening on ${url}`);
    const shutdown = () => process.exit(0);
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  });
}
