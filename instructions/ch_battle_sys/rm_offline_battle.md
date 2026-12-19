# オフライン対戦モード削除 実装指示書

## 概要・目的

本プロジェクトから「1だいで たいせん（オフライン）」モードを削除し、オンライン対戦（およびその中のCPU対戦）のみに一本化する。
コードベースの保守性を向上させ、不要なコンポーネント・テスト・i18nキー・スタイルを整理する。

## 作業方針（Opencode + Qwen 3.8 27b 向け）

- **1フェーズずつ**実行し、各フェーズの完了条件（コマンド・確認事項）を満たしてから次へ進むこと。
- 共通ロジックは `src/utils/battleLogic.js` に既に集約されているが、**一部のテストスクリプトが `BattleScreen.jsx` から再エクスポートされた関数を import している**点に注意する（Phase 2 で対処）。
- `BattleScreen.css` は `OnlineBattleScreen.jsx` でも共用しているため、**絶対に削除しないこと**。

---

## Phase 1: ルーティングとエントリー画面の整理

### 目標

アプリ起動時にオフライン対戦を選択できなくし、オンラインロビー（またはモード選択なし）に遷移するようにする。オフライン専用の画面コンポーネントを削除する。

### 対象ファイル

1. `src/App.jsx`（修正）
2. `src/components/EntryScreen.jsx`（修正）
3. `src/components/HandoverScreen.jsx`（削除）

### 具体的な変更内容

#### 1. `src/App.jsx`

- `EntryScreen`, `HandoverScreen`, `BattleScreen` の import を削除する。
- `phase` ステートの初期値を `"MODE"` のままにする場合、`ModeSelectScreen` から「1だいで たいせん（オフライン）」ボタン (`onSelectOffline`) を削除する。
  - ※「オンライン対戦」ボタンと言語切替ボタン、クレジットのみ残す。
- `p1Team`, `p2Team`, `startOffline`, `confirmP1`, `handleHandover`, `confirmP2` を削除する。
- `switch (phase)` から `ENTRY_P1`, `HANDOVER_TO_P2`, `ENTRY_P2`, `BATTLE` のケースを削除する。
- `useEffect` の BGM 停止条件および `app-shell-battle` クラス付与条件を `phase === "ONLINE_BATTLE"` のみに変更する。

#### 2. `src/components/EntryScreen.jsx`

- 現在は `OnlineLobbyScreen.jsx` から `singlePlayerLabel` を渡して呼ばれており、常に `isSingleMode === true` として動作する。
- 以下のオフライン用分岐・props を削除し、オンライン（1人用チーム登録）専用に単純化する：
  - Props から `player`, `playerColor`, `selected`, `onConfirm` を削除する（`singlePlayerLabel`, `onSingleComplete`, `onCancel` のみにする）。
  - `isSingleMode` 変数を削除し、常にシングルモードの UI・文言（`entry.titleSingle`, `entry_single` ボイス、キャンセルボタン、おまかせ6たいボタン）を表示する。
  - 決定ボタンの `onClick` は `onSingleComplete(team)` を直接呼ぶ。

#### 3. `src/components/HandoverScreen.jsx`

- ファイルを削除する。

### 完了条件

- `npm run build` がエラーなく通ること。
- アプリを起動し、タイトル画面にオフライン対戦ボタンが表示されないこと。
- オンライン対戦（またはCPU対戦）→チーム登録→バトル開始の一連の流れが動作すること。

---

## Phase 2: テストスクリプトの import 先変更と BattleScreen.jsx の削除

### 目標

`BattleScreen.jsx` に依存しているユニットテストの import 先を `battleLogic.js` に変更し、`BattleScreen.jsx` とオフライン専用検証スクリプトを削除する。

### 対象ファイル

1. `test-fatigue.mjs`（修正）
2. `verify-unit.mjs`（修正）
3. `src/components/BattleScreen.jsx`（削除）
4. `verify-hud.mjs`（削除）
5. `verify-step1-multi.mjs`（削除）
6. `screenshot-responsive-check.mjs`（削除）

### 具体的な変更内容

#### 1. `test-fatigue.mjs`

- `server.ssrLoadModule("/src/components/BattleScreen.jsx")` を `server.ssrLoadModule("/src/utils/battleLogic.js")` に変更する。

#### 2. `verify-unit.mjs`

- `server.ssrLoadModule("/src/components/BattleScreen.jsx")` を `server.ssrLoadModule("/src/utils/battleLogic.js")` に変更する。
- 後半の `canUseGimmick` のための重複 `ssrLoadModule` はそのままでもよいが、冒頭の分割代入にまとめてもよい。

#### 3. ファイル削除

以下のファイルを削除する（`BattleScreen.css` は `OnlineBattleScreen.jsx` が使用するため**削除しない**）：

- `src/components/BattleScreen.jsx`
- `verify-hud.mjs`（オフライン対戦のUIを操作するE2Eスクリプトのため）
- `verify-step1-multi.mjs`（オフライン対戦のエフェクトを検証するスクリプトのため）
- `screenshot-responsive-check.mjs`（オフライン対戦画面のスクショ確認スクリプトのため）

### 完了条件

- `node test-fatigue.mjs` が全件 PASS すること。
- `node verify-unit.mjs` が全件 PASS すること。
- `node verify-effectiveness.mjs` が全件 PASS すること。
- `npm run build` がエラーなく通ること。

---

## Phase 3: 不要な CSS・i18n キー・音声アセットのクリーンアップ

### 目標

オフライン対戦削除によって未使用となったスタイル、翻訳キー、音声ファイルを整理する。

### 対象ファイル

1. `src/components/BattleScreen.css`（修正）
2. `src/index.css`（修正）
3. `src/i18n/locales/ja.json`（修正）
4. `src/i18n/locales/en.json`（修正）
5. `public/voices/ja/` 配下の不要な wav ファイル（削除）

### 具体的な変更内容

#### 1. `src/components/BattleScreen.css`

以下のオフライン専用セレクタを削除する：

- `.battle-reset-hp`, `.battle-reset-hp:active`
- `.battle-order-badge`, `.battle-order-badge-first`
- `.battle-message-reset`, `.battle-message-reset:active`, `.battle-message-reset:disabled`, `.battle-message-reset:disabled:active`
- `.battle-handover`, `.battle-handover-window`, `.battle-handover-title`, `.battle-handover-sub`, `.battle-handover-btn`, `.battle-handover-btn:active`

#### 2. `src/index.css`

以下のオフライン専用セレクタを削除する：

- `.handover-message`

#### 3. `src/i18n/locales/ja.json` および `en.json`

以下の未使用キーを削除する：

- `app.modeOffline`
- `entry.titleMulti`
- `handover` セクション全体（`windowTitle`, `screenLine1`〜`3`, `battleTitle`, `battleSubSelect`, `battleBtnSelect`, `battleSubReplace`, `battleBtnReplace`）
- `battle.benchP1`, `battle.benchP2`
- `battle.resetHpBtn`, `battle.resetHpTitle`
- `battle.selectP1`, `battle.selectP2`
- `battle.speedTieOffline`, `battle.speedDiffOffline`
- `battle.replaceP1Msg`, `battle.replaceP2Msg`
- `battle.leadAllFainted`, `battle.reselectBtn`, `battle.reselectResetBtn`
- `battle.orderFirst`, `battle.orderSecond`
- `splash.turnPlayer`, `splash.replacePlayer`
- `voice.entry_multi`, `voice.turn_p1`, `voice.turn_p2`, `voice.handover_p2`, `voice.win_p1`, `voice.win_p2`

#### 4. `public/voices/ja/` の音声ファイル削除

以下の未使用 wav ファイルを削除する：

- `entry_multi.wav`
- `turn_p1.wav`
- `turn_p2.wav`
- `handover_p2.wav`
- `win_p1.wav`
- `win_p2.wav`

### 完了条件

- `npm run build` がエラーなく通ること。
- `node verify-step1-online-cpu.mjs` が PASS すること（オンライン・CPU対戦の動作確認）。
- コードベース全体で `BattleScreen.jsx` / `HandoverScreen` / `modeOffline` への参照が残っていないこと。
