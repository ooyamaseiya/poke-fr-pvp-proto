# 指示書：Step B-4-2 Expressサーバー構築・仮モック抽出・Viteプロキシ接続

あなたはNode.js（Express）およびVite設定のエンジニアです。
Step B-4-1で作成したポケモンDB（`server/db/pokemonDb.js`）をフロントエンドから呼び出せるように、**Express APIサーバー（`server/index.js`）、抽出処理の仮モック（`server/services/onnxExtractor.js`）、およびViteのプロキシ設定**を実装し、現在発生している `/api/recognize-pick` の `HTTP 404` エラーを解消してください。

## 0. 最重要ルール（スコープ厳守・迷走防止）

すでに動作確認済みのフロントエンド画面・カメラ機能・DBロジックを壊さないため、以下を厳守してください。

- **既存画面・DBの編集禁止：** `src/` 配下の全ファイル（`App.jsx`、`EntryScreen.jsx`、`BattleScreen.jsx`、`CameraScanModal.jsx`、`src/utils/pickApi.js` 等）および `server/db/` 配下のファイルは**一切編集しないでください**。
- **まだ実装しないもの：** サーバー側の本物のONNX推論（`onnxruntime-node`、`sharp` のインストール・推論コード）は**次のステップ（Step B-4-3）**で行います。今回はインストールも実装もしないでください。
- **モジュール形式の統一：** `package.json` の `"type"` を確認し、`"module"` ならすべて `import / export`（ESM）、未指定または `"commonjs"` ならすべて `require / module.exports`（CJS）で統一してください（Step B-4-1の `server/db/pokemonDb.js` と必ず形式を揃えること）。

## 1. 導入するパッケージ

プロジェクトルートで以下の3パッケージのみをインストールしてください。

```bash
npm install express multer dotenv
```

## 2. 作成・更新するファイル一覧

1. 【新規】`server/services/onnxExtractor.js`（画像から名前・HPを抽出するモジュールの仮モック版）
2. 【新規】`server/index.js`（Expressサーバー本体）
3. 【新規】`.env.example`（環境変数の設定例）
4. 【更新】`vite.config.js`（または `.ts`）：`/api` のプロキシ設定を追記
5. 【更新】`package.json`：`scripts` に `"server": "node server/index.js"` を追記

## 3. 各ファイルの実装仕様

### ① `server/services/onnxExtractor.js`（仮モック実装）

Step B-4-3で本物のONNX推論へそのまま差し替えられるよう、同じ関数インターフェースで仮モックを作成してください。

- **エクスポートする関数：** `async function extractPickAttributes(imageBuffer)`
- **動作仕様：**
  1. `imageBuffer` のバイト数（`imageBuffer?.length || 0`）を受け取り、画像が届いていることをログ出力する（例：`[onnxExtractor:mock] received image (${bytes} bytes)`）。
  2. 環境変数 `process.env.MOCK_NAME` が設定されている場合：
     - `{ rawName: process.env.MOCK_NAME, hp: process.env.MOCK_HP ? Number(process.env.MOCK_HP) : null, isMock: true }` を返す。
  3. 環境変数が未設定の場合：
     - `server/db/pokemonDb.js` の `getAllPokemons()` を呼び出し、登録済みポケモン一覧から**ランダムに1体**選んで `{ rawName: picked.name, hp: picked.maxHp, isMock: true }` を返す（6体登録テスト時に同じポケモンばかり返って重複エラーになるのを防ぐため）。
     - ※万が一DBが空の場合は `{ rawName: '', hp: null, isMock: true }` を返す。

### ② `server/index.js`（Expressサーバー本体）

- 先頭で `dotenv.config()` を実行し、`initDb()` を呼び出してDBを初期化する。
- **ポート番号：** `const PORT = process.env.PORT || 3001;`
- **ミドルウェア：**
  - `express.json()`
  - `multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } })`（最大10MB）
- **エンドポイント一覧：**
  1. **`GET /api/health`**
     - ステータス `200` で `{ status: 'ok', dbCount: getPokemonCount(), mode: 'mock' }` を返す。
  2. **`GET /api/pokemons`**
     - ステータス `200` で `getAllPokemons()` の配列をJSONで返す。
  3. **`POST /api/recognize-pick`**
     - `upload.single('image')` をミドルウェアに指定する（フロントエンド `pickApi.js` のフィールド名 `'image'` と一致させる）。
     - `req.file` が存在しない場合は `400` で `{ error: '画像ファイル（image）が必要です' }` を返す。
     - `try / catch` で以下を実行する：
       1. `const extracted = await extractPickAttributes(req.file.buffer);`
       2. `const matched = estimatePokemonFromDb({ rawName: extracted.rawName, hp: extracted.hp });`
       3. **`matched` が `null` の場合：**
          - ステータス `200` で以下を返す：
            ```json
            {
              "pokemonId": null,
              "name": "",
              "confidence": 0,
              "pokemon": null,
              "extracted": { "rawName": "...", "hp": null, "isMock": true }
            }
            ```
       4. **`matched` が見つかった場合：**
          - ステータス `200` で以下を返す（フロントエンドの `EntryScreen.jsx` が参照する `pokemonId` / `name` と完全互換）：
            ```json
            {
              "pokemonId": "<matched.pokemon.id>",
              "name": "<matched.pokemon.name>",
              "confidence": "<matched.confidence>",
              "pokemon": "<matched.pokemon>",
              "extracted": "<extracted>"
            }
            ```
     - `catch (err)` 時は `console.error(err)` を行い、ステータス `500` で `{ error: '認識処理中にサーバーエラーが発生しました' }` を返す。
- `app.listen(PORT, ...)` で起動ログ（例：`Pick recognize server listening on http://localhost:${PORT}`）を出力する。

### ③ `.env.example`

プロジェクトルートに以下の内容で作成する（既存の `.env` がある場合は上書きしないこと）：

```env
PORT=3001
# 特定のポケモンを固定で返したい場合のみ指定（未指定ならDBからランダム）
# MOCK_NAME=リザードン
# MOCK_HP=160
```

### ④ `vite.config.js`（または `.ts`）の更新

既存の `plugins` や `optimizeDeps`、`server` の設定（HTTPS設定などがあればそれも）を**絶対に消さずに維持**したまま、`server.proxy` に以下を追記・マージする：

```javascript
server: {
  // 既存の server 設定を維持すること
  proxy: {
    '/api': {
      target: 'http://localhost:3001',
      changeOrigin: true,
    },
  },
}
```

### ⑤ `package.json` の更新

`scripts` オブジェクトに以下を1行追加する（既存のスクリプトは変更しないこと）：

```json
"server": "node server/index.js"
```

## 4. 実行・確認手順

1. `express`, `multer`, `dotenv` をインストールし、上記5ファイルを作成・更新する。
2. `src/` 配下と `server/db/` 配下の既存ファイルが一切変更されていないことを確認する。
3. サーバーを起動（`npm run server`）し、以下を確認した上でサーバープロセスを終了し、完了報告を行うこと：
   - `GET http://localhost:3001/api/health` が `200 OK` で `{ status: 'ok', dbCount: ... }` を返すこと。
   - `GET http://localhost:3001/api/pokemons` が `200 OK` でポケモン一覧のJSON配列を返すこと。
   - `npm run build` でVite設定の構文エラー等がないこと。
