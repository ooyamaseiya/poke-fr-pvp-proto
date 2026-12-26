# オンラインバトル レジューム機能 実装指示書

## 1. 目的と方針

ユーザーが誤ってブラウザをリロードしたりタブを閉じたりしたあと、**同じ端末・同じブラウザからルームコードを入力して対戦に復帰（レジューム）できる機能**を実装する。

### 役割分離（重要）

- **対戦状態（HP・ターン・手札・選択状況・勝敗など）**: サーバー側を正とし、`fetchRoomState(roomCode, player)` で常に最新を取得する。`localStorage` には保存しない。
- **識別情報（自分がどのルームの P1 / P2 か）**: デバイス側の `localStorage` に保存する。

### スコープ外

- サーバー側（本番サーバー・`e2e/mocks/mockBattleServer.js`）の変更は行わない。
- 別端末・別ブラウザ間でのレジュームは対象外とする。
- 自動リダイレクト復帰は行わず、ロビーでのルームコード入力（＋任意の補助ボタン）から復帰する。

---

## 2. 変更・新規作成するファイル一覧

| 種別         | パス                                                                   | 内容                                                                                                           |
| ------------ | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 新規         | `src/utils/onlineSession.js`                                           | `localStorage` を使ったオンラインセッションの保存・取得・削除ユーティリティ                                    |
| 変更         | `src/components/OnlineLobbyScreen.jsx`                                 | セッション保存、`handleJoin` でのレジューム分岐、ロビー復帰時の `hasTeam` 表示対応、離脱時・404時のクリア      |
| 変更         | `src/components/OnlineBattleScreen.jsx`                                | レジューム時に直前ターンの演出を再再生しないための `lastPlayedTurnRef` 初期化、離脱時・404時のセッションクリア |
| 変更         | `src/i18n/locales/ja.json`                                             | レジューム用文言の追加                                                                                         |
| 変更         | `src/i18n/locales/en.json`                                             | レジューム用文言の追加                                                                                         |
| 変更（任意） | `e2e/online-cpu-battle.spec.js` または新規 `e2e/online-resume.spec.js` | リロード・再入室で復帰できることを確認するE2Eテスト                                                            |

---

## 3. 各ファイルの実装仕様

### 3.1 新規作成: `src/utils/onlineSession.js`

既存の `src/i18n/i18n.jsx` や `src/utils/battleSfx.js` と同様に、`localStorage` アクセスはすべて `try / catch` で囲み、プライベートブラウジング等でもクラッシュしないようにする。

#### 保存データ構造

PCの同一ブラウザで P1/P2 を2タブで開くケースでも衝突しないよう、**1件上書きではなく `roomCode` をキーにしたオブジェクト**で保存する。

- キー名: `"pokemon_battle_online_sessions"`
- 値（JSON）:
  ```json
  {
    "1001": { "player": "P1", "savedAt": 1700000000000 },
    "1002": { "player": "P2", "savedAt": 1700000005000 }
  }
  ```
- 有効期限（`SESSION_TTL_MS`）: 6時間（`6 * 60 * 60 * 1000`）。読み込み時に期限切れのエントリは無視（およびクリーンアップ）する。

#### エクスポートする関数

1. `saveOnlineSession(roomCode, player)`
   - `roomCode` が文字列（または数値→文字列化）で空でなく、`player` が `"P1"` または `"P2"` のときのみ保存する。
   - `savedAt: Date.now()` を付与する。
2. `loadOnlineSession(roomCode)`
   - 該当 `roomCode` の `{ roomCode, player, savedAt }` を返す。存在しない・不正・期限切れの場合は `null` を返す。
3. `loadLatestOnlineSession()`
   - 保存されている中で `savedAt` が最新の有効な `{ roomCode, player, savedAt }` を返す。なければ `null`。
4. `clearOnlineSession(roomCode)`
   - 指定した `roomCode` のエントリを削除する。

---

### 3.2 変更: `src/components/OnlineLobbyScreen.jsx`

#### 追加する import

```js
import {
  saveOnlineSession,
  loadOnlineSession,
  loadLatestOnlineSession,
  clearOnlineSession,
} from "../utils/onlineSession.js";
```

#### 1) セッションの保存タイミング

以下の3箇所で成功直後に `saveOnlineSession(result.roomCode, player)` を呼ぶ。

- `handleCreate`: `saveOnlineSession(result.roomCode, "P1")`
- `handleCreateCpu`: `saveOnlineSession(result.roomCode, "P1")`
- `handleJoin`（新規参加時）: `saveOnlineSession(result.roomCode, "P2")`

#### 2) `handleJoin` でのレジューム分岐

`joinCode` が 4 桁の数字であることを検証したあと、`joinRoom(code)` を呼ぶ前に `loadOnlineSession(code)` を確認する。

```js
const savedSession = loadOnlineSession(code);
if (savedSession) {
  const state = await fetchRoomState(code, savedSession.player);
  saveOnlineSession(code, savedSession.player); // savedAt を更新
  if (
    ["SELECT", "TIEBREAK", "REPLACE", "RESULT"].includes(state.status) &&
    !battleReadyRef.current
  ) {
    battleReadyRef.current = true;
    onBattleReady({
      roomCode: code,
      player: savedSession.player,
      initialRoomState: state,
    });
    return;
  }
  setRoomCode(code);
  setPlayer(savedSession.player);
  setRoomState(state);
  return;
}
```

- **404 エラー（「ルームが見つかりません」または `"HTTP 404"`）が返った場合**:
  - `clearOnlineSession(code)` を呼ぶ。
  - エラーメッセージ（例: `t("lobby.errResumeNotFound")` または既存の `err.message`）を表示し、通常画面に留まる。
- `savedSession` が `null` の場合は従来通り `joinRoom(code)` を呼ぶ。

#### 3) 任意の補助UI: 「前回のルーム（XXXX）にもどる」ボタン

ロビー初期画面（`roomCode === null`）で `const latestSession = loadLatestOnlineSession();` を取得し、存在すれば `lobby-join` 付近に復帰ボタンを表示する。押下時は上記と同じレジューム処理を実行する（関数 `resumeRoom(code, savedPlayer)` に切り出して `handleJoin` と共通化すると簡潔になる）。

#### 4) ロビー画面での `hasTeam` 表示の整合性

チーム登録後にリロードして `WAITING_P2` / `TEAM_SETUP` のロビーに戻った場合、React の state である `myTeam` は `null` になっている。

- 現在の分岐: `{myTeam === null && !error ? (登録ボタン) : (待機メッセージ)}`
- 修正後: `const hasMyTeam = myTeam !== null || Boolean(roomState?.players?.[player]?.hasTeam);` とし、`!hasMyTeam && !error` のときだけ登録ボタンを表示する。
- 待機表示側では、`myTeam !== null` のときだけ `lobby-my-team` の一覧を描画し、`myTeam === null` でも `waitMessage` は表示されるようにする。

#### 5) セッションのクリアタイミング

- ロビー待機中に「タイトルへ もどる」ボタンを押したとき、`roomCode` があれば `clearOnlineSession(roomCode)` を呼んでから `onBack()` する。
- ポーリング（`fetchRoomState`）が 404 エラーを返したとき、`clearOnlineSession(roomCode)` を呼ぶ。

---

### 3.3 変更: `src/components/OnlineBattleScreen.jsx`

#### 追加する import

```js
import { clearOnlineSession } from "../utils/onlineSession.js";
```

#### 1) 直前ターンの演出再再生を防止

現在のコード:

```js
const lastPlayedTurnRef = useRef(0);
```

これを以下のように変更する:

```js
const lastPlayedTurnRef = useRef(
  initialRoomState?.lastTurnResult?.turnNumber ?? 0,
);
```

- **理由**: バトル中にリロードして復帰した場合、`initialRoomState.lastTurnResult` にはすでに完了した直前ターンの結果が入っている。`0` で初期化すると復帰直後に過去の攻撃アニメーションが再再生されてしまうため、初期値に `turnNumber` を入れてスキップする。
- 新規対戦開始時は `initialRoomState.lastTurnResult` が `null` のため従来通り `0` になる。

#### 2) セッションのクリアタイミング

- ポーリング（`pollOnce`）で `roomMissing`（`"ルームが見つかりません"` または `"HTTP 404"`）を検知したときに `clearOnlineSession(roomCode)` を呼ぶ。
- ヘッダーの「もどる」ボタンおよび `ResultModal` の `onReturnTitle` で呼ばれるハンドラ（例: `handleBackToLobby`）を作り、`clearOnlineSession(roomCode)` を呼んでから `onBack()` する。

---

### 3.4 変更: `src/i18n/locales/ja.json` / `src/i18n/locales/en.json`

`lobby` セクションに以下を追加する。

- `ja.json`:
  ```json
  "resumeBtn": "まえの ルーム（{code}）に もどる",
  "errResumeNotFound": "ルームが みつかりませんでした（しゅうりょう した かのうせいが あります）"
  ```
- `en.json`:
  ```json
  "resumeBtn": "Return to previous room ({code})",
  "errResumeNotFound": "Room not found (the battle may have ended)"
  ```

---

## 4. 実装時の注意点

1. **既存コードのスタイルに合わせる**
   - `OnlineLobbyScreen.jsx` / `OnlineBattleScreen.jsx` の既存の関数構成・CSSクラス・`data-sfx` 属性の付け方に合わせる。
   - `fetchRoomState` の戻り値は `normalizeState` 済みなので、そのまま `initialRoomState` として渡せる。
2. **ルームコードの正規化**
   - `roomCode` は常に `String(roomCode).trim()` で統一してキーにする。
3. **E2E 既存テストを壊さない**
   - `e2e/online-battle.spec.js`、`e2e/online-cpu-battle.spec.js`、`e2e/online-pvp-battle.spec.js`、`e2e/online-tiebreak.spec.js` の既存セレクタ・文言・挙動を変更しないこと。
   - 「タイトルへ もどる」／「もどる」押下でセッションが削除されるため、通常フローのテストへの影響はない。

---

## 5. 検証手順（完了条件）

以下をすべて確認すること。

1. **CPU対戦でのリロード復帰**
   - CPUルームを作成し、パーティ登録して `TURN 2/6` まで進める。
   - ページをリロードし、ロビーで同じルームコードを入力して「さんか する」を押す（または「まえの ルームにもどる」を押す）。
   - 直前ターン（TURN 1）の攻撃演出が再再生されず、`TURN 2/6`・同じHP/疲労状態でバトル画面に復帰すること。
2. **チーム登録後のロビー復帰**
   - 2人対戦で P1 がルーム作成＆チーム登録後、P2 参加前に P1 がリロードする。
   - 同じルームコードで復帰し、「パーティを とうろくする」ボタンではなく待機メッセージが表示されること。
3. **存在しないルームの扱い**
   - 404 が返るルームコードで復帰を試みるとエラーが表示され、`localStorage` から該当ルームのセッションが削除されること。
4. **明示的な離脱**
   - バトル画面の「もどる」を押すと `localStorage` から該当ルームのセッションが削除されること。
5. **既存テストのパス**
   - `npm run test:e2e` を実行し、既存のテストがすべて通ること。
