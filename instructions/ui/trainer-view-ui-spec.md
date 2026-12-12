# バトル画面UI改修指示書：2D斜め対峙トレーナー視点への変更

## 1. 目的

バトル画面のステージ表示を、現在の見下ろし型3列グリッド配置から、**ポケモンBW（トリプルバトル）風の「2D斜め対峙トレーナー視点」**へ改修する。

- CSS 3D（`perspective` / `rotateX` 等）は使用せず、2D配置（`position: absolute` / `%` / `z-index` / `transform`）のみで遠近感を表現する。
- オフライン対戦（`BattleScreen.jsx`）とオンライン対戦（`OnlineBattleScreen.jsx`）の双方へ同時に反映されるよう、共通コンポーネントである `BattleStage.jsx` と関連スタイル・エフェクト座標を修正する。

---

## 2. 変更対象ファイルとスコープ

### 変更対象

1. `src/components/battle/BattleStage.jsx`
2. `src/components/BattleScreen.css`
3. `src/components/AttackEffectOverlay.jsx`

### 変更しない範囲（制約）

- `BattleScreen.jsx` / `OnlineBattleScreen.jsx` のバトルロジック・状態管理・`BattleStage` へ渡す props（`topField`, `bottomField`, `animState`, `getTopCardProps`, `getBottomCardProps`）のインターフェースは変更しない。
- `server/` 配下やゲームルール（ダメージ計算・疲労・ターン進行）は一切変更しない。
- 既存の金銀風デザイン（`DotGothic16`、太い黒枠、`image-rendering: pixelated`）を維持する。

---

## 3. 確定デザイン仕様（レイアウト数値）

以下の数値・配置バランスを忠実に再現すること。

### 基本トークン（`.battle-field` 内）

- 地平線の高さ: `--horizon: 63%`
- 敵スプライトサイズ: `--enemy-size: 106px`
- 味方スプライトサイズ: `--player-size: 182px`

### レイヤー構成と `z-index` 階層

重なり順が破綻しないよう、以下の階層で統一する。

1. **Layer 1：空・スタジアム遠景** (`z-index: 1`)
   - `position: absolute; top: 0; left: 0; right: 0; height: var(--horizon);`
   - 空グラデーション（`#4b9ce2` → `#9ad5ff` → `#e5f5ff`）
   - 下端 `36%` に遠景スタジアム壁（既存の観客ドットやフェンス風の表現を活かしても可）
2. **Layer 2：地面とバトルベース（楕円台座）** (`z-index: 2`)
   - `position: absolute; top: var(--horizon); left: 0; right: 0; bottom: 0;`
   - 地面グラデーション（奥 `#6ec468` → 中 `#449647` → 手前 `#2a6b31`）
   - 敵側台座（`.battle-base-enemy`）：`top: 6%; left: 63%; width: 72%; height: 22%; border-radius: 50%; transform: translateX(-50%);`
   - 味方側台座（`.battle-base-player`）：`bottom: -20%; left: 33%; width: 115%; height: 42%; border-radius: 50%; transform: translateX(-50%);`
3. **Layer 3：敵ポケモン3体（奥・右寄せ・前姿）** (`z-index: 10〜12`)
   - 足元基準配置：`position: absolute; transform: translate(-50%, -100%);`
   - サイズ：`width: var(--enemy-size); height: var(--enemy-size);`
   - `index 0`: `left: 42%; top: 71%; z-index: 12;`
   - `index 1`: `left: 62%; top: 69%; z-index: 10; transform: translate(-50%, -100%) scale(0.92);`
   - `index 2`: `left: 82%; top: 71%; z-index: 12;`
4. **Layer 4：味方ポケモン3体（手前・左寄せ・後ろ姿・下端見切れ）** (`z-index: 20〜22`)
   - 足元基準配置：`position: absolute; transform: translate(-50%, -100%);`
   - サイズ：`width: var(--player-size); height: var(--player-size);`
   - `index 0`: `left: 15%; top: 106%; z-index: 22;`
   - `index 1`: `left: 38%; top: 100%; z-index: 20; transform: translate(-50%, -100%) scale(0.92);`
   - `index 2`: `left: 60%; top: 106%; z-index: 22;`
5. **Layer 5：攻撃エフェクト・カットイン** (`z-index: 30`)
   - `.battle-effect-layer` の `z-index` を既存の `15` から `30` へ引き上げ、味方ポケモン（`z-index: 22`）より前面に描画されるようにする。
6. **Layer 6：HUDレイヤー（HPバー・名前・タイプ）** (`z-index: 40`)
   - ポケモン本体からステータス枠を分離し、画面上下端に3列グリッドで配置する。
   - `.hud-row`: `position: absolute; left: 8px; right: 8px; z-index: 40; display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; pointer-events: none;`
   - 敵HUD（`.hud-enemy`）：`top: 8px;`（タイプアイコン・名前・HPバー）
   - 味方HUD（`.hud-player`）：`bottom: 8px;`（タイプアイコン・名前・HPバー・`currentHp/maxHp` 数値）

---

## 4. 実装上の重要要件（既存機能の保護）

### ① `BattleStage.jsx` の構造分離と既存属性の維持

- 現在の `PokemonCard` が内包している「スプライト本体」と「ステータス枠（`battle-status`）」を分離する。
- **スプライト側（`.battle-card` / `.pokemon-unit`）に維持すべき要素**：
  - `onClick`, `role="button"`, `tabIndex`, `onKeyDown`, `aria-pressed`（フィールド直接タップ選択およびテスト互換性のため）
  - `data-side`, `data-anim-role`, `data-anim-phase`, `data-move-category`
  - 選択中・仮選択中クラス（`battle-card-selected*`, `battle-card-pending*`, `battle-card-selectable`）
  - 戦闘不能（`battle-sprite-fainted`）、疲労中（`battle-sprite-fatigued`）、疲労バッジ（`💦`）、先攻/後攻バッジ（`1st せんこう` / `2nd こうこう`）
- **HUD側（`.hud-row` 内のカード）の工夫**：
  - `pointer-events: none` を基本とし、後ろにいる味方ポケモンのタップ操作を邪魔しないようにする。
  - どのHUDカードがどのポケモンに対応しているか分かりやすくするため、仮選択中・選択中の枠線ハイライト（`battle-card-pending` / `battle-card-selected` に準ずるスタイル）はHUDカード側にも連動して表示すると視認性が高まる。
  - 既存の `hp-bar` / `hp-fill` の `transition: width 0.45s ease-out` を維持する。

### ② CSSアニメーションの `transform` 競合回避

- ポケモン位置決めの `transform: translate(-50%, -100%)` は外側の要素（`.pokemon-unit` / `.battle-card`）に適用し、攻撃・被弾アニメーションは従来通り内側の `.battle-sprite-wrap` に適用することで `transform` の競合を防ぐこと。
- 斜め対峙に合わせ、物理突進アニメーションの方向を調整する：
  - `battle-lunge-player`（味方 → 敵）：右上奥へ踏み込む（例：`translate(18px, -16px) scale(0.92)`）
  - `battle-lunge-enemy`（敵 → 味方）：左手前へ迫る（例：`translate(-18px, 16px) scale(1.08)`）
- 接地影（`::after`）は足元基準で描画し、味方側は見切れても不自然にならないよう調整する。
- `@media (prefers-reduced-motion: reduce)` の配慮を維持する。

### ③ `AttackEffectOverlay.jsx` の座標同期

`viewBox="0 0 100 100"` のスロット座標を、新しい配置の**キャラ胴体中心付近**に合わせて更新する。

- `ENEMY_SLOTS`（足元 `top: 71% / 69% / 71%` に対する胴体中心目安）：
  ```js
  const ENEMY_SLOTS = [
    { x: 42, y: 58 },
    { x: 62, y: 56 },
    { x: 82, y: 58 },
  ];
  ```
- `PLAYER_SLOTS`（足元 `top: 106% / 100% / 106%` に対する胴体中心目安）：
  ```js
  const PLAYER_SLOTS = [
    { x: 15, y: 84 },
    { x: 38, y: 80 },
    { x: 60, y: 84 },
  ];
  ```
- `BlizzardFX` および `WindStormFX` のエフェクト発生エリア（`area.top` / `area.height`）も、新しい敵陣（`top: 44, height: 28` 付近）・味方陣（`top: 66, height: 34` 付近）に合わせて調整すること。

---

## 5. 受け入れ条件・動作確認チェックリスト

- [ ] スマホ縦画面幅（`max-width: 420px`）で、地平線 `63%`・敵右上3体・味方左下3体（下端見切れ）の斜め対峙レイアウトになっていること。
- [ ] 味方・敵すべてのポケモンが正しくタップ選択でき、仮選択枠・確認UI・攻撃アニメーションが正常に動作すること。
- [ ] 攻撃エフェクト（斬撃・ビーム・吹雪など）が新しい立ち位置の中心に着弾すること。
- [ ] 疲労バッジ（`💦`）、戦闘不能の半透明グレースケール、先攻/後攻バッジが画面外に見切れずに判別できること。
- [ ] 既存の自動テスト（`verify-flow.mjs` / `verify-fatigue.mjs` / `verify-p2-replace.mjs` 等）が通ること。
