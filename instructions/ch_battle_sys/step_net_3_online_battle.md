# 指示書：Step Net-3 オンラインバトル画面の実装（同時ブラインド選択・P2視点反転・サーバー結果のアニメーション再生）

あなたは React フロントエンドエンジニアです。
Step Net-1（サーバー側ルーム管理・バトル計算エンジン）および Step Net-2（オンラインロビー画面）と接続し、**2台の端末で同時ブラインド選択を行い、サーバーが確定したターン結果（`lastTurnResult`）を既存のバトル演出（攻撃モーション・18タイプエフェクト・カットイン・8bit SE）で再生する `OnlineBattleScreen`** を実装してください。

## 0. 最重要ルール（スコープ厳守・既存機能保護）

すでに正常動作しているオフライン対戦・カメラ認識・SQLite DB・管理画面・Step Net-1/2 の機能を壊さないため、以下を厳守してください。

- **作成・編集対象ファイル（最小限のみ）：**
  1. 【新規】`src/components/OnlineBattleScreen.jsx`（または `src/OnlineBattleScreen.jsx`：既存構成に合わせる）
  2. 【更新】`src/App.jsx`（Step Net-2 の仮「準備完了確認画面」を `OnlineBattleScreen` に差し替える）
  3. 【更新】`src/utils/roomApi.js`（`submitSelect` が未実装の場合のみ追加）
  4. 【任意・最小限】`src/BattleScreen.css`（オンライン用の待機メッセージ等、必要なクラスが不足している場合のみ末尾に追記。既存スタイルは変更しないこと）
- **編集禁止ファイル：** `BattleScreen.jsx`（オフライン対戦はそのまま維持）、`EntryScreen.jsx`、`OnlineLobbyScreen.jsx`、`AttackEffectOverlay.jsx`、`SpecialCutInOverlay.jsx`、`src/utils/battleSfx.js`、`server/` 配下、`ocr_server/` 配下、`vite.config.js`、`package.json` は**一切編集しないでください**。
- **Step Net-3 の範囲：** ひんし時の控え交代モーダル同期および試合終了リザルト・再戦同期は **Step Net-4** で仕上げます。本ステップでは、**「同時ブラインド選択 → 相手待ち → サーバー確定結果の演出再生 → 次ターン同期」** のコアサイクルを完璧に動作させることに集中してください。

---

## 1. 視点反転（自分＝手前、相手＝奥）のマッピング設計

2端末対戦では、P1・P2 どちらの端末でも **「自分のポケモンが手前（`battle-row-p1`・後ろ姿）、相手のポケモンが奥（`battle-row-p2`・前姿）」** に表示されるようにします。

- Props：`{ roomCode, player, initialRoomState, onBack }`（`player` は `'P1'` または `'P2'`）
- 視点ヘルパー：

  ```javascript
  const myPlayer = player; // 'P1' | 'P2'
  const oppPlayer = player === "P1" ? "P2" : "P1";

  // サーバー上の 'P1' / 'P2' を、画面上の 'player'（手前）/ 'enemy'（奥）へ変換
  const toVisualSide = (p) => (p === myPlayer ? "player" : "enemy");
  ```

- 表示用フィールド State（`displayMyField`, `displayOppField`）：
  - ポーリングで受け取った `roomState.players[myPlayer].field` / `roomState.players[oppPlayer].field` をそのまま直接描画せず、**ローカルの表示用 State** に保持する。
  - **理由：** サーバー側では両者選択直後に HP が減った最新状態になるが、フロント側では「演出再生（`announce` → `windup` → `effect` → `hit`）が終わってから `hp_drop` フェーズで初めて HP バーを減らす」必要があるため。

---

## 2. HTTP ポーリングと演出再生の同期設計（最重要）

### ① ポーリング制御（1000ms 間隔）

- `useEffect` 内で 1000ms ごとに `fetchRoomState(roomCode, myPlayer)` を呼び出す（アンマウント時に必ず `clearInterval`）。
- **演出再生中（`isAnimatingRef.current === true`）は、ポーリング結果による `displayMyField` / `displayOppField` の上書きを保留**し、最新の `roomState` だけを Ref に保持しておく。

### ② 未再生ターン結果（`lastTurnResult`）の検知と再生

- `lastPlayedTurnRef = useRef(0)` で「最後に演出を再生したターン番号」を記録する。
- ポーリングまたは `submitSelect` のレスポンスで `state.lastTurnResult` が存在し、かつ `state.lastTurnResult.turnNumber > lastPlayedTurnRef.current` を検知したら：
  1. `lastPlayedTurnRef.current = state.lastTurnResult.turnNumber;` と更新して二重再生を防ぐ。
  2. `playTurnResultSequence(state.lastTurnResult, state)` を非同期実行する。

### ③ `playTurnResultSequence(turnResult, latestRoomState)` の再生フロー

既存の `BattleScreen.jsx` と同じ演出品質（`animState`、`AttackEffectOverlay`、`SpecialCutInOverlay`、`battleSfx`）をそのまま活用してください。

1. `setIsAnimating(true)` / `isAnimatingRef.current = true` / `setPendingIndex(null)`。
2. **すばやさ判定メッセージ表示（約 `1000ms`）：**
   - `turnResult.turnOrder`（`first`, `isTie`）に基づき、先攻が決まったメッセージを `div.battle-message` に表示する。
3. **`turnResult.attacks` の各攻撃イベントを順番に `for ... of` で再生：**
   - `attackerSide = toVisualSide(atk.attackerPlayer)`（`'player'` または `'enemy'`）
   - `defenderSide = toVisualSide(atk.defenderPlayer)`
   - `baseAnim` に `attackerSide`, `defenderSide`, `attackerIndex: atk.attackerIndex`, `defenderIndex: atk.defenderIndex`, `moveName`, `moveType`, `moveCategory`, `isSpecial`, `gimmickType`, `attackerName`, `effectiveness`, `damage: atk.totalDamage` をセット。
   - **フェーズ 1 (`announce`, `450ms`)：** `「${atk.attackerPlayer} の ${atk.attackerName} の ${atk.moveName}！」`
   - **フェーズ 1.5 (`cutin`, `750ms`, `atk.isSpecial` のときのみ)：** `playCutInSfx()`
   - **フェーズ 2 (`windup`, `220ms`)：** 攻撃側 1 体のみの突進・発光モーション
   - **フェーズ 3 (`effect`, `450ms`)：** `playAttackSfx(atk.moveCategory)` ＋ `<AttackEffectOverlay>`
   - **フェーズ 4 (`hit`, `350ms`)：** `playHitSfx(atk.effectiveness)` ＋ 被弾点滅・画面揺れ
   - **フェーズ 5 (`hp_drop`, `550ms`)：**
     - ここで `atk.fieldAfterAttack` を `defenderSide === 'player' ? setDisplayMyField(...) : setDisplayOppField(...)` へ反映し、HP バーを滑らかに減少させる。
     - `atk.newlyFaintedIndices?.length > 0` なら `playFaintSfx()` を鳴らす。
4. **後攻スキップ（`turnResult.skippedSecond` がある場合）：**
   - `「${turnResult.skippedSecond.pokemonName} は たおれた！」` を表示して `1000ms` 待機。
5. **演出終了後の同期（`finally`）：**
   - `setAnimState(INITIAL_ANIM_STATE)`
   - 最新の `latestRoomState`（または保留していた最新ポーリング結果）から `displayMyField`・`displayOppField`（疲労更新後の最新状態）を反映。
   - `setIsAnimating(false)` / `isAnimatingRef.current = false`。

※アンマウント時の安全キャンセル（`sequenceIdRef` と `waitStep`）は `BattleScreen.jsx` と同じ仕組みを必ず入れること。

---

## 3. 同時ブラインド選択 UI（直接タップ＋`div.battle-message` 確認）

既存の `BattleScreen.jsx`（Step UI-9）の操作感をそのまま踏襲し、目隠し画面は不要にします。

- **ヘッダーバー（`.battle-header`）：**
  - `TURN {turn}/{maxTurns}`、ルームコード（例：`ROOM: 4821`）、自分の立場バッジ（`あなた: P1` / `P2`）、スコア（`P1 X - Y P2`）、SE ミュート切替ボタン、`もどる` ボタンを表示。
- **手前（自陣 `battle-row-p1`）の直接タップ選択：**
  - タップ可能条件：`roomState.status === 'SELECT' && !hasSelected && !isAnimating && !p.isFainted && p.fatigueTurns === 0`
  - タップで `pendingIndex` を更新し、自陣の該当 1 体のみに選択枠（`.battle-card-pending-p1` 等）を付ける。
  - 別の自陣ポケモンをタップすれば選び直し可能。
  - 奥（相手陣 `battle-row-p2`）はタップ不可。
- **`div.battle-message` の表示分岐：**
  1. **演出再生中（`isAnimating`）：** 現在の演出メッセージを表示。
  2. **仮選択中（`pendingPokemon !== null`）：** 技名・技タイプ・素早さ（数値）＋確認メッセージ＋**「OK」ボタン**を表示。
     - OK 押下で `submitSelect(roomCode, myPlayer, pendingIndex)` を呼び出す（送信中は二重押し防止で `disabled`）。
     - レスポンスに新しい `lastTurnResult` が含まれていれば即座に演出再生へ進む。
  3. **選択送信済み・相手待ち（`status === 'SELECT' && hasSelected`）：**
     - `「せんたく かんりょう！ あいての せんたくを まっています…」` を表示。
  4. **未選択（`status === 'SELECT' && !hasSelected`）：**
     - `「あなたの ターン！ こうげきする ポケモンを タップしてね！」`（相手がすでに選択済みなら `「（あいては せんたくずみ！）」` を添えると臨場感が出る）。
  5. **Step Net-4 差し込み用の暫定表示：**
     - `status === 'REPLACE'`：`「ひんしの ポケモンが います！（控え交代同期は Step Net-4 で実装予定）」`
     - `status === 'RESULT'`：`「バトル しゅうりょう！ しょうしゃ: ${roomState.battleResult?.winner}」`

---

## 4. `App.jsx` への組み込み

- Step Net-2 で用意した「準備完了確認画面」を `<OnlineBattleScreen roomCode={...} player={...} initialRoomState={...} onBack={...} />` に差し替える。
- オフライン対戦（`EntryScreen` → `BattleScreen`）の動線はそのまま維持すること。

---

## 5. 実行・確認手順

1. `OnlineBattleScreen.jsx` を作成し、`App.jsx`（および必要に応じて `roomApi.js` / `BattleScreen.css`）を更新する。
2. 編集禁止ファイル（`BattleScreen.jsx`、`EntryScreen.jsx`、`OnlineLobbyScreen.jsx`、`server/` 等）が一切変更されていないことを確認する。
3. `npm run build` を実行し、ビルドエラー・構文エラーがないことを確認する。
4. 完了報告にて、視点反転の仕組み・ポーリングと演出再生の同期方法・変更ファイルを簡潔に報告すること。
