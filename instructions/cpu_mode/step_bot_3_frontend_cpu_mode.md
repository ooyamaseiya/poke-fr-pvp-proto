# 指示書：Step Bot-3 フロントエンドへの「CPUとたいせん（1人テスト）」＆「おまかせ6体」ボタン追加

あなたは React フロントエンドエンジニアです。
Step Bot-1 / Bot-2 でサーバー側に実装した CPU モード（`POST /api/rooms` の `mode: 'cpu'`）をフロントエンドから手軽に起動できるよう、**オンラインロビー画面に「CPUとたいせん（1人テスト）」の入口を追加**し、さらにテスト効率を高める **「おまかせ6体」ボタン** を実装してください。

## 0. 最重要ルール（スコープ厳守・既存機能保護）

すでに正常動作している 2 人オンライン対戦（PvP）・オフライン対戦・オンラインバトル画面・カメラ認識・バックエンドを壊さないため、以下を厳守してください。

- **編集対象ファイル（最小限のみ）：**
  1. `src/utils/roomApi.js`（`createRoom` に `mode` / `aiLevel` オプション送信を追加）
  2. `src/components/OnlineLobbyScreen.jsx`（または `src/OnlineLobbyScreen.jsx`：CPU対戦ボタン・AIレベル選択・待機表示の調整）
  3. `src/components/OnlineLobbyScreen.css`（または `src/OnlineLobbyScreen.css`：追加ボタン用の最小限スタイル）
  4. `src/EntryScreen.jsx`（または `src/components/EntryScreen.jsx`：1プレイヤー専用モード時のみ「おまかせ6体セット」ボタンを追加）
- **編集禁止ファイル：** `OnlineBattleScreen.jsx`（既存のオンラインバトル画面をそのまま無改造で動作させることで、通信・演出・交代・再戦の結合テストを兼ねる）、`BattleScreen.jsx`、`BattleScreen.css`、`AttackEffectOverlay.jsx`、`SpecialCutInOverlay.jsx`、`CameraScanModal.jsx`、`server/` 配下、`ocr_server/` 配下、`vite.config.js`、`package.json` は**一切編集しないでください**。
- **既存 PvP 導線の維持：** 「ルームを つくる（P1）」「ルームに はいる（P2）」の既存動作は一切変更しないでください。

---

## 1. `src/utils/roomApi.js` の更新

`createRoom` 関数が、従来の呼び出し方と新しいオプションオブジェクトの両方を受け取れるように拡張してください（後方互換維持）。

```javascript
// 呼び出し例：
//   createRoom()                              -> {}
//   createRoom(teamArray)                     -> { team: teamArray }
//   createRoom({ mode: 'cpu', aiLevel: 'random', team }) -> { mode: 'cpu', aiLevel: 'random', team }
export async function createRoom(options = {}) {
  const payload = Array.isArray(options)
    ? { team: options }
    : options && typeof options === "object"
      ? options
      : {};
  // POST /api/rooms へ payload を JSON 送信し { roomCode, player, state } を返す
}
```

---

## 2. `OnlineLobbyScreen.jsx` ＆ `.css` の更新

### ① 入室メニュー（`roomCode === null`）に「CPUとたいせん」セクションを追加

既存の「ルームを つくる（P1）」「ルームに はいる（P2）」の下に、区切り線付きで以下の UI を追加してください。

- **AI レベル選択（任意・デフォルト `'random'`）：**
  - ラジオボタンまたは小さなトグル（`ランダム（テスト用）` / `ふつう（AI）`）で `aiLevel`（`'random'` | `'normal'`）を切り替えられるようにする。
- **「CPUと たいせん（1人テスト）」ボタン：**
  - 押下時に `createRoom({ mode: 'cpu', aiLevel })` を呼び出す。
  - 成功したら `roomCode`, `player = 'P1'`, `roomState = state` をセットし、そのままステップ ②（自分の 6 体パーティ登録）へ進む。
  - サーバー側ではすでに P2（CPU）が入室・6 体登録済みになっているため、**P1 がパーティを登録した瞬間に `status === 'SELECT'` となり、そのまま `onBattleReady` → `OnlineBattleScreen` へ自動遷移**する。

### ② ステップ ②（ルーム待機＆パーティ登録）の CPU モード表示調整

- `roomState?.mode === 'cpu'` のとき、上部ルーム情報バーの相手表示を分かりやすくする：
  - 相手状況：`あいて: CPU (${roomState.aiLevel === 'normal' ? 'ふつう' : 'ランダム'}) じゅんびOK`
  - ルームコードもデバッグ確認用にそのまま表示してよい（例：`ROOM: 4821 [CPU]`）。

---

## 3. `EntryScreen.jsx` の最小限拡張（「おまかせ6体」ボタン）

テストのたびに毎回 6 体を手動登録する手間を省くため、**1 プレイヤー専用モード（`singlePlayerLabel` が指定されているとき）** に限り、以下のボタンを 1 つ追加してください。

- **ボタン表示：** 「🎲 おまかせ6たい セット」
- **押下時の挙動：**
  - 現在 `EntryScreen` が保持しているポケモン一覧（SQLite から取得した一覧、または `POKEMON_MASTER` フォールバック）からランダムに 6 体を選び、自分の 6 枠（先発 3 ＋ 控え 3）を一括で埋める。
  - 候補が 6 体未満の場合は重複を許可して 6 枠を埋める。
  - その後、ユーザーは内容を確認して既存の「決定（とうろく）」ボタンを押すだけで即座にバトルへ進める。
- ※オフライン 2 人モード（`singlePlayerLabel` 未指定）の UI には影響を与えないこと。

---

## 4. 実行・確認手順

1. `src/utils/roomApi.js`、`OnlineLobbyScreen.jsx` / `.css`、`EntryScreen.jsx` を上記仕様で更新する。
2. 編集禁止ファイル（`OnlineBattleScreen.jsx`、`BattleScreen.jsx`、`server/`、`ocr_server/` 等）が一切変更されていないことを確認する。
3. `npm run build` を実行し、ビルドエラー・構文エラーがないことを確認する。
4. 完了報告にて、追加した「CPUとたいせん」ボタンの遷移フローと「おまかせ6体」ボタンの動作を簡潔に報告すること。
