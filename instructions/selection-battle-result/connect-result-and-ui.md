# 指示書：Step 2-4b-3 終了判定（6ターン終了 or 全滅）とリザルト画面の接続

あなたはレトロゲーム（ゲームボーイカラー・ポケットモンスター金銀世代）のフロントエンドエンジニアです。
Step 2-4b-1で作成した `ResultModal` と、Step 2-4b-2で実装したターン数（`1/6`）・KO数カウントをつなぎ合わせ、**「6ターン終了時」または「どちらかの全滅時」に勝敗を判定してリザルト画面を表示する仕組み**を `BattleScreen` に実装してください。

## 0. 最重要ルール（スコープ厳守）

既存のバトル動作を壊さず確実に完了させるため、以下のルールを厳守してください。

- **変更対象ファイル：** `BattleScreen.jsx`（または `.tsx`）のみを最小限の差分で編集してください。
- **他ファイルの編集禁止：** `App.jsx`、`BattleScreen.css`、`BenchSelectModal`、`ResultModal` は**一切編集しないでください**。
- **既存ロジックの維持：** ブラインド選択・すばやさ判定・ダメージ計算・2ターン疲労（`💦`）・P1/P2控え交代・ヘッダー表示の既存コードは書き直さないでください。
- **未実装機能の禁止：** 斬撃エフェクト、立ち絵の点滅・揺れ、タイプライター演出は**次のステップ（Step 2-5）**で実装します。今回は実装しないでください。

## 1. 追加するStateと純粋関数（`BattleScreen.jsx`）

### ① 追加するState・フェーズ

- `turnPhase` に `'RESULT'` を追加する。
- 勝敗判定結果を保持するStateを追加する：
  ```javascript
  const [battleResult, setBattleResult] = useState(null);
  ```

### ② 残りHP合計を算出するヘルパー関数

場の生存ポケモンの `currentHp` 合計と、控えに残っているポケモンの `maxHp` 合計を足し合わせる関数を作成する。

```javascript
const calcTotalRemainingHp = (field, bench) => {
  const fieldHp = field.reduce(
    (sum, p) => sum + (p.isFainted ? 0 : Math.max(0, p.currentHp)),
    0,
  );
  const benchHp = bench.reduce((sum, p) => sum + p.maxHp, 0);
  return fieldHp + benchHp;
};
```

### ③ 勝敗判定を行う純粋関数（`judgeBattleResult`）

最新のフィールドと控えを受け取り、以下の優先順位で勝敗オブジェクトを返す関数を作成する。

1. `p1Alive = countAlive(latestP1Field, latestP1Bench)`
   `p2Alive = countAlive(latestP2Field, latestP2Bench)`
2. `p1Ko = Math.max(0, p2InitialTotal - p2Alive)`
   `p2Ko = Math.max(0, p1InitialTotal - p1Alive)`
3. `p1RemainingHp = calcTotalRemainingHp(latestP1Field, latestP1Bench)`
   `p2RemainingHp = calcTotalRemainingHp(latestP2Field, latestP2Bench)`
4. **勝敗と理由テキストの決定：**
   - **第1基準（KO数）：**
     - `p1Ko > p2Ko` → `winner: 'P1'`
       - 理由：`p2Alive === 0` なら `'あいてを ぜんめつさせて しょうり！'`、それ以外は `'たおした かずで しょうり！'`
     - `p2Ko > p1Ko` → `winner: 'P2'`
       - 理由：`p1Alive === 0` なら `'あいてを ぜんめつさせて しょうり！'`、それ以外は `'たおした かずで しょうり！'`
   - **第2基準（KO数が同点 → 残りHP合計）：**
     - `p1RemainingHp > p2RemainingHp` → `winner: 'P1'`、理由：`'のこりHP ごうけいで はんていがち！'`
     - `p2RemainingHp > p1RemainingHp` → `winner: 'P2'`、理由：`'のこりHP ごうけいで はんていがち！'`
   - **第3基準（KO数も残りHP合計も同点）：**
     - `winner: 'DRAW'`、理由：`'たおした かずも HPも おなじ！'`
5. 戻り値：
   ```javascript
   return { winner, reason, p1Ko, p2Ko, p1RemainingHp, p2RemainingHp };
   ```

## 2. 終了判定の差し込み（最重要）

先攻・後攻の攻撃処理および疲労ターン更新が終わった直後、**「P1の交代チェック（`REPLACE_P1`）」に入る直前**に、以下のIF文を1つ差し込んでください。

- **注意点（最新状態の参照）：**
  - ReactのState更新遅延を防ぐため、必ず攻撃計算直後の最新の配列（`updatedP1Field`, `updatedP2Field`）と現在の `p1Bench`, `p2Bench`, `turn` を使用して判定すること。

```javascript
const p1AliveAfterAttack = countAlive(updatedP1Field, p1Bench);
const p2AliveAfterAttack = countAlive(updatedP2Field, p2Bench);
const isBattleOver =
  p1AliveAfterAttack === 0 || p2AliveAfterAttack === 0 || turn >= MAX_TURNS;

if (isBattleOver) {
  const result = judgeBattleResult(
    updatedP1Field,
    p1Bench,
    updatedP2Field,
    p2Bench,
  );
  setBattleResult(result);
  setTurnPhase("RESULT");
  return; // 交代モーダルや次ターン遷移には進まず、ここで終了する
}
```

※この分岐により、6ターン目の攻撃終了時や全滅時は交代モーダルに入らず即座にリザルト画面へ遷移します。

## 3. `ResultModal` の配置とボタン接続

`BattleScreen.jsx` に Step 2-4b-1 で作成した `ResultModal` をインポートし、JSX内（`BenchSelectModal` の並びなど）に配置してください。

```jsx
<ResultModal
  isOpen={turnPhase === "RESULT" && battleResult !== null}
  winner={battleResult?.winner ?? "DRAW"}
  reason={battleResult?.reason ?? ""}
  p1Ko={battleResult?.p1Ko ?? 0}
  p2Ko={battleResult?.p2Ko ?? 0}
  p1RemainingHp={battleResult?.p1RemainingHp ?? 0}
  p2RemainingHp={battleResult?.p2RemainingHp ?? 0}
  onRematch={handleResetBattle}
  onReturnTitle={onBack}
/>
```

- **`onRematch`（再戦ボタン）：**
  - 既存の「リセット」用ハンドラ（フィールド・控え・ターン数 `1`・選択状態・`turnPhase: 'SELECT_P1'` を初期化する関数）に `setBattleResult(null);` を1行追加してそのまま渡す。
- **`onReturnTitle`（タイトルへ戻るボタン）：**
  - ヘッダーの「もどる」ボタンと同じ親コールバック（`onBack` / `onReturnTitle` など、既存のProps名に合わせること）を渡す。

## 4. 実行・確認手順

1. `BattleScreen.jsx` を最小限の差分で更新する。
2. ビルド・起動し、以下の4点を確認して即座に完了報告を行うこと。
   - 6ターン目の攻撃終了時、交代モーダルを開かず `ResultModal` が表示され、KO数・残りHP合計に基づいた勝敗が出ること。
   - 6ターン未満でもどちらかの6体が全滅した時点で即座に `ResultModal` が表示されること。
   - `ResultModal` の「おなじ チームで もういちど」を押すと、モーダルが閉じて `TURN 1/6`・HP満タン・控え3体・スコア `0 - 0` から再戦できること。
   - `ResultModal` の「タイトルへ もどる」を押すと、タイトル画面へ戻れること。
