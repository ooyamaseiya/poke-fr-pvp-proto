# 実装指示書：`@playwright/test` 形式への移行（UI Mode 対応）＋ README.md 更新

## 1. 目的とゴール

既存の素の Node.js スクリプト形式の E2E テストを、Playwright 公式テストランナー（`@playwright/test`）形式へ移行し、Dev Container 内から **Playwright UI Mode（Web UI）** でテストの実行・操作フローの視覚的確認・タイムトラベルデバッグを行えるようにする。
あわせて、`README.md` に UI Mode の使い方と `*.spec.js` 形式でのテスト作成手順を追記する。

## 2. 厳守ルール（制約事項）

- **アプリ本体・実サーバーは変更しない**: `battle-app/src/**`, `battle-app/server/**`, `ocr_server/**` は原則変更しないこと。
- **実サーバー非依存の維持**: `3001` / `8001` の実サーバーを起動しない状態で全テストが PASS すること。
- **ブラウザバージョンの整合**:
  - Dev Container 内の `/opt/ms-playwright` には事前インストール済みの Chromium がある。
  - `@playwright/test` をインストールする際は、`battle-app/package.json` の既存 `playwright` のバージョン（または `dockerfiles/webapp.Dockerfile` の `PLAYWRIGHT_VERSION`）と **完全一致するバージョン** を導入し、追加のブラウザダウンロードやバージョン不一致エラーを防ぐこと。
- **モック状態競合の防止**: `playwright.config.js` では必ず `fullyParallel: false`・`workers: 1` を設定すること（モックサーバーが単一インメモリ状態のため）。
- **既存テストとの共存**: 既存の `verify-flow.mjs` / `verify-fatigue.mjs` / `verify-p2-replace.mjs` などのルート直下スクリプトは削除せず残すこと。

---

## 3. 作業手順

### Step 1: 現状確認（実装前に必ず実施）

1. `battle-app/package.json` を読み込み、`playwright` / `@playwright/test` の有無・バージョン・既存 `scripts` を確認する。
2. `battle-app/e2e/` 配下のファイル一覧を確認し、変換対象となる既存の E2E テストファイル（例：`test-online-battle.mjs` や `test-online-cpu-battle.mjs` など）の内容を読み込む。
3. `battle-app/e2e/mocks/startMocks.js` と `mockBattleServer.js` を確認し、起動コマンド・ヘルスチェック URL（`http://127.0.0.1:13001/api/health` 等）・ポート番号・`/__mock/reset` / `/__mock/config` の仕様を確認する。
4. `dockerfiles/webapp.Dockerfile` と環境変数 `PLAYWRIGHT_BROWSERS_PATH` を確認し、インストール済み Chromium のバージョンを把握する。

---

### Step 2: `@playwright/test` の導入

1. `battle-app/package.json` に `@playwright/test` が未導入の場合、Step 1 で確認したバージョン（例：`1.52.0`）を指定して `devDependencies` へインストールする：
   ```bash
   cd battle-app && npm install -D @playwright/test@<確認したバージョン>
   ```
2. インストール後、`npx playwright --version` がエラーなく動作することを確認する。

---

### Step 3: `battle-app/playwright.config.js` の作成

ESM 形式で `battle-app/playwright.config.js` を新規作成する。以下の設定を必ず含めること。

- `testDir: './e2e'`
- `testMatch: '**/*.spec.js'`（既存の `.mjs` スクリプトを巻き込まないようにする）
- `fullyParallel: false`
- `workers: 1`
- `retries: 0`
- `timeout: 60_000`（バトル演出を含むシナリオが余裕を持って完了する時間）
- `reporter`: `[['list'], ['html', { open: 'never' }]]`
- `use`:
  - `baseURL: 'http://127.0.0.1:4174'`
  - `viewport: { width: 420, height: 900 }`
  - `trace: 'on-first-retry'`
  - `screenshot: 'only-on-failure'`
  - `launchOptions`: `{ args: ['--no-sandbox', '--disable-dev-shm-usage'] }`
    - ※ もし `/opt/ms-playwright` の標準解決で Chromium が見つからない場合のみ、既存のテストスクリプトと同様に `executablePath` を環境に応じて解決する。
- `webServer`（配列でモックサーバーと Vite を自動起動・自動終了）：
  1. モックサーバー：
     - `command: 'node e2e/mocks/startMocks.js'`
     - `url: 'http://127.0.0.1:13001/api/health'`
     - `reuseExistingServer: !process.env.CI`
     - `timeout: 15_000`
  2. Vite サーバー：
     - `command: 'npx vite --port 4174 --strictPort --host 127.0.0.1'`
     - `url: 'http://127.0.0.1:4174'`
     - `env: { ...process.env, API_PROXY_TARGET: 'http://127.0.0.1:13001' }`
     - `reuseExistingServer: !process.env.CI`
     - `timeout: 30_000`

---

### Step 4: 既存テストの `@playwright/test` 形式（`*.spec.js`）への変換

Step 1 で確認した `battle-app/e2e/` 配下のテスト（`test-online-battle.mjs` や `test-online-cpu-battle.mjs` 等）を、`@playwright/test` 形式の `*.spec.js`（例：`battle-app/e2e/online-battle.spec.js`）として作成・移行する。

#### 変換ルール

1. `import { test, expect } from '@playwright/test';` を使用する。
2. `startAllMocks()` / `spawn('npx', ['vite', ...])` / `chromium.launch()` / `browser.close()` の自前起動・終了コードはすべて削除し、`playwright.config.js` の `webServer` と `page` フィクスチャに委譲する。
3. `page.goto('/')` のように `baseURL` からの相対パスを使用する。
4. `test.beforeEach(async ({ request }) => { ... })` で `POST http://127.0.0.1:13001/__mock/reset`（および必要なら `18001/__mock/reset`）を呼び出し、各テストケース開始前にモック状態を初期化する。
5. 各シナリオを独立した `test('シナリオ名', async ({ page, request }) => { ... })` に分割する（UI Mode の左ペインでシナリオ単位に選択・再実行できるようにするため）。
6. 独自の `check(name, cond)` ではなく、Playwright 標準の `await expect(locator).toBeVisible()` / `toHaveText()` / `toContainText()` 等を使用する（UI Mode 上でステップごとの待機・検証が可視化されるため）。
7. `page.on('pageerror', ...)` を監視し、各テストの最後で `expect(pageErrors).toEqual([])` を確認する。
8. 変換元となった `.mjs` ファイルは、重複管理を避けるため削除するか、既存の `npm run test:e2e:mock` が依存している場合のみ残すこと（`package.json` の scripts と整合させる）。

---

### Step 5: `package.json` と `.gitignore` の更新

1. `battle-app/package.json` の `scripts` に以下を追加・整理する：
   ```json
   "test:e2e": "playwright test",
   "test:e2e:ui": "playwright test --ui-host=0.0.0.0 --ui-port=8080",
   "test:e2e:report": "playwright show-report --host 0.0.0.0 --port 9323"
   ```
2. リポジトリルートの `.gitignore` に Playwright の出力ディレクトリが未登録であれば追記する：
   ```gitignore
   battle-app/test-results/
   battle-app/playwright-report/
   ```

---

### Step 6: `README.md` への追記・更新

リポジトリルートの `README.md` の E2E テスト（モックサーバー利用ガイド）セクションに、**`@playwright/test` 形式でのテスト実行・UI Mode での視覚的確認方法・新規 `*.spec.js` の作り方** を追記・更新する。

#### 必ず記載する項目

1. **Playwright UI Mode（Web UI）で視覚的に確認する方法**:
   - 起動コマンド：`cd battle-app && npm run test:e2e:ui`
   - ブラウザでのアクセス先：`http://localhost:8080`（VS Code の Dev Container ポートフォワーディング経由でホスト側ブラウザからそのまま開けること）
   - モックサーバーと Vite は `playwright.config.js` の `webServer` により自動起動されるため、事前の手動起動が不要であること
   - UI Mode 上でできること（テストごとの再生ボタン実行、各クリック操作の前後スナップショット確認、Network タブでのモック API 通信確認、Watch モード、Pick Locator）
2. **コマンドラインでの一括実行と HTML レポート確認**:
   - ヘッドレス実行：`cd battle-app && npm run test:e2e`
   - 実行結果レポート閲覧：`cd battle-app && npm run test:e2e:report`（`http://localhost:9323`）
3. **新しい E2E テスト（`*.spec.js`）の作成テンプレート**:
   - `battle-app/e2e/xxx.spec.js` の最小コード例（`test.beforeEach` での `request.post('http://127.0.0.1:13001/__mock/reset')`、`/__mock/config` での設定変更、`page.goto('/')`、`expect` による検証、`pageerror` 監視を含む）
4. **注意事項**:
   - モックサーバーの共有状態が競合しないよう `workers: 1`（直列実行）に設定していること。
   - ポート `8080` / `4174` / `13001` / `18001` が競合する場合の対処法。

---

## 4. 完了条件（受け入れ基準）

以下をすべて実行・確認し、結果を報告すること。

1. 実サーバー（`3001` / `8001`）を起動していない状態で、以下が全テスト PASS すること：
   ```bash
   cd battle-app && npm run test:e2e
   ```
2. UI Mode 起動コマンドがエラーなくリッスン開始できることを短時間起動（例：`timeout 5 npm run test:e2e:ui` 等、またはポート待受確認後に終了）で確認すること。
3. テスト終了後、Vite・モックサーバー・Chromium のプロセスが残留していないこと。
4. `README.md` のマークダウン構文が崩れておらず、記載したコマンド・ファイルパスが実装と一致していること。
