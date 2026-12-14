# 開発指示書：ダメージ計算式の本格実装（相性・威力・ギミック・急所対応）

## 1. 目的と概要

現在プロトタイプ実装（攻撃力と防御力の単純差のみ）となっているダメージ計算ロジックを刷新し、**タイプ相性・わざ威力・ギミック補正・急所**を反映した計算式を実装する。
また、オフライン対戦・オンライン対戦（サーバー側）・UI上のダメージ予測・単体テストのすべてで計算ロジックの整合性を保つこと。

---

## 2. 厳守すべき開発ルール（`AGENTS.md` 準拠）

1. **コメント規約**:
   - 実装ステップ番号（`Step 1` 等）や変更履歴（「以前は〇〇だったが変更」等）は**絶対に書かない**。
   - 必要な場合のみ、仕様や制約の**理由（Why）**を1〜2行で簡潔に書く。
2. **既存シグネチャ・互換性の維持**:
   - `BattleScreen.jsx` からの `re-export`（`calculateDamage`, `computeDamageResult` 等）は単体テスト互換のため維持する。
   - E2Eテストや既存の画面表示を壊さないこと。

---

## 3. ダメージ計算仕様

### 3.1 定数

- `GIMMICK_ATK_BONUS = 20`（`gimmickType` が空文字以外のとき、攻撃力に加算）
- `CRITICAL_RATE = 0.1`（10%の確率で急所）
- `CRITICAL_MULTIPLIER = 1.5`（急所時はダメージ1.5倍）
- `MIN_DAMAGE = 10`（タイプ相性が `0` より大きい場合の最低保証ダメージ）

### 3.2 基礎ダメージ式（`calculateBaseDamage(attacker, defender)`）

乱数・急所・相性倍率を掛ける前の基礎値を算出する。

```js
const rawAtk = Number(attacker?.atk) || 100;
const gimmickBonus = attacker?.gimmickType ? GIMMICK_ATK_BONUS : 0;
const effectiveAtk = rawAtk + gimmickBonus;

const defStat = Number(defender?.def) || 80;
const movePower = Number(attacker?.movePower) || 100;

const statDiff = effectiveAtk * 0.55 - defStat * 0.25;
const baseDamage = Math.max(1, statDiff * (movePower / 100));
```

### 3.3 最終ダメージ式（`calculateDamage(attacker, defender, options = {})`）

1. **タイプ相性倍率 `effectiveness` の取得**:
   - `attacker.moveType`（未設定時は `"ノーマル"`）と、`defender.type1 || defender.type`（未設定時は `"ノーマル"`）、`defender.type2 || null` を用いて `getTypeEffectiveness(moveType, targetType1, targetType2)` を呼び出す。
   - **`effectiveness === 0` の場合は即座に `{ damage: 0, effectiveness: 0, isCritical: false }` を返す**（最低保証は適用しない）。
2. **急所判定 `isCritical`**:
   - `typeof options.isCritical === "boolean"` ならその値を使用、それ以外は `Math.random() < 0.1`。
   - `critMult = isCritical ? 1.5 : 1`
3. **乱数 `variance`**:
   - `typeof options.variance === "number"` ならその値を使用、それ以外は `0.9 + Math.random() * 0.2`（`0.90` 〜 `1.10`）。
4. **最終ダメージの確定**:
   - `rawDamage = Math.floor(baseDamage * effectiveness * critMult * variance)`
   - `damage = Math.max(10, rawDamage)`
   - 戻り値はオブジェクト形式 `{ damage, effectiveness, isCritical }` とする。

---

## 4. 変更対象ファイルと具体的な実装手順

### 手順 1: `battle-app/src/utils/battleLogic.js` の更新

1. 定数 `GIMMICK_ATK_BONUS`, `CRITICAL_RATE`, `CRITICAL_MULTIPLIER`, `MIN_DAMAGE` を追加する。
2. `export function calculateBaseDamage(attacker, defender)` を新規作成する（仕様 3.2 通り）。
3. `export function calculateDamage(attacker, defender, options = {})` を仕様 3.3 通りに書き換える。
4. `export function computeDamageResult(attacker, defenderField)` を更新する：
   - 各生存ポケモンに対し `calculateDamage(attacker, p)` を呼び出し、`damage` を `currentHp` から減算する。
   - 生存対象の中で最大の `effectiveness`（生存対象がいない場合は `1`）と、いずれかに急所が出たかの `isCritical` を集計する。
   - 戻り値を `{ nextField, totalDamage, effectiveness, isCritical }` に拡張する。
5. `evaluateAttackTarget(attacker, defender)` 内のダメージ予測計算を `calculateBaseDamage` と一致させる：
   ```js
   const base = calculateBaseDamage(atk, def);
   const estDamage =
     effectiveness === 0 ? 0 : Math.max(MIN_DAMAGE, base * effectiveness);
   ```

### 手順 2: `battle-app/src/components/BattleScreen.jsx` の更新

1. `executeSingleAttack` 内で `computeDamageResult` から `effectiveness` を受け取る：
   ```js
   const { nextField, totalDamage, effectiveness } = computeDamageResult(
     attacker,
     defenderField,
   );
   ```
2. `baseAnim` オブジェクトの `effectiveness: 1` を `effectiveness` に変更する（これにより効果音と画面揺れが相性連動になる）。

### 手順 3: オンライン対戦サーバー側（`battle-app/server/` 配下）の更新

1. `battle-app/server/` 配下のファイルを検索し、ダメージ計算を行っている箇所（`calculateDamage` 相当の処理や `0.65` / `0.25` の係数を使っている箇所）を特定する。
2. クライアント側（手順 1）と完全に同一の計算式（`GIMMICK_ATK_BONUS = 20`、有効こうげき `atk + bonus`、`0.55` / `0.25`、`movePower / 100`、`getTypeEffectiveness` による相性倍率・0倍無効化、急所10%で1.5倍、乱数 `0.9〜1.1`、最低保証 `10`）を適用する。
3. オンライン対戦の `lastTurnResult.attacks` に渡す `effectiveness` や `perTargetDamages` が新しい計算結果と整合していることを確認する。

### 手順 4: 単体テストの更新と追加

1. **`battle-app/verify-unit.mjs` の修正**:
   - `calculateDamage` の戻り値がオブジェクト `{ damage, effectiveness, isCritical }` に変わったことに合わせてテストを更新する。
   - `T004` (`atk: 130, moveType: "こおり", movePower: null`) → `T004` (`def: 40, type: "いち"`) のテストケースを新しい計算式に合わせて更新し、加えて以下のケースをテストに追加すること：
     - **相性ばつぐん（×2）** でダメージが2倍になること
     - **相性こうかなし（×0）** で `damage === 0` になること（最低保証10が適用されないこと）
     - **ギミックあり（`gimmickType: "MEGA"` 等）** で `atk` に `+20` 補正が入ること
     - **急所（`options: { isCritical: true, variance: 1.0 }`）** で `1.5` 倍になること
2. **`battle-app/verify-effectiveness.mjs` の確認**:
   - `evaluateAttackTarget` の既存テストがすべて `PASS` することを確認する（必要に応じて期待値を検証）。

---

## 5. エラーチェック・検証コマンド（完了条件）

すべての変更完了後、`battle-app` ディレクトリで以下のコマンドを順に実行し、**エラー・失敗が 0 件**であることを確認してから完了報告を行うこと。

```bash
cd battle-app

# 1. 本番ビルド（構文エラー・importエラーの検出）
npm run build

# 2. 単体テスト群の実行
node test-fatigue.mjs
node verify-effectiveness.mjs
node verify-unit.mjs

# 3. E2Eテストの実行（画面遷移・バトル進行の回帰チェック）
npm run test:e2e
```

※ いずれかのテストが失敗した場合は、原因を特定して修正し、全コマンドがパスするまで再実行すること。
