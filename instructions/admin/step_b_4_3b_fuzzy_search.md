# 指示書：Step B-4-3b OCR `texts` 配列からの複合ファジー検索ロジックの実装

あなたは Node.js バックエンドおよび検索アルゴリズムのエンジニアです。
Python OCR サーバー（`ocr_server/app.py`）から返される `texts` 配列（1〜2文字の誤読や「ポケエネ」「©」などのノイズを含む前提）を受け取り、SQLite のポケモン DB から **「ポケモン名＋技名＋HP（数値）」の複合ファジー検索** で最も確度の高いポケモンを特定する関数 `estimatePokemonFromOcrTexts(texts)` を実装し、単体テストで動作を確認してください。

## 0. 最重要ルール（スコープ厳守・迷走防止）

既存のゲーム画面・Express サーバー・管理画面を壊さないため、以下を厳守してください。

- **既存ファイルの編集制限：**
  - `src/` 配下、`ocr_server/` 配下、`server/index.js`、`server/services/onnxExtractor.js`、`server/public/` は**一切編集しないでください**（Express との接続は次の Step B-4-3c で行います）。
- **既存関数の後方互換維持：**
  - `server/db/pokemonDb.js` にある既存の関数（`initDb`, `getAllPokemons`, `getPokemonCount`, `estimatePokemonFromDb`, `upsertPokemon`, `deletePokemon` 等）のシグネチャや動作は**絶対に壊さないでください**。
- **新規パッケージのインストール禁止：**
  - 標準 JavaScript のみで実装してください（編集距離計算も `pokemonDb.js` 内の既存 `levenshteinDistance` を流用すること）。
- **モジュール形式の統一：**
  - `server/db/pokemonDb.js` の既存形式（ESM または CJS）に必ず揃えてください。

## 1. 変更・作成するファイル一覧（2ファイルのみ）

1. 【更新】`server/db/pokemonDb.js`（`estimatePokemonFromOcrTexts(texts)` の追加・エクスポート）
2. 【新規】`server/db/testOcrSearch.js`（複合ファジー検索の単体テストスクリプト）

---

## 2. 入力データの形式（`texts` 配列）

Python OCR サーバーの `POST /extract` が返す `texts` 配列をそのまま受け取ります。
※テストしやすさのため、`{ text: string, score?: number, box?: any }` のオブジェクト配列だけでなく、文字列配列 `string[]` が混ざっていても安全に扱えるようにしてください。

```javascript
// 入力例
[
  { text: "トゲチツク", score: 0.94, box: [[...]] },      // 1文字誤読（ッ→ツ）
  { text: "ようせいのかせ", score: 0.88, box: [[...]] },  // 濁点抜け（ぜ→せ）
  { text: "HP 102", score: 0.99, box: [[...]] },          // HP表記混じり
  { text: "ポケエネ 2840", score: 0.97, box: [[...]] },   // ノイズ数値
  { text: "©Pokemon", score: 0.91, box: [[...]] }         // ノイズ文字
]
```

---

## 3. 複合ファジー検索の実装仕様（`server/db/pokemonDb.js`）

以下のヘルパーとメイン関数 `estimatePokemonFromOcrTexts(texts, options = {})` を追加し、エクスポートしてください。

### ① テキスト正規化ヘルパー `normalizeForMatch(str)`

OCR のよくある誤読（ひらがな／カタカナの揺れ、拗音・促音の大小、記号・空白混入）を吸収するため、以下を行う：

1. `null` / `undefined` は `''` を返す。
2. 全角英数字・記号を NFKC 正規化（`str.normalize('NFKC')`）する。
3. 空白・記号（`・`、`ー` 以外の記号やスペース、改行）を除去する。
4. ひらがな（`\u3041-\u3096`）をすべて全角カタカナへ統一する。
5. 小書き文字を大文字へ寄せる（例：`ァィゥェォッャュョ` → `アイウエオツヤユヨ`）ことで、「トゲチツク」と「トゲチック」の誤読を吸収する。

### ② 数値候補の抽出ヘルパー `extractNumberCandidates(texts)`

- 各要素の `text` から 2〜3 桁の整数（`/\d{2,3}/g`）をすべて抽出する（4桁のポケエネ等は除外するため、数値単体として `20 <= num <= 500` の範囲に収まるものだけ採用）。
- 重複を除いた数値配列（例：`[102]`）を返す。

### ③ 文字列類似度ヘルパー `calcTextSimilarity(ocrText, targetText)`

- `ocrText` と `targetText` をそれぞれ `normalizeForMatch` で正規化する。
- どちらかが空文字（または `ocrText` が 1 文字のみ）の場合は `0` を返す。
- 完全一致：`1.0`
- 部分一致（`ocrNorm.includes(targetNorm)` または `targetNorm.includes(ocrNorm)`）：
  - 長さ比 `Math.min(a.length, b.length) / Math.max(a.length, b.length)` を使い、`0.75 + 0.25 * ratio` を返す（短いゴミ文字が偶然含まれて高得点になるのを防ぐ）。
- それ以外：既存の `levenshteinDistance(a, b)` を用いて `Math.max(0, 1 - dist / Math.max(a.length, b.length))` を返す。

### ④ メイン関数 `estimatePokemonFromOcrTexts(texts, options = {})`

1. `texts` が配列でない、または空配列の場合は `null` を返す。
2. `getAllPokemons()` で DB 内の全ポケモンを取得し、`extractNumberCandidates(texts)` で数値候補一覧 `numberCandidates` を取得する。
3. OCR テキスト配列を正規化し、空文字を除外したテキスト候補リスト `textItems` を作成する（各要素の `score` は未指定なら `1.0`）。
4. DB 内の各ポケモン `p` に対して、以下3項目のスコアを算出する：
   - **A. 名前スコア `nameScore`（重み `0.55`）：**
     - `textItems` の各テキストと `p.name` の `calcTextSimilarity` を計算し、最大値 `bestNameSim` を求める。
     - `nameScore = bestNameSim * 0.55`
   - **B. 技名スコア `moveScore`（重み `0.25`）：**
     - `p.moveName` が空でない場合、`textItems` の各テキストと `p.moveName` の `calcTextSimilarity` の最大値 `bestMoveSim` を求める。
     - `moveScore = bestMoveSim * 0.25`
     - ※`p.moveName` が空の場合は `0`。
   - **C. HP スコア `hpScore`（重み `0.20`）：**
     - `numberCandidates` の中に `p.maxHp` と完全一致する数値があれば `0.20`。
     - 完全一致がなく、誤差 `±10` 以内（数字1桁の誤読考慮）の数値があれば `0.08`。
     - 該当なしは `0`。
   - **総合スコア `confidence`：**
     - `confidence = Number(Math.min(1, nameScore + moveScore + hpScore).toFixed(3))`
5. 全ポケモンの中で最も `confidence` が高い上位候補を特定する。
6. しきい値判定（デフォルト `threshold = options.threshold ?? 0.45`）：
   - 1位の `confidence < threshold` の場合は `null` を返す。
   - しきい値以上の場合は以下のオブジェクトを返す：
     ```javascript
     {
       pokemon: bestPokemon,          // getAllPokemons() と同じフロントエンド互換形式
       confidence: bestConfidence,    // 0.0 〜 1.0
       matchedDetails: {
         nameScore: Number(bestNameScore.toFixed(3)),
         moveScore: Number(bestMoveScore.toFixed(3)),
         hpScore: Number(bestHpScore.toFixed(3)),
         numberCandidates
       }
     }
     ```

---

## 4. 単体テストスクリプト（`server/db/testOcrSearch.js`）

`initDb()` を呼び出し、`getAllPokemons()` から実在する 1 体（例：先頭のポケモン）を取得して、以下の 4 パターンで `estimatePokemonFromOcrTexts()` を実行・検証するスクリプトを作成してください。

1. **ノイズ混じり完全一致：** 名前・技名・HP に加えて「ポケエネ 3200」「©Pokemon」等のノイズを混ぜた `texts` → 対象ポケモンが高スコア（例：`>= 0.9`）で特定できること。
2. **名前・技名に1文字誤読あり＋HP一致：** 名前の末尾や1文字をわざと変え（例：1文字削る／カタカナをひらがなに変える）、技名も1文字崩した `texts` → 正しく対象ポケモンが特定できること。
3. **HP 欠損（読み取り失敗）で名前＋技名のみ：** 数値が一切ない `texts` → 正しく対象ポケモンが特定できること。
4. **完全なノイズのみ：** `[{ text: "ポケエネ 3200", score: 0.99 }, { text: "©Nintendo", score: 0.95 }]` → `null` が返ること。

各テストの結果（PASS / FAIL と詳細スコア）を `console.log` で出力し、1つでも FAIL があれば `process.exit(1)` で終了するようにしてください。

## 5. 実行・確認手順

1. `server/db/pokemonDb.js` に `estimatePokemonFromOcrTexts` を追加し、`server/db/testOcrSearch.js` を作成する。
2. `src/`、`ocr_server/`、`server/index.js`、`server/services/onnxExtractor.js` などが一切変更されていないことを確認する。
3. ターミナルで `node server/db/testOcrSearch.js` を実行し、全 4 パターンが PASS することを確認したら即座に完了報告を行うこと。
