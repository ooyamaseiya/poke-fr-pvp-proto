# 不要コード排除・軽量化リファクタリング 指示書

## 1. 目的

既存機能・見た目・ゲームロジックを一切壊さずに、リポジトリ内のデッドコード（未使用ファイル・旧仕様の CSS 等）を排除し、巨大な静的パーツを分離することで、コードベースの見通し改善とコンテキスト（Repomix 出力）の軽量化を行います。

---

## 2. 厳守事項・安全ルール

1. **ゲームロジック・UI 仕様・文言は変更しないこと**
   - バトル計算・状態遷移・見た目・クラス名（使用中のもの）を変更しないでください。
   - 既知の軽微な不具合を見つけても勝手に修正せず、完了報告のメモに記載するに留めてください。
2. **削除前の参照チェック必須**
   - ファイルや CSS セレクタ、関数を削除する際は、必ずリポジトリ全体（`src/`, `e2e/`, `index.html`, `package.json`, ルート直下のテスト等）を grep 検索し、**参照が 0 件であること**を確認してから削除してください。
   - 動的クラス名生成（テンプレートリテラル等）で使われている可能性があるセレクタは慎重に確認し、迷うものは削除せず残してください。
3. **段階的検証（回帰防止）**
   - 作業開始前にベースラインを確認し、各ステップ完了ごとにビルドとテストを実行してデグレがないことを検証してください。

---

## 3. 作業手順

### Step 0: ベースライン確認（変更前）

作業前に以下を実行し、すべて成功（PASS）することを確認・記録してください。

```bash
npm run build
node test-fatigue.mjs
node verify-effectiveness.mjs
npm run test:e2e
```

※ルート直下に `verify-unit.mjs` がある場合、それが現在パスするかもあわせて確認してください。

---

### Step 1: 未使用ファイル・デッドコードの排除（`src/` 内）

以下の候補について、それぞれリポジトリ全体で参照がないことを grep で確認し、未使用であれば削除してください。

1. **未使用コンポーネントの削除**
   - `src/components/TitleScreen.jsx`
     - 現在は `src/App.jsx` 内の `ModeSelectScreen` が使われており未参照の見込み。参照 0 件を確認して削除。
2. **`src/components/BattleScreen.css` の旧仕様 CSS 削除**
   - `.battle-confirm-targets` / `.battle-confirm-target` およびその派生クラス群（`.battle-confirm-target-name`, `-types`, `-hp`, `-hpfill`, `-fatigue`, `-eval`, `-speed`, `-damage`, `-fainted` 等）
     - `BattleConfirmBox.jsx` から相手データ表示が廃止済みのため未参照の見込み。
   - `.battle-lines`
     - 旧 3D プレーン時代の残骸の見込み。
   - `.battle-status`
     - 旧カード内ステータス枠（現 `.hud-card` へ移行済み）の見込み。
   - その他、JSX / テストから参照されていない未使用セレクタがあれば、参照 0 件を確認の上で削除。
3. **`src/index.css` の仮実装 CSS 削除**
   - `/* ===== バトル画面（仮） ===== */` 以降の `.battle-teams`, `.team-panel`, `.team-panel-title`, `.team-row`, `.team-row-label`, `.team-member`, `.team-img`, `.team-member-name`
     - 参照 0 件を確認して削除。
4. **Step 1 検証**
   - `npm run build` および `npm run test:e2e` を実行し、全件 PASS することを確認。

---

### Step 2: 巨大な静的パーツのファイル分離（可読性・Repomix 除外性向上）

1. `src/components/battle/BattleStage.jsx` 内の `StadiumBackdrop` コンポーネント（スタジアム背景・芝生 SVG）を、`src/components/battle/StadiumBackdrop.jsx` として独立ファイルに切り出してください。
   - `BattleStage.jsx` から `import StadiumBackdrop from "./StadiumBackdrop.jsx";` で読み込む形にします。
   - SVG の属性・構造・クラス名は一切変更しないでください。
2. **Step 2 検証**
   - `npm run build` および `npm run test:e2e` を実行し、全件 PASS することを確認。

---

### Step 3: ルート直下・`e2e/` の一時ファイル／旧スクリプト棚卸し

1. ルート直下の旧検証スクリプト（`verify-fatigue.mjs`, `verify-flow.mjs`, `verify-hud.mjs`, `verify-p2-replace.mjs`, `verify-step1-multi.mjs`, `verify-step1-online-cpu.mjs` 等）および `e2e/_debug-cpu.mjs`, `e2e/_screenshot-confirm.spec.js` について：
   - `package.json` の `scripts` から参照されていないことを確認してください。
   - **重要**: `test-fatigue.mjs`, `verify-effectiveness.mjs`, `verify-unit.mjs`（単体テスト）および `package.json` から参照されている `e2e/verify-mock-e2e.mjs`, `e2e/test-online-cpu-battle.mjs` は**削除しないでください**。
   - それ以外の「旧UI（廃止済み `.battle-command` 等）に依存していて動かなくなっている一時検証スクリプト」は削除するか、削除判断が微妙なものは `.repomixignore` に追記する形にしてください（迷ったら削除せず `.repomixignore` で除外する安全側を取ること）。
2. `.repomixignore` を確認し、以下が含まれていなければ追記して Repomix 出力を軽量化してください：
   - 一時デバッグ・スクショ用ファイル（`e2e/_*`, `output/**`, `playwright-report/**`, `test-results/**`）
   - 残置した旧手動検証スクリプト（ある場合）

---

### Step 4: 最終検証と完了報告

以下をすべて実行し、エラー・失敗が 0 件であることを確認してください。

```bash
npm run build
node test-fatigue.mjs
node verify-effectiveness.mjs
npm run test:e2e
```

完了報告には以下をまとめてください：

1. **削除したファイル・CSS セレクタ一覧**（および削減されたおおよその行数）
2. **分離・リファクタリングしたファイル一覧**
3. **残置したファイルとその理由**（迷って残したものがある場合）
4. **最終検証コマンドの実行結果サマリ**（build / 単体テスト / E2E テストの PASS/FAIL 数）
