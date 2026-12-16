# 開発指示書（ステップ 4-2）：基本ヘッドレス・バトルシミュレーターの作成

## 1. 目的

ブラウザを使わずに Node.js 単体で高速に対戦を繰り返し、現在のポケモンデータ（`POKEMON_MASTER`）での**勝率ランキング・1ターン目先攻勝率・平均決着ターン**を出力する基本シミュレーターを作成する。

---

## 2. 厳守すべき開発ルール（`AGENTS.md` 準拠）

- 実装ステップ番号や変更履歴のコメントは書かない。
- `src/data/pokemonMaster.js` は読み取り専用とし、変更しない。

---

## 3. 作業手順

### 手順 1: `battle-app/scripts/simulate-battles.mjs` の新規作成

`../src/data/pokemonMaster.js` と `../src/utils/battleLogic.js` を直接 import する純粋な ESM スクリプトを作成する。

1. **パーティ編成**:
   - `POKEMON_MASTER` から重複なしで 6体（先発3体＋控え3体）をランダムに選び、P1・P2それぞれのチームを作る。
2. **1試合のバトルループ（最大 `MAX_TURNS` ターン）**:
   - 初期フィールドは `makeField(team.slice(0, LEAD_COUNT))`、控えは `team.slice(LEAD_COUNT, TEAM_SIZE)`。
   - 各ターン、行動可能な生存ポケモン（`!p.isFainted && p.fatigueTurns === 0`）からランダムに1体を選ぶ。
   - `canUseGimmick(pokemon, gimmickUses)` が `true` の場合は 40% の確率で `useGimmick = true` とし、目押し倍率は `PERFECT(1.25)` 20% / `GOOD(1.1)` 50% / `MISS(1.0)` 30% の確率で抽選する。
   - `determineTurnOrder` で先攻・後攻を決め、1ターン目の先攻プレイヤーを記録する。
   - `computeDamageResult` でダメージ計算と HP 更新を行う。**先攻の攻撃で後攻がひんしになった場合、後攻の攻撃はスキップし、ギミック回数も消費しない**。
   - 攻撃を実行した側がギミックを使っていた場合、`gimmickUses` を `-1` し、そのポケモンの `hasUsedGimmick` を `true` にする。
   - `updateFatigue` で疲労状態を更新する。
   - ひんしポケモンがいて控え（Bench）が残っている場合、控えの先頭から補充する（`currentHp: maxHp, isFainted: false, fatigueTurns: 0, hasSwitchInGuard: true, hasUsedGimmick: false`）。
   - `countAlive` がどちらかで `0` になったら早期終了し、`judgeBattleResult` で勝敗を確定する。
3. **集計とレポート出力（デフォルト 3,000戦、`--matches <N>` で変更可能）**:
   - 全体サマリ：総試合数、平均決着ターン数、1ターン目先攻の勝率（%）、引き分け率（%）。
   - ポケモン別成績表（勝率降順）：ポケモン名、タイプ、ギミック、選出試合数、勝率（%）、平均撃破に貢献した試合割合。
   - KPI アラート表示：1ターン目先攻勝率が `62%` 超え、または単体ポケモン勝率が `60%` 超え / `40%` 未満の行に `[WARN]` を表示する。

### 手順 2: `battle-app/package.json` の更新

1. `"scripts"` に `"simulate": "node scripts/simulate-battles.mjs"` を追加する。

---

## 4. 検証コマンド（完了条件）

```bash
cd battle-app
npm run simulate -- --matches 3000
```

※ 3,000戦がエラーなく完了し、サマリとポケモン別勝率ランキングが出力されることを確認する。
