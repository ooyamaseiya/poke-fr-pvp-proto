# 疲労状態（fatigue）仕様変更 実装指示書

## 1. 変更概要

現在、攻撃後のポケモンは `fatigueTurns = 2`（疲労状態）になり、**選択・攻撃が不可**になっている。
これを以下の新仕様へ変更する。

### 確定仕様

1. **疲労中でも選択・攻撃が可能**（`fatigueTurns > 0` でもタップ・選択・攻撃できる）。
2. **デバフ内容**：**攻撃力低下のみ**（すばやさ `spd` や防御力 `def` は変更しない）。
3. **計算式（ボーナス込みで乗算）**：
   - `fatigueTurns > 0` のとき、基礎ダメージ計算の攻撃値 `(atkStat + gimmickBonus)` に対して `BALANCE_CONFIG.fatigueAtkMultiplier` を掛ける。
   - 具体的には以下の通りとする（下限 `1` を確保）：
     $$
     \text{effectiveAtk} = \max\left(1, (\text{atkStat} + \text{gimmickBonus}) \times \text{fatigueMult}\right)
     $$
     $$
     \text{statDiff} = \text{effectiveAtk} \times \text{atkMultiplier} - \text{defStat} \times \text{defMultiplier}
     $$
   - ※メガシンカ時は従来通り `gimmickBonus = 0`（`megaForm.atk` が差し替わるため）。
4. **疲労中の再攻撃時の扱い**：
   - 残りターンを `BALANCE_CONFIG.fatigueDuration`（初期値 `2`）に**上書き**し、**単一デバフ**（累積しない）とする。
5. **パラメータの切り出し**：
   - `BALANCE_CONFIG` に以下の2つのパラメータを追加し、`scripts/simulate-battles.mjs --override` で最適値を探索できるようにする。
     - `fatigueDuration: 2`
     - `fatigueAtkMultiplier: 0.75`（仮の初期値。シミュレーターで `0.7`〜`0.85` や `fatigueDuration: 1` と `2` を比較調整する）
6. **ソフトロック防止処理の整理**：
   - 疲労中でも攻撃可能になるため、`updateFatigue` 内から `preventSoftlock` の呼び出しを削除する。
   - ただし `BattleScreen.jsx` の再エクスポートや既存テストの互換性維持のため、`preventSoftlock` 関数自体の削除は今回行わず残しておく。

---

## 2. 変更対象ファイル一覧

| ファイル                                     | 変更内容                                                                                          |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `src/utils/battleLogic.js`                   | `BALANCE_CONFIG` へのパラメータ追加、`calculateBaseDamage` へのデバフ反映、`updateFatigue` の更新 |
| `src/components/BattleScreen.jsx`            | `getTopCardProps` / `getBottomCardProps` の選択制限解除                                           |
| `src/components/OnlineBattleScreen.jsx`      | `getBottomCardProps` の選択制限解除                                                               |
| `src/components/battle/BattleConfirmBox.jsx` | 疲労中のポケモン選択時にデバフ警告・実効攻撃力変化を表示                                          |
| `src/i18n/locales/ja.json`                   | 疲労バッジのツールチップ・確認ボックス用テキストの更新・追加                                      |
| `src/i18n/locales/en.json`                   | 同上（英語版）                                                                                    |
| `scripts/simulate-battles.mjs`               | 疲労中ポケモンの選択制限解除と、`pickTactical` での疲労ペナルティ評価追加                         |
| `test-fatigue.mjs`                           | `preventSoftlock` 非呼び出し仕様に合わせてテスト期待値を更新                                      |
| `verify-hud.mjs`                             | 疲労中HUDカードが選択可能（`cursor === "pointer"`）であるテストへ更新                             |
| `verify-unit.mjs`                            | 疲労中デバフ（通常・ギミック併用・`fatigueDuration`）の単体テスト追加                             |
| `server/**`（※リポジトリ内で直接確認）       | オンライン選択APIやCPU AIに `fatigueTurns > 0` 除外があれば解除・同期                             |
| `e2e/**`（※リポジトリ内で直接確認）          | モックサーバーやE2Eテストに旧仕様前提があれば更新                                                 |

---

## 3. ファイル別 実装手順

### 3.1 `src/utils/battleLogic.js`

#### (1) `BALANCE_CONFIG` にパラメータを追加

`BALANCE_CONFIG` オブジェクトに以下を追加する。

```javascript
export const BALANCE_CONFIG = {
  maxTurns: 6,
  maxGimmickUses: 2,
  gimmickAtkBonus: 20,
  atkMultiplier: 0.55,
  defMultiplier: 0.25,
  minDamage: 10,
  fatigueDuration: 2,
  fatigueAtkMultiplier: 0.75,
  // ...既存項目はそのまま維持...
};
```

#### (2) `calculateBaseDamage` に疲労デバフを反映

`(atkStat + gimmickBonus)` に疲労倍率を掛けるように修正する。

```javascript
export function calculateBaseDamage(attacker, defender, options = {}) {
  const atkStat = Number(attacker?.atk) || 100;
  const defStat = Number(defender?.def) || 80;
  const movePower = Number(attacker?.movePower) || 100;
  // メガシンカは megaForm.atk 自体で差し替わるため、gimmickAtkBonus の二重加算をしない
  const gimmickBonus =
    options.useGimmick && hasValidGimmick(attacker) && !hasMegaForm(attacker)
      ? BALANCE_CONFIG.gimmickAtkBonus
      : 0;
  const isFatigued = Number(attacker?.fatigueTurns) > 0;
  const fatigueMult = isFatigued ? BALANCE_CONFIG.fatigueAtkMultiplier : 1.0;
  const effectiveAtk = Math.max(1, (atkStat + gimmickBonus) * fatigueMult);
  const statDiff =
    effectiveAtk * BALANCE_CONFIG.atkMultiplier -
    defStat * BALANCE_CONFIG.defMultiplier;
  return Math.max(1, statDiff * (movePower / 100));
}
```

#### (3) `updateFatigue` を更新

- 攻撃者の `fatigueTurns` を `BALANCE_CONFIG.fatigueDuration` にセットする。
- `preventSoftlock` の呼び出しを削除する。

```javascript
export function updateFatigue(field, attacked) {
  return field.map((p, i) => {
    const wasAttacker = attacked.has(i);
    let fatigue = p.fatigueTurns;
    if (!wasAttacker && fatigue > 0) fatigue = Math.max(0, fatigue - 1);
    if (wasAttacker) fatigue = BALANCE_CONFIG.fatigueDuration;
    return { ...p, fatigueTurns: fatigue };
  });
}
```

---

### 3.2 `src/components/BattleScreen.jsx`

`BattleStage` に渡している 2 箇所の `selectable` から `&& p.fatigueTurns === 0` を削除する。

1. `getTopCardProps`:

```javascript
const selectable =
  turnPhase === PHASE_SELECT_P2 && !isAnimating && !p.isFainted;
```

2. `getBottomCardProps`:

```javascript
const selectable =
  turnPhase === PHASE_SELECT_P1 && !isAnimating && !p.isFainted;
```

---

### 3.3 `src/components/OnlineBattleScreen.jsx`

`BattleStage` に渡している `getBottomCardProps` の `selectable` から `&& p.fatigueTurns === 0` を削除する。

```javascript
const selectable = canSelectBase && !p.isFainted;
```

---

### 3.4 `src/components/battle/BattleConfirmBox.jsx`

疲労中のポケモンを仮選択した際に、攻撃力が低下していることがわかるように表示を追加する。

1. `BALANCE_CONFIG` を import する：

```javascript
import {
  BALANCE_CONFIG,
  canUseGimmick,
  hasMegaForm,
} from "../../utils/battleLogic.js";
```

2. コンポーネント内で疲労状態と実効攻撃力を計算する：

```javascript
const isFatigued = Number(pokemon.fatigueTurns) > 0;
const baseAtk = pokemon.atk ?? 100;
const fatiguedAtk = Math.max(
  1,
  Math.floor(baseAtk * BALANCE_CONFIG.fatigueAtkMultiplier),
);
```

3. `.battle-confirm-attacker` 内に疲労時の表示を追加する（`battle-confirm-stat` の近く）：

```jsx
<span className="battle-confirm-stat">
  {isFatigued
    ? t("battle.confirmAtkFatigued", {
        from: baseAtk,
        to: fatiguedAtk,
      })
    : t("battle.confirmAtk", { atk: baseAtk })}
</span>
```

4. `.battle-confirm-attacker` 内に疲労チップを表示する（任意で `battle-confirm-tag` スタイルを流用）：

```jsx
{
  isFatigued && (
    <span
      className="battle-confirm-tag"
      title={t("battle.fatigueTitle", { turns: pokemon.fatigueTurns })}
    >
      💦{pokemon.fatigueTurns}
    </span>
  );
}
```

---

### 3.5 `src/i18n/locales/ja.json`・`src/i18n/locales/en.json`

`battle` セクションの `fatigueTitle` を更新し、`confirmAtkFatigued` を追加する。

#### `ja.json`

```json
"confirmAtkFatigued": "こうげき: {from}→{to} (ひろう)",
"fatigueTitle": "疲労中（あと{turns}ターン・こうげきダウン）",
```

#### `en.json`

```json
"confirmAtkFatigued": "Attack: {from}->{to} (fatigued)",
"fatigueTitle": "Fatigued ({turns} turns left, Attack down)",
```

---

### 3.6 `scripts/simulate-battles.mjs`

疲労中でも攻撃可能にしつつ、戦術 AI（`pickTactical`）が疲労状態を考慮して選択するようにする。

1. `pickActionable`:
   `&& field[i].fatigueTurns === 0` を削除し、生存しているポケモン全員を候補にする。

```javascript
function pickActionable(field) {
  const candidates = [];
  for (let i = 0; i < field.length; i++) {
    if (!field[i].isFainted) candidates.push(i);
  }
  return candidates[Math.floor(Math.random() * candidates.length)];
}
```

2. `pickTactical`:
   `|| field[i].fatigueTurns > 0` の `continue` を削除し、`scoreAgainstField` のスコアに疲労倍率を掛けて評価する。

```javascript
function pickTactical(field, oppField) {
  let best = -1;
  let bestScore = -Infinity;
  for (let i = 0; i < field.length; i++) {
    if (field[i].isFainted) continue;
    const { score } = scoreAgainstField(field[i], oppField);
    const adjustedScore =
      field[i].fatigueTurns > 0
        ? score * BALANCE_CONFIG.fatigueAtkMultiplier
        : score;
    if (adjustedScore > bestScore) {
      bestScore = adjustedScore;
      best = i;
    }
  }
  return best === -1 ? pickActionable(field) : best;
}
```

---

### 3.7 テスト・検証スクリプトの更新

#### (1) `test-fatigue.mjs`

末尾のテストブロック（`updateFatigue+softlock`）は、`updateFatigue` が `preventSoftlock` を呼ばない新仕様に合わせて期待値を変更する。

```javascript
{
  const field = [mk("A", { fatigue: 2 }), mk("B", { fatigue: 0 })];
  const out = updateFatigue(field, new Set([1]));
  check("updateFatigue: A(2,非攻)->1", out[0].fatigueTurns === 1);
  check("updateFatigue: B(0,攻)->2", out[1].fatigueTurns === 2);
}
```

#### (2) `verify-hud.mjs`

`"STATE: 疲労中の味方HUDカードは選択不可"` の検証を、**選択可能**へ書き換える。

```javascript
// 疲労中の味方も選択可能（cursor pointer）
const cursor = await page.evaluate(
  () =>
    getComputedStyle(document.querySelectorAll(".hud-player .hud-card")[1])
      .cursor,
);
check("STATE: 疲労中の味方HUDカードは選択可能", cursor === "pointer");
```

#### (3) `verify-unit.mjs`

`calculateDamage` の疲労デバフ検証を追加する（`useGimmick: true` のときは `(atk + gimmickBonus) * fatigueAtkMultiplier` になることを確認）。

```javascript
{
  const opts = { isCritical: false, variance: 1 };
  const normalAtk = { atk: 100, gimmickType: "MEGA", fatigueTurns: 0 };
  const fatiguedAtk = { atk: 100, gimmickType: "MEGA", fatigueTurns: 2 };
  const def = { def: 100, type1: "ノーマル" };
  const dNormal = calculateDamage(normalAtk, def, {
    ...opts,
    useGimmick: true,
  });
  const dFatigued = calculateDamage(fatiguedAtk, def, {
    ...opts,
    useGimmick: true,
  });
  // (100+20)*0.75*0.55 - 100*0.25 = 49.5 - 25 = 24.5 -> floor 24
  check(
    "calculateDamage: 疲労中+ギミックはボーナス込みで fatigueAtkMultiplier を適用（24 < 41）",
    dFatigued.damage < dNormal.damage &&
      dFatigued.damage === 24 &&
      dNormal.damage === 41,
  );
}
```

---

### 3.8 `server/**`・`e2e/**` の確認（必須）

今回のソースダンプに含まれていない以下のディレクトリを必ず確認し、フロントエンドと仕様を一致させる。

1. **`server/**`\*\*:
   - `/api/rooms/:code/select` 等のリクエスト検証に `fatigueTurns > 0` を弾くチェックがあれば削除する。
   - サーバー側の `calculateBaseDamage` / `updateFatigue` が別実装になっている場合は、3.1 と同じロジック・定数（`fatigueDuration`, `fatigueAtkMultiplier`）を適用する。
   - CPU 対戦 AI に `fatigueTurns > 0` の除外があれば削除し、必要に応じてスコアに `fatigueAtkMultiplier` を掛ける。
2. **`e2e/**`\*\*:
   - `e2e/mocks/` のモックサーバーや `e2e/*.spec.js` に、疲労中選択不可を前提としたコードやアサーションがあれば更新する。

---

## 4. 検証・バランス確認コマンド

実装完了後、以下の順に実行して確認する。

```bash
# 1. 単体テスト
node test-fatigue.mjs
node verify-unit.mjs
node verify-effectiveness.mjs

# 2. UI / HUD 検証
node verify-hud.mjs

# 3. E2E テスト
npm run test:e2e
npm run test:e2e:cpu

# 4. シミュレーターによるパラメータ比較（例：1ターン vs 2ターン、倍率 0.7〜0.85）
node scripts/simulate-battles.mjs --override '{"fatigueDuration": 2, "fatigueAtkMultiplier": 0.7}'
node scripts/simulate-battles.mjs --override '{"fatigueDuration": 2, "fatigueAtkMultiplier": 0.75}'
node scripts/simulate-battles.mjs --override '{"fatigueDuration": 2, "fatigueAtkMultiplier": 0.8}'
node scripts/simulate-battles.mjs --override '{"fatigueDuration": 2, "fatigueAtkMultiplier": 0.85}'
node scripts/simulate-battles.mjs --override '{"fatigueDuration": 1, "fatigueAtkMultiplier": 0.75}'
```
