# 指示書：6ターン制の廃止と「3体先に倒した方が勝ち」への勝利条件変更

## 1. 目的

- 最大 6 ターンでの強制終了（`turn >= MAX_TURNS`）を**廃止**する。
- 勝利条件を「**3 体先に倒した側が勝利**」にする。自側の KO 数（相手を倒した数）が 3 に達した時点で即終了。
- ターン数は表示用（`TURN {turn}`）にのみ残し、上限は持たない。

## 2. ルール仕様（確定済み）

- **終了条件**: 自側の KO 数が **3 に達した時点で即終了**。3 体先に倒した側が勝利。
- **チェックのタイミング**: `resolveTurn()` 内で**先攻攻撃後・後攻攻撃後の各直後**に判定する。先攻の攻撃で 3 KO に達した場合は後攻の攻撃を実行せず即 `RESULT`（`skippedSecond` は `null`。ひんしによる後攻スキップとは別現象のためメッセージを付さない）。
  - 同一ターン内 3-3 KO の両倒しは、先攻判定が先に発火するため発生しない。
- **フォールバック維持**: 3 体未満のチーム編成では KO=3 が到達不可のため、**全滅（生存数 0）** を終了条件として残す。このケースのみ `judgeBattleResult` の既存優先順位（KO数 → 残りHP合計 → 引き分け）が機能する。通常 6 体編成では DRAW は事実上到達不能。
- **安全上限なし**: ゲームロジック（engine / mock / roomManager）には安全上限を**設けない**（純粋 KO-3 のみ）。
- **シミュレーターのみの安全策**: `scripts/simulate-battles.mjs` のツール自体がハングしないための**ツールレベルの安全反復上限（例: 200 ターン）**を置く。ゲームルールには影響しない。未決着試合は統計上の引き分けとして計上する。
- `judgeBattleResult` / `countAlive` / `calcTotalRemainingHp` の関数本体・シグネチャは**変更しない**（フォールバックとして維持）。

## 3. 変更ファイル一覧（14 ファイル）

### 3.1 バトルエンジン（核心）

**`battle-app/server/services/battleEngine.js`**

- `MAX_TURNS` エクスポートを削除。
- `resolveTurn()` の勝敗判定セクション（現 `p1Alive === 0 || p2Alive === 0 || turn >= MAX_TURNS` 条件）を以下に変更：
  1. **先攻攻撃の直後**: 先攻側の KO 数（`相手 initialTotal - 相手生存数`）が 3 以上、または相手全滅なら `nextStatus = 'RESULT'`、`battleResult = judgeBattleResult(...)`、後攻攻撃は実行しない（`skippedSecond = null`）。
  2. **後攻攻撃の直後**: 同様に後攻側の KO 数 >= 3、または先攻側全滅なら `RESULT`。
  3. それ以外（KO < 3 かつ双方生存）: 従来どおり `REPLACE` / `SELECT` 判定。
- 疲労更新（`updateFatigue`）は従来どおり維持。

### 3.2 E2E モックサーバー（engine と同一仕様）

**`battle-app/e2e/mocks/mockBattleServer.js`**

- `MAX_TURNS` 定数（`const MAX_TURNS = 6;`）を削除。
- `resolveTurn()` に 3.1 と同一の勝利条件変更を適用。
- ルーム作成時の状態（`maxTurns: MAX_TURNS`）と `serializeRoomForPlayer` の state 視図（`maxTurns: room.maxTurns`）から `maxTurns` を削除。

### 3.3 ルーム状態

**`battle-app/server/services/roomManager.js`**

- `MAX_TURNS` import を削除。
- ルーム作成時の `maxTurns: MAX_TURNS` を削除。
- state 視図の `maxTurns: room.maxTurns` を削除。

### 3.4 クライアント共用ロジック

**`battle-app/src/utils/battleLogic.js`**

- `BALANCE_CONFIG.maxTurns: 6` を削除。
- `export const MAX_TURNS` を削除。
- `judgeBattleResult` 等は不変。

### 3.5 フロントエンド UI

**`battle-app/src/components/OnlineBattleScreen.jsx`**

- `const maxTurns = roomState?.maxTurns ?? 6;` を削除。
- `computePhaseVoice` / `computePhaseSplash` への `maxTurns` 引数・useEffect 依存から削除。
- ヘッダー表示 `TURN {turn}/{maxTurns}` → **`TURN {turn}`**。

**`battle-app/src/utils/battlePhaseVoice.js`**

- `computePhaseVoice` / `computePhaseSplash` の `maxTurns` 引数を削除。
- ボイスキーの `turn >= maxTurns ? "turn_final"` 分岐を廃止 → `turn <= 5 ? turn_my_${turn} : "turn_my"`。
- スプラッシュの `turn >= maxTurns ? t("splash.finalTurn")` 分岐を廃止（常に `t("splash.turnNumber", { turn })`）。
- サブタイトルは `t("splash.turnSub", { turn })`（maxTurns 不要）。

**`battle-app/src/i18n/locales/ja.json` / `en.json`**

- `splash.turnSub`: `"TURN {turn}/{maxTurns}"` → `"TURN {turn}"`。
- `splash.finalTurn` キーを削除。

**`battle-app/public/voices/ja/turn_final.wav`**

- 削除（参照ゼロ化）。

### 3.6 シミュレーター

**`battle-app/scripts/simulate-battles.mjs`**

- `BALANCE_CONFIG.maxTurns` 依存を削除。
- 決着条件を `turn === BALANCE_CONFIG.maxTurns` → **KO>=3 / 全滅**に変更。
- ループは KO>=3 / 全滅まで回し、**ツールレベルの安全反復上限（例: 200 ターン）**を付与。上限到達時は未決着として扱い、統計上の引き分けとして計上。
- 平均決着ターン・引き分け率の統計は変わる（引き分け率は ~0% 想定）。レポート形式は維持。

### 3.7 テスト

**`battle-app/verify-unit.mjs`**

- `MAX_TURNS` import と `check("MAX_TURNS === 6", ...)` を削除。
- `judgeBattleResult` テストは不変で有効（関数仕様変更なし）。

**`battle-app/server/services/testRoomBattle.js`**

- 現シナリオ（P2 フィールド 10HP×3、P1 全体攻撃 10 ダメージ）では新ルールで **T1 の P1 全体攻撃で 3 KO → 即 RESULT** となるため、以下を改写：
  - T2〜T6 ループ・疲労ブロック検証（`p1Blocked` / `p2Blocked`）・「6ターン経過で RESULT へ遷移」チェックを削除。
  - 交代・疲労カバレッジを残すため、P2 を**複数ターンかけて 3 KO に達する編成**へ変更（例: フィールド 10HP×1 ＋ 180HP×2、控え 10HP×2 ＋ 180HP×1）。T1 で 1 KO → REPLACE → T2 で 2 KO → REPLACE → T3 で 3 KO → RESULT（P1 勝利 3-0）を期待値化。
  - RESULT 中の選択 400・rematch 系チェックは維持。

**`battle-app/server/services/testCpuRoomBattle.js`**

- 同様に T1 で 3 KO → 即 RESULT となるため改写：
  - T1 の期待を「CPU 自動交代が完走し SELECT へ戻り turn=2」から「**即 RESULT（3-0 勝利）**」へ変更。
  - 1 試合完走ループ（`ops < 40`）は 0 回で RESULT 到達。
  - rematch 系チェックは維持。

**E2E（`battle-app/e2e/` 5 種）**

- `online-battle.spec.js`: `TURN 2/6` → `TURN 2`（デフォルト `fixedDamage=50`・`POKEMON_MASTER` の maxHp 139〜238 では T1 に KO なく T2 へ進行するためフローは不変）。
- `online-pvp-battle.spec.js`: `TURN 1/6` → `TURN 1`、`TURN 2/6` → `TURN 2`。
- `online-cpu-battle.spec.js`: `TURN 1/6` → `TURN 1`。`fixedDamage=200` では T1 即決着になるためコメント（「4ターン決着」等）を更新。完走ループ構造はそのまま通る。
- `online-tiebreak.spec.js`: `TURN 1/6` → `TURN 1`（2 箇所）。完走ループ構造は不変。
- `online-resume.spec.js`: `TURN 2/6` → `TURN 2`（`fixedDamage=10` で T1 に KO ないためフローは不変）。

**`battle-app/verify-step1-online-cpu.mjs`**

- `text=TURN 1/6` → `text=TURN 1`。

### 3.8 ドキュメント

- `README.md` に 6 ターン制のゲームルール記述は存在しないため変更不要。
- `sim.md` / `instructions/` 内の過去の実行報告・指示書は履歴のため**変更しない**。

## 4. 検証

完了報告前に以下を実行して回帰がないことを確認する：

```bash
# 本番ビルド
npm run build

# 純粋関数の単体テスト
node verify-unit.mjs
node test-fatigue.mjs
node verify-effectiveness.mjs

# サーバーロジックの単体テスト
node server/testCpuAgent.js
node server/db/testDb.js
node server/db/testOcrSearch.js
node server/services/testCpuRoomBattle.js
node server/services/testPickOcrParser.js
node server/services/testRoomBattle.js
node server/services/testRustfsStore.js

# モックサーバーを使った E2E テスト
npm run test:e2e
```

## 5. 受入基準

- [ ] 6 体編成の通常対戦で、自側 KO 数が 3 に達した瞬間に `RESULT` へ遷移し、`ResultModal` が勝者（3 体先に倒した側）を表示する。
- [ ] 先攻の攻撃で 3 KO した場合、後攻の攻撃演出が実行されない（`skippedSecond` なしの `RESULT`）。
- [ ] バトル画面ヘッダーが `TURN {turn}`（`/6` 付きでない）で表示され、ターン数に上限がない。
- [ ] `さいしゅう ターン！` スプラッシュ・`turn_final.wav` が存在しない。
- [ ] 3 体未満のチーム編成でも全滅で終了し、`judgeBattleResult` のフォールバック（KO → 残りHP → 引き分け）で勝敗が確定する。
- [ ] `maxTurns` が API state 上に存在しない（`roomManager` / モックの state 視図）。
- [ ] 上記の全検証コマンドが成功する。
