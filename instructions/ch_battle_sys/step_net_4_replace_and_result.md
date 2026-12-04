# 指示書：Step Net-4 ひんし時の控え交代同期 ＆ リザルト・再戦同期

あなたは React フロントエンドエンジニアです。
Step Net-3 で実装した `OnlineBattleScreen` に仕上げとして、以下の 3 機能を組み込み、**1 試合を最初から最後まで（ひんし交代〜6ターン決着／全滅〜再戦まで）2 端末で完結できる状態**にしてください。

1. **ひんし時の控え交代同期（`status === 'REPLACE'`）：** 既存の `BenchSelectModal` を使い、片方ダウン・両方同時ダウン・複数体同時ダウンに対応してサーバーと同期する。
2. **試合終了リザルト表示（`status === 'RESULT'`）：** 既存の `ResultModal` を使い、勝敗・KO数・残りHP合計を表示する。
3. **同じルームでの再戦同期（`rematch`）：** 「もういちど たいせん」ボタンで `POST /api/rooms/:code/rematch` を呼び出し、両端末がシームレスに 1 ターン目から再戦を開始できるようにする。

## 0. 最重要ルール（スコープ厳守・既存機能保護）

すでに正常動作しているオフライン対戦・カメラ認識・SQLite DB・管理画面・Step Net-1〜3 の機能を壊さないため、以下を厳守してください。

- **編集対象ファイル（最小限のみ）：**
  1. `src/components/OnlineBattleScreen.jsx`（または `src/OnlineBattleScreen.jsx`：Step Net-3 で作成したファイル）
  2. `src/utils/roomApi.js`（`submitReplace` / `requestRematch` が未実装の場合のみ追加）
- **編集禁止ファイル：** `BattleScreen.jsx`、`BattleScreen.css`、`BenchSelectModal.jsx`、`ResultModal.jsx`、`EntryScreen.jsx`、`OnlineLobbyScreen.jsx`、`AttackEffectOverlay.jsx`、`SpecialCutInOverlay.jsx`、`server/` 配下、`ocr_server/` 配下、`vite.config.js`、`package.json` は**一切編集しないでください**。
- **演出完了の尊重：** `isAnimating === true`（攻撃アニメーション再生中）の間は、サーバーがすでに `'REPLACE'` や `'RESULT'` に遷移していても、**演出が終わるまで `BenchSelectModal` や `ResultModal` を表示しない**こと。

---

## 1. `src/utils/roomApi.js` の確認・補完

以下の 2 関数が実装・エクスポートされていることを確認し、未実装であれば追加してください。

1. `submitReplace(roomCode, player, benchIndex)`
   - `POST /api/rooms/${encodeURIComponent(roomCode)}/replace`
   - Body: `{ player, benchIndex }`
   - Response: 更新後の `roomState`
2. `requestRematch(roomCode, player)`
   - `POST /api/rooms/${encodeURIComponent(roomCode)}/rematch`
   - Body: `{ player }`
   - Response: 初期化された `roomState`

---

## 2. ひんし時の控え交代同期（`status === 'REPLACE'`）

### ① 表示条件の判定

- `myState = roomState.players[myPlayer]`
- `oppState = roomState.players[oppPlayer]`
- **自分が控えを選ぶ必要がある条件：**
  ```javascript
  const showMyReplaceModal =
    !isAnimating &&
    roomState.status === "REPLACE" &&
    myState.needsReplace &&
    myState.bench.length > 0;
  ```
- **相手だけが控えを選んでいる（待機中）条件：**
  ```javascript
  const waitingOppReplace =
    !isAnimating &&
    roomState.status === "REPLACE" &&
    !myState.needsReplace &&
    oppState.needsReplace;
  ```

### ② `BenchSelectModal` の接続と交代送信

- `OnlineBattleScreen.jsx` に `BenchSelectModal` をインポートして配置する：
  ```jsx
  <BenchSelectModal
    isOpen={showMyReplaceModal}
    playerLabel={myPlayer}
    benchPokemons={myState.bench}
    onSelect={handleOnlineReplace}
  />
  ```
- `handleOnlineReplace(benchIndex)` の処理：
  1. 二重送信防止フラグ（`isSubmitting`）を立てる。
  2. `const nextState = await submitReplace(roomCode, myPlayer, benchIndex);` を呼び出す。
  3. 返却された `nextState` を `roomState` および `displayMyField` / `displayOppField` へ即時反映する。
  4. もし複数体同時ダウンでまだ `nextState.players[myPlayer].needsReplace === true` なら、そのまま次の 1 体を選ぶためにモーダルが開き続ける（自動で継続する）。
  5. 両者の交代が完了して `nextState.status === 'SELECT'` になったら、通常の次ターン選択へ戻る。
- **相手待ちメッセージ（`div.battle-message`）：**
  - `waitingOppReplace` が `true` のときは、`「あいてが つぎに だす ポケモンを えらんでいます…」` を表示する。
  - ポーリングで相手が交代を完了し `status === 'SELECT'` になったら、`displayMyField` / `displayOppField` を最新化して自動的に次ターンへ進む。

---

## 3. 試合終了リザルト表示（`status === 'RESULT'`）

- `OnlineBattleScreen.jsx` に `ResultModal` をインポートして配置する。
- 表示条件：`!isAnimating && roomState.status === 'RESULT' && roomState.battleResult !== null`
- Props のマッピング：
  ```jsx
  <ResultModal
    isOpen={
      !isAnimating &&
      roomState.status === "RESULT" &&
      roomState.battleResult !== null
    }
    winner={roomState.battleResult?.winner ?? "DRAW"}
    reason={roomState.battleResult?.reason ?? ""}
    p1Ko={roomState.battleResult?.p1Ko ?? 0}
    p2Ko={roomState.battleResult?.p2Ko ?? 0}
    p1RemainingHp={roomState.battleResult?.p1RemainingHp ?? 0}
    p2RemainingHp={roomState.battleResult?.p2RemainingHp ?? 0}
    onRematch={handleOnlineRematch}
    onReturnTitle={onBack}
  />
  ```

---

## 4. 再戦同期（`handleOnlineRematch` ＋ 相手端末の自動追従）

### ① 再戦ボタンを押した端末の処理（`handleOnlineRematch`）

1. `const nextState = await requestRematch(roomCode, myPlayer);` を呼び出す。
2. 進行中の演出世代 ID を安全にリセット（`sequenceIdRef.current += 1`）し、以下のローカル状態を初期化する：
   - `lastPlayedTurnRef.current = 0;`
   - `setPendingIndex(null);`
   - `setAnimState(INITIAL_ANIM_STATE);`
   - `setIsAnimating(false);` / `isAnimatingRef.current = false;`
   - `setRoomState(nextState);`
   - `setDisplayMyField(nextState.players[myPlayer].field);`
   - `setDisplayOppField(nextState.players[oppPlayer].field);`

### ② 相手が再戦ボタンを押した場合の自動追従（ポーリング側）

- 自分がまだリザルト画面（`RESULT`）を見ている間に相手が再戦ボタンを押すと、ポーリングで `nextState.status === 'SELECT'` かつ `nextState.turn === 1` かつ `nextState.lastTurnResult === null` が返ってくる。
- この状態を検知したら（例：`nextState.lastTurnResult === null && lastPlayedTurnRef.current > 0`）、**自分の端末側でも自動的に `lastPlayedTurnRef.current = 0`・`setPendingIndex(null)`・`displayMyField` / `displayOppField` の初期化**を行い、リザルトモーダルを閉じて 1 ターン目から再戦を開始できるようにすること。

---

## 5. エラーハンドリング（ルーム消失・通信エラー対策）

- ポーリング時にサーバーから `404`（30分タイムアウト等でルームが消えた場合）が返った場合、コンソールエラーを出し続けるのではなく、ポーリングを停止して `div.battle-message` に「ルームが みつかりません。『もどる』から やりなおしてね」と案内を表示すること。

---

## 6. 実行・確認手順

1. `OnlineBattleScreen.jsx`（および必要に応じて `roomApi.js`）を更新する。
2. 編集禁止ファイル（`BattleScreen.jsx`、`BenchSelectModal.jsx`、`ResultModal.jsx`、`server/` 等）が一切変更されていないことを確認する。
3. `npm run build` を実行し、ビルドエラー・構文エラーがないことを確認する。
4. 完了報告にて、控え交代同期・リザルト表示・再戦時の両端末リセットの仕組みを簡潔に報告すること。
