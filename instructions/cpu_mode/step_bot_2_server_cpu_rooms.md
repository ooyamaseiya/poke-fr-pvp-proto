# 指示書：Step Bot-2 サーバー側ルーム管理への CPU モード＆自動応答フック組み込み

あなたは Node.js（Express）バックエンドエンジニアです。
Step Bot-1 で作成した `server/cpuAgent.js` を既存のルーム管理（`roomManager.js` / `routes/rooms.js`）に組み込み、**1 端末から P1 としてアクセスするだけで、サーバーが P2（CPU）を自動操作してオンライン対戦を完結できる「CPU モード」**を実装してください。

## 0. 最重要ルール（スコープ厳守・既存機能保護）

すでに正常動作している 2 人オンライン対戦（PvP）・オフライン対戦・SQLite DB・管理画面・`cpuAgent.js` を壊さないため、以下を厳守してください。

- **作成・編集対象ファイル（3ファイルのみ）：**
  1. 【更新】`server/services/roomManager.js`（`mode: 'cpu'` 対応、P2 自動入室・自動パーティ登録、自動応答フックの追加）
  2. 【更新】`server/routes/rooms.js`（`POST /api/rooms` での `mode` / `aiLevel` 受付と SQLite からの CPU パーティ自動編成）
  3. 【新規】`server/services/testCpuRoomBattle.js`（P1 のみの操作で 1 試合完走〜再戦までを検証する自動テスト）
- **編集禁止ファイル：** `src/` 配下（フロントエンドの導線は Step Bot-3 で追加します）、`server/cpuAgent.js`、`server/services/battleEngine.js`、`server/db/` 配下、`server/public/` 配下、`ocr_server/` 配下、`vite.config.js`、`package.json` は**一切編集しないでください**。
- **既存 PvP モードの後方互換維持：** `mode` 未指定または `mode === 'pvp'` のときは、これまでと完全に同じ 2 人対戦ルームとして動作すること。
- **新規パッケージのインストール禁止：** 既存のモジュールと Node.js 標準機能のみを使用してください。

---

## 1. `server/services/roomManager.js` の拡張仕様

### ① ルーム作成（`createRoom`）の CPU モード対応

- `createRoom` の引数（オプション）に `mode = 'pvp'`, `aiLevel = 'random'`, `cpuTeam = null` を受け取れるようにする（既存の `createRoom(team)` 呼び出し形式も壊さないこと）。
- ルームオブジェクトに `mode`（`'pvp' | 'cpu'`）と `aiLevel`（`'random' | 'normal'` 等）を保持する。
- **`mode === 'cpu'` の場合：**
  - ルーム作成時点で `room.P2.joined = true` にする。
  - 渡された `cpuTeam`（6 体配列）を使って `initSideState(cpuTeam)` で P2 を即座に初期化する。
  - P1 の `team` も同時に渡されていれば `status = 'SELECT'`, `turn = 1` で即バトル開始状態にする。P1 の `team` が未渡しなら `status = 'TEAM_SETUP'` にする（P1 がパーティ登録した瞬間に自動で `SELECT` へ遷移する）。

### ② `serializeRoomForPlayer(room, viewer)` の拡張

- 返却オブジェクトに以下を追加する：
  ```javascript
  mode: room.mode || 'pvp',
  aiLevel: room.aiLevel || 'random',
  ```

### ③ CPU 自動応答フック（`runCpuAutoActions(room)`）の実装

`server/cpuAgent.js` から `chooseAttackIndex` と `chooseBenchIndex` をインポートし、**P1 のアクション直後にサーバー内で自動的に P2 の行動を解決する**内部ヘルパー `runCpuAutoActions(room)` を実装してください。

1. **ガード条件：** `if (room.mode !== 'cpu') return;`
2. **攻撃選択の自動応答：**
   - `room.status === 'SELECT'` かつ `room.P1.selectedIndex !== null` かつ `room.P2.selectedIndex === null` の場合：
     - `const cpuIdx = chooseAttackIndex(room, 'P2', room.aiLevel);`
     - `cpuIdx !== null` なら `room.P2.selectedIndex = cpuIdx` をセットし、既存のターン解決処理（`resolveTurn`）を実行して `lastTurnResult`・次フェーズを更新する。
3. **ひんし時の控え交代自動応答（複数体同時ダウン対応）：**
   - `room.status === 'REPLACE'` かつ `room.pendingReplaces.P2 === true` の場合：
     - 安全ガード付きループ（例：`let guard = 0; while (room.status === 'REPLACE' && room.pendingReplaces.P2 && guard < 6)`）で以下を繰り返す：
       1. `const benchIdx = chooseBenchIndex(room, 'P2', room.aiLevel);`
       2. `benchIdx === null` なら `room.pendingReplaces.P2 = false; break;`
       3. 既存の交代処理（最初のひんしスロットへ控えを投入し、控え配列から削除）を実行する。
       4. P2 にまだひんしスロットがあり控えも残っていればループ継続、そうでなければ `room.pendingReplaces.P2 = false` にする。
     - ループ終了後、**`!room.pendingReplaces.P1 && !room.pendingReplaces.P2`**（P1 も交代不要、または交代済み）なら、`room.turn += 1`、`room.status = 'SELECT'` へ遷移させる。
     - ※P1 も同時にひんしになっている場合は、P2 の交代だけ先に完了させ、`room.pendingReplaces.P1 === true` のまま `status = 'REPLACE'` で P1 の交代選択を待つこと。

### ④ フックの呼び出し箇所

- **`submitSelect` 内：** P1 の選択を保存した直後に `runCpuAutoActions(room)` を呼ぶ（これにより、P1 が `POST /api/rooms/:code/select` を送った 1 回のリクエスト内で「P2 の自動選択 → ターン計算 → 必要なら P2 の自動交代」まで完了し、最新の `state` が即座に返る）。
- **`submitReplace` 内：** P1 の交代処理が終わった直後に `runCpuAutoActions(room)` を呼ぶ（念のため P2 側が残っていれば確実に消化し、次ターンへ進める）。
- **`rematch` 内：** 既存の再戦処理で両者の `team`（P2 は `cpuTeam`）から HP・疲労・ターン（`1`）・`lastTurnResult`・`battleResult` が初期化され、`status = 'SELECT'` に戻ることを確認する。

---

## 2. `server/routes/rooms.js` の拡張仕様

### ① `POST /api/rooms` の拡張

- リクエストボディから `{ team, mode = 'pvp', aiLevel = 'random', cpuTeam }` を受け取る。
- `mode === 'cpu'` かつ `cpuTeam` が未指定の場合：
  1. `server/db/pokemonDb.js` から登録済みポケモン一覧を取得する。
  2. `pickCpuTeam(allPokemons, 6)`（`server/cpuAgent.js`）で 6 体パーティを自動編成する。
  3. もし DB が空（0 件）だった場合は、クラッシュを防ぐための軽量なフォールバック配列（例：`id`, `name`, `maxHp: 150`, `atk: 100`, `def: 100`, `spd: 3`, `moveName: 'たいあたり'`, `moveType: 'ノーマル'`, `moveCategory: '物理'`, `sprites: { front: '', back: '' }`）から 6 体を生成して渡す。
- `createRoom({ team, mode, aiLevel, cpuTeam })` を呼び、`201 Created` で `{ roomCode, player: 'P1', state }` を返す。

---

## 3. 自動テストスクリプト（`server/services/testCpuRoomBattle.js`）の作成

`node server/services/testCpuRoomBattle.js` を実行し、以下をすべて `assert` で検証してください。

1. **CPU ルーム作成＆即開始：**
   - `mode: 'cpu'` でルーム作成 → `P2.joined === true` かつ `P2.hasTeam === true` であること。
   - P1 がチーム登録した瞬間に `status === 'SELECT'`、`turn === 1` になること。
2. **P1 のみの操作でターン進行：**
   - P1 が `select` を 1 回呼ぶだけで、`lastTurnResult` が生成され、先攻・後攻の攻撃ログが入っていること。
3. **1 試合完走（ひんし交代含む）：**
   - 最大 6 ターン（または全滅まで）ループで P1 の操作（`SELECT` なら元気な先頭ポケモンを選択、`REPLACE` なら控えの先頭を選択）だけを実行し、P2 のひんし交代も含めて詰まらずに `status === 'RESULT'`（勝敗確定）まで到達すること。
4. **再戦（`rematch`）：**
   - `rematch` 実行後に `status === 'SELECT'`、`turn === 1`、`lastTurnResult === null` にリセットされ、再び P1 の `select` だけで 1 ターン目が解決できること。

---

## 4. 実行・確認手順

1. `server/services/roomManager.js` と `server/routes/rooms.js` を更新し、`server/services/testCpuRoomBattle.js` を作成する。
2. 編集禁止ファイル（`src/`、`server/cpuAgent.js`、`server/services/battleEngine.js`、`server/db/` 等）が一切変更されていないことを確認する。
3. 以下の 2 つのテストを実行し、**どちらも全件 PASS** することを確認する：
   - `node server/services/testCpuRoomBattle.js`（新規 CPU モードテスト）
   - `node server/services/testRoomBattle.js`（既存 PvP モードテストのリグレッション確認）
4. 完了報告にて、追加した仕様・両テストの実行結果を簡潔に報告すること。
