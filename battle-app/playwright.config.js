// Playwright 公式テストランナー設定（@playwright/test 版 E2E）
// ============================================================
// - 実サーバー（3001 / 8001）を一切起動しない。
//   webServer によりモックサーバー（13001 / 18001）と Vite（4174）を
//   テスト実行時に自動起動し、終了時に自動停止する。
// - モックサーバーは単一インメモリ状態のため、並列実行による
//   モック状態競合を防ぐ（fullyParallel: false / workers: 1）。
// - ESM（package.json の "type": "module" に合わせる）

import { defineConfig } from "@playwright/test";

// Dev Container の /opt/ms-playwright には既存スクリプト
// （verify-mock-e2e.mjs / test-online-cpu-battle.mjs）と同一の
// chromium-1254 が事前インストール済み。追加ダウンロードを防ぐため
// executablePath を固定する。ローカルビルドがある場合は
// PLAYWRIGHT_CHROMIUM_PATH 環境変数で上書き可能。
const CHROMIUM_PATH =
  process.env.PLAYWRIGHT_CHROMIUM_PATH ||
  "/opt/ms-playwright/chromium-1254/chrome-linux64/chrome";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.js",
  // 手動用ファイル（_screenshot-confirm.spec.js 等）は自動スイートに巻き込まない
  testIgnore: ["**/_*.spec.js"],
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: "http://127.0.0.1:4174",
    viewport: { width: 420, height: 900 },
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    launchOptions: {
      executablePath: CHROMIUM_PATH,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    },
  },
  webServer: [
    {
      command: "node e2e/mocks/startMocks.js",
      url: "http://127.0.0.1:13001/api/health",
      reuseExistingServer: !process.env.CI,
      timeout: 15_000,
    },
    {
      command: "npx vite --port 4174 --strictPort --host 127.0.0.1",
      url: "http://127.0.0.1:4174",
      env: { ...process.env, API_PROXY_TARGET: "http://127.0.0.1:13001" },
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
  ],
});
