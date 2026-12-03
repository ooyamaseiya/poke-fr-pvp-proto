# 指示書：Step UI-2 攻撃側の突進・発光＆被弾側の点滅・画面揺れ

あなたは React / CSS フロントエンドエンジニアです。
Step UI-1 で整理した `BattleScreen` の演出シーケンス（`animState` と `data-*` 属性）を活用し、**攻撃側の予備動作（突進・発光）、被弾側のリアクション（金銀風の点滅・シェイク）、および強攻撃時の画面揺れ**を CSS アニメーションで実装してください。

## 0. 最重要ルール（スコープ厳守・既存機能保護）
すでに正常動作しているカメラ認識・エントリー画面・バックエンド・管理画面・Step UI-1 のシーケンス制御を壊さないため、以下を厳守してください。

* **編集対象ファイル（最小限のみ）：**
  1. `BattleScreen` 用の CSS ファイル（例：`src/BattleScreen.css` または `src/App.css` のバトル関連セクション）
  2. `src/BattleScreen.jsx`（または `src/components/BattleScreen.jsx`）※必要な `data-*` 属性（`data-side` や `data-effectiveness-tier` 等）の追加のみ。シーケンスロジックやダメージ計算は変更しないこと。
* **編集禁止ファイル：** `EntryScreen.jsx`、`CameraScanModal.jsx`、`src/utils/pickDetector.js`、`src/utils/pickApi.js`、`server/` 配下、`ocr_server/` 配下、`vite.config.js`、`package.json` は**一切編集しないでください**。
* **Step UI-2 の範囲：** タイプ別のエフェクト描画（斬撃・ビーム・粒子等）は次の Step UI-3 で行うため、本ステップでは**ポケモン本体のモーションとバトルステージの揺れ**に集中してください。

---

## 1. `BattleScreen.jsx` への `data-*` 属性の確認・補完

CSS セレクタで綺麗に条件分岐できるよう、以下の属性がバトルステージおよび各ポケモン画像（またはスプライトラッパー）に付与されていることを確認し、不足しているものだけ追加してください。

### ① バトルステージ要素
```jsx
data-battle-phase={animState.phase}
data-hit-intensity={
  animState.isSpecial || animState.effectiveness > 1
    ? 'strong'
    : animState.effectiveness < 1
      ? 'weak'
      : 'normal'
}
```

### ② 味方（`player`）・敵（`enemy`）それぞれのポケモン表示要素
```jsx
data-side={side} // 'player' または 'enemy'
data-anim-role={
  animState.attackerSide === side
    ? 'attacker'
    : animState.defenderSide === side
      ? 'defender'
      : 'idle'
}
data-anim-phase={animState.phase}
data-move-category={animState.moveCategory || '物理'}
```
※すでに既存の `transform`（左右反転など）が画像に直接付いている場合は、アニメーション用の親ラッパー要素に `data-anim-*` を付与して `transform` が競合しないようにしてください。

---

## 2. CSS アニメーション実装仕様

Step UI-1 の待機時間（`windup: 220ms`、`hit: 350ms`）にぴったり収まる長さで、以下の `@keyframes` とセレクタを実装してください。

### ① 攻撃側の予備動作（`data-anim-role="attacker"` かつ `data-anim-phase="windup"`）

1. **物理技（`data-move-category="物理"` または未指定）：相手方向への突進（体当たり）**
   * **味方（`data-side="player"`）：** 右上方向へ一瞬踏み込んで戻る（例：`0% { transform: translate(0, 0); } 45% { transform: translate(22px, -12px) scale(1.06); } 100% { transform: translate(0, 0); }`）。
   * **敵（`data-side="enemy"`）：** 左下方向へ一瞬踏み込んで戻る（例：`0% { transform: translate(0, 0); } 45% { transform: translate(-22px, 12px) scale(1.06); } 100% { transform: translate(0, 0); }`）。
   * 再生時間：`220ms ease-out`

2. **特殊技（`data-move-category="特殊"`）：発光＋小刻みなチャージ振動**
   * `filter: brightness(2.2) drop-shadow(0 0 10px rgba(255, 255, 255, 0.9));` と小刻みな横揺れ（`±3px`）を組み合わせる。
   * 再生時間：`220ms ease-in-out`

3. **変化技（`data-move-category="変化"`）：軽いバウンド＋淡い発光**
   * 上下に軽く跳ねる（`translateY(-8px)`）＋ `brightness(1.4)`。
   * 再生時間：`220ms ease-in-out`

### ② 被弾側のリアクション（`data-anim-role="defender"` かつ `data-anim-phase="hit"`）

* **金銀風の点滅（フリッカー）＋ 左右シェイク：**
  * ゲームボーイカラー（金銀）の被弾演出を再現するため、`opacity` を `1 → 0.15 → 1 → 0.15 → 1` と素早く切り替えつつ、`translateX` で左右に揺らす（`±8px` 程度）。
  * 同時に一瞬だけ `filter: brightness(1.8)` を入れるとヒット感が増す。
  * 再生時間：`340ms steps(1, end)`（点滅）または `340ms linear`（点滅＋シェイクの複合キーフレーム）。

### ③ バトルステージ全体の画面揺れ（`data-battle-phase="hit"`）

* **強ヒット時（`data-hit-intensity="strong"`：こうかばつぐん・特殊技）：**
  * バトルステージ全体を短く強めにシェイク（`translate(-6px, 3px)` → `translate(6px, -3px)` → `translate(-4px, -2px)` → `translate(4px, 2px)` → `0`）。
  * 再生時間：`280ms ease-out`
* **通常ヒット時（`data-hit-intensity="normal"`）：**
  * ごく軽い振動（`±2px` 程度、`180ms`）または控えめな揺れ。
* **いまひとつ時（`data-hit-intensity="weak"`）：**
  * 画面揺れなし。

---

## 3. レイアウト崩れ防止とアクセシビリティ配慮
* バトルステージのコンテナには `overflow: hidden;` を確認・設定し、突進や画面揺れで一時的にスクロールバーがガタつかないようにする。
* `@media (prefers-reduced-motion: reduce)` 内では、揺れ・突進の移動量を無効化（またはごく緩やかなフェードのみ）にする安全配慮を入れる。

---

## 4. 実行・確認手順
1. `BattleScreen` の CSS（および必要に応じて `BattleScreen.jsx` の `data-*` 属性）を更新する。
2. 編集禁止ファイル（`EntryScreen.jsx`、`CameraScanModal.jsx`、`server/`、`ocr_server/` 等）が一切変更されていないことを確認する。
3. `npm run build` を実行し、ビルドエラー・構文エラーがないことを確認する。
4. 完了報告にて、追加したアニメーション一覧と変更ファイルを簡潔に報告すること。