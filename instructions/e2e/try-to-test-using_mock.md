# 実装指示書：モックサーバーを使った E2E テスト作成（オンラインロビー異常系 ＋ CPU対戦完走・再戦）

## 1. 目的とゴール

作成したモックサーバー（`battle-app/e2e/mocks/`）および `README.md` の手順に従い、実サーバー（`battle-app/server`・`ocr_server`）を一切起動せずに実行できる新しい Playwright E2E テストを 1 本作成し、全チェックを PASS させる。

### テスト対象シナリオ（計 3 シナリオ・1 ファイル）

1. **シナリオ 1（ロビー異常系：404）**: 存在しないルームコード（`9999`）で参加したとき、エラーメッセージが表示されること。
2. **シナリオ 2（ロビー異常系：500 エラー注入）**: `/__mock/config` で `POST /api/rooms` に一時的な `500` エラーを注入したとき、アプリがクラッシュせずエラーメッセージが表示されること。
3. **シナリオ 3（正常系：CPU対戦 1試合完走〜再戦）**: `/__mock/config` で大ダメージ（例：`fixedDamage: 200`）を設定して高速決着させ、CPU ルーム作成 → パーティ登録 → ターン進行・演出再生 → 全滅決着（リザルトモーダル表示）→「おなじ チームで もういちど」で 1 ターン目へ再戦復帰する一連の流れを完走できること。

## 2. 厳守ルール（制約事項）

- **アプリ本体・実サーバー・モックサーバー本体は原則変更しない**:
  - 変更・作成対象は、新規テストファイル `battle-app/e2e/test-online-cpu-battle.mjs` と `battle-app/package.json`（`scripts` への 1 行追加のみ）とする。
  - ※ もしモックサーバー側に明らかなバグ（例：`fixedDamage` が反映されない等）が見つかった場合のみ、最小限の修正を行い報告すること。
- **実サーバー非依存**: `3001` / `8001` ポートの実サーバーを起動しない状態で PASS すること。
- **セレクタの推測禁止**: ボタン文言や CSS クラス名は推測で書かず、必ず Step 1 で実際の JSX ファイルを読み込んで確認すること。
- **フレーク（不安定）対策**: 固定の `sleep()` に頼りすぎず、Playwright の `waitForSelector` / `waitFor` を中心に待機すること。また、`try / finally` でブラウザ・Vite・モックサーバーを確実に終了すること。

---

## 3. 作業手順

### Step 1: 対象画面の UI セレクタと既存テストの事前確認

実装前に以下のファイルを読み込み、実際の遷移フロー・ボタン文言・CSS クラス名・モック制御 API の正確な仕様を確認する。

1. `battle-app/e2e/verify-mock-e2e.mjs`（モック起動・Vite 起動・Playwright 起動の既存パターンを確認）
2. `battle-app/e2e/mocks/mockBattleServer.js`（`/__mock/config` と `/__mock/reset` の正確なキー名・形式、`fixedDamage` と `forceErrors` の指定方法を確認）
3. `battle-app/src/App.jsx`（タイトル画面からオンラインロビーへ遷移するボタン文言・導線を確認）
4. `battle-app/src/components/OnlineLobbyScreen.jsx`（合言葉入力欄、参加ボタン、エラー表示 `.lobby-error`、CPU対戦開始ボタン、パーティ登録 UI のセレクタを確認）
5. `battle-app/src/components/OnlineBattleScreen.jsx`（ポケモン選択ボタン・決定ボタン、ターン表示、演出完了後の待ち方、`ResultModal` の表示条件を確認）
6. `battle-app/src/components/ResultModal.jsx`（勝者タイトル `.result-modal-title` と再戦ボタン「おなじ チームで もういちど」を確認）

---

### Step 2: テストファイル `battle-app/e2e/test-online-cpu-battle.mjs` の作成

`battle-app/e2e/verify-mock-e2e.mjs` と同じスタイル（`check(name, cond)` による集計、`pass` / `fail` カウント、終了コード `0` / `1`）で実装する。

#### 共通セットアップ・後処理

- プロセス内で `startAllMocks()` を呼び出してモックサーバーを起動する。
- `API_PROXY_TARGET` にモック Battle サーバーの URL を設定し、Vite サーバー（`vite preview` または `vite`、既存テストとポートが衝突しないポート例 `4175`）を起動して応答を待つ。
- Playwright の Chromium を viewport `420x900` で起動する。
- `pageerror` を監視して配列に収集する（シナリオ 1・2 では意図的に HTTP 404/500 を発生させるため、`console.error` についてはネットワーク 404/500 以外の予期しないエラーがないか、あるいは `pageerror` が 0 件であることをチェックする）。
- 各シナリオの開始前に `POST /__mock/reset` を呼び出してモックの状態を初期化する。
- `finally` ブロックで `browser.close()`, Vite プロセスの `kill()`, モックサーバーの `close()` を必ず実行する。

#### シナリオ 1：存在しないルームへの参加（404 エラー表示）

1. モックをリセットし、アプリを開いてオンラインロビー画面へ遷移する。
2. ルームコード入力欄（`.lobby-code-input`）に `9999` を入力し、参加ボタンをクリックする。
3. エラー表示（`.lobby-error`）が表示されるまで待機し、空でないエラー文言が表示されていることを `check()` する。
4. 画面がクラッシュしていないこと（`pageerror` が 0 件であること）を `check()` する。

#### シナリオ 2：モック制御 API による 500 エラー注入テスト

1. モックをリセットする。
2. `POST /__mock/config` を呼び出し、`POST /api/rooms` に対して一時的に `500` エラーを返すよう設定する。
3. オンラインロビー画面で CPU 対戦開始ボタンをクリックする。
4. エラー表示（`.lobby-error`）が表示されることを `check()` する。
5. `POST /__mock/reset` を呼び出し、エラー注入を解除する。

#### シナリオ 3：CPU 対戦 1 試合完走 〜 再戦（rematch）

1. モックをリセットした直後に、`POST /__mock/config` で `fixedDamage: 200`（1 回の攻撃でフィールド上の全ポケモンを確実に倒せる値）を設定する。
2. オンラインロビー画面から CPU 対戦を開始し、パーティ（6体）を選択して登録し、オンラインバトル画面へ遷移する。
   - ※ 先攻を取って確実に勝敗を安定させるため、必要に応じて `spd` が高いポケモン（またはモックデータの先頭 6 体）を選択する。
3. **バトル進行ループ（最大 6 ターンまで安全ガード付き）**:
   - リザルトモーダル（`.result-modal`）が表示されるまで以下を繰り返す：
     - もし控え交代モーダル（`.bench-select-modal`）が表示されたら、先頭の控え（`.bench-select-modal-row` の 0 番目）をクリックして交代する。
     - そうでなければ、選択可能な（disabled でない・疲労中でない・ひんしでない）自分のポケモンを選択し、攻撃を確定する。
     - 演出再生が終わり、次の状態（次ターンの選択可能状態、控え交代モーダル、またはリザルトモーダル）になるまで待機する（タイムアウトは演出時間を考慮して `15000ms` 程度確保する）。
4. **リザルト画面の検証**:
   - `.result-modal` が表示されたことを `check()` する。
   - `.result-modal-title` に勝敗テキスト（`P1 の かち！` / `P2 の かち！` / `ひきわけ！` のいずれか、可能であれば `P1 の かち！`）が表示されていることを `check()` する。
   - スコア表示（`.result-modal-score`）が表示されていることを `check()` する。
5. **再戦（rematch）の検証**:
   - リザルトモーダル内の「おなじ チームで もういちど」ボタンをクリックする。
   - `.result-modal` が非表示になることを待機し、`check()` する。
   - ターン表示が 1 ターン目（`TURN 1/6` 等、実際の UI 表示に合わせる）に戻っていることを `check()` する。
   - `pageerror` が 0 件であることを `check()` する。

---

### Step 3: `battle-app/package.json` へのスクリプト追加

`battle-app/package.json` の `scripts` に以下を追加する：

```json
"test:e2e:cpu": "node e2e/test-online-cpu-battle.mjs"
```

---

## 4. 完了条件（受け入れ基準）

以下をすべて実行し、PASS した結果（各 `check` の出力と最終サマリー）を報告すること。

1. 実サーバー（`3001` / `8001`）を起動していない状態で、新規テストを実行して全チェックが PASS すること：
   ```bash
   cd battle-app && npm run test:e2e:cpu
   ```
2. 既存のモック疎通テストも引き続き PASS すること：
   ```bash
   cd battle-app && npm run test:e2e:mock
   ```
3. テスト実行後に Vite やモックサーバーのプロセスが残留していないこと。
