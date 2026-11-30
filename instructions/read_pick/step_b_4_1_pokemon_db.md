# 指示書：Step B-4-1 ポケモンDB（SQLite）と名前・HP絞り込み検索ロジックの実装

あなたはNode.jsバックエンドおよびデータベース設計のエンジニアです。
フレンダピック認識サーバーの土台として、**ポケモンDB（SQLite）の初期化・シード投入・名前とHPによる絞り込み推定ロジックだけ**を独立して作成し、コマンドラインの単体テストで動作を確認してください。

## 0. 最重要ルール（スコープ厳守・迷走防止）

作業範囲を最小限に保ち、既存のフロントエンドを絶対に壊さないため、以下を厳守してください。

- **既存ファイルの編集は一切禁止：** `App.jsx`、`EntryScreen.jsx`、`BattleScreen.jsx`、`vite.config.js` など、`src/` 配下のファイルや既存設定ファイルは**絶対に編集しないでください**（`package.json` は `npm install` による依存追加のみ許可）。
- **まだ実装しないもの：** Expressサーバー、`multer`、ONNX推論（`onnxruntime-node`）、Viteプロキシ設定は**次のステップ（Step B-4-2 / B-4-3）**で行います。今回は一切入れないでください。
- **フロントエンドのファイルは直接 `import` しない：** Vite固有の構文やパス解決でNode.js実行エラーになるのを防ぐため、`src/` 配下のマスターデータは**内容を確認するだけ**にし、サーバー専用の純粋なデータファイル（`server/db/seedData.js`）にコピーして定義してください。
- **モジュール形式の統一：** 最初に `package.json` の `"type"` を確認し、`"module"` ならすべて `import / export`（ESM）、未指定または `"commonjs"` ならすべて `require / module.exports`（CJS）で統一してください。

## 1. 導入するパッケージ

プロジェクトルートで以下の1パッケージのみインストールしてください。

```bash
npm install better-sqlite3
```

## 2. 作成するファイル一覧

以下の3ファイルを新規作成してください。

1. `server/db/seedData.js`（初期ポケモンデータ配列）
2. `server/db/pokemonDb.js`（SQLite初期化・シード投入・絞り込み推定関数）
3. `server/db/testDb.js`（動作確認用の単体テストスクリプト）

## 3. 各ファイルの実装仕様

### ① `server/db/seedData.js`

- 既存のフロントエンド側（`src/data/` 等）にあるポケモンマスターデータを読み込み、ID・名前・HP・すばやさ・技名・スプライトURLが一致する初期配列 `INITIAL_POKEMONS` を定義してエクスポートする。
- 各要素のキー形式：
  ```javascript
  {
    id: 'charizard',
    name: 'リザードン',
    maxHp: 160,
    spd: 3,
    moveName: 'だいもんじ',
    spriteFront: '...',
    spriteBack: '...'
  }
  ```

### ② `server/db/pokemonDb.js`

以下の機能を実装してエクスポートしてください。

1. **DBファイルの保存先：**
   - `path.join(__dirname, 'pokemon.sqlite')`（ESMの場合は `import.meta.url` から算出）にSQLiteファイルを作成する。
2. **テーブル作成（`initDb()`）：**
   - テーブルが存在しなければ自動作成する：
     ```sql
     CREATE TABLE IF NOT EXISTS pokemons (
       id TEXT PRIMARY KEY,
       name TEXT NOT NULL,
       max_hp INTEGER NOT NULL,
       spd INTEGER NOT NULL,
       move_name TEXT NOT NULL,
       sprite_front TEXT,
       sprite_back TEXT
     );
     ```
   - `SELECT COUNT(*) AS count FROM pokemons` が `0` の場合のみ、`INITIAL_POKEMONS` の全レコードをトランザクションで一括 `INSERT` する。
3. **取得・一覧関数：**
   - `getAllPokemons()`：全レコードをフロントエンド互換形式（`{ id, name, maxHp, spd, moveName, sprites: { front, back } }`）の配列で返す。
   - `getPokemonCount()`：登録件数を数値で返す。
4. **名前・HPによる絞り込み推定関数 `estimatePokemonFromDb({ rawName, hp })`：**
   - OCR・ONNX抽出結果の1文字誤読やHP欠損を許容するため、以下の純粋ロジックで全レコードをスコアリングする。
   - **文字列正規化 `normalizeKatakana(str)`：**
     - `null` / `undefined` なら空文字 `''` を返す。
     - 空白・記号・改行を除去し、ひらがな（`\u3041-\u3096`）を全角カタカナへ変換する。
   - **レーベンシュタイン距離（編集距離）関数 `levenshteinDistance(a, b)`：**
     - 外部ライブラリを使わず、標準的な動的計画法（DP）で自前実装する（20行程度）。
   - **スコアリング（各ポケモンに対して `0.0 〜 1.0` を算出）：**
     - **名前スコア（最大 `0.7`）：**
       - 正規化した `rawName` が空なら `0`。
       - 完全一致：`0.7`
       - 部分一致（`dbName.includes(normInput)` または `normInput.includes(dbName)`）：`0.5`
       - それ以外：`similarity = 1 - levenshteinDistance(normInput, dbName) / Math.max(normInput.length, dbName.length)` とし、`Math.max(0, similarity) * 0.6` を加算。
     - **HPスコア（最大 `0.3`）：**
       - `hp` が有効な数値（`typeof hp === 'number' && !Number.isNaN(hp)`）のとき：
         - 完全一致（`db.max_hp === hp`）：`0.3`
         - 誤差 `±10` 以内（`Math.abs(db.max_hp - hp) <= 10`）：`0.1`
         - それ以外：`0`
     - **合計：** `confidence = Number(Math.min(1, nameScore + hpScore).toFixed(3))`
   - **返却ルール：**
     - 最も `confidence` が高い1件を選ぶ。
     - `confidence >= 0.45` の場合は `{ pokemon: <フロントエンド互換形式オブジェクト>, confidence }` を返す。
     - `confidence < 0.45` の場合は `null` を返す。

### ③ `server/db/testDb.js`

DBの初期化と推定ロジックの動作を検証する簡単なスクリプトを作成してください。

- `initDb()` を呼び出し、登録件数（`getPokemonCount()`）を `console.log` で出力する。
- 以下の4パターンで `estimatePokemonFromDb()` を実行し、結果を `console.log` で表示する（サンプルのポケモン名・HPは `seedData.js` に実在する1体を使うこと）：
  1. 名前・HPともに完全一致（例：`{ rawName: 'リザードン', hp: 160 }`）→ 高スコアで一致すること
  2. 名前に1文字誤読・濁点抜けあり＋HP一致（例：`{ rawName: 'リサードン', hp: 160 }`）→ 正しく推定できること
  3. HPが `null` で名前のみ一致（例：`{ rawName: 'リザードン', hp: null }`）→ 正しく推定できること
  4. 全く無関係な文字列・HP（例：`{ rawName: 'あいうえお', hp: 9999 }`）→ `null` が返ること

## 4. 実行・確認手順

1. `better-sqlite3` をインストールし、`server/db/seedData.js`、`server/db/pokemonDb.js`、`server/db/testDb.js` を作成する。
2. `src/` 配下の既存ファイルが一切変更されていないことを確認する。
3. ターミナルで `node server/db/testDb.js` を実行し、4パターンすべてが期待通りの結果を出力することを確認したら即座に完了報告を行う。
