# 実装指示書：モックサーバーを使った E2E テスト作成ガイドの README.md 追記

## 1. 目的とゴール

直前に実装したモックサーバー（`battle-app/e2e/mocks/`）を利用して、新しい E2E テストを作成・実行するための手順を、リポジトリルートの `README.md` にわかりやすく追記する。

## 2. 厳守ルール（制約事項）

- **変更対象は `README.md` のみ**: モックサーバー・テストコード・アプリ本体・設定ファイルは一切変更しないこと。
- **既存内容の保護**: ルートの `README.md` が既に存在する場合は、既存セクションを削除・改変せず、適切な位置（末尾またはテスト関連セクションの直後）に新しいセクションを追加すること。ファイルが存在しない場合のみ新規作成すること。
- **実装との完全一致**: コマンド名・ファイルパス・環境変数名・ポート番号・`/__mock/config` のパラメータ名は推測で書かず、直前に実装した以下の実ファイルと 100% 一致させること。
  - `battle-app/package.json`
  - `battle-app/vite.config.js`
  - `battle-app/e2e/mocks/startMocks.js`
  - `battle-app/e2e/mocks/mockBattleServer.js`
  - `battle-app/e2e/mocks/mockOcrServer.js`
  - `battle-app/e2e/verify-mock-e2e.mjs`

---

## 3. 作業手順

### Step 1: 現状の確認

1. リポジトリルートの `README.md` を読み込み、既存の見出し構成・トーン・記法（日本語の文体やコードブロック形式）を確認する。
2. 直前に実装した `battle-app/e2e/mocks/` 配下と `battle-app/package.json` を再確認し、実際に実装されている環境変数名・ポート番号・`/__mock/config` のキー一覧をリストアップする。

---

### Step 2: `README.md` への追記内容

`README.md` に `## E2E テスト（モックサーバー利用ガイド）`（既存の階層に合わせて見出しレベルは調整可）を追加し、以下の 6 項目をすべて記載する。

#### 1. 概要・構成

- 実サーバー（`battle-app/server`・`ocr_server`・SQLite・ONNX・PokeAPI）を起動せずに E2E テストを実行できる仕組みであることを明記する。
- 関連ファイルとデフォルトポートの対応表を載せる：
  - `battle-app/e2e/mocks/mockBattleServer.js`（デフォルト `13001` / 環境変数 `MOCK_SERVER_PORT`）
  - `battle-app/e2e/mocks/mockOcrServer.js`（デフォルト `18001` / 環境変数 `MOCK_OCR_PORT`）
  - `battle-app/e2e/mocks/startMocks.js`（一括起動ユーティリティ）
  - `battle-app/e2e/mocks/mockData.js`（テスト用固定データ）
  - `battle-app/e2e/verify-mock-e2e.mjs`（疎通確認サンプル）
- `API_PROXY_TARGET` 環境変数によって Vite の `/api` プロキシ先をモックサーバーへ切り替えている仕組みを簡潔に説明する。

#### 2. クイックスタート（既存テストの実行方法）

- 実サーバーを起動していない状態で実行できるコマンドを記載する：
  - E2E テストの一括実行（`cd battle-app && npm run test:e2e:mock`）
  - モックサーバーのみ手動起動して開発・デバッグする場合の手順（`npm run mock:servers` と `API_PROXY_TARGET=http://127.0.0.1:13001 npm run dev`）

#### 3. 新しい E2E テストの作り方（最小テンプレート付き）

新しいテストファイル（例：`battle-app/e2e/test-xxx.mjs`）を追加する手順を、そのままコピペして使い回せる最小コードテンプレート付きで説明する。テンプレートには必ず以下を含めること：

1. `startAllMocks()` でモックサーバーを起動する処理
2. `API_PROXY_TARGET` を指定して Vite（`vite preview` または `vite`）を起動し、応答を待つ処理
3. Playwright のブラウザを起動する処理（既存コードと同じ `executablePath` の解決方法・viewport `420x900`・`pageerror` / `console.error` 監視）
4. 各テストケース前での状態リセット（`POST /__mock/reset`）
5. `try / finally` でブラウザ・Vite・モックサーバーを確実に終了する処理

#### 4. モック制御 API の使い方（異常系・条件分岐テスト）

テストシナリオごとにモックの挙動を切り替える具体的な `fetch` コード例を載せる（実際に実装したキー名に合わせること）：

- **状態リセット**: `POST http://127.0.0.1:13001/__mock/reset` / `POST http://127.0.0.1:18001/__mock/reset`
- **固定ダメージの変更**: 例 `fixedDamage` を大きくして 1 ターンでひんし交代（`REPLACE`）や決着（`RESULT`）を発生させる方法
- **エラー応答の強制注入**: 例 `forceErrors` で `/api/recognize-pick` や `/api/rooms` に `500` / `404` / `409` を返させ、エラー表示 UI を検証する方法
- **ピック認識・OCR 応答の差し替え**: 例 `recognizeResponse` や `extractResponse` の上書き方法
- **通信遅延の再現**: `delayMs` によるローディング表示の検証方法

#### 5. テスト作成時の前提（モックの決定論的ルール）

テストのアサーションを書く際に知っておくべき固定仕様を箇条書きでまとめる：

- ルームコードは `1001` から連番（`/__mock/reset` で `1001` にリセット）
- 乱数を使わない固定ダメージ計算・同速時の先攻ルール（例：`P1` 先攻）
- `cpu` モード時の CPU 自動選択・自動交代ルール

#### 6. トラブルシューティング

よくあるつまずきと対処法を簡潔にまとめる：

- ポート競合時の環境変数での変更方法（`MOCK_SERVER_PORT`, `MOCK_OCR_PORT`）
- テスト途中で落ちた場合のプロセス残留防止（必ず `try / finally` で `close()`・`kill()` すること）
- 本番起動時は `API_PROXY_TARGET` を指定しなければ従来どおり実サーバー（`3001`）に接続されること

---

### Step 3: 検証（完了前チェック）

1. `README.md` に記載したクイックスタートのコマンド（`cd battle-app && npm run test:e2e:mock` 等）を実際に実行し、コマンドに誤りがないことを確認する。
2. `git diff README.md`（またはファイル全文の確認）を行い、以下をチェックする：
   - 既存の `README.md` の内容が意図せず消えていないこと。
   - Markdown のコードブロック（` ``` `）の閉じ忘れやテーブル崩れがないこと。
   - 記載したファイルパス・コマンド・API パス・JSON キーが実装コードと完全に一致していること。
