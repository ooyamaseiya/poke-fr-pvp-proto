# 開発指示書（フェーズ1）：ダメージ計算式の本格実装・バランス補正・パーティ重複禁止

## 1. 目的とスコープ

本フェーズでは、必勝パターン（壊れピックの単体ゴリ押しや先攻ワンサイドゲーム）を防ぐための**バトル計算ロジックの基盤とパーティ編成制限**を実装する。

### 対象項目

1. **ダメージ計算式の刷新**：タイプ相性・わざ威力・急所・乱数・最低保証の反映（※ギミックの発動選択UIと2回制限はフェーズ2で実装するため、本フェーズではギミック常時加算を行わない）。
2. **全体攻撃の分散補正（スプレッド補正）**：相手フィールドの生存数に応じたダメージ減衰（3体: `0.70`, 2体: `0.85`, 1体: `1.00`）。
3. **交代出しの受け保護**：ひんし後に控えから場に出たポケモンの初回被弾ダメージ軽減（`0.75`倍）。
4. **パーティ編成の重複禁止**：6体登録時の同一ポケモン（同ID/同名）の重複選択・スキャン登録の禁止。

---

## 2. 厳守すべき開発ルール（`AGENTS.md` 準拠）

1. **コメント規約**:
   - 実装ステップ番号（`Step 1` 等）や変更履歴（「以前は〇〇だったが変更」等）は**絶対に書かない**。
   - 必要な場合のみ、仕様や制約の**理由（Why）**を1〜2行で簡潔に書く。
2. **互換性の維持**:
   - `BattleScreen.jsx` からの `re-export`（`calculateDamage`, `computeDamageResult` 等）は単体テスト互換のため維持する。
   - E2Eテスト（`npm run test:e2e`）がすべてパスする状態を保つこと。

---

## 3. 詳細仕様

### 3.1 定数（`battleLogic.js`）

```js
export const CRITICAL_RATE = 0.1;
export const CRITICAL_MULTIPLIER = 1.5;
export const MIN_DAMAGE = 10;
export const SPREAD_MULTIPLIERS = {
  1: 1.0,
  2: 0.85,
  3: 0.7,
};
export const SWITCH_IN_GUARD_MULTIPLIER = 0.75;
```

### 3.2 フィールドポケモン状態の拡張（`makeField` / 交代時）

- `makeField(team)` で生成する初期先発3体には `hasSwitchInGuard: false` を付与する（試合開始時の先発には交代保護をつけない）。
- バトル中にひんしポケモンの代わりとして控え（Bench）から場に出したポケモンには `hasSwitchInGuard: true` を付与する。
- `hasSwitchInGuard === true` のポケモンが攻撃を受けたとき、その攻撃のダメージに `0.75` を乗算し、被弾後に `hasSwitchInGuard: false` へ消費（解除）する。

### 3.3 ダメージ計算式（`battleLogic.js`）

#### (A) 基礎ダメージ式：`calculateBaseDamage(attacker, defender)`

```js
export function calculateBaseDamage(attacker, defender) {
  const atkStat = Number(attacker?.atk) || 100;
  const defStat = Number(defender?.def) || 80;
  const movePower = Number(attacker?.movePower) || 100;

  const statDiff = atkStat * 0.55 - defStat * 0.25;
  return Math.max(1, statDiff * (movePower / 100));
}
```

#### (B) 単体ダメージ計算：`calculateDamage(attacker, defender, options = {})`

- **引数 `options`**:
  - `spreadCount`（数値、デフォルト `1`）：相手フィールドの生存ポケモン数（1〜3）。`SPREAD_MULTIPLIERS[spreadCount] ?? 1.0` を取得する。
  - `isCritical`（真偽値、省略時は `Math.random() < CRITICAL_RATE`）
  - `variance`（数値、省略時は `0.9 + Math.random() * 0.2`）
- **計算手順**:
  1. `moveType = attacker?.moveType || DEFAULT_TYPE`、`targetType1 = defender?.type1 || defender?.type || DEFAULT_TYPE`、`targetType2 = defender?.type2 || null` で `effectiveness = getTypeEffectiveness(moveType, targetType1, targetType2)` を算出する。
  2. **`effectiveness === 0` の場合、即座に `{ damage: 0, effectiveness: 0, isCritical: false, guardBroken: false }` を返す**（最低保証 `10` は適用せず、交代保護 `hasSwitchInGuard` も消費しない）。
  3. `base = calculateBaseDamage(attacker, defender)`
  4. `spreadMult = SPREAD_MULTIPLIERS[options.spreadCount] ?? 1.0`
  5. `guardBroken = Boolean(defender?.hasSwitchInGuard)`
  6. `guardMult = guardBroken ? SWITCH_IN_GUARD_MULTIPLIER : 1.0`
  7. `critMult = isCritical ? CRITICAL_MULTIPLIER : 1.0`
  8. `rawDamage = Math.floor(base * effectiveness * spreadMult * guardMult * critMult * variance)`
  9. `damage = Math.max(MIN_DAMAGE, rawDamage)`
  10. `{ damage, effectiveness, isCritical, guardBroken }` を返す。

#### (C) 全体攻撃結果の算出：`computeDamageResult(attacker, defenderField)`

1. 攻撃前に `defenderField` の生存数 `aliveCount = defenderField.filter((p) => !p.isFainted).length` を数える。
2. 生存している各ポケモン `p` に対して `calculateDamage(attacker, p, { spreadCount: aliveCount })` を実行する。
3. 戻り値の `guardBroken` が `true` の場合、更新後のポケモンオブジェクトの `hasSwitchInGuard` を `false` に更新する。
4. `{ nextField, totalDamage, effectiveness: maxEffectiveness || 1, isCritical: anyCritical }` を返す。

### 3.4 UI予測評価の整合（`evaluateAttackTarget`）

`battleLogic.js` の `evaluateAttackTarget(attacker, defender, options = {})` 内でも `calculateBaseDamage` と同じ式を使う（`spreadCount` が渡された場合は分散倍率も考慮）。

```js
const base = calculateBaseDamage(atk, def);
const spreadMult = SPREAD_MULTIPLIERS[options.spreadCount] ?? 1.0;
const guardMult = def?.hasSwitchInGuard ? SWITCH_IN_GUARD_MULTIPLIER : 1.0;
const estDamage =
  effectiveness === 0
    ? 0
    : Math.max(
        MIN_DAMAGE,
        Math.floor(base * effectiveness * spreadMult * guardMult),
      );
```

### 3.5 パーティ編成の重複禁止（`EntryScreen.jsx` / `i18n`）

1. **重複判定ヘルパー**:
   `const isAlreadyInTeam = (team, candidate) => team.some((p) => (p.id && candidate.id ? String(p.id) === String(candidate.id) : p.name === candidate.name));`
2. **カード選択（手動追加）**:
   - `team` に既に含まれているポケモンカードは `disabled` にする（選択不可）。
   - `addPokemon` 関数内でも重複チェックを行い、既に存在する場合は追加しない。
3. **おまかせ6体選出（`randomSelect` / `randomSix`）**:
   - `POKEMON_MASTER` から重複なしで最大6体をランダム選出する（マスタ総数が6未満の場合のみ、重複なしで選べる最大数まで選出）。
4. **カメラスキャン登録（`handleCameraCapture`）**:
   - 認識された `resolvedPokemon` が既に `team` に含まれている場合、チームに追加せず `setScanStatusMessage(t("camera.statusDuplicate"))` を表示してモーダル内に留まる。
5. **多言語テキスト（`ja.json` / `en.json`）**:
   - `entry.subtitle`: 重複OKの表記を「重複なし」に更新する（`ja.json`: `"ポケモンのカードをタップして追加する（同じポケモンは1体まで）"`、`en.json`: `"Tap a Pokemon card to add it (no duplicates)"`）。
   - `camera.statusDuplicate`: 重複スキャン時のメッセージを追加（`ja.json`: `"その ポケモンは すでに チームに いるよ！"`、`en.json`: `"That Pokemon is already in your team!"`）。

---

## 4. 変更対象ファイルと作業手順

### 手順 1: `battle-app/src/utils/battleLogic.js`

1. 定数（`CRITICAL_RATE`, `CRITICAL_MULTIPLIER`, `MIN_DAMAGE`, `SPREAD_MULTIPLIERS`, `SWITCH_IN_GUARD_MULTIPLIER`）を追加する。
2. `makeField(team)` で各ポケモンに `hasSwitchInGuard: false` を設定する。
3. `calculateBaseDamage`, `calculateDamage`, `computeDamageResult`, `evaluateAttackTarget` を仕様 3.3・3.4 通りに更新する。

### 手順 2: `battle-app/src/components/BattleScreen.jsx`

1. `executeSingleAttack` で `computeDamageResult` から `effectiveness` を受け取り、`baseAnim.effectiveness` に設定する。
2. `replaceFromBench` で控えから場に出す `freshPokemon` に `hasSwitchInGuard: true` を設定する。

### 手順 3: オンライン対戦サーバー側（`battle-app/server/` 配下）

1. `battle-app/server/` 内のファイルを確認し、ターン解決・ダメージ計算処理と交代処理（`replace` エンドポイント等）を特定する。
2. クライアント側と完全に同一の計算式（`calculateBaseDamage`, `calculateDamage`, `SPREAD_MULTIPLIERS`, `SWITCH_IN_GUARD_MULTIPLIER`）を適用する。
3. サーバー側の交代処理で控えから場に出たポケモンに `hasSwitchInGuard: true` を設定し、被弾時に `0.75` 倍軽減して `false` に戻す処理を実装する。
4. サーバー側のパーティ登録 API（`/team` 等）でも重複チェックがある場合は整合性を確認する。

### 手順 4: `battle-app/src/components/EntryScreen.jsx` および `locales/*.json`

1. `ja.json` と `en.json` に `entry.subtitle` の更新と `camera.statusDuplicate` の追加を行う。
2. `EntryScreen.jsx` でカード重複時の `disabled` 制御、`addPokemon` / `randomSelect` / `randomSix` / `handleCameraCapture` の重複防止を実装する。

### 手順 5: 単体テスト・E2Eテストの更新と検証

1. **`battle-app/verify-unit.mjs`**:
   - `calculateDamage` の新しい戻り値 `{ damage, effectiveness, isCritical, guardBroken }` に対応させる。
   - 以下のテストケースを追加・更新して検証する：
     - 基本ダメージ計算（`variance: 1.0, isCritical: false` での確定値検証）
     - タイプ相性 `×2`（ばつぐん）と `×0`（こうかなし：ダメージ `0`・最低保証なし・`guardBroken: false`）
     - 分散補正（`spreadCount: 3` で `0.7` 倍、`spreadCount: 2` で `0.85` 倍、`spreadCount: 1` で `1.0` 倍）
     - 交代保護（`hasSwitchInGuard: true` の相手に `0.75` 倍になり、`computeDamageResult` 後に `hasSwitchInGuard` が `false` に消費されること）
     - 急所（`isCritical: true` で `1.5` 倍）
2. **`battle-app/e2e/` 配下の既存 E2E テスト**:
   - 重複禁止化に伴い、もし E2E テスト内で同じポケモンを複数回クリックして6体選んでいる箇所があれば、異なる6体を選ぶように修正する。

---

## 5. エラーチェック・完了条件

作業完了後、`battle-app` ディレクトリで以下のコマンドをすべて実行し、**エラー・失敗 0 件**を確認すること。

```bash
cd battle-app

# 1. 本番ビルド
npm run build

# 2. 単体テスト
node test-fatigue.mjs
node verify-effectiveness.mjs
node verify-unit.mjs

# 3. E2Eテスト
npm run test:e2e
```
