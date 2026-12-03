# 指示書：Step UI-1 バトル進行の演出シーケンス整理（土台づくり）

あなたは React フロントエンドエンジニアです。
今後の Step UI-2（攻撃・被弾リアクション）および Step UI-3（タイプ別攻撃エフェクト）を安全かつ綺麗に差し込めるよう、**`BattleScreen` の攻撃処理・ターン進行をフェーズ別の非同期シーケンス（`async / await`）に整理**してください。

## 0. 最重要ルール（スコープ厳守・既存機能保護）
すでに正常動作しているカメラ認識・エントリー画面・バックエンド・管理画面・既存のバトルルールを壊さないため、以下を厳守してください。

* **編集対象ファイル（最小限のみ）：**
  1. `src/BattleScreen.jsx`（または `src/components/BattleScreen.jsx`）
  2. 必要であればバトル専用 CSS（例：`src/BattleScreen.css` または `src/App.css` のバトル関連箇所のみ）
  3. 必要であればシーケンス補助ヘルパー（例：`src/utils/battleSequence.js`）
* **編集禁止ファイル：** `EntryScreen.jsx`、`CameraScanModal.jsx`、`src/utils/pickDetector.js`、`src/utils/pickApi.js`、`server/` 配下、`ocr_server/` 配下、`vite.config.js`、`package.json` は**一切編集しないでください**。
* **既存ルールの維持：** ターン数、すばやさ順の判定、ダメージ計算、ひんし（KO）時の処理、勝敗判定、リマッチ・エントリー画面へ戻る操作は既存仕様を維持してください。
* **Step 1 の範囲：** 本ステップでは派手なエフェクト描画や効果音は実装せず、**「正しい順番で待機しながら進行する土台」と「次ステップ用の演出状態（`animState`）の差し込み口」**の構築に集中してください。

---

## 1. 攻撃シーケンスのタイムライン設計

1 回の攻撃（先攻・後攻それぞれ）を、以下の **5 フェーズ** に分けて順番に実行するように整理してください。

| 順序 | フェーズ名 (`phase`) | 主な処理・画面変化 | 目安待機時間 |
| :---: | :--- | :--- | :---: |
| **1** | `'announce'` | 攻撃メッセージを表示（例：「コバルオンの アイアンヘッド！」）。**この時点ではまだ相手の HP を減らさない。** | `450ms` |
| **2** | `'windup'` | 攻撃側の予備動作フェーズ（Step UI-2 で突進・発光モーションを接続する枠） | `220ms` |
| **3** | `'effect'` | 攻撃エフェクト再生フェーズ（Step UI-3 でタイプ別エフェクトオーバーレイを接続する枠） | `450ms` |
| **4** | `'hit'` | 被弾リアクションフェーズ（Step UI-2 で点滅・シェイクを接続する枠） | `350ms` |
| **5** | `'hp_drop'` | **ここで初めて相手の HP State を更新**し、HP バーが滑らかに減るのを待つ。あわせて相性メッセージやダメージ結果を表示。 | `550ms` |

※攻撃後に相手がひんし（HP `0`）になった場合は、後攻の攻撃をスキップし、ひんしメッセージ（例：「〇〇は たおれた！」）を表示してから交代・勝敗判定へ進むこと。

---

## 2. 演出状態（`animState`）のデータ構造

Step UI-2（CSS モーション）と Step UI-3（タイプ別エフェクト）がそのまま参照できるよう、`BattleScreen` 内に単一の演出状態 State `animState` を用意してください。

```javascript
const INITIAL_ANIM_STATE = {
  phase: 'idle',        // 'idle' | 'announce' | 'windup' | 'effect' | 'hit' | 'hp_drop'
  attackerSide: null,   // 'player' | 'enemy' | null
  defenderSide: null,   // 'player' | 'enemy' | null
  moveName: '',         // 技名（例: 'アイアンヘッド'）
  moveType: '',         // 技タイプ（例: 'はがね'、未設定時は ''）
  moveCategory: '',     // 技分類（'物理' | '特殊' | '変化' | ''）
  isSpecial: false,     // 特殊技（Zワザ等）かどうか
  effectiveness: 1,     // タイプ相性倍率（例: 2, 1, 0.5、未計算時は 1）
  damage: 0,            // 今回のダメージ量
};
```

### ① 次ステップ用の差し込み口（データ属性とスロットコメント）
* バトルステージのコンテナ要素および各ポケモン表示要素（味方・敵）に、以下の `data-*` 属性を付与しておくこと（Step UI-2 で CSS セレクタとして即利用できるようにするため）：
  * ステージ要素：`data-battle-phase={animState.phase}`
  * 味方・敵それぞれのポケモン枠：
    * `data-anim-role={animState.attackerSide === side ? 'attacker' : animState.defenderSide === side ? 'defender' : 'idle'}`
    * `data-anim-phase={animState.phase}`
    * `data-move-category={animState.moveCategory || '物理'}`
* バトルステージ内のオーバーレイ配置位置（`position: relative` なステージコンテナの末尾）に、Step UI-3 の差し込み口となる空のラッパー要素（または明確なコメント付き要素）を用意しておくこと：
  ```jsx
  {/* Step UI-3: AttackEffectOverlay 差し込み口 */}
  <div
    className="battle-effect-layer"
    data-phase={animState.phase}
    data-move-type={animState.moveType}
    data-move-category={animState.moveCategory}
    aria-hidden="true"
  />
  ```
  ※`.battle-effect-layer` は `position: absolute; inset: 0; pointer-events: none; z-index: 15;` とし、操作を妨げないようにすること。

---

## 3. 非同期シーケンスの安全制御（重要）

### ① 二重実行防止ロック
* ターン演出の実行中は `isAnimating`（`boolean`）を `true` にし、攻撃ボタン・交代ボタン・次へボタン等を `disabled` にする。
* 演出終了後（またはエラー時の `finally`）に必ず `setAnimState(INITIAL_ANIM_STATE)` と `setIsAnimating(false)` を行う。

### ② アンマウント・リセット時の安全なキャンセル
* 演出の途中でユーザーが「もどる」や「リセット」を押しても、古い `setTimeout` が後から State を書き換えないよう、**シーケンス世代 ID（`sequenceIdRef`）** で管理すること：
  ```javascript
  const sequenceIdRef = useRef(0);

  const waitStep = (ms, seqId) =>
    new Promise((resolve) => {
      window.setTimeout(() => {
        resolve(sequenceIdRef.current === seqId);
      }, ms);
    });
  ```
* `useEffect` のクリーンアップ（アンマウント時）およびバトルリセット時に `sequenceIdRef.current += 1;` を実行する。
* 各フェーズの `const alive = await waitStep(ms, seqId);` で `!alive` なら即座に `return` して後続処理を中断する。

### ③ HP バーの滑らかな減少（CSS トランジション）
* HP バーのゲージ要素（`width: ${hpPercent}%` を指定している要素）に `transition: width 0.45s ease-out;` を設定する。
* 既存のダメージ計算を「フェーズ 1 の前に結果だけ計算しておき、State（HP）への反映はフェーズ 5 (`hp_drop`) で行う」形にすることで、**「メッセージ → 溜め → エフェクト → 被弾 → HP バーがスッと減る」** という自然な流れを実現する。

---

## 4. 単体関数の整理（`executeSingleAttack` の切り出し）
先攻・後攻で同じ演出ロジックが重複しないよう、1 回の攻撃シーケンスを `executeSingleAttack({ seqId, attackerSide, defenderSide, attacker, defender, ... })` のような独立した非同期関数としてまとめ、ターン処理からは：

1. 先攻の `executeSingleAttack(...)` を `await`
2. キャンセルまたは決着・ひんしチェック
3. 後攻の `executeSingleAttack(...)` を `await`
4. ターン終了処理（次ターンへ / 勝敗判定）

という見通しの良いフローにしてください。

---

## 5. 実行・確認手順
1. `BattleScreen.jsx`（および必要に応じてバトル用 CSS・ヘルパー）を更新する。
2. 編集禁止ファイル（`EntryScreen.jsx`、`CameraScanModal.jsx`、`server/`、`ocr_server/` 等）が変更されていないことを確認する。
3. `npm run build` を実行し、ビルドエラー・構文エラーがないことを確認する。
4. 完了報告にて、整理したフェーズ一覧・`animState` の構成・HP 更新タイミングの変更箇所を簡潔に報告すること。