# フレンダピック認識＆バトルエントリーシステム

カメラでフレンダピックの裏面を読み取り、ブラウザ側 ONNX モデルでの自動検出・サーバー側での向き補正＆日本語/英語ハイブリッド OCR・SQLite DB の複合ファジー検索を経て、ゲームのチームへ自動登録できる Web アプリケーションです。

---

## 1. システム構成（3プロセス構成）

本システムは以下の 3 つのサーバーを連携させて動作します。

| コンポーネント            | 技術スタック                         |    ポート     | 主な役割                                                                    |
| :------------------------ | :----------------------------------- | :-----------: | :-------------------------------------------------------------------------- |
| **フロントエンド**        | React (Vite) / `onnxruntime-web`     | `5173` (既定) | カメラ映像表示、ブラウザ側ピック検出、高解像度クロップ、ゲーム画面          |
| **バックエンド API & DB** | Node.js (Express) / SQLite           |    `3001`     | ピック認識API、ポケモンDB管理、複合ファジー検索、**管理者コンソール配信**   |
| **Python 推論 API**       | FastAPI / `onnxruntime` / `RapidOCR` |    `8001`     | 向き判定 ONNX（正立補正）、RapidOCR（英語・日本語並列ハイブリッド文字抽出） |

---

## 2. 事前準備（ONNX モデルの配置）

起動前に、学習済みの 2 つの ONNX モデルを以下の所定パスへ配置してください。

```text
プロジェクトルート/
├── public/
│   └── models/
│       └── pick_detector.onnx         # ブラウザ用：ピック裏面検出モデル（224x224）
└── ocr_server/
    └── models/
        └── frienda_orient_cls.onnx    # サーバー用：4方向向き判定モデル（224x224）
```

---

## 3. 初回セットアップ

### ① Node.js パッケージのインストール（フロントエンド & Express）

プロジェクトルートで実行します。

```bash
npm install
```

### ② Python パッケージのインストール（OCR サーバー）

Python 環境（仮想環境推奨）で `ocr_server` の依存パッケージをインストールします。

```bash
pip install -r ocr_server/requirements.txt
```

### ③ 環境変数ファイル（`.env`）の作成

プロジェクトルートにある `.env.example` をコピーして `.env` を作成します。

```bash
cp .env.example .env
```

主な設定項目（デフォルト値）：

```env
PORT=3001
OCR_SERVER_URL=http://127.0.0.1:8001
MOCK_EXTRACT=false
```

※ Python OCR サーバーを起動せずにフロントエンド〜DB登録の疎通テストだけを行いたい場合は、`MOCK_EXTRACT=true` に変更してください。

---

## 4. アプリ本体の起動手順

3 つのターミナルを開き、以下の順番で起動します。

### ターミナル 1：Python 推論 API サーバーの起動（ポート 8001）

```bash
cd ocr_server
uvicorn app:app --host 127.0.0.1 --port 8001
```

- **起動確認：** ブラウザまたは curl で `http://127.0.0.1:8001/health` にアクセスし、`orient_model_loaded: true` / `ocr_jp_loaded: true` / `ocr_en_loaded: true` であることを確認します。

### ターミナル 2：Express バックエンドサーバーの起動（ポート 3001）

プロジェクトルートで実行します。

```bash
npm run server
```

- **起動確認：** `http://localhost:3001/api/health` にアクセスし、`{"status": "ok", ...}` が返ることを確認します。

### ターミナル 3：Vite フロントエンドの起動

プロジェクトルートで実行します。

```bash
npm run dev
```

- ターミナルに表示された URL（例：`http://localhost:5173`）をブラウザ（またはスマホ）で開いてアプリを利用します。

---

## 5. 管理者コンソール（GUI）の起動と使い方

ポケモン DB（SQLite）の登録・編集・削除をブラウザから GUI で行うことができます。

### 起動方法

1. **ターミナル 2（`npm run server`）** を起動します。
   - ※画像からのスペック自動取得機能を使う場合は、**ターミナル 1（Python 推論 API サーバー）** も起動しておきます。
2. ブラウザで以下の URL にアクセスします。
   - **URL：** `http://localhost:3001/admin`

### 主な機能

- **正立画像からのスペック自動取得：**
  - 正立状態のピック画像をアップロードして「スペックを自動取得」を押すと、RapidOCR（英語・日本語ハイブリッド）で名前・HP・技名の候補を自動入力します。
  - OCR の生テキスト結果も横に表示されるため、目視で確認・修正してから「DBに登録 / 更新」を押して保存できます。
- **完全手動登録：**
  - 画像を使わず（Python OCR サーバー未起動の状態でも）、フォームへ直接入力して DB へ登録できます。
- **一覧の検索・編集・削除：**
  - 右側の一覧からリアルタイム絞り込み検索、既存データのフォームへの読み込み（編集）、レコードの削除が行えます。

---

## 6. 単体テスト・動作確認コマンド

### DB・複合ファジー検索の単体テスト

```bash
# 基本的なDB初期化・検索テスト
node server/db/testDb.js

# OCR texts配列（誤読・ノイズ・英語/日本語混在）からの複合ファジー検索テスト
node server/db/testOcrSearch.js
```

### Python 推論 API サーバーの単体テスト

Python サーバー（ポート 8001）を起動した状態で、手元のピック画像を渡してテストできます。

```bash
python ocr_server/test_extract.py path/to/sample_pick.jpg
```

---

## 7. トラブルシューティング

- **カメラ読み取り時に `HTTP 404 (Not Found)` が出る**
  - Express サーバー（`npm run server`）が起動しているか確認してください。
- **`HTTP 503 (Service Unavailable)` が出る**
  - Python 推論 API サーバー（ポート `8001`）が起動しているか確認してください。
  - `ocr_server/models/frienda_orient_cls.onnx` が正しく配置されているか確認し、配置後に Python サーバーを再起動してください。
- **ブラウザで自動検出がオフになる**
  - `public/models/pick_detector.onnx` が配置されているか確認してください（未配置時でも「しゅどうで さつえい」ボタンから撮影・認識が可能です）。

---

## 8. BGM の設定方法（任意）

ゲームのフェーズごとに BGM が自動切り替え再生されます。著作権フリーの音源を以下のように配置するだけで動作します。

### 配置先ディレクトリ

`public/bgm/`

### 対応ファイル形式

`.mp3` または `.wav`（両方ある場合は `.mp3` が優先されます）

### ファイル名一覧

| ファイル名（`.mp3` または `.wav`） | 再生されるフェーズ                     | ループ |
| :--------------------------------- | :------------------------------------- | :----: |
| `title.mp3` / `title.wav`          | タイトル・ロビー・ポケモン選択画面     |  あり  |
| `battle.mp3` / `battle.wav`        | バトル中（オフライン・オンライン共通） |  あり  |
| `victory.mp3` / `victory.wav`      | 試合終了（勝利時）                     |  なし  |
| `defeat.mp3` / `defeat.wav`        | 試合終了（敗北・引き分け時）           |  なし  |

### 注意事項

- ファイルが配置されていないフェーズは**無音で動作し、エラーにはなりません**。
- 著作権フリーの音源をご自身で配置してご利用ください。
- BGM の ON/OFF はバトル画面ヘッダーの `🎵 BGM: ON` / `🔇 BGM: OFF` ボタンで切り替えできます。
- 設定は `localStorage` に保存されるため、次回以降のアクセスでも保持されます。

---

## 9. E2E テスト（モックサーバー利用ガイド）

実サーバー（`battle-app/server`・`ocr_server`・SQLite・ONNX・PokeAPI）を**一切起動せずに**、決定論的かつ高速に E2E テストを実行できる仕組みです。モックサーバーは Node.js（Express）だけで実装されており、Python・SQLite・外部 API に一切依存しません。

> §9 は素の Node.js スクリプト（`*.mjs`）形式の説明です。Playwright 公式テストランナー（`@playwright/test`）形式への移行版と **Playwright UI Mode（Web UI）** の使い方は **§10** を参照してください。

### 9.1 概要・構成

| ファイル                                   | 役割                                                             | デフォルトポート | 環境変数           |
| :----------------------------------------- | :--------------------------------------------------------------- | :--------------: | :----------------- |
| `battle-app/e2e/mocks/mockBattleServer.js` | `battle-app/server` 互換モック（ルーム・認識・管理 API）         |     `13001`      | `MOCK_SERVER_PORT` |
| `battle-app/e2e/mocks/mockOcrServer.js`    | `ocr_server` 互換モック（`/health`・`/extract`・`/ocr-upright`） |     `18001`      | `MOCK_OCR_PORT`    |
| `battle-app/e2e/mocks/startMocks.js`       | 両モックサーバーの一括起動ユーティリティ（`startAllMocks()`）    |        —         | —                  |
| `battle-app/e2e/mocks/mockData.js`         | テスト用固定ポケモンデータ・初期レスポンス定義                   |        —         | —                  |
| `battle-app/e2e/verify-mock-e2e.mjs`       | 疎通確認サンプル（Playwright E2E）                               |        —         | —                  |

**`API_PROXY_TARGET` によるプロキシ切り替え：**
`battle-app/vite.config.js` では環境変数 `API_PROXY_TARGET` を読み取り、未指定時は従来どおり `http://localhost:3001`（実サーバー）へ `/api` をプロキシします。モックサーバーを利用する場合は `API_PROXY_TARGET=http://127.0.0.1:13001` を指定して Vite を起動することで、フロントエンドの API 通信がモックサーバーへ転送されます。`vite dev` と `vite preview` の両方に適用されます。

### 9.2 クイックスタート（既存テストの実行方法）

実サーバーを起動**しない**状態で以下を実行します。

```bash
# E2E テストの一括実行（モックサーバー自動起動 → Playwright ブラウザ E2E → 自動終了）
cd battle-app && npm run test:e2e:mock
```

モックサーバーのみ手動起動して開発・デバッグする場合：

```bash
# ターミナル 1：モックサーバー起動（Ctrl+C で停止）
cd battle-app && npm run mock:servers

# ターミナル 2：フロントエンドをモックサーバーへ接続して起動
cd battle-app && API_PROXY_TARGET=http://127.0.0.1:13001 npm run dev
```

### 9.3 新しい E2E テストの作り方（最小テンプレート）

新しいテストファイル（例：`battle-app/e2e/test-xxx.mjs`）を作成する場合は、以下のテンプレートを使用します。

```javascript
// battle-app/e2e/test-xxx.mjs
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { startAllMocks } from "./mocks/startMocks.js";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BATTLE_APP_DIR = path.resolve(__dirname, "..");

const VITE_PORT = 4174;
const VITE_BASE = `http://127.0.0.1:${VITE_PORT}`;
const BATTLE_BASE = "http://127.0.0.1:13001";
const OCR_BASE = "http://127.0.0.1:18001";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 1. モックサーバー起動（プロセス内）
const mocks = await startAllMocks({
  ocrPort: 18001,
  battlePort: 13001,
});

let viteServer = null;
let browser = null;
const errors = [];
let pass = 0;
let fail = 0;
function check(name, cond) {
  if (cond) {
    pass++;
    console.log(`PASS: ${name}`);
  } else {
    fail++;
    console.log(`FAIL: ${name}`);
  }
}

try {
  // 2. Vite preview 起動（API_PROXY_TARGET でモックへ転送）
  viteServer = spawn(
    "npx",
    [
      "vite",
      "preview",
      "--port",
      String(VITE_PORT),
      "--strictPort",
      "--host",
      "127.0.0.1",
    ],
    {
      cwd: BATTLE_APP_DIR,
      stdio: "ignore",
      env: { ...process.env, CI: "1", API_PROXY_TARGET: BATTLE_BASE },
    },
  );

  // Vite 起動待ち
  for (let i = 0; i < 30; i++) {
    try {
      if ((await fetch(VITE_BASE)).ok) break;
    } catch {}
    await sleep(500);
  }

  // 3. 各テストケース前の状態リセット
  await fetch(`${BATTLE_BASE}/__mock/reset`, { method: "POST" });
  await fetch(`${OCR_BASE}/__mock/reset`, { method: "POST" });

  // 4. Playwright ブラウザ起動
  browser = await chromium.launch({
    executablePath:
      process.env.PLAYWRIGHT_CHROMIUM_PATH ||
      "/opt/ms-playwright/chromium-1254/chrome-linux64/chrome",
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().includes("Failed to load resource")) {
      errors.push(`console.error: ${m.text()}`);
    }
  });

  // 5. ここにテストケースを書く
  await page.goto(VITE_BASE, { waitUntil: "networkidle" });
  // ... アサーション ...

  console.log(`\n=== RESULT: ${pass} passed, ${fail} failed ===`);
  if (errors.length) {
    errors.forEach((e) => console.log("  " + e));
    fail++;
  }
} finally {
  // 6. ブラウザ・Vite・モックサーバーを確実に終了
  if (browser) await browser.close().catch(() => {});
  if (viteServer) {
    try {
      viteServer.kill();
    } catch {}
  }
  await mocks.close().catch(() => {});
  await sleep(300);
}

process.exit(fail === 0 ? 0 : 1);
```

### 9.4 モック制御 API の使い方（異常系・条件分岐テスト）

テストシナリオごとにモックの挙動を切り替えます。

**状態リセット**（各テストケース前に必ず実行）：

```javascript
await fetch("http://127.0.0.1:13001/__mock/reset", { method: "POST" });
await fetch("http://127.0.0.1:18001/__mock/reset", { method: "POST" });
```

**固定ダメージの変更**（1 ターンでひんし→`REPLACE`、決着→`RESULT` を発生）：

```javascript
// 180 HP のポケモンが 1 ターンで倒れる（180 + α ダメージ）
await fetch("http://127.0.0.1:13001/__mock/config", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ fixedDamage: 200 }),
});
```

**エラー応答の強制注入**（`500` / `404` / `409` 等を返してエラー UI を検証）：

```javascript
// /api/recognize-pick が 500 を返すようにする
await fetch("http://127.0.0.1:13001/__mock/config", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    forceErrors: {
      "POST /api/recognize-pick": {
        status: 500,
        body: { error: "mock error" },
      },
    },
  }),
});

// ルーム作成が 409（満員）を返すようにする
await fetch("http://127.0.0.1:13001/__mock/config", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    forceErrors: {
      "POST /api/rooms": {
        status: 409,
        body: { error: "このルームは満員です" },
      },
    },
  }),
});
```

**ピック認識・OCR 応答の差し替え**：

```javascript
// /api/recognize-pick の返却値を上書き
await fetch("http://127.0.0.1:13001/__mock/config", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    recognizeResponse: {
      pokemonId: null,
      name: "",
      confidence: 0,
      pokemon: null,
      orientation: {
        predicted_class: 0,
        confidence: 1.0,
        fallback_used: false,
      },
      extractedTexts: [],
      isMock: true,
    },
  }),
});

// OCR /extract の返却値を上書き
await fetch("http://127.0.0.1:18001/__mock/config", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    extractResponse: {
      orientation: { predicted_class: 2, confidence: 0.5, fallback_used: true },
      texts: [{ text: "ノイズ", score: 0.3, lang: "jp" }],
    },
  }),
});
```

**通信遅延の再現**（ローディング表示の検証）：

```javascript
// 全エンドポイントに 2000ms の遅延を追加
await fetch("http://127.0.0.1:13001/__mock/config", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ delayMs: 2000 }),
});
```

### 9.5 テスト作成時の前提（モックの決定論的ルール）

テストのアサーションを書く際に知っておくべき固定仕様：

- **ルームコード**：`1001` から連番で採番（`POST /__mock/reset` で `1001` にリセット）
- **ダメージ**：乱数なしの固定値（デフォルト `50`、`fixedDamage` で変更可能）。相手生存ポケモン**全員**に与える（全体攻撃）
- **先攻判定**：`spd` が高い側が先攻。同速の場合は**常に `P1` 先攻**（`isTie: true`）
- **疲労**：攻撃したポケモンは `fatigueTurns = 2`、それ以外は `-1`（下限 `0`）。全員疲労なら最小値を差し引く詰み防止
- **CPU モード（`mode: "cpu"`）**：
  - P2（CPU）はルーム作成時点で即入室し、`MOCK_POKEMONS` の先頭 6 体をパーティとして自動編成
  - P1 の選択直後に、CPU は**先頭の生存・非疲労ポケモン**を自動選択し、即座にターン解決
  - ひんし発生時は**控え先頭**から自動交代（複数体同時ダウン対応）
- **勝敗判定**：KO 数 → 残り HP 合計 → 引き分け（`DRAW`）の優先順位

### 9.6 トラブルシューティング

| 症状                                      | 対処法                                                                                                                           |
| :---------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------- |
| **ポート競合（`EADDRINUSE`）**            | 環境変数でポートを変更：`MOCK_SERVER_PORT=13002 npm run mock:servers` / `MOCK_OCR_PORT=18002 npm run mock:servers`               |
| **テスト途中で落ちた場合のプロセス残留**  | 必ず `try / finally` で `browser.close()`・`viteServer.kill()`・`mocks.close()` を実行すること。テンプレート（§9.3）に包含済み   |
| **本番起動時の動作**                      | `API_PROXY_TARGET` を指定しなければ、従来どおり実サーバー（`http://localhost:3001`）に接続されます。モックサーバーは起動不要です |
| **Playwright の Chromium が見つからない** | `PLAYWRIGHT_CHROMIUM_PATH` 環境変数でパスを指定：`PLAYWRIGHT_CHROMIUM_PATH=/path/to/chrome npm run test:e2e:mock`                |

---

## 10. `@playwright/test` による E2E テスト（Playwright UI Mode）

§9 の素の Node.js スクリプトに加えて、E2E テストは Playwright 公式テストランナー（`@playwright/test`）形式へも移行しています。Dev Container 内から **Playwright UI Mode（Web UI）** でテストの実行・操作フローの視覚的確認・タイムトラベルデバッグが可能です。モックサーバーと Vite は `battle-app/playwright.config.js` の `webServer` によって自動起動・自動終了されるため、**事前の手動起動が不要**です。

### 10.1 ファイル構成

| ファイル                                   | 役割                                                                                      |
| :----------------------------------------- | :---------------------------------------------------------------------------------------- |
| `battle-app/playwright.config.js`          | Playwright 設定（`webServer` でモックサーバー＋Vite を自動起動、`workers: 1` の直列実行） |
| `battle-app/e2e/mock-api.spec.js`          | モックサーバー API 疎通テスト（`verify-mock-e2e.mjs` §3 の変換）                          |
| `battle-app/e2e/online-battle.spec.js`     | オンライン対戦 UI フロウテスト（`verify-mock-e2e.mjs` §4 の変換）                         |
| `battle-app/e2e/online-cpu-battle.spec.js` | CPU 対戦完走・再戦・ロビー異常系（`test-online-cpu-battle.mjs` の変換）                   |

### 10.2 コマンドラインでの一括実行と HTML レポート

```bash
# ヘッドレス実行（モックサーバー＋Vite 自動起動 → テスト実行 → 自動終了）
cd battle-app && npm run test:e2e

# 実行結果レポート閲覧（http://localhost:9323）
cd battle-app && npm run test:e2e:report
```

### 10.3 Playwright UI Mode（Web UI）での視覚的確認

```bash
cd battle-app && npm run test:e2e:ui
```

- **ブラウザでのアクセス先：** `http://localhost:8080`（VS Code の Dev Container ポートフォワーディング経由で、ホスト側ブラウザからそのまま開けます）
- モックサーバー（`13001` / `18001`）と Vite（`4174`）は `playwright.config.js` の `webServer` により自動起動されるため、事前の手動起動が不要です
- UI Mode 上でできること：
  - **テストごとの実行ボタン：** 左ペインでシナリオ単位（例：「CPU対戦 1試合完走 → リザルト → 再戦」）にテストを選択し、単独・再実行できます
  - **各操作の前後スナップショット：** 各クリック・入力の前後の DOM スナップショットを時系列で視覚的に確認できます
  - **Network タブ：** `POST /api/rooms`・`POST /__mock/reset` 等のモック API 通信をリクエスト単位で確認できます
  - **Watch モード：** ブラウザ内の状態（`localStorage`・クッキー等）を観測できます
  - **Pick Locator：** 画面上の要素を直接選択して locator を生成できます（新規テスト作成に便利）
  - **タイムトラベルデバッグ：** 任意のスナップショットからページ・Network・Console の状態を再現できます

### 10.4 新しい E2E テスト（`*.spec.js`）の作成テンプレート

`battle-app/e2e/xxx.spec.js` を作成します（`testMatch: '**/*.spec.js'` に合致するファイルのみがテスト対象になります）。

```javascript
// battle-app/e2e/xxx.spec.js
import { test, expect } from "@playwright/test";

const BATTLE_BASE = "http://127.0.0.1:13001";
const OCR_BASE = "http://127.0.0.1:18001";

test.beforeEach(async ({ request }) => {
  // 各テストケース開始前にモック状態を初期化
  await request.post(`${BATTLE_BASE}/__mock/reset`);
  await request.post(`${OCR_BASE}/__mock/reset`);
});

test("サンプルシナリオ", async ({ page, request }) => {
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));

  // 必要なら /__mock/config でモック設定を変更
  // 例：await request.post(`${BATTLE_BASE}/__mock/config`, { data: { fixedDamage: 200 } });

  // タイトル画面を開く（baseURL: http://127.0.0.1:4174 の相対パス）
  await page.goto("/", { waitUntil: "networkidle" });

  // expect による検証（UI Mode 上でステップごとの待機・検証が可視化される）
  await expect(page.getByText("POKE BATTLE")).toBeVisible();

  // JS 未捕捉例外が 0 件であることを確認
  expect(pageErrors).toEqual([]);
});
```

- モック・Vite の起動/終了は `webServer` に委譲されるため、テスト内では自前の `spawn` / `chromium.launch()` を書かないでください
- 各シナリオを独立した `test('シナリオ名', ...)` に分割すると、UI Mode の左ペインでシナリオ単位に選択・再実行できます

### 10.5 注意事項

- **直列実行（`workers: 1`）：** モックサーバーの状態が単一インメモリ状態のため、並列実行するとテスト間でモック状態が競合します。`playwright.config.js` では `fullyParallel: false` / `workers: 1` / `retries: 0` に固定しています
- **ポート競合（`EADDRINUSE`）の対処：**

  |      ポート       | 競合原因                   | 対処法                                                                                                                             |
  | :---------------: | :------------------------- | :--------------------------------------------------------------------------------------------------------------------------------- |
  |      `8080`       | UI Mode のポートが使用中   | `npm run test:e2e:ui` の `--ui-port` を変更                                                                                        |
  |      `4174`       | Vite が既に起動中          | 既存の Vite を停止（`reuseExistingServer` が有効でも、その Vite に `API_PROXY_TARGET` が掛かっていない場合モック接続になりません） |
  | `13001` / `18001` | モックサーバーが既に起動中 | 既存の `npm run mock:servers` を停止                                                                                               |

- **Chromium バージョン整合：** `@playwright/test` は既存 `playwright`（`1.65.2`）と完全一致するバージョンに固定し、`/opt/ms-playwright` の事前インストール済み `chromium-1254` をそのまま使用しています。追加のブラウザダウンロードやバージョン不一致エラーが起きません。Chromium が見つからない環境では `PLAYWRIGHT_CHROMIUM_PATH` 環境変数でパスを上書きできます
- **既存スクリプトとの共存：** `verify-mock-e2e.mjs` / `test-online-cpu-battle.mjs` 等は削除せず残っており、`npm run test:e2e:mock` / `npm run test:e2e:cpu` は従来どおり動作します

### 10.6 コードベースパッキング

Repomixを使ったコードパッキング
`npx repomix --remove-comments --remove-empty-lines`
