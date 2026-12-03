# 指示書：Step UI-9 仮選択枠の相手側誤適用修正 ＋ コマンドパネル廃止＆ポケモン直接タップ選択

あなたは React / CSS フロントエンドエンジニアです。
`BattleScreen` について、以下の 2 点の修正を行ってください。

1. **仮選択枠の誤適用バグ修正：** P1 がポケモンを仮選択した際に、P2 側のポケモンにも `.battle-card-pending-p2`（赤点線 `outline-color: var(--p2)`）が付いてしまう不具合を修正し、**現在選択中のプレイヤー側（自陣）の該当 1 体のみ**に仮選択枠が付くようにする。
2. **コマンドパネル廃止＆フィールド直接タップ選択：** 下部の `<section className="battle-commands ...">...</section>` を削除し、**フィールド上のポケモン画像（カード）を直接タップ**することで仮選択状態になり、`div.battle-message` 内に詳細情報（技名・タイプ・素早さ）と確認メッセージ＋OKボタンを表示する操作フローへ変更する。

## 0. 最重要ルール（スコープ厳守・既存機能保護）

すでに正常動作しているカメラ認識・エントリー画面・バックエンド・管理画面・バトルの演出シーケンス・8bit SE・目隠し画面・交代・勝敗判定を壊さないため、以下を厳守してください。

- **編集対象ファイル（2ファイルのみ）：**
  1. `src/BattleScreen.jsx`（または `src/components/BattleScreen.jsx`）
  2. `src/BattleScreen.css`（または `BattleScreen` 用の CSS ファイル）
- **編集禁止ファイル：** `EntryScreen.jsx`、`CameraScanModal.jsx`、`AttackEffectOverlay.jsx`、`SpecialCutInOverlay.jsx`、`BenchSelectModal.jsx`、`ResultModal.jsx`、`src/utils/battleSfx.js`、`server/` 配下、`ocr_server/` 配下、`vite.config.js`、`package.json` は**一切編集しないでください**。

---

## 1. タスク A：仮選択枠（`.battle-card-pending-*`）の誤適用バグ修正

- `battle-row-p2`（P2 側・上段）のポケモンカードに `.battle-card-pending-p2` を付与する条件は、必ず **`turnPhase === PHASE_SELECT_P2 && i === pendingIndex`** とすること（`isSelectingPhase` だけで判定して P1 ターン中にも P2 に付いてしまうのを防ぐ）。
- 同様に、`battle-row-p1`（P1 側・下段）のポケモンカードに `.battle-card-pending-p1` を付与する条件は、必ず **`turnPhase === PHASE_SELECT_P1 && i === pendingIndex`** とすること。
- これにより、P1 が選択中のときは P1 側のタップした 1 体のみ青枠、P2 が選択中のときは P2 側のタップした 1 体のみ赤枠となり、相手陣営に紛らわしい枠が付かなくなる。

---

## 2. タスク B：コマンドパネル廃止 ＋ フィールド上のポケモン直接タップ選択

### ① 下部コマンドパネルの削除（`BattleScreen.jsx`）

- `<section className="battle-commands ...">...</section>` をまるごと削除する。
- **退避が必要なボタンの扱い：**
  - 従来コマンドパネル内にあった `PHASE_TEST_END` 時の「もういちど えらぶ（HPリセット）」ボタンや、`PHASE_SPEED_RESULT` 時の「もういちど えらぶ（リセット）」ボタンが必要な場合は、`div.battle-message` の右端（OKボタンと同じ位置）に表示する、またはヘッダーの「HPリセット」ボタンで代替して操作不能にならないようにすること。

### ② フィールド上のポケモンカードをタップ可能にする（`BattleScreen.jsx`）

- **P1 側（`battle-row-p1`）の各 `.battle-card`（または `.battle-sprite-wrap`）：**
  - タップ可能条件：`const canSelectP1 = turnPhase === PHASE_SELECT_P1 && !isAnimating && !p.isFainted && p.fatigueTurns === 0;`
  - `onClick={() => { if (canSelectP1) setPendingIndex(i); }}`
  - キーボード操作・アクセシビリティ対応：`role={canSelectP1 ? "button" : undefined}`、`tabIndex={canSelectP1 ? 0 : undefined}`、`onKeyDown`（`Enter` / `Space` で `setPendingIndex(i)`）、`aria-pressed={turnPhase === PHASE_SELECT_P1 && i === pendingIndex}`。
- **P2 側（`battle-row-p2`）の各 `.battle-card`（または `.battle-sprite-wrap`）：**
  - タップ可能条件：`const canSelectP2 = turnPhase === PHASE_SELECT_P2 && !isAnimating && !p.isFainted && p.fatigueTurns === 0;`
  - `onClick={() => { if (canSelectP2) setPendingIndex(i); }}`
  - 同様に `role` / `tabIndex` / `onKeyDown` / `aria-pressed` を付与する。
- **タップ時の挙動：**
  - 自陣の選択可能なポケモンをタップすると `pendingIndex` が更新され、Step UI-8 で実装した `div.battle-message` 内の確認 UI（技名・技タイプ・素早さの数値・確認メッセージ・OKボタン）が表示される。
  - 別の自陣ポケモンをタップすると、即座にそのポケモンの情報へ切り替わる。
  - 相手陣営のポケモン、ひんし、疲労中（`fatigueTurns > 0`）のポケモンをタップしても何も起きない。

### ③ `div.battle-message` の案内文の微調整

- まだ誰もタップしていないとき（`pendingPokemon === null`）のメッセージが分かりやすくなるよう、既存文言を活かして以下にする：
  - `PHASE_SELECT_P1`：「P1の ターン！ こうげきする ポケモンを タップしてね！」
  - `PHASE_SELECT_P2`：「P2の ターン！ こうげきする ポケモンを タップしてね！」

---

## 3. CSS 調整（`BattleScreen.css`）

1. **不要になった `.battle-commands` 関連の CSS** は整理（削除または未使用化）して問題ない。
2. **タップ可能なポケモンの視覚フィードバック：**
   - `canSelectP1` / `canSelectP2` が `true` のカードに `battle-card-selectable` クラスを付与し、`cursor: pointer;` と軽いホバー／アクティブ反応（例：`:active { transform: scale(0.96); }`）を付けて「タップできる」ことが直感的に分かるようにする。
3. **メッセージウィンドウの下端フィット：**
   - コマンドパネルがなくなったことで `.battle-field` が広がり、`.battle-message` が画面最下部に収まる。画面下端で見切れないよう `.battle-message` の余白や `border` を確認すること。

---

## 4. 実行・確認手順

1. `BattleScreen.jsx` と `BattleScreen.css` を上記仕様で更新する。
2. 編集禁止ファイル（`EntryScreen.jsx`、`AttackEffectOverlay.jsx`、`server/`、`ocr_server/` 等）が一切変更されていないことを確認する。
3. `npm run build` を実行し、ビルドエラー・構文エラーがないことを確認する。
4. 完了報告にて、仮選択枠の修正内容・コマンドパネル削除後の直接タップ選択の仕組みを簡潔に報告すること。
