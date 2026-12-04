# 指示書：Step Net-2 オンラインロビー画面（ルーム作成・合言葉参加・6体エントリー同期）

あなたは React フロントエンドエンジニアです。
Step Net-1 で実装したサーバー側のルーム管理 API（`/api/rooms`）と接続し、**2台の端末から「ルーム作成（P1）」「4桁の合言葉で参加（P2）」「各自の6体パーティ登録」「両者の準備完了同期（HTTP ポーリング）」**を行えるロビー機能を実装してください。

## 0. 最重要ルール（スコープ厳守・既存機能保護）

すでに正常動作しているオフライン対戦・カメラ認識・SQLite DB・管理画面・Step Net-1 のサーバー API を壊さないため、以下を厳守してください。

- **作成・編集対象ファイル（最小限のみ）：**
  1. 【新規】`src/utils/roomApi.js`（`/api/rooms` 通信用クライアントヘルパー）
  2. 【新規】`src/components/OnlineLobbyScreen.jsx`（または `src/OnlineLobbyScreen.jsx`：既存構成に合わせる）
  3. 【新規】`src/components/OnlineLobbyScreen.css`（または `src/OnlineLobbyScreen.css`）
  4. 【更新】`src/App.jsx`（モード切替：「1台で対戦（オフライン）」と「2台で通信対戦（オンライン）」の導線追加）
  5. 【更新】`src/EntryScreen.jsx`（または `src/components/EntryScreen.jsx`）※オンライン用の **1プレイヤー専用モード（任意 Props）** を最小限の差分で追加。既存のオフライン2人登録の挙動は一切変えないこと。
- **編集禁止ファイル：** `BattleScreen.jsx`、`BattleScreen.css`、`AttackEffectOverlay.jsx`、`SpecialCutInOverlay.jsx`、`CameraScanModal.jsx`、`server/` 配下、`ocr_server/` 配下、`vite.config.js`、`package.json` は**一切編集しないでください**。
- **新規ライブラリ禁止：** ブラウザ標準の `fetch` と `setInterval`（ポーリング）のみを使用してください。

---

## 1. `src/utils/roomApi.js` の新規作成（API クライアント）

Step Net-1 の Express API と通信する軽量なヘルパー関数群を作成してください。すべてレスポンスが `!res.ok` のときはサーバーの `error` メッセージを含む `Error` を投げること。

1. `createRoom(team)` → `POST /api/rooms`（`body: team ? { team } : {}`）→ `{ roomCode, player, state }`
2. `joinRoom(roomCode)` → `POST /api/rooms/${encodeURIComponent(roomCode)}/join` → `{ roomCode, player, state }`
3. `fetchRoomState(roomCode, player)` → `GET /api/rooms/${encodeURIComponent(roomCode)}?player=${encodeURIComponent(player)}` → `state`
4. `submitRoomTeam(roomCode, player, team)` → `POST /api/rooms/${encodeURIComponent(roomCode)}/team`（`body: { player, team }`）→ `state`
5. （Step Net-3 / 4 用に先行定義してよい）`submitSelect`, `submitReplace`, `requestRematch`

---

## 2. `EntryScreen.jsx` の最小限拡張（1プレイヤー専用モード対応）

既存のカメラ認識（`CameraScanModal`）やポケモンマスタ選択 UI を重複実装せずそのまま再利用するため、`EntryScreen` に以下の **オプショナル Props** を追加してください（未指定時は従来通りのオフライン 2人登録モードで動作する）。

- `singlePlayerLabel`（例：`'P1'` または `'P2'`、未指定なら従来モード）
- `onSingleComplete`（`function(team6)`：6体揃って「決定」を押したときに呼ばれるコールバック）
- `onCancel`（ロビーへ戻るための任意コールバック）

### 1プレイヤー専用モード時の挙動

- `singlePlayerLabel` が指定されている場合：
  - P1 / P2 の切り替えタブ（または 2人分の枠）は出さず、指定された 1 プレイヤー分（6体枠）のみを表示する。
  - ヘッダーに「`{singlePlayerLabel} の パーティとうろく（つうしんたいせん）`」のように表示する。
  - 6体（または最小構成）が揃って確定ボタンを押したら、`onSingleComplete(team)` を呼び出す。

---

## 3. `OnlineLobbyScreen.jsx` ＆ `.css` の新規作成

金銀風（`DotGothic16`、白背景＋太黒枠、`max-width: 420px`）の既存デザインに合わせて、以下の **3 つの画面ステップ** を管理するコンポーネントを作成してください。

### ステップ ①：入室メニュー（`roomCode === null`）

- **「ルームを つくる（P1）」ボタン：**
  - 押下で `createRoom()` を呼び、`roomCode` と `player = 'P1'` を保存してステップ ②（待機／パーティ登録）へ進む。
- **「ルームに はいる（P2）」フォーム：**
  - 4桁の数字入力欄（`inputMode="numeric"`, `maxLength={4}`, 大きめの文字で入力しやすく）＋「さんか する」ボタン。
  - 押下で `joinRoom(code)` を呼び、成功したら `roomCode` と `player = 'P2'` を保存してステップ ②へ進む。
  - ルーム不在（404）や満員（409）の場合は、エラーメッセージを分かりやすく画面内に表示する。
- **「タイトルへ もどる」ボタン：** `onBack()` を呼ぶ。

### ステップ ②：ルーム待機 ＆ 自分のパーティ登録

ルーム入室後、**1000ms（1秒）間隔で `fetchRoomState(roomCode, player)` をポーリング**する（アンマウント時・退出時に必ず `clearInterval` でクリーンアップすること）。

- **上部ルーム情報バー（常時表示）：**
  - **ルームコード（4桁）** を大きく見やすく表示（例：`ルーム: 4821`）。
  - 自分：`P1` または `P2` バッジ。
  - 相手の入室状況：`あいて: 入室ずみ` / `あいて: 待機中…`。
  - 準備状況：`P1: じゅんびOK / えらびちゅう`、`P2: じゅんびOK / えらびちゅう`。
- **自分のパーティが未登録（`!hasSubmittedTeam`）の間：**
  - 「パーティを とうろくする」ボタン（または直接 `EntryScreen` を `singlePlayerLabel={player}` で表示）を配置し、6体登録が完了したら `submitRoomTeam(roomCode, player, team)` を呼ぶ。
  - ※P1 は P2 の入室を待たずに自分のパーティ登録を先に済ませられるようにすると体験が良い。
- **自分のパーティ登録完了後（`hasSubmittedTeam === true`）：**
  - 自分の登録済み6体のアイコン・名前一覧を表示し、以下の待機メッセージを出す：
    - P2 未入室時：「あいてに ルームコード `XXXX` を おしえてね！」
    - P2 入室済み・相手未登録時：「あいてが パーティを とうろくするのを まっています…」

### ステップ ③：両者の準備完了（`roomState.status === 'SELECT'`）

- ポーリングで `roomState.status === 'SELECT'` を検知したら、自動的に **オンラインバトル開始通知（`onBattleReady({ roomCode, player, initialRoomState: roomState })`）** を `App.jsx` へ渡す。
- ※Step Net-3 でオンライン対応 `BattleScreen` を接続するまでの仮画面（`App.jsx` 側）として、**「通信バトル じゅんび かんりょう！」画面**（ルームコード・自分の立場 P1/P2・先発3体ずつの名前表示＋「ロビーへ もどる」ボタン）を表示し、2端末間で確実に同期が完了したことを目視確認できるようにする。

---

## 4. `App.jsx` の更新（モード選択の追加）

- 既存のオフライン画面遷移を壊さず、最初の画面（または `EntryScreen` の上部／モード選択画面）で以下を選べるようにする：
  - **「1だいで たいせん（オフライン）」**：従来の `EntryScreen` → `BattleScreen`
  - **「2だいで つうしんたいせん（オンライン）」**：`OnlineLobbyScreen` →（`onBattleReady`）→ Step Net-3 差し込み用の準備完了確認画面
- オンラインモード中に「もどる」を押したら、最初の画面へ安全に戻れること。

---

## 5. 実行・確認手順

1. `src/utils/roomApi.js`、`OnlineLobbyScreen.jsx` / `.css` を作成し、`EntryScreen.jsx` と `App.jsx` を更新する。
2. 編集禁止ファイル（`BattleScreen.jsx`、`CameraScanModal.jsx`、`server/`、`ocr_server/` 等）が一切変更されていないことを確認する。
3. `npm run build` を実行し、ビルドエラー・構文エラーがないことを確認する。
4. 完了報告にて、追加した画面遷移・ポーリング仕様・`EntryScreen` の 1プレイヤーモード拡張内容を簡潔に報告すること。
