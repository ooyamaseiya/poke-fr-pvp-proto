# 開発指示書（ステップ 4-1）：ギミック判定修正と BALANCE_CONFIG の集約

## 1. 目的

DBから出力された `gimmickType: "なし"` がギミックありと誤認されるバグを修正し、後続のバランス調整で安全に係数を変更できるよう `BALANCE_CONFIG` オブジェクトへ定数を集約する。

---

## 2. 厳守すべき開発ルール（`AGENTS.md` 準拠）

- 実装ステップ番号や変更履歴のコメントは書かない。理由（Why）が必要な場合のみ1〜2行で記載する。
- `src/data/pokemonMaster.js` は編集しない。

---

## 3. 作業手順

### 手順 1: `battle-app/src/utils/battleLogic.js` の更新

1. ギミック所持判定ヘルパー `hasValidGimmick(pokemon)` を追加する（DBから出力される `"なし"` を除外するため）。
   ```js
   export function hasValidGimmick(pokemon) {
     const g =
       typeof pokemon?.gimmickType === "string"
         ? pokemon.gimmickType.trim()
         : "";
     return g !== "" && g !== "なし";
   }
   ```
2. `canUseGimmick(pokemon, remainingUses)` と `calculateBaseDamage` 内のギミック判定を `hasValidGimmick(pokemon)` に変更する。
3. バランス調整用定数オブジェクト `BALANCE_CONFIG` を定義し、既存の個別定数はここから参照する形にする（既存の定数名・値・後方互換はすべて維持する）。
   ```js
   export const BALANCE_CONFIG = {
     maxTurns: 6,
     maxGimmickUses: 2,
     gimmickAtkBonus: 20,
     atkMultiplier: 0.55,
     defMultiplier: 0.25,
     minDamage: 10,
     criticalRate: 0.1,
     criticalMultiplier: 1.5,
     spreadMultipliers: {
       1: 1.0,
       2: 0.85,
       3: 0.7,
     },
     switchInGuardMultiplier: 0.75,
     timingMultipliers: {
       PERFECT: 1.25,
       GOOD: 1.1,
       MISS: 1.0,
     },
   };
   ```
4. `calculateBaseDamage`、`calculateDamage`、`evaluateGimmickTiming`、`evaluateAttackTarget` が `BALANCE_CONFIG` の値を参照するようにする。

### 手順 2: `battle-app/src/components/battle/BattleConfirmBox.jsx` の更新

1. `battleLogic.js` から `canUseGimmick` を import し、`canGimmick` の判定を `canUseGimmick(pokemon, remainingGimmickUses)` に置き換える（`gimmickType: "なし"` のポケモンにギミックボタンが出ないようにするため）。

### 手順 3: `battle-app/verify-unit.mjs` へのテスト追加

1. `canUseGimmick({ gimmickType: "なし", hasUsedGimmick: false }, 2) === false` を検証するテストケースを1件追加する。

---

## 4. 検証コマンド（完了条件）

```bash
cd battle-app
npm run build
node test-fatigue.mjs
node verify-effectiveness.mjs
node verify-unit.mjs
```

※ すべてエラー 0 件でパスしたら完了とする（このステップでは E2E テストは不要）。
