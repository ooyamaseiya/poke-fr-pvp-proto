# 実装指示書：Step 1「全体攻撃の多点ヒット演出 ＆ 3スロット座標対応」

## 1. 目的

現在、バトル画面の攻撃エフェクト（`AttackEffectOverlay`）と被弾リアクション（`BattleStage`）は、画面上の固定2点座標および単一ターゲット（`defenderIndex` の1体）のみを対象としている。
本タスクでは、実際のバトル仕様（相手フィールド生存全員への全体攻撃）に合わせて以下を実装する。

1. 攻撃側・防御側それぞれの3スロット（左・中・右）の座標に対応したエフェクトの発射・着弾描画。
2. 生存している対象スロット全員への同時ヒットエフェクト描画および被弾リアクション（点滅・シェイク）の同時発動。

※サーバー側（`server/`）のコードは一切変更しないこと（既存の `perTargetDamages` を活用する）。

## 2. 変更対象ファイル

1. `src/utils/battleLogic.js`
2. `src/components/battle/BattleStage.jsx`
3. `src/components/BattleScreen.jsx`
4. `src/components/OnlineBattleScreen.jsx`
5. `src/components/AttackEffectOverlay.jsx`
6. `src/components/AttackEffectOverlay.css`

## 3. 実装要件

### 要件①：`animState` への `targetIndices` 追加（`battleLogic.js` / `BattleScreen.jsx` / `OnlineBattleScreen.jsx`）

1. `src/utils/battleLogic.js` の `INITIAL_ANIM_STATE` に `targetIndices: []` を追加する。
2. `src/components/BattleScreen.jsx` の `executeSingleAttack` にて、攻撃前の `defenderField` から生存している（`!p.isFainted`）ポケモンのインデックス配列 `targetIndices`（例: `[0, 1, 2]`）を生成し、`baseAnim` に `targetIndices` を含める。
3. `src/components/OnlineBattleScreen.jsx` の `playTurnResultSequence` にて、`atk.perTargetDamages` から `dmg > 0` のインデックス配列を抽出して `targetIndices` とする（`perTargetDamages` が未定義・空の場合は `[atk.defenderIndex]` にフォールバック）。`baseAnim` に `targetIndices` を含める。

### 要件②：複数ターゲットの同時被弾リアクション（`BattleStage.jsx`）

`src/components/battle/BattleStage.jsx` の `PokemonCard` 内にある `isDefender` 判定を以下のように更新し、対象となった全員に `data-anim-role="defender"` が付与されて点滅・シェイクが同時に再生されるようにする。

```js
const targetList =
  Array.isArray(animState.targetIndices) && animState.targetIndices.length > 0
    ? animState.targetIndices
    : animState.defenderIndex !== null && animState.defenderIndex !== undefined
      ? [animState.defenderIndex]
      : [];
const isDefender =
  animState.defenderSide === side && targetList.includes(index);
```

### 要件③：3スロット座標マップと多点着弾描画（`AttackEffectOverlay.jsx` / `AttackEffectOverlay.css`）

1. `viewBox="0 0 100 100"` における左右3スロットの基準座標を定義する（レイアウト `.battle-row-p2` / `.battle-row-p1` に合わせる）：
   - `PLAYER_SLOTS`（手前・味方側）：`[{ x: 20, y: 74 }, { x: 50, y: 74 }, { x: 80, y: 74 }]`
   - `ENEMY_SLOTS`（奥・敵側）：`[{ x: 24, y: 30 }, { x: 50, y: 30 }, { x: 76, y: 30 }]`
2. 攻撃起点 `origin` は `attackerSide` と `attackerIndex`（0〜2、範囲外は `1`）から取得する。
3. 着弾座標リスト `targets` は `targetIndices`（空の場合は `[defenderIndex ?? 1]`）の各インデックスを `defenderSide` 側のスロット座標へ変換して生成する。
4. 各テンプレートコンポーネントを複数ターゲット対応に拡張する：
   - **`SlashFX` / `BurstFX` / `SparkleFX`**: `targets` の全座標に対して着弾エフェクトを描画する（各ターゲットごとに少し `animationDelay` をずらすか同時描画し、全体攻撃らしいヒット感を出す）。
   - **`BeamFX`**: `origin`（1点）から `targets`（最大3点）のそれぞれに向かって放射状にエネルギービームと着弾リングを描画する。
   - **`AuraFX`**: 攻撃者自身の足元演出のため、従来通り `origin`（1点）に描画する。
   - **`BlizzardFX`（実装済みの場合）**: 全体吹雪演出はそのまま維持しつつ、reduced-motion 用の `.fx-ring` は `targets` 各座標に配置する。
5. CSSアニメーションの総再生時間（`delay` 込み）は引き続き **440ms 以内** に収めること。

## 4. 完了条件

1. `npm run build` がエラーなく成功すること。
2. 既存テスト（`node verify-unit.mjs` 等）がパスすること。
3. オフライン対戦・オンライン（CPU）対戦の双方で、攻撃時に攻撃ポケモンの位置からエフェクトが発生し、生存している相手ポケモン全員に同時にヒットエフェクトと点滅リアクションが発生すること。
