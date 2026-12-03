# 指示書：Step Net-1 サーバー側ルーム管理 API ＆ バトル計算エンジン（HTTP ポーリング方式）

あなたは Node.js（Express）バックエンドエンジニアです。
2台の端末から HTTP 経由で通信対戦（ルーム作成 → 4桁の合言葉で入室 → チーム登録 → 同時ブラインド選択 → サーバー計算結果の再生 → 控え交代 → 勝敗判定）を行うための、**サーバー側ルーム管理モジュールとバトル計算エンジン**を実装してください。

## 0. 最重要ルール（スコープ厳守・既存機能保護）

すでに正常動作しているオフラインバトル画面・カメラ認識・SQLite DB・管理画面（`/admin`）・OCR サーバーを壊さないため、以下を厳守してください。

- **作成・編集対象ファイル（最小限のみ）：**
  1. 【新規】`server/services/battleEngine.js`（純粋なバトル計算・疲労管理・交代・勝敗判定ロジック）
  2. 【新規】`server/services/roomManager.js`（インメモリルームストア・フェーズ遷移・プレイヤー視点サニタイズ・TTL掃除）
  3. 【新規】`server/routes/rooms.js`（`/api/rooms` ルーター定義）
  4. 【更新】`server/index.js`（`app.use('/api/rooms', roomsRouter)` のマウント追加のみ）
  5. 【新規】`server/services/testRoomBattle.js`（API と 1 試合通しシミュレーションを自動検証するテストスクリプト）
- **編集禁止ファイル：** `src/` 配下（フロントエンドは Step Net-2 以降で接続します）、`server/db/` 配下、`server/public/` 配下、`server/services/pokeMetaLookup.js`、`server/services/onnxExtractor.js`、`ocr_server/` 配下、`vite.config.js`、`package.json` は**一切編集しないでください**。
- **新規パッケージのインストール禁止：** Node.js 標準の `crypto` 等および既存の `express` のみを使用してください。
- **モジュール形式の統一：** 既存の `server/` 配下の形式（ESM または CJS）に必ず揃えてください。

---

## 1. `server/services/battleEngine.js` の実装仕様（既存ルールの完全移植）

既存の `BattleScreen.jsx` と同じルール・バランスをサーバー側（Single Source of Truth）で実行できるよう、以下の純粋関数群を実装してください。

### ① チーム初期化（`initSideState(team6)`）

- 6体のポケモン配列（最小1体〜最大6体）を受け取り、先頭3体を `field`、残り（index 3〜5）を `bench` に分ける。
- `field` の各ポケモンには以下を付与する：
  ```javascript
  {
    ...p,
    atk: typeof p.atk === 'number' ? p.atk : 100,
    def: typeof p.def === 'number' ? p.def : 100,
    spd: typeof p.spd === 'number' ? p.spd : 3,
    currentHp: p.maxHp,
    isFainted: false,
    fatigueTurns: 0,
  }
  ```
- `initialTotal`: `field.length + bench.length` も保持しておく（KO数計算用）。

### ② すばやさ比較（`determineTurnOrder(p1Pokemon, p2Pokemon)`）

- `p1Pokemon.spd > p2Pokemon.spd` → `{ first: 'P1', second: 'P2', isTie: false }`
- `p2Pokemon.spd > p1Pokemon.spd` → `{ first: 'P2', second: 'P1', isTie: false }`
- 同速 → ランダムで `'P1'` / `'P2'` を決め、`isTie: true` を返す。

### ③ ダメージ計算・全体攻撃（`calculateDamage(attacker, defender)` / `applyAoeAttack(attacker, defenderField)`）

- `base = Math.floor(attacker.atk * 0.65 - defender.def * 0.25)`
- `variance = 0.9 + Math.random() * 0.2`
- `damage = Math.max(15, Math.floor(base * variance))`
- `applyAoeAttack` では、相手 `defenderField` の生存ポケモン（`!p.isFainted`）全員にそれぞれ `calculateDamage` を適用し、`nextField`、各スロットごとのダメージ配列 `perTargetDamages`、合計ダメージ `totalDamage`、新たにひんしになったインデックス配列 `newlyFaintedIndices` を返す。

### ④ 疲労更新＆詰み防止（`updateFatigue(field, attackedSet)` / `preventSoftlock(field)`）

- 既存の `BattleScreen.jsx` と同一仕様：
  1. このターン攻撃していないポケモンで `fatigueTurns > 0` なら `-1`（下限 `0`）。
  2. このターン攻撃したポケモン（`attackedSet`）は `fatigueTurns = 2`。
  3. 生存ポケモンが1体以上いるのに全員 `fatigueTurns > 0` なら、生存者中の最小値 `minFatigue` を全生存者から差し引く。

### ⑤ 1ターンの解決（`resolveTurn(roomState, p1Sel, p2Sel)`）

両プレイヤーの選択インデックス（`p1Sel`, `p2Sel`）を受け取り、以下を順番に計算して更新後の状態と **`turnResult`（フロントのアニメーション再生用イベントログ）** を返す：

1. `determineTurnOrder(p1Field[p1Sel], p2Field[p2Sel])` で先攻・後攻を決定。
2. **先攻の攻撃：**
   - `applyAoeAttack` を実行し、`attacks` 配列に先攻の攻撃イベントを追加：
     ```javascript
     {
       attackerPlayer: firstPlayer,       // 'P1' | 'P2'
       defenderPlayer: secondPlayer,      // 'P2' | 'P1'
       attackerIndex: firstSel,
       defenderIndex: secondSel,
       attackerName: firstPokemon.name,
       moveName: firstPokemon.moveName || 'たいあたり',
       moveType: firstPokemon.moveType || 'ノーマル',
       moveCategory: firstPokemon.moveCategory || '物理',
       isSpecial: !!firstPokemon.isSpecial,
       gimmickType: firstPokemon.gimmickType || '',
       effectiveness: 1,
       totalDamage: firstAttackRes.totalDamage,
       perTargetDamages: firstAttackRes.perTargetDamages,
       fieldAfterAttack: firstAttackRes.nextField, // アニメーションの hp_drop 反映用スナップショット
       newlyFaintedIndices: firstAttackRes.newlyFaintedIndices,
     }
     ```
3. **後攻のひんしチェック＆後攻の攻撃：**
   - 先攻の攻撃後、後攻が選んだポケモンが `isFainted || currentHp <= 0` の場合：
     - 後攻の攻撃はスキップし、`skippedSecond: { player: secondPlayer, pokemonName: secondPokemon.name, reason: 'FAINTED' }` を記録。
   - 生存している場合：
     - `applyAoeAttack` を実行し、同様に `attacks` 配列へ後攻の攻撃イベントを追加。
4. **疲労更新：** `p1Field` / `p2Field` に `updateFatigue` を適用（実際に攻撃した側のみ `attackedSet` に追加）。
5. **勝敗・交代フェーズ判定：**
   - `countAlive(p1Field, p1Bench) === 0 || countAlive(p2Field, p2Bench) === 0 || roomState.turn >= 6` なら勝敗判定（`judgeBattleResult`：KO数 → 残りHP合計 → `DRAW`）を行い、次フェーズを `'RESULT'` とする。
   - そうでなければ、`p1NeedsReplace = p1Field.some(p => p.isFainted) && p1Bench.length > 0`、`p2NeedsReplace = p2Field.some(p => p.isFainted) && p2Bench.length > 0` を判定：
     - どちらか（または両方）が必要なら、次フェーズを `'REPLACE'` とし、`pendingReplaces: { P1: p1NeedsReplace, P2: p2NeedsReplace }` をセットする（2端末対戦では P1・P2 それぞれが自分の画面で控えを選べる）。
     - どちらも不要なら、`turn` を `+1` して次フェーズを `'SELECT'` に戻す。

---

## 2. `server/services/roomManager.js` の実装仕様

### ① ルームデータ構造（インメモリ `Map`）

- ルームコード：4桁の数字文字列（例：`'4821'`、既存ルームと重複しないよう生成）。
- 30分（`30 * 60 * 1000 ms`）操作がない古いルームはリクエスト時または定期タイマー（`unref()` 付き）で自動削除する。
- ルーム状態遷移（`status`）：
  - `'WAITING_P2'`：P1 がルーム作成済み、P2 入室待ち
  - `'TEAM_SETUP'`：P2 入室済み、両者の6体パーティ登録待ち
  - `'SELECT'`：ターン中、両者の攻撃ポケモン選択待ち
  - `'REPLACE'`：ひんし発生中、必要なプレイヤーの控え選択待ち
  - `'RESULT'`：試合終了（勝敗確定）

### ② ブラインド選択・控え情報のサニタイズ（`serializeRoomForPlayer(room, viewer)`）

`viewer` は `'P1'` または `'P2'`（未指定時は `'SPECTATOR'` 扱い）。
フロントエンドがポーリングで受け取る JSON には、**カンニング防止**のため以下を適用すること：

- `status === 'SELECT'` の間、相手がどのインデックスを選んだか（`selectedIndex`）は**隠す**（`null` にする）。代わりに `hasSelected: boolean` のみを返す。
- `status === 'TEAM_SETUP'` の間、相手が登録したパーティの詳細は伏せ、`hasTeam: boolean` のみを返す（バトル開始 `SELECT` になったら両者の `field` と相手 `benchCount` を公開する）。
- 返却オブジェクトの統一フォーマット：
  ```javascript
  {
    roomCode: room.code,
    status: room.status,
    turn: room.turn,
    maxTurns: 6,
    updatedAt: room.updatedAt,
    you: viewer, // 'P1' | 'P2'
    players: {
      P1: {
        joined: true,
        hasTeam: !!room.P1.team,
        hasSelected: room.P1.selectedIndex !== null,
        needsReplace: room.pendingReplaces.P1,
        koCount: ...,
        benchCount: room.P1.bench.length,
        field: room.status === 'SELECT' || room.status === 'REPLACE' || room.status === 'RESULT' ? room.P1.field : [],
        bench: viewer === 'P1' ? room.P1.bench : [], // 自分の控えのみ詳細を返す
      },
      P2: {
        joined: room.P2.joined,
        hasTeam: !!room.P2.team,
        hasSelected: room.P2.selectedIndex !== null,
        needsReplace: room.pendingReplaces.P2,
        koCount: ...,
        benchCount: room.P2.bench.length,
        field: room.status === 'SELECT' || room.status === 'REPLACE' || room.status === 'RESULT' ? room.P2.field : [],
        bench: viewer === 'P2' ? room.P2.bench : [],
      },
    },
    lastTurnResult: room.lastTurnResult, // 直近ターンの演出再生用イベントログ（未実行なら null）
    battleResult: room.battleResult,     // status === 'RESULT' のとき勝敗結果オブジェクト
  }
  ```

---

## 3. `server/routes/rooms.js` ＆ `server/index.js` の API 仕様

ベースパス：`/api/rooms`

1. **`POST /api/rooms`**（P1 がルーム新規作成）
   - リクエストボディ（任意）：`{ team?: Pokemon[] }`（作成と同時にパーティを渡すことも可能）
   - レスポンス（`201 Created`）：`{ roomCode, player: 'P1', state: serializeRoomForPlayer(room, 'P1') }`
2. **`POST /api/rooms/:code/join`**（P2 が合言葉で入室）
   - ルームが存在しない場合は `404`（`{ error: 'ルームが見つかりません' }`）。
   - すでに P2 が入室済みの場合は `409`（`{ error: 'このルームは満員です' }`）。
   - 正常時：`P2.joined = true`、ステータスを `'TEAM_SETUP'` へ進め、`200 OK` で `{ roomCode, player: 'P2', state: serializeRoomForPlayer(room, 'P2') }` を返す。
3. **`GET /api/rooms/:code`**（ポーリング用状態取得）
   - クエリパラメータ：`?player=P1` または `?player=P2`
   - ルームが存在しない場合は `404`。
   - 正常時：`200 OK` で `serializeRoomForPlayer(room, player)` を返す。
4. **`POST /api/rooms/:code/team`**（パーティ登録）
   - リクエストボディ：`{ player: 'P1' | 'P2', team: Pokemon[] }`（`team` は 1〜6 体の配列）
   - バリデーション不正・ルーム不在は `400` / `404`。
   - `initSideState(team)` で初期化して保存。**P1・P2 両者のパーティが揃った瞬間**、`status` を `'SELECT'`、`turn = 1` に遷移させる。
   - レスポンス（`200 OK`）：`serializeRoomForPlayer(room, player)`
5. **`POST /api/rooms/:code/select`**（攻撃ポケモンの選択確定）
   - リクエストボディ：`{ player: 'P1' | 'P2', index: number }`
   - `status !== 'SELECT'`、または対象ポケモンが `isFainted` / `fatigueTurns > 0` の場合は `400` を返す。
   - 該当プレイヤーの `selectedIndex = index` を保存。
   - **P1・P2 両者の `selectedIndex` が揃った瞬間**、`resolveTurn` を実行して `room.lastTurnResult`（`turnNumber` 付き）を保存し、双方の `selectedIndex` を `null` に戻して次の `status`（`'SELECT'` / `'REPLACE'` / `'RESULT'`）へ遷移する。
   - レスポンス（`200 OK`）：`serializeRoomForPlayer(room, player)`
6. **`POST /api/rooms/:code/replace`**（ひんし時の控え交代）
   - リクエストボディ：`{ player: 'P1' | 'P2', benchIndex: number }`
   - `status !== 'REPLACE'` または `!room.pendingReplaces[player]` の場合は `400`。
   - 最初の戦闘不能スロット（`isFainted === true`）に控えのポケモンを投入し、控えリストから削除。
   - そのプレイヤーにまだ戦闘不能スロットがあり、かつ控えが残っている場合は `pendingReplaces[player] = true` を維持（複数体同時ダウン対応）。
   - 完了したら `pendingReplaces[player] = false` にし、**`!pendingReplaces.P1 && !pendingReplaces.P2`（両者の交代がすべて完了）になったら**、`turn += 1` して `status = 'SELECT'` へ戻す。
   - レスポンス（`200 OK`）：`serializeRoomForPlayer(room, player)`
7. **`POST /api/rooms/:code/rematch`**（同じルームで再戦）
   - リクエストボディ：`{ player: 'P1' | 'P2' }`
   - 登録済みパーティを使って `initSideState` で両者の HP・疲労・ターン数（`1`）・`lastTurnResult`・`battleResult` を初期化し、`status = 'SELECT'` に戻す。
   - レスポンス（`200 OK`）：`serializeRoomForPlayer(room, player)`

---

## 4. 実行・確認手順

1. `server/services/battleEngine.js`、`server/services/roomManager.js`、`server/routes/rooms.js` を作成し、`server/index.js` に `/api/rooms` をマウントする。
2. 編集禁止ファイル（`src/`、`server/db/`、`server/public/`、`ocr_server/` 等）が一切変更されていないことを確認する。
3. 自動検証スクリプト `server/services/testRoomBattle.js` を作成・実行し、以下をすべて PASS させること：
   - ルーム作成（P1）→ 入室（P2）→ 6体パーティ登録 → 自動で `SELECT` 遷移
   - 片方だけ選択した状態で相手視点 `GET` したとき、相手の `selectedIndex` が伏せられている（ブラインド保護）こと
   - 両者選択で `resolveTurn` が走り、`lastTurnResult` に先攻・後攻の攻撃ログが生成されること
   - ひんし発生時に `REPLACE` 遷移し、交代完了後に次ターン `SELECT` へ戻ること
   - 再戦（`rematch`）で HP・ターンがリセットされること
4. 完了報告にて、実装した API エンドポイント一覧とテスト結果を簡潔に報告すること。
