# タイプ3すくみ（同速先攻ミニゲーム）実装指示書

## 1. 背景と要件

現在、両プレイヤーが攻撃ポケモンを選択した際、すばやさ（`spd`）が同じ（同速）だった場合はサーバー側でランダムに先攻・後攻を決定している。
これを年齢差や通信ラグの影響を受けにくい **「タイプ3すくみ（ほのお・みず・くさ）」** のミニゲームに置き換える。

### 確定仕様

- **3つの手（タイプ）**:
  - `ほのお`（`くさ` に勝つ）
  - `くさ`（`みず` に勝つ）
  - `みず`（`ほのお` に勝つ）
- **あいこ時のルール**: 最大 **5回（ラウンド）** まで勝負する。5回目もあいこで決着がつかない場合はサーバー側でランダムに先攻を決定する。
- **制限時間**: **10秒**。制限時間を超えて未選択だったプレイヤーは、サーバー側でランダムに自動選択する（クライアント側でもタイマー0で自動送信してよい）。
- **CPU対戦**: P2（CPU）は `ほのお` → `みず` → `くさ` の**固定サイクル**で選択する（1ラウンド目=`ほのお`、2ラウンド目=`みず`、3ラウンド目=`くさ`、4ラウンド目以降は循環。乱数に頼らず再現可能・予測可能）。
- **メガシンカとの兼ね合い**: メガシンカ発動時はメガ後の `spd` を用いて同速判定を行う（`getEffectiveAttacker`）。

> **注記**: `.repomixignore` により `server/` 配下は解析対象外のため、実サーバー側（`server/`）の実装時は Step 2・Step 3 と同じ仕様で `e2e/mocks/mockBattleServer.js` と揃えること。

---

## 2. 全体設計

### 2.1 ルームステータス遷移

```text
SELECT (両者選択揃い)
  ├─ spd に差がある ──────────→ そのままターン解決 (SELECT / REPLACE / RESULT)
  └─ spd が同じ (同速) ───────→ TIEBREAK (round: 1, deadlineAt: now + 10000)
                                    ├─ 勝敗決定 ──────→ 勝者先攻でターン解決
                                    ├─ あいこ (round < 5) → round + 1, 選択リセット, deadlineAt 更新
                                    └─ あいこ (round === 5) → ランダムで先攻決定してターン解決
```

### 2.2 API 仕様

- **新規エンドポイント**: `POST /api/rooms/:code/tiebreak`
  - リクエストボディ:
    ```json
    {
      "player": "P1",
      "choice": "ほのお"
    }
    ```
    （`choice` は `"ほのお"` / `"みず"` / `"くさ"` のいずれか）
  - レスポンス: `{ roomCode, player, state }`（既存の `/select` や `/replace` と同じ形式）

### 2.3 `serializeRoomForPlayer` に追加する `tiebreak` オブジェクト

`room.status === "TIEBREAK"` のとき、`state.tiebreak` に以下を含めて返す（それ以外は `null`）。

```js
tiebreak: room.status === "TIEBREAK"
  ? {
      round: room.tiebreak.round, // 1〜5
      maxRounds: 5,
      deadlineAt: room.tiebreak.deadlineAt, // UNIX ms (now + 10000)
      myChoice: room.tiebreak.choices[viewer] ?? null, // 自分の手（未選択なら null）
      hasSelected: room.tiebreak.choices[viewer] !== null,
      oppHasSelected: room.tiebreak.choices[opp] !== null, // 相手の手自体は隠す
      lastResult: room.tiebreak.lastResult, // 直前ラウンドがあいこだった場合: { p1Choice, p2Choice, outcome: "DRAW" }
    }
  : null;
```

---

## 3. 実装ステップ

### Step 1: 判定ヘルパー関数の追加（`battleLogic.js`）

**対象**: `battle-app/src/utils/battleLogic.js`

純粋関数と定数を追加し、サーバー・モック・ユニットテストで共有する。

```js
export const TIEBREAK_CHOICES = ["ほのお", "みず", "くさ"];
export const TIEBREAK_MAX_ROUNDS = 5;
export const TIEBREAK_TIMEOUT_MS = 10_000;

/**
 * タイプ3すくみの勝敗を判定する。
 * @returns {"P1" | "P2" | "DRAW"}
 */
export function judgeTiebreak(p1Choice, p2Choice) {
  if (p1Choice === p2Choice) return "DRAW";
  if (
    (p1Choice === "ほのお" && p2Choice === "くさ") ||
    (p1Choice === "くさ" && p2Choice === "みず") ||
    (p1Choice === "みず" && p2Choice === "ほのお")
  ) {
    return "P1";
  }
  return "P2";
}

export function pickRandomTiebreakChoice() {
  return TIEBREAK_CHOICES[Math.floor(Math.random() * TIEBREAK_CHOICES.length)];
}

// CPU（P2）のすくみの手：ほのの → みず → くさ の固定サイクルで、
// 乱数に頼らず再現可能・予測可能にしたいため。
export function cpuTiebreakChoiceForRound(round) {
  return TIEBREAK_CHOICES[(round - 1) % TIEBREAK_CHOICES.length];
}
```

### Step 2: E2Eモックサーバーの対応（`e2e/mocks/mockBattleServer.js`）

**対象**: `battle-app/e2e/mocks/mockBattleServer.js`

1. `battleLogic.js` から `TIEBREAK_CHOICES`, `TIEBREAK_MAX_ROUNDS`, `TIEBREAK_TIMEOUT_MS`, `judgeTiebreak`, `pickRandomTiebreakChoice` を import する。
2. `mockConfig` にテスト用フラグを追加する（既存 E2E テストの安定化・制御用）：
   - `enableTiebreak: false`（`true` にしたときだけ `TIEBREAK` フェーズへ入る。デフォルト `false` なら従来通り即 P1 先攻にして既存テストを壊さない）
   - `cpuTiebreakChoice: null`（テストから CPU の手を固定したい場合に指定）
3. ルーム状態に `tiebreak: null` を追加する。
4. `resolveTurn` の引数に `forcedFirstPlayer = null` を追加し、指定されていればそのプレイヤーを `first` にする（`isTie: true`）。
5. `POST /api/rooms/:code/select` で両者の選択が揃った際：
   - `mockConfig.enableTiebreak` が `true` かつ `p1Eff.spd === p2Eff.spd` であれば、`resolveCurrentTurn(room)` の代わりに `startTiebreak(room)` を呼んで `room.status = "TIEBREAK"` にする。
   - CPUモード時は `startTiebreak(room)` 直後に P2（CPU）の選択を `mockConfig.cpuTiebreakChoice ?? cpuTiebreakChoiceForRound(room.tiebreak.round)`（固定サイクル）でセットしておく。
6. `POST /api/rooms/:code/tiebreak` を実装する：
   - `room.status === "TIEBREAK"` かつ `TIEBREAK_CHOICES.includes(choice)` を検証する。
   - 期限切れ（`Date.now() > room.tiebreak.deadlineAt`）の場合は「未選択の相手側」のみをランダム補完して解決する（送信者自身の手は常に尊重）。
   - 両者の手が揃ったら `judgeTiebreak(p1Choice, p2Choice)` で判定：
     - `"P1"` / `"P2"`: 勝者を `forcedFirstPlayer` として `resolveCurrentTurn(room, winner)` を実行し、`room.tiebreak = null` にする。
     - `"DRAW"`: `round < TIEBREAK_MAX_ROUNDS` なら `lastResult = { p1Choice, p2Choice, outcome: "DRAW" }` を保存し、`round += 1`、選択リセット、`deadlineAt = Date.now() + TIEBREAK_TIMEOUT_MS`（CPUモードなら CPU の手を再セット）。
     - `"DRAW"` かつ `round >= TIEBREAK_MAX_ROUNDS`: ランダムで `"P1"` または `"P2"` を先攻にして `resolveCurrentTurn(room, randomWinner)` を実行。
7. `GET /api/rooms/:code` などのポーリング時にも、`room.status === "TIEBREAK"` かつ `Date.now() > room.tiebreak.deadlineAt` であればサーバー側で未選択のプレイヤーにランダムな手を自動割り当てし、進行を確定させる。
8. `serializeRoomForPlayer` に `tiebreak` フィールドを追加する。
9. `POST /api/rooms/:code/rematch` や `resetToSelect` で `room.tiebreak = null` にリセットする。

### Step 3: 本番サーバー側の対応（`server/`）

**対象**: `server/` 配下のルーム管理・APIルート

- Step 2 と同一の API（`POST /api/rooms/:code/tiebreak`）・ステータス遷移（`TIEBREAK`）・タイムアウト補完（10秒）・最大5回あいこランダム決定を実装する。
- 本番サーバーでは `enableTiebreak` フラグは不要（常に同速で `TIEBREAK` へ遷移させる）。

### Step 4: フロントエンド API / Hook の追加

**対象**: `battle-app/src/utils/roomApi.js`, `battle-app/src/hooks/useRoomActions.js`

1. **`src/utils/roomApi.js`**:
   ```js
   export function submitTiebreak(roomCode, player, choice) {
     return postJson(`/${encodeURIComponent(roomCode)}/tiebreak`, {
       player,
       choice,
     });
   }
   ```
2. **`src/hooks/useRoomActions.js`**:
   - `handleTiebreakSelect(choice)` を追加し、`submitTiebreak(roomCode, myPlayer, choice)` を呼び出して `roomState` を更新し、`checkNewTurnResult(state)` を呼ぶ。

### Step 5: `TiebreakModal` コンポーネントの新規作成

**対象**:

- `battle-app/src/components/battle/TiebreakModal.jsx`（新規）
- `battle-app/src/components/battle/TiebreakModal.css`（新規）

1. **画面構成**:
   - タイトル: 「どうそく しょうぶ！」（ラウンド表示: `1 / 5` など）
   - カウントダウン表示（`deadlineAt - Date.now()` から残り秒数を `10` → `0` で表示）
   - 前回あいこだった場合、`lastResult` を表示（「あいこ！ もういちど！」）
   - 3つの大きなボタン（`ほのお` / `みず` / `くさ`）。既存の `TypeBadge`（`src/components/TypeBadge.jsx`）を流用してアイコンと色で分かりやすく表示する。
   - 自分の選択が終わって相手待ちの場合は「あいての せんたくまち…」と表示し、ボタンを `disabled` にする。
2. **タイムアウト時の自動送信**:
   - `deadlineAt` を過ぎて未選択の場合、クライアント側でもランダムに1つ選んで `onSelect(randomChoice)` を呼ぶ（二重送信は `submittedRef` で防止）。

### Step 6: `OnlineBattleScreen.jsx` と i18n への組み込み

**対象**:

- `battle-app/src/components/OnlineBattleScreen.jsx`
- `battle-app/src/i18n/locales/ja.json`
- `battle-app/src/i18n/locales/en.json`

1. **`OnlineBattleScreen.jsx`**:
   - `const showTiebreakModal = !isAnimating && status === "TIEBREAK" && Boolean(roomState?.tiebreak);` を定義する。
   - `<TiebreakModal isOpen={showTiebreakModal} tiebreak={roomState?.tiebreak} onSelect={handleTiebreakSelect} disabled={isSubmitting} />` をレンダリングする。
2. **i18n（`ja.json` / `en.json`）**:
   - `tiebreak` キーを追加する:
     - `title`, `hint`, `round`, `drawMsg`, `waitOpp`, `timeLeft`

---

## 4. テスト・動作確認

1. **ユニットテスト（`battle-app/verify-unit.mjs`）**:
   - `judgeTiebreak` の全9パターン（勝ち3・負け3・あいこ3）をテストし、全件 PASS を確認する。
2. **E2Eテスト（`battle-app/e2e/`）**:
   - 既存テストが `enableTiebreak: false` で従来通り PASS することを確認する。
   - 新規テスト（または追加ケース）で `enableTiebreak: true` を設定し、以下を確認する：
     - 同速時に `TiebreakModal` が表示されること。
     - 勝敗が決まったらモーダルが閉じ、勝者が先攻で攻撃して `TURN 2/6` へ進むこと。
     - あいこ時にラウンドが `2 / 5` に増え、5回連続あいこで自動決着すること。
3. **手動 / スマホ実機確認**:
   - CPU対戦で同速ポケモン同士をぶつけ、ランダムな手に対して勝敗・あいこ・10秒タイムアウトが破綻なく動くこと。

---

## 5. 変更対象ファイル一覧

| 種別       | ファイルパス                                                  | 変更内容                                                            |
| :--------- | :------------------------------------------------------------ | :------------------------------------------------------------------ |
| Utils      | `battle-app/src/utils/battleLogic.js`                         | `TIEBREAK_*` 定数、`judgeTiebreak`、`pickRandomTiebreakChoice` 追加 |
| Mock       | `battle-app/e2e/mocks/mockBattleServer.js`                    | `TIEBREAK` 状態、`/tiebreak` API、タイムアウト・CPU自動選択対応     |
| Server     | `server/` 内ルーム制御・ルート                                | 本番側の `TIEBREAK` 状態・`/tiebreak` API 実装                      |
| API        | `battle-app/src/utils/roomApi.js`                             | `submitTiebreak` 追加                                               |
| Hook       | `battle-app/src/hooks/useRoomActions.js`                      | `handleTiebreakSelect` 追加                                         |
| UI（新規） | `battle-app/src/components/battle/TiebreakModal.jsx` / `.css` | タイプ3すくみモーダル（`TypeBadge` 流用・10秒カウントダウン）       |
| UI         | `battle-app/src/components/OnlineBattleScreen.jsx`            | `TiebreakModal` の表示組み込み                                      |
| i18n       | `battle-app/src/i18n/locales/ja.json` / `en.json`             | `tiebreak` 文言追加                                                 |
| Test       | `battle-app/verify-unit.mjs` / `e2e/`                         | `judgeTiebreak` 単体テスト・E2E確認                                 |
