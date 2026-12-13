# E2Eテスト＆モックサーバー再生成 指示書（現行仕様準拠）

## 1. 目的

現在の `src/` の最新仕様に合わせて `e2e/mocks/` を更新し、`@playwright/test` ベースの E2E テストスイート（`e2e/*.spec.js`）を再生成・拡充してください。
実サーバー（ポート 3001 / 8001）を一切起動せず、`npm run test:e2e` の単一コマンドで全テストが安定して PASS する状態を目指します。

---

## 2. 厳守事項・制約

1. **アプリ本体（`src/**`）は原則変更しないこと\*\*
   - テスト作成中に `src/` の不具合（例：`EntryScreen.jsx` の `プレイヤー{player} の選び方` 表記など）を見つけても勝手に修正せず、最終報告に記載するに留めてください。
2. **実サーバーへの依存禁止**
   - `server/**` や `ocr_server/**` からの import・起動は禁止です。
3. **決定論的なモック動作を維持すること**
   - `e2e/mocks/**` で `Math.random()` を使用しないでください（固定ルームコード `1001〜`、固定ダメージ、同速時は P1 先攻を維持）。
4. **テストの独立性と安定性**
   - `playwright.config.js` の直列設定（`fullyParallel: false`, `workers: 1`）を維持し、各テストの `beforeEach` で必ず `POST /__mock/reset`（Battle / OCR 両方）を実行してください。
   - 固定時間の `sleep` / `waitForTimeout` は極力避け、Playwright の `expect(...).toBeVisible()` や `waitForFunction` 等で状態遷移を待機してください。
   - すべてのブラウザ E2E テストで `page.on("pageerror", ...)` を監視し、未捕捉例外が 0 件であることをアサートしてください。
5. **手動用ファイルとの分離**
   - `e2e/_screenshot-confirm.spec.js` が `testMatch: "**/*.spec.js"` に巻き込まれないよう、`playwright.config.js` に `testIgnore: ["**/_*.spec.js"]` を追加するか、拡張子を `.mjs` 等に変更して対象外にしてください。
   - 既存のレガシー `.mjs` スクリプト（`e2e/verify-mock-e2e.mjs`, `e2e/test-online-cpu-battle.mjs`）は削除せずそのまま残してください。

---

## 3. モックサーバー（`e2e/mocks/`）の修正・最新化

### 3-1. `e2e/mocks/mockBattleServer.js`

1. **`isPlayer` バグ修正**
   - `return player === "P1" || "P2";` を `return player === "P1" || player === "P2";` に修正する。
2. **`GET /api/moves` エンドポイント追加**
   - `src/utils/moveApi.js` がバトル画面マウント時に `GET /api/moves` を取得するため、モックエンドポイントを追加する。
   - デフォルトで `mockData.js` の `MOCK_MOVES` を 200 JSON で返す。
   - `mockConfig` に `movesResponse`（および `forceErrors["GET /api/moves"]` 対応）を追加し、`/__mock/config` で差し替え、`/__mock/reset` で初期状態に戻せるようにする。
3. **エラー注入の網羅性確認**
   - `forceErrors` が `GET /api/moves` および既存の各エンドポイントで期待通り機能することを確認する。

### 3-2. `e2e/mocks/mockData.js`

1. **`MOCK_MOVES` の追加**
   - `moveApi.js` が期待するスキーマ（`name`, `fxColorType`, `fxLayers`, `fxDurationMs`, `sfxAttackId`, `sfxHitId`）に準拠した固定技マスタ配列を追加する。
   - 例：`だんがいのつるぎ`（`fxLayers: ["ground_wave", "burst_ring"]` 等）や `ふぶき` を含め、レイヤー演出の検証にも使えるようにする。
2. **`MOCK_POKEMONS` の互換性維持**
   - 先頭 6 体の基本構成・フィールド（`id`, `name`, `maxHp`, `atk`, `def`, `spd`, `moveName`, `moveType`, `moveCategory`, `isSpecial`, `gimmickType`, `type1`, `type2`, `sprites`）を維持する。

---

## 4. E2E テストスイート（`e2e/*.spec.js`）の再生成仕様

以下の 5 ファイル構成でテストを作成・更新してください。各テストは実コードのクラス名・文言・ARIA属性に正確に合わせてください。

### ① `e2e/mock-api.spec.js`（モック API 契約テスト）

- `GET /health`（OCR）、`POST /extract`（OCR）、`POST /ocr-upright`（OCR）
- `GET /api/health`（Battle）、`GET /api/pokemons`（Battle）、`GET /api/moves`（Battle：配列かつ `fxLayers` 等の必須プロパティ確認）
- `POST /__mock/config` によるエラー注入（500）→ `POST /__mock/reset` で正常復帰
- 不正な `player`（例：`"P3"`）で `POST /api/rooms/:code/team` 等を呼んだ際に `400` が返ること（`isPlayer` バグ修正の回帰テスト）

### ② `e2e/online-battle.spec.js`（オンライン UI・最新バトル画面仕様）

- **画面遷移・ロビー**:
  - タイトル画面（`POKE BATTLE`）→「2だいで つうしんたいせん（オンライン）」→ ロビー画面（`.lobby-code-input`, AIレベルラジオ `ランダム（テスト用）` / `ふつう（AI）`）
  - AIレベルを `ふつう（AI）` に切り替えて「CPUと たいせん」実行 → 待機画面に `CPU (ふつう)` と「パーティを とうろくする」が表示されること
- **エントリー画面（1プレイヤーモード）**:
  - 6スロット表示（`.slot` 6個）、手動タップで追加・`.slot-filled` タップで削除できること
  - 「🎲 おまかせ6たい セット」ボタンで 6 枠が埋まり「これで けつい！」が有効化されること
- **バトル画面（最新 HUD・仮選択・オーディオ・疲労仕様）**:
  - バトル開始後、敵 HUD（`.hud-enemy .hud-card` が 3 体、各カード内に `.hud-sprite` と `.hp-bar`）と味方 HUD（`.battle-player-hud-area .hud-player .hud-card` が 3 体、各カード内に `.battle-hp`）が表示されること
  - **仮選択と相手 HUD 連合表示**:
    - 味方スプライト（`.battle-card-selectable`）だけでなく、味方 HUD カード（`.hud-card-selectable`）のクリックでも仮選択できること
    - 仮選択中、`.battle-confirm-box` にポケモン名・技名・こうげき・すばやさ・`.battle-confirm-ok` が表示され、旧 `.battle-confirm-target` は存在しないこと
    - 仮選択中、相手側の生存 `.hud-enemy .hud-card` に `.hud-eval`（`.hud-speed-badge` と `.hud-eval-badge`）が表示されること
  - **オーディオトグル**:
    - ヘッダーの `SE` / `こえ` / `BGM` ボタン（`.battle-sfx-toggle` 3つ）をクリックすると `aria-pressed` が切り替わること
  - **攻撃実行・演出・疲労**:
    - `.battle-confirm-ok` クリック後、演出が完了し次ターン（`TURN 2/6`）へ進むこと
    - 攻撃した味方ポケモンに疲労バッジ（`.battle-fatigue-badge` / `.hud-fatigue` に `💦2`）が表示され、該当カードが `.battle-card-selectable` から外れて選択不可になること

### ③ `e2e/online-cpu-battle.spec.js`（異常系 ＋ CPU 対戦完走・交代・再戦）

- 存在しないルーム（`9999`）への参加 → `.lobby-error` に「見つかりません」表示
- `/__mock/config` で `POST /api/rooms` に 500 注入 → `.lobby-error` にエラー表示、クラッシュしないこと
- `fixedDamage: 200` 設定で CPU 対戦を 1 試合完走:
  - 途中 `.bench-select-modal` が表示された場合は `.bench-select-modal-row` の先頭をクリックして控え交代を行うこと
  - `.result-modal` 表示（勝敗タイトル `.result-modal-title`、スコア `.result-modal-score`）を検証
  - 「おなじ チームで もういちど」クリック → `.result-modal` 非表示、`TURN 1/6` に復帰すること

### ④ `e2e/online-pvp-battle.spec.js`（オンライン 2人対戦：2コンテキスト同期）

- `browser.newContext()` を 2 つ生成し、P1・P2 の 2 画面を同時操作する。
- P1 が「ルームを つくる（P1）」→ 表示された 4 桁ルームコードを取得。
- P2 がそのルームコードを入力して「さんか する」→ 入室成功。
- （API または 3 つ目の画面で）同じルームコードへの 3 人目参加が 409 エラーになることを確認。
- P1・P2 それぞれパーティ 6 体登録 → 双方自動的に `OnlineBattleScreen`（`TURN 1/6`、`あなた: P1` / `あなた: P2`）へ遷移すること。
- P1 が先に攻撃確定 → P1 側に「あいての せんたくを まっています…」が表示され、P2 側メッセージに「あいては せんたくずみ！」が反映されること。
- P2 も攻撃確定 → 両画面でターン演出が完走し、次ターン（`TURN 2/6`）へ同期遷移すること。

### ⑤ `e2e/offline-battle.spec.js`（オフライン 2人対戦フロー）

- タイトル →「1だいで たいせん（オフライン）」
- P1 エントリー（`.pokemon-card` 6 体選択 →「これで けつい！」）※タイトル文言のタイポに依存しないロケータを使うこと
- `HandoverScreen`（「P2に スマホを わたしてね！」）を経て自動で P2 エントリーへ遷移
- P2 エントリー（6 体選択 →「これで けつい！」）→ `BattleScreen`（`TURN 1/6`）到達
- P1 仮選択 → 相手 HUD（`.hud-enemy .hud-eval`）表示確認 → OK → `.battle-handover` 表示 →「P2 じゅんび OK！」クリック
- P2 仮選択 → 味方側 HUD（`.battle-player-hud-area .hud-eval`）表示確認 → OK → ターン演出完了 → `TURN 2/6` 到達
- ヘッダーの「HPリセット」クリック → `TURN 1/6` に戻り疲労バッジが消えること

---

## 5. 検証手順と完了条件

1. 実装後、リポジトリルート（`package.json` があるディレクトリ）で以下を実行してください：
   ```bash
   npm run test:e2e
   ```
2. すべてのテストケースが **0 failed** で完走することを確認してください（失敗した場合は原因を調査し、テストまたはモックを修正して再実行してください）。
3. 完了報告には以下を含めてください：
   - 変更・新規作成したファイル一覧と変更概要
   - `npm run test:e2e` の実行結果サマリ（総テスト数・PASS/FAIL 数・実行時間）
   - テスト実装中に発見した `src/` 側の軽微な違和感・バグ候補があればそのメモ
