# 開発指示書（フェーズ4）：ヘッドレス・バランス検証シミュレーターと診断フローの実装

## 1. 目的とスコープ

本フェーズでは、ブラウザを起動せずに Node.js 単体で数千〜数万戦のバトルを高速実行し、**「壊れ性能のポケモン」「極端に勝率が高い必勝戦術」「先攻有利度」を数値で可視化・診断するシミュレーター**を実装する。

### 対象項目

1. **バグ修正（ギミックなし判定の厳密化）**：`pokemonMaster.js` で `gimmickType: "なし"` と出力されているポケモンがギミック発動可能と判定される不具合を修正する。
2. **調整用バランス定数（`BALANCE_CONFIG`）の集約**：後続のバランス調整時にエージェントや人間が安全に数値変更できるよう、主要なバランス係数を `battleLogic.js` の定数オブジェクトへ集約する。
3. **ヘッドレス・バトルシミュレーター（`battle-app/scripts/simulate-battles.mjs`）の新規作成**：
   - 戦術プロファイル別AI（`random` / `type-speed` / `gimmick-rush` / `gimmick-finisher`）の実装。
   - 総当たりシミュレーション、特定ポケモン固定テスト、CLIオプションによる仮説検証（パラメータ上書き）。
   - 目標KPIとの乖離チェックを含む診断レポートの出力。

---

## 2. 厳守すべき開発ルール（`AGENTS.md` 準拠）

1. **コメント規約**:
   - 実装ステップ番号（`Step 1` 等）や変更履歴（「以前は〇〇だったが変更」等）は**絶対に書かない**。
   - 必要な場合のみ、仕様や制約の**理由（Why）**を1〜2行で簡潔に書く。
2. **既存テスト・マスタデータの保護**:
   - `src/data/pokemonMaster.js` は DB エクスポート生成物であるため、シミュレーター実行によって**絶対に書き換えない**（仮説検証時のステータス上書きはメモリ上のコピーに対してのみ行う）。
   - `npm run build`、単体テスト、E2Eテスト（`npm run test:e2e`）がすべてパスする状態を保つこと。

---

## 3. 詳細仕様

### 3.1 `gimmickType: "なし"` の判定修正（`battleLogic.js` / `BattleConfirmBox.jsx`）

現在 `POKEMON_MASTER` ではギミック非所持ポケモンに `gimmickType: "なし"` が格納されているため、ヘルパー関数 `hasValidGimmick(pokemon)` を定義し、`"なし"` を除外する。

```js
export function hasValidGimmick(pokemon) {
  const g =
    typeof pokemon?.gimmickType === "string" ? pokemon.gimmickType.trim() : "";
  return g !== "" && g !== "なし";
}
```

- `canUseGimmick(pokemon, remainingUses)`、`calculateBaseDamage`、`BattleConfirmBox.jsx` のギミック所持判定をすべて `hasValidGimmick(pokemon)` に統一する。

### 3.2 バランス調整用定数オブジェクト（`BALANCE_CONFIG`）

`battle-app/src/utils/battleLogic.js` 内のバランス係数を `BALANCE_CONFIG` に集約し、既存の個別定数も後方互換のため `BALANCE_CONFIG` から参照して export する。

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

### 3.3 シミュレーター仕様（`battle-app/scripts/simulate-battles.mjs`）

#### (A) CLI オプション設計

`node scripts/simulate-battles.mjs [options]` で実行できるようにする（標準の `node:util` の `parseArgs` を使用し、外部ライブラリは追加しない）。

- `--matches <number>`：総シミュレーション試合数（デフォルト：`3000`）
- `--mode <string>`：
  - `all`（デフォルト）：全戦術プロファイル混在＋全ポケモン統計を出力
  - `tactics`：戦術AI同士の総当たり勝率マトリクスを集中検証
  - `focus`：`--focus-pokemon` で指定したポケモンをP1の先発1番目に固定し、P2はランダム編成で対戦
- `--focus-pokemon <name>`：`focus` モードで固定するポケモン名（例：`--focus-pokemon ザシアン`）
- `--timing-profile <string>`：AIがギミック発動時の目押しランクを決める確率分布（デフォルト：`average`）
  - `average`：`PERFECT` 20% / `GOOD` 50% / `MISS` 30%
  - `pro`：`PERFECT` 60% / `GOOD` 35% / `MISS` 5%
  - `beginner`：`PERFECT` 5% / `GOOD` 25% / `MISS` 70%
- `--override <json>`：仮説検証用のメモリ上パラメータ上書き（例：`--override '{"spread3":0.65,"gimmickBonus":30}'` や特定ポケモンの `spd` 上書き）
- `--json`：機械可読な JSON 形式でも結果を標準出力する

#### (B) 4種類の戦術プロファイル（AI）

シミュレーター内に以下の4つの行動選択AIを実装する：

1. **`random`（ランダム）**：
   - 選択可能な生存ポケモン（`!isFainted && fatigueTurns === 0`）からランダムに選出。
   - `canUseGimmick` が `true` なら 35% の確率でギミック発動。
2. **`type-speed`（相性＆先攻重視）**：
   - 選択可能な生存ポケモンごとに、相手フィールド生存ポケモン全員に対する `evaluateAttackTarget` の推定ダメージ合計と先攻有利度（`speedTier === "fast"` にボーナス）をスコア化して最高スコアを選出。
   - 相性ばつぐん（`effectiveness > 1`）の相手がいる場合のみ 70% の確率でギミック発動。
3. **`gimmick-rush`（ギミック速攻）**：
   - 行動選択は `type-speed` と同様だが、1〜2ターン目にギミック使用可能なら即座に 100% 発動して序盤の制圧を狙う。
4. **`gimmick-finisher`（ギミック温存）**：
   - 相手フィールドの生存数が `2` 以下（分散ペナルティ軽減時）、またはターン4以降で相性等倍以上のときにギミックを温存して一気に切る。

#### (C) 1試合のシミュレーション進行ルール

`battleLogic.js` の関数（`makeField`, `determineTurnOrder`, `computeDamageResult`, `updateFatigue`, `countAlive`, `judgeBattleResult`, `canUseGimmick`）をそのまま import して1試合を完結させる。

- パーティ編成は `POKEMON_MASTER` から重複なしで6体（先発3体＋控え3体）を抽出。
- ひんし発生時は、控え（Bench）から次のポケモンを `hasSwitchInGuard: true, hasUsedGimmick: false` で場に出す（`type-speed` 以上のAIは相手フィールドに対して最も相性有利な控えを優先選出する）。
- 先攻の攻撃で後攻がひんしになった場合、後攻の攻撃とギミック使用回数は消費しない。

#### (D) バランス診断 KPI とレポート出力

シミュレーション完了後、以下の指標を計算し、**目標KPI範囲から外れている項目に `[WARN]` アラートを付けて**コンソールへ出力する。

| 診断指標                                | 目標KPI（健全範囲） | 異常時の意味                                           |
| :-------------------------------------- | :------------------ | :----------------------------------------------------- |
| **1ターン目先攻プレイヤーの勝率**       | `48.0% 〜 62.0%`    | `62%` 超えは「先攻ワンサイドゲーム（先攻ゲー）」の兆候 |
| **単体ポケモンの勝率**（選出100戦以上） | `40.0% 〜 60.0%`    | `60%` 超えは「壊れピック」、`40%` 未満は「不遇ピック」 |
| **戦術プロファイル別勝率**              | `42.0% 〜 58.0%`    | 特定戦術の突出は「必勝パターン（支配戦略）」の存在     |
| **平均決着ターン数**                    | `4.5 〜 5.8 ターン` | `4.5` 未満は火力インフレ（早期全滅ばかり）             |
| **引き分け率（DRAW）**                  | `5.0% 以下`         | 高すぎる場合は決着がつきにくい                         |

---

## 4. 変更対象ファイルと作業手順

### 手順 1: `battle-app/src/utils/battleLogic.js` & `BattleConfirmBox.jsx`

1. `hasValidGimmick(pokemon)` を `battleLogic.js` に追加し、`canUseGimmick` と `calculateBaseDamage` で `"なし"` をギミックなしとして扱うよう修正する。
2. `BattleConfirmBox.jsx` でも `canUseGimmick`（または `hasValidGimmick`）を使用し、`gimmickType === "なし"` のポケモンにギミック選択ボタンが出ないよう修正する。
3. `BALANCE_CONFIG` を `battleLogic.js` に定義し、既存の定数・計算式が `BALANCE_CONFIG` を参照するように整理する。

### 手順 2: `battle-app/scripts/simulate-battles.mjs` の新規作成

1. `battle-app/scripts/simulate-battles.mjs` を新規作成する（Node.js 22 の標準 ESM でそのまま `node scripts/simulate-battles.mjs` 実行可能にするため、JSX を含むコンポーネントではなく純粋な JS である `src/utils/battleLogic.js` と `src/data/pokemonMaster.js` を直接 `import` すること）。
2. 4種の戦術AI、重複なしパーティ生成、交代ロジック、統計集計、KPI判定レポート出力を実装する。
3. `battle-app/package.json` の `scripts` に `"simulate": "node scripts/simulate-battles.mjs"` を追加する。

### 手順 3: 単体テストの追加と検証

1. **`battle-app/verify-unit.mjs`** に以下のテストケースを追加する：
   - `canUseGimmick({ gimmickType: "なし", hasUsedGimmick: false }, 2) === false`（DBの `"なし"` 文字列がギミックありと誤認されないこと）
2. シミュレーターを実際に実行し（`npm run simulate -- --matches 2000`）、エラーなくレポートが出力されることを確認する。

---

## 5. エラーチェック・完了条件

作業完了後、`battle-app` ディレクトリで以下のコマンドをすべて実行し、**エラー・失敗 0 件**を確認してから、**初回シミュレーション結果のサマリ（現在の11体の勝率ランキングとKPI警告の有無）**もあわせて報告すること。

```bash
cd battle-app

# 1. 本番ビルド
npm run build

# 2. 単体テスト
node test-fatigue.mjs
node verify-effectiveness.mjs
node verify-unit.mjs

# 3. バランス検証シミュレーターの動作確認
npm run simulate -- --matches 2000

# 4. E2Eテスト
npm run test:e2e
```
