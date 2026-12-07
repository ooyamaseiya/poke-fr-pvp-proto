# 実装指示書：E2Eテスト用モックサーバー（battle-app/server・ocr_server 非依存化）

## 1. 目的とゴール

Playwright を用いた E2E テストにおいて、実サーバー（`battle-app/server` および `ocr_server`）に一切依存せず、高速かつ決定論的（毎回同じ結果になる）にテストを実行できるようにするため、以下を実装する。

1. `ocr_server` のモックサーバー（Node.js / ESM）
2. `battle-app/server` のモックサーバー（Node.js / ESM）
3. テスト時にフロントエンドの API 接続先をモックサーバーへ切り替える設定
4. モックサーバー単体およびモック経由の E2E 疎通確認テスト

## 2. 厳守ルール（制約事項）

- **実サーバーへの依存禁止**:
  - モックサーバーおよびテスト用データから `battle-app/server/**` や `ocr_server/**` のファイルを一切 `import` しないこと。
  - SQLite DB・ONNX モデル・Python（FastAPI / uvicorn）・外部 API（PokeAPI）を一切使用しないこと。
- **新規パッケージ追加の禁止**:
  - `battle-app/package.json` に既にインストール済みのパッケージ（`express`, `playwright`, `multer` 等）と Node.js 標準モジュール（`node:http`, `node:assert`, `node:child_process` 等）のみを使用すること。
  - ※ `multipart/form-data` を受け取るエンドポイントで `multer` が既存依存にあれば使用してよいが、なければリクエストボディをそのまま消費してモック JSON を返す軽量実装にすること。
- **ESM 準拠**: `battle-app/package.json` の `"type": "module"` に合わせ、すべて ESM（`import` / `export`）で記述すること。
- **決定論的な動作**: モックサーバー内では `Math.random()` を使わず、固定のルームコード（`1001` から連番）・固定のダメージ・固定の勝敗ルールで動作させること。
- **既存の本番動作を壊さない**: 環境変数を指定しない通常の起動では、従来どおり `battle-app/server`（ポート `3001`）へ接続されること。

---

## 3. 作業手順

### Step 1: 既存 API 仕様の事前調査（実装前に必ず実施）

以下のファイルを確認し、フロントエンドおよび管理画面が呼び出している **すべての HTTP エンドポイントとレスポンス JSON 構造** を把握してから実装に入ること。

1. `battle-app/vite.config.js`（現在のプロキシ設定の確認）
2. `battle-app/package.json`（利用可能なパッケージと scripts の確認）
3. `battle-app/server/index.js`（`/api/health`, `/api/recognize-pick`, `/api/pokemons`, `/api/admin/*` 等の正確なレスポンス形式の確認）
4. `battle-app/server/routes/rooms.js` および `battle-app/server/services/roomManager.js`（`serializeRoomForPlayer` の返却フィールド確認）
5. `ocr_server/app.py`（`/health`, `/extract`, `/ocr-upright` の正確なレスポンス形式の確認）
6. `battle-app/src/` 配下で `fetch(` を呼び出している箇所をすべて検索し、漏れがないか確認する。

---

### Step 2: 作成するファイル構成

以下の構成でファイルを作成する（既存ファイルは `vite.config.js` と `package.json` のみ最小限の変更を行う）。

```text
battle-app/
  e2e/
    mocks/
      mockData.js          # モック専用の固定ポケモンデータ・初期レスポンス定義
      mockOcrServer.js     # ocr_server 互換モックサーバー（デフォルトポート: 18001）
      mockBattleServer.js  # battle-app/server 互換モックサーバー（デフォルトポート: 13001）
      startMocks.js        # 両モックサーバーの起動・停止ユーティリティ兼 CLI
    verify-mock-e2e.mjs    # モックサーバーを使用した Playwright E2E 疎通確認テスト
```

---

### Step 3: `battle-app/e2e/mocks/mockData.js` の作成

- `battle-app/server/` には依存せず、テスト用の固定ポケモン配列 `MOCK_POKEMONS`（最低 6〜10 体）を定義する。
- 各ポケモンにはフロントエンドが必要とするフィールドをすべて含めること：
  - `id`, `name`, `maxHp`, `atk`, `def`, `spd`, `moveName`, `moveType`, `moveCategory`, `isSpecial`, `gimmickType`, `type1`, `type2`, `sprites: { front, back }`
  - スプライト画像は既存の静的アセット（`/assets/0383_front.png`, `/assets/0383_back.png`, `/assets/0483_front.png`, `/assets/0483_back.png`）を指定する。
- デフォルトの OCR 抽出結果（`DEFAULT_OCR_RESPONSE`）と、デフォルトのピック認識結果（`DEFAULT_RECOGNIZE_RESPONSE`）をエクスポートする。

---

### Step 4: `battle-app/e2e/mocks/mockOcrServer.js` の実装

`ocr_server/app.py` の仕様に準拠した軽量 HTTP モックサーバーを実装する。

#### エクスポート仕様

- `createMockOcrServer()` → Express アプリまたは `http.Server` を返す関数
- `startMockOcrServer({ port = Number(process.env.MOCK_OCR_PORT || 18001), host = '127.0.0.1' } = {})` → `{ server, port, url, close }` を返す非同期関数
- CLI として直接実行された場合（`node e2e/mocks/mockOcrServer.js`）はそのまま起動し、`SIGINT` / `SIGTERM` で安全に終了すること。

#### 必須エンドポイント

| Method | Path             | 動作仕様                                                                                                                                    |
| :----- | :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET`  | `/health`        | `200 { status: "ok", orient_model_loaded: true, ocr_jp_loaded: true, ocr_en_loaded: true, mock: true }` を返す                              |
| `POST` | `/extract`       | `multipart/form-data` を受け取り、`200 { orientation: { predicted_class: 0, confidence: 1.0, fallback_used: false }, texts: [...] }` を返す |
| `POST` | `/ocr-upright`   | `multipart/form-data` を受け取り、`200 { texts: [...] }` を返す                                                                             |
| `POST` | `/__mock/config` | テストから動的にモック挙動を変更する。例：`{ extractResponse, uprightResponse, forceErrorStatus, forceErrorMessage, delayMs }`              |
| `POST` | `/__mock/reset`  | モック設定を初期状態へリセットする。`200 { ok: true }`                                                                                      |

---

### Step 5: `battle-app/e2e/mocks/mockBattleServer.js` の実装

`battle-app/server` の仕様に準拠した軽量 HTTP モックサーバーを実装する。

#### エクスポート仕様

- `createMockBattleServer()` → Express アプリを返す関数
- `startMockBattleServer({ port = Number(process.env.MOCK_SERVER_PORT || 13001), host = '127.0.0.1' } = {})` → `{ server, port, url, close }` を返す非同期関数
- CLI として直接実行された場合（`node e2e/mocks/mockBattleServer.js`）はそのまま起動し、`SIGINT` / `SIGTERM` で安全に終了すること。

#### 必須エンドポイント

1. **ヘルスチェック・マスタ取得**
   - `GET /api/health` → `200 { status: "ok", dbCount: MOCK_POKEMONS.length, mode: "mock", mock: true }`
   - `GET /api/pokemons` → `200` で `MOCK_POKEMONS` を返す。
2. **ピック認識 API**
   - `POST /api/recognize-pick` → `multipart/form-data` を受け取り、Step 1 で確認した `battle-app/server/index.js` と同一の JSON スキーマでモック認識結果を返す。
   - `/__mock/config` で設定された応答やエラー（例: 404 / 500 / 認識失敗）を返せるようにする。
3. **ルーム対戦 API（`/api/rooms`）**
   - 以下 7 エンドポイントをすべて実装する。レスポンス形式は `battle-app/server/routes/rooms.js` および `serializeRoomForPlayer` と完全一致させること。
     - `POST /api/rooms`（`201 { roomCode, player: 'P1', state }`）
       - `mode: 'pvp' | 'cpu'`, `aiLevel`, `team`, `cpuTeam` に対応すること。
       - `roomCode` は `1001`, `1002`, ... のように決定論的な 4 桁数字文字列で採番する（`/__mock/reset` で `1001` に戻る）。
     - `POST /api/rooms/:code/join`（`200 { roomCode, player: 'P2', state }` / 存在しない場合 `404` / 満員・CPUモードの場合 `409`）
     - `GET /api/rooms/:code?player=P1|P2`（`200 state` / 存在しない場合 `404`）
       - ブラインド仕様（`SELECT` 中は相手の選択インデックスを返さず `hasSelected` のみ、`bench` は本人のみ返し相手は `[]` と `benchCount`）を再現すること。
     - `POST /api/rooms/:code/team`（`200 { roomCode, player, state }` / バリデーションエラー `400` / 未存在 `404`）
       - 両者のパーティが揃ったら `status: 'SELECT'`, `turn: 1` に遷移する。
     - `POST /api/rooms/:code/select`（`200 { roomCode, player, state }` / 不正状態・疲労中・ひんし選択は `400`）
       - `pvp` モード：両者選択が揃ったらターンを解決する。
       - `cpu` モード：`P1` 選択直後に `P2`（先頭の選択可能な生存ポケモン）を自動選択し、即座にターンを解決する。
       - **決定論的ターン解決ルール**:
         - 先攻判定：`spd` が高い側が先攻。同速なら常に `P1` 先攻（`isTie: true`）。
         - ダメージ：乱数なしの固定値（デフォルト `50`、または `/__mock/config` で指定した `fixedDamage`）を相手生存ポケモン全員に与える。
         - 疲労更新：攻撃したポケモンは `fatigueTurns = 2`、それ以外は `-1`（下限 `0`）。全員疲労なら最小値を差し引く詰み防止を適用。
         - `lastTurnResult` にフロントエンドの演出（`OnlineBattleScreen.jsx`）が要求する全フィールド（`turnNumber`, `turnOrder`, `attacks`（`attackerPlayer`, `defenderPlayer`, `attackerIndex`, `defenderIndex`, `attackerName`, `moveName`, `moveType`, `moveCategory`, `isSpecial`, `gimmickType`, `effectiveness`, `totalDamage`, `perTargetDamages`, `fieldAfterAttack`, `newlyFaintedIndices`）, `skippedSecond`, `nextStatus`, `pendingReplaces`, `battleResult`）を必ず含めること。
         - ひんし発生かつ控えありなら `REPLACE`（`cpu` モードで `P2` がひんしなら控え先頭から自動交代）、全滅または `turn >= 6` なら `RESULT`（`battleResult` 生成）へ遷移する。
     - `POST /api/rooms/:code/replace`（`200 { roomCode, player, state }`）
       - 最初のひんしスロットへ控えを投入し、両者の交代完了で `turn += 1`, `status = 'SELECT'` へ戻す。
     - `POST /api/rooms/:code/rematch`（`200 { roomCode, player, state }`）
       - HP・疲労・ターン（`1`）・`lastTurnResult: null`・`battleResult: null` を初期化し `status = 'SELECT'` に戻す。
4. **管理画面 API（任意・軽量スタブ）**
   - Step 1 で確認した `/api/admin/pokemons`（GET/POST/DELETE）等をインメモリ配列で動作する軽量スタブとして実装する。
5. **テスト制御用エンドポイント（`/__mock/*`）**
   - `POST /__mock/reset`：すべてのルーム・連番カウンタ・カスタム設定・インメモリデータを初期状態にリセットする（`200 { ok: true }`）。
   - `POST /__mock/config`：テストケースごとに挙動を上書きする。少なくとも以下をサポートすること：
     - `fixedDamage`（数値：ターン解決時の固定ダメージ）
     - `recognizeResponse`（オブジェクト：`/api/recognize-pick` の返却値）
     - `forceErrors`（マップ：例 `{ "POST /api/recognize-pick": { status: 500, body: { error: "mock error" } } }` のように特定エンドポイントでエラーを強制返却）
     - `delayMs`（数値：意図的な通信遅延テスト用）

---

### Step 6: `battle-app/e2e/mocks/startMocks.js` の実装

- `startMockOcrServer` と `startMockBattleServer` をまとめて起動・停止できる関数 `startAllMocks()` をエクスポートする。
- CLI として直接実行した場合（`node e2e/mocks/startMocks.js`）は両方のサーバーを起動し、URL を標準出力に表示して待機、`SIGINT` / `SIGTERM` で両方停止する。

---

### Step 7: フロントエンドの接続先切り替え設定（`vite.config.js` / `package.json`）

1. `battle-app/vite.config.js` を更新する：
   - 環境変数 `API_PROXY_TARGET` を読み取り、未指定時は従来どおり `http://127.0.0.1:3001` をデフォルトとする。
   - `server.proxy` に加え、`preview.proxy` にも `/api` → `API_PROXY_TARGET` のプロキシ設定を追加する（ビルド済みアプリを `vite preview` で E2E テストする際もモックサーバーへ転送されるようにするため）。
2. `battle-app/package.json` の `scripts` に以下を追加する：
   - `"mock:servers": "node e2e/mocks/startMocks.js"`
   - `"test:e2e:mock": "node e2e/verify-mock-e2e.mjs"`

---

### Step 8: モックを使った E2E 疎通確認テスト（`battle-app/e2e/verify-mock-e2e.mjs`）の作成

既存の `battle-app/verify-flow.mjs` 等の Playwright スクリプトの構成・スタイルに合わせ、**実サーバーを一切起動しない状態** で以下を自動検証するスクリプトを作成する。

#### テストスクリプトの動作フロー

1. プロセス内で `startAllMocks()` を呼び出し、モックサーバー（`13001`, `18001`）を起動する。
2. `API_PROXY_TARGET=http://127.0.0.1:13001` を環境変数に渡して Vite サーバー（`vite` または `vite preview`、ポート例 `4174`）を起動し、応答を待つ。
3. **モック API 単体チェック（`fetch`）**:
   - `GET http://127.0.0.1:18001/health` と `POST http://127.0.0.1:18001/extract` が `200` を返すこと。
   - `GET http://127.0.0.1:13001/api/health` が `200` を返すこと。
   - `POST http://127.0.0.1:13001/__mock/config` でエラー設定 → 期待どおりのエラー HTTP ステータスが返る → `POST /__mock/reset` で正常復帰すること。
4. **Playwright ブラウザ E2E チェック**（viewport: `420x900`、Chromium は環境変数または既存の `/opt/ms-playwright/...` を自動解決して起動）:
   - ページを開き、`pageerror` および `console.error` が発生しないこと。
   - フロントエンド UI からオンラインロビーを開き、CPU対戦ルーム作成 → パーティ選択 → 1 ターン以上の攻撃選択＆演出再生まで、モック `battle-app/server` 経由で完走できること（UI 上の実際のボタン文言は Step 1 で確認したコンポーネントに合わせて記述すること）。
5. 終了時（`try / finally`）にブラウザ・Vite サーバー・モックサーバーをすべて確実に終了する。

---

## 4. 完了条件（受け入れ基準）

実装完了後、以下のコマンドを実行し **すべてエラーなく PASS すること** を確認して報告すること。

1. 実サーバー（`3001` / `8001`）が起動していない状態で以下を実行し、全チェックが PASS すること：
   ```bash
   cd battle-app && npm run test:e2e:mock
   ```
2. `battle-app/e2e/mocks/` 配下に `battle-app/server` や `ocr_server` への `import` が一切含まれていないことを `grep` で確認すること。
3. 通常のフロントエンドビルド（`cd battle-app && npm run build`）がエラーなく通ること。
