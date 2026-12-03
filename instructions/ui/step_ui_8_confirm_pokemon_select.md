# 指示書：Step UI-8 攻撃ポケモンの仮選択（切り替え可能）＋ `div.battle-message` 内での詳細確認＆OKボタン実装

あなたは React / CSS フロントエンドエンジニアです。
現在、`BattleScreen` のコマンドパネルでポケモンをタップすると即座に選択が確定してしまいます。これを**「タップで選択状態（仮選択）になり、別のポケモンをタップして選び直せる。`div.battle-message` 内に詳細情報と確認メッセージ＋OKボタンを表示し、OKで確定する」**という 2 段階フローに変更してください。

## 0. 最重要ルール（スコープ厳守・既存機能保護）

すでに正常動作しているカメラ認識・エントリー画面・バックエンド・管理画面・バトルの演出シーケンス・8bit SE・目隠し画面・交代・勝敗判定を壊さないため、以下を厳守してください。

- **編集対象ファイル（2ファイルのみ）：**
  1. `src/BattleScreen.jsx`（または `src/components/BattleScreen.jsx`）
  2. `src/BattleScreen.css`（または `BattleScreen` 用の CSS ファイル）
- **編集禁止ファイル：** `EntryScreen.jsx`、`CameraScanModal.jsx`、`AttackEffectOverlay.jsx`、`SpecialCutInOverlay.jsx`、`BenchSelectModal.jsx`、`ResultModal.jsx`、`src/utils/battleSfx.js`、`server/` 配下、`ocr_server/` 配下、`vite.config.js`、`package.json` は**一切編集しないでください**。
- **既存ルールの維持：** ひんし（`isFainted`）および疲労中（`fatigueTurns > 0`）のポケモンは引き続き選択不可（`disabled`）とし、P1→目隠し→P2→すばやさ比較→攻撃実行の全体フローは維持してください。

---

## 1. 状態管理の仕様（`BattleScreen.jsx`）

### ① 仮選択 State の追加

- 現在のターン（`PHASE_SELECT_P1` または `PHASE_SELECT_P2`）で仮選択中のポケモンインデックスを保持する State を追加する：
  ```javascript
  const [pendingIndex, setPendingIndex] = useState(null);
  ```
- 仮選択中のポケモンオブジェクトを導出する：
  ```javascript
  const isSelectingPhase =
    turnPhase === PHASE_SELECT_P1 || turnPhase === PHASE_SELECT_P2;
  const pendingPokemon =
    isSelectingPhase && pendingIndex !== null ? activeTeam[pendingIndex] : null;
  ```

### ② タップ時・確定時の挙動

1. **コマンドパネルのポケモンボタンをタップしたとき：**
   - 従来のように即座に `selectP1(i)` / `selectP2(i)` を呼ぶのではなく、**`setPendingIndex(i)`** だけを呼んで仮選択状態にする。
   - 別のポケモンボタンをタップすれば `pendingIndex` がそのインデックスへ切り替わる（選び直し可能）。
2. **`div.battle-message` 内の「OK」ボタンを押したとき（`confirmSelection`）：**
   - `pendingIndex === null` の場合は何もしない。
   - `const chosen = pendingIndex;` を取得し、`setPendingIndex(null);` で仮選択をクリアした上で：
     - `turnPhase === PHASE_SELECT_P1` なら従来の `selectP1(chosen)` を実行（目隠し画面へ遷移）。
     - `turnPhase === PHASE_SELECT_P2` なら従来の `selectP2(chosen)` を実行（すばやさ比較＆攻撃フロー開始）。
3. **仮選択のリセット漏れ防止：**
   - `resetSelection`、`resetAll`、目隠し画面から `PHASE_SELECT_P2` へ進むとき、およびターン終了時には必ず `setPendingIndex(null)` を行い、前の選択状態が残らないようにする。

---

## 2. `div.battle-message` の表示仕様

`isSelectingPhase && pendingPokemon` が真のとき、`div.battle-message` 内に通常の 1 行メッセージの代わりに、以下の情報をコンパクトかつ読みやすく表示してください。

### 表示する必須要素

1. **技名・タイプ・素早さ（数値）：**
   - 技名：`pendingPokemon.moveName || "たいあたり"`
   - 技タイプ：`pendingPokemon.moveType || "ノーマル"`（バッジ風または `[はがね]` のように見やすく表記）
   - 素早さ：**数字で明示**（例：`すばやさ: ${pendingPokemon.spd}`）
2. **確認メッセージ＋OKボタン：**
   - 確認メッセージ：例「`${pendingPokemon.name} で こうげきする？`」
   - **OKボタン：** `<button type="button" className="battle-confirm-ok" onClick={confirmSelection} disabled={isAnimating}>OK</button>`

### レイアウト例（`div.battle-message` の高さに収める）

```jsx
<div className="battle-message">
  {pendingPokemon ? (
    <div className="battle-confirm-box">
      <div className="battle-confirm-info">
        <div className="battle-confirm-meta">
          <span className="battle-confirm-move">
            わざ: {pendingPokemon.moveName || "たいあたり"}
          </span>
          <span className="battle-confirm-type">
            [{pendingPokemon.moveType || "ノーマル"}]
          </span>
          <span className="battle-confirm-spd">
            すばやさ: {pendingPokemon.spd}
          </span>
        </div>
        <p className="battle-confirm-prompt">
          {pendingPokemon.name} を つかう？
        </p>
      </div>
      <button
        type="button"
        className="battle-confirm-ok"
        onClick={confirmSelection}
        disabled={isAnimating}
      >
        OK
      </button>
    </div>
  ) : (
    <p>{displayMessage}</p>
  )}
</div>
```

※`pendingPokemon` が `null` のとき（まだ誰もタップしていないとき、または攻撃実行中など）は、従来通り `<p>{displayMessage}</p>` を表示する。

---

## 3. 視覚的フィードバック＆CSS 調整（`BattleScreen.css`）

### ① 仮選択中のコマンドボタンの強調

- コマンドパネル（`.battle-command`）で `i === pendingIndex` のボタンに `battle-command-selected` クラス（および `aria-pressed={i === pendingIndex}`）を付与する。
- P1 ターンなら青系（`var(--p1)`）、P2 ターンなら赤系（`var(--p2)`）の枠線・淡い背景色（例：`#e8f4ff` / `#ffecec`）や少し浮き上がった表現にして、「今どのポケモンを選んでいるか」が一目で分かるようにする。
- （任意）フィールド上の該当ポケモンカード（`.battle-card`）にも、仮選択中のみ控えめな選択枠を付けてもよい（ただし P1 の選択を P2 に見せない目隠し仕様に影響しないよう、`isSelectingPhase` 中のみ）。

### ② `div.battle-message` 内の確認UIスタイル

- 既存の `.battle-message`（高さ `78px` 付近、金銀風二重枠）から文字や OK ボタンがはみ出さないよう、以下を調整する：
  - `.battle-confirm-box`：`display: flex; align-items: center; justify-content: space-between; gap: 8px; height: 100%;`
  - `.battle-confirm-info`：`flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: center; gap: 4px;`
  - `.battle-confirm-meta`：`display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; font-size: 11px; font-weight: bold; line-height: 1.2;`
  - `.battle-confirm-type`：小さな枠付きタグ風（`background: #f0f0f0; border: 1.5px solid var(--ink); padding: 0 4px; font-size: 10px;`）
  - `.battle-confirm-prompt`：`margin: 0; font-size: 12px; font-weight: bold; line-height: 1.2;`
  - `.battle-confirm-ok`：金銀風の押しやすいボタン（`flex: 0 0 auto; font-family: inherit; font-size: 14px; font-weight: bold; padding: 8px 14px; background: #ffe13b; color: var(--ink); border: 3px solid var(--ink); box-shadow: 2px 2px 0 var(--ink); cursor: pointer;`、`:active` で押し込み表現）。
- 必要に応じて `.battle-message` の `height` を `min-height: 82px; height: auto;` 等に微調整し、技名が長いポケモンでもレイアウトが崩れないようにすること。

---

## 4. 実行・確認手順

1. `BattleScreen.jsx` と `BattleScreen.css` を上記仕様で更新する。
2. 編集禁止ファイル（`EntryScreen.jsx`、`AttackEffectOverlay.jsx`、`server/`、`ocr_server/` 等）が一切変更されていないことを確認する。
3. `npm run build` を実行し、ビルドエラー・構文エラーがないことを確認する。
4. 完了報告にて、仮選択〜切り替え〜OK確定の動作フローと変更ファイルを簡潔に報告すること。
