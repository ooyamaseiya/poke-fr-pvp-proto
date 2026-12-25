# E2Eモックサーバー（`mockBattleServer.js`）修正指示書

## 1. 目的

現在の本体実装（`battleLogic.js` / `OnlineBattleScreen.jsx` / `battleAnimation.js` / `roomApi.js`）と `e2e/mocks/mockBattleServer.js` の間に生じている仕様差分を解消する。

具体的には以下の2点を修正する：

1. **`gimmickType: "なし"` の誤判定修正**（現在は `Boolean(pokemon.gimmickType)` のため、`"なし"` でもギミック使用可と判定されてしまう）。
2. **ギミック変身・スプライト差し替えフィールドの返却**（`didMegaEvolve` / `didGimmickTransform` / `attackerFieldAfterTransform`）およびメガシンカ後の `spd` 反映。

※ ダメージ計算は E2E の決定論性を保つため、引き続き `mockConfig.fixedDamage` の固定ダメージ方式を維持する。

---

## 2. 対象ファイル

- `battle-app/e2e/mocks/mockBattleServer.js`

---

## 3. 修正ステップ

### Step 1: `battleLogic.js` からヘルパーを import する

ファイル先頭付近で、`src/utils/battleLogic.js` から以下の純粋関数を import する（ロジックの重複・乖離を防ぐため）。

```js
import {
  hasValidGimmick,
  hasMegaForm,
  applyGimmickForm,
  getEffectiveAttacker,
} from "../../src/utils/battleLogic.js";
```

### Step 2: プレイヤー状態・ポケモン状態の初期化にフラグを追加

1. `makePlayerState(joined)`:
   - 既存プロパティに加えて `useGimmick: false`, `gimmickRank: ""` を初期値として持たせる。
2. `initSideState(team)` および `performReplace(room, player, benchIndex)`:
   - フィールドへ配置する各ポケモンオブジェクトに以下を追加する。
     ```js
     isMegaEvolved: false,
     isGimmickTransformed: false,
     ```

### Step 3: `Boolean(pokemon.gimmickType)` を `hasValidGimmick(pokemon)` に置き換える

以下の3箇所で、ギミック所持判定を `hasValidGimmick(...)` に変更する。

1. `POST /api/rooms/:code/select` 内の `validUseGimmick`
2. `runCpuAutoActions(room)` 内の `cpuUseGimmick`
3. `resolveTurn(...)` 内の `p1ValidGimmick` / `p2ValidGimmick`

### Step 4: 変身処理ヘルパー `resolveGimmickTransform` の追加

`resolveTurn` の手前に、ギミック発動時の変身とスプライト差し替え結果を返すヘルパーを追加する。

```js
function resolveGimmickTransform(field, idx, didUseGimmick) {
  if (!didUseGimmick) {
    return {
      nextField: field,
      pokemon: field[idx],
      didMegaEvolve: false,
      didGimmickTransform: false,
      attackerFieldAfterTransform: null,
    };
  }
  const before = field[idx];
  const transformed = applyGimmickForm(before);
  const didMegaEvolve =
    hasMegaForm(before) &&
    !before.isMegaEvolved &&
    Boolean(transformed.isMegaEvolved);
  const didGimmickTransform =
    !before.isGimmickTransformed && Boolean(transformed.isGimmickTransformed);
  const updated = { ...transformed, hasUsedGimmick: true };
  const nextField = field.map((p, i) => (i === idx ? updated : p));
  return {
    nextField,
    pokemon: updated,
    didMegaEvolve,
    didGimmickTransform,
    attackerFieldAfterTransform:
      didMegaEvolve || didGimmickTransform
        ? nextField.map((p) => ({ ...p }))
        : null,
  };
}
```

### Step 5: `makeAttackEvent` の拡張

引数に `transformInfo = {}` を追加し、返却オブジェクトに以下3フィールドを含める。

```js
didMegaEvolve: Boolean(transformInfo.didMegaEvolve),
didGimmickTransform: Boolean(transformInfo.didGimmickTransform),
attackerFieldAfterTransform: transformInfo.attackerFieldAfterTransform ?? null,
```

### Step 6: `resolveTurn` の更新

1. **すばやさ比較でメガ後 `spd` を参照する**:
   - `p1ValidGimmick` / `p2ValidGimmick` を `hasValidGimmick` を使って先に算出する。
   - `getEffectiveAttacker(p1Field[p1Sel], p1ValidGimmick)` / `getEffectiveAttacker(p2Field[p2Sel], p2ValidGimmick)` の `.spd` を比較する。
   - 同速時は従来通り `turnOrder = { first: "P1", second: "P2", isTie: true }` とする（先攻ミニゲーム対応は次フェーズ）。
2. **攻撃前に `resolveGimmickTransform` を適用する**:
   - 先攻・後攻それぞれで、攻撃処理の直前に `resolveGimmickTransform(field, sel, didUseGimmick)` を呼び出す。
   - 返却された `nextField` で `p1Field` / `p2Field` を更新し、`pokemon` を攻撃元として `applyFixedDamageAttack` に渡す。
   - `makeAttackEvent` に `transformInfo` を渡す。
   - （攻撃後の `hasUsedGimmick: true` の個別上書き処理は `resolveGimmickTransform` に統合済みのため削除する）

---

## 4. 動作確認手順

修正後、`battle-app/` ディレクトリで以下を実行し、既存テストがすべて PASS することを確認する。

1. `npm run test:e2e`（`mock-api.spec.js`, `online-battle.spec.js`, `online-cpu-battle.spec.js`, `online-pvp-battle.spec.js`）
2. 確認観点:
   - `gimmickType: "なし"` のポケモンで `useGimmick: true` を送っても `isSpecial: false` のままになり、`gimmickUses` が減らないこと。
   - メガシンカ・ダイマックス・テラスタル（`gimmickSprites` あり）でギミック発動した際、`attacks[]` に `didMegaEvolve` / `didGimmickTransform` と `attackerFieldAfterTransform` が返ること。
   - `Zワザ` のポケモンは `didMegaEvolve: false` / `didGimmickTransform: false` / `attackerFieldAfterTransform: null` のままであること。
