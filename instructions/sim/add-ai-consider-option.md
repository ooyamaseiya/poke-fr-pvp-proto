# 開発指示書（ステップ 4-3）：戦術AI比較と仮説検証オプションの追加

## 1. 目的

ステップ 4-2 で作成した `scripts/simulate-battles.mjs` を拡張し、**異なる戦術（AI）同士の勝率比較**と、**パラメータ上書きによる仮説検証（`--override` / `--focus-pokemon`）**を行えるようにする。

---

## 2. 作業手順

### 手順 1: `battle-app/scripts/simulate-battles.mjs` に戦術AIプロファイルを追加

行動選択ロジックを以下の4種類のプロファイルから選べるようにする。

1. **`random`**：行動可能なポケモンからランダム選出（ステップ 4-2 のロジック）。
2. **`type-speed`（相性＆先攻重視）**：
   - 行動可能な各ポケモンについて、相手フィールド生存ポケモン全員に対する `evaluateAttackTarget` の `effectiveness` 合計と先攻有利（`speedTier === "fast"` なら `+0.5`）をスコア化し、最も高いポケモンを選ぶ。
   - 相性ばつぐん（`effectiveness > 1`）の相手がいる場合のみ 70% の確率でギミックを発動する。
   - 控えからの交代時も、相手フィールドに対して相性評価が最も高い控えを優先して出す。
3. **`gimmick-rush`（ギミック速攻）**：
   - ポケモン選択は `type-speed` と同じで、1〜2ターン目に `canUseGimmick` が `true` なら 100% ギミックを発動する。
4. **`gimmick-finisher`（ギミック温存）**：
   - ポケモン選択は `type-speed` と同じで、相手生存数が `2` 以下、またはターン4以降で相性等倍以上のときにギミックを発動する。

### 手順 2: CLI オプションとレポート拡張

`node:util` の `parseArgs` を使い、以下のオプションに対応する。

1. `--matches <number>`：試合数（デフォルト `3000`）。
2. `--focus-pokemon <name>`：指定したポケモンを必ず P1 の先発1番目に固定して対戦する。
3. `--override <json>`：メモリ上の `BALANCE_CONFIG`（例：`{"gimmickAtkBonus": 30, "switchInGuardMultiplier": 0.7}`）を一時的に上書きしてシミュレーションを実行する（ファイルは書き換えない）。
4. **戦術別勝率レポートの出力**：
   - 各試合で P1・P2 に 4種類の戦術をランダム割り当てし、戦術ごとの勝率一覧をコンソールに出力する（特定戦術が `58%` を超えていたら `[WARN]` を表示）。

---

## 4. 検証コマンド（完了条件）

```bash
cd battle-app

# 1. 通常シミュレーション（戦術比較＋ポケモン勝率）
npm run simulate -- --matches 3000

# 2. 特定ポケモン固定テスト
npm run simulate -- --matches 1000 --focus-pokemon ザシアン

# 3. 既存テストの回帰チェック
npm run build
node verify-unit.mjs
npm run test:e2e
```
