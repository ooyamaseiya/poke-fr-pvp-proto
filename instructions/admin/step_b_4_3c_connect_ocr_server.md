# 指示書：Step B-4-3c Express サーバーと Python OCR API・複合ファジー検索の接続

あなたは Node.js（Express）バックエンドエンジニアです。
Step B-4-2 で仮モックとして作成した `server/services/onnxExtractor.js` を、**Step B-4-3a の Python 推論 API サーバー（`POST http://127.0.0.1:8001/extract`）を呼び出す本実装**へ差し替え、`server/index.js` の `POST /api/recognize-pick` が **Step B-4-3b の複合ファジー検索（`estimatePokemonFromOcrTexts`）** を使ってポケモンを特定するように接続してください。

## 0. 最重要ルール（スコープ厳守・既存機能保護）

すでに動作確認済みのフロントエンド・管理画面・DB・Python OCR サーバーを壊さないため、以下を厳守してください。

- **編集禁止ファイル：** `src/` 配下、`server/db/` 配下、`server/public/` 配下、`ocr_server/` 配下、`vite.config.js`、`package.json` は**一切編集しないでください**。
- **新規パッケージのインストール禁止：** HTTP 送信には Node.js 標準の `fetch`、`FormData`、`Blob` を使用してください（Step Admin-1 の `/api/admin/analyze-pick` と同じ方式）。
- **モジュール形式の統一：** 既存の `server/index.js`・`server/services/onnxExtractor.js` の形式（ESM または CJS）に必ず揃えてください。
- **管理用 API の保護：** `server/index.js` 内の `/api/admin/...` および `/admin` ルートは一切変更しないでください。

## 1. 更新対象ファイル一覧（最大3ファイルのみ）

1. 【更新】`server/services/onnxExtractor.js`（Python 推論 API 呼び出しの本実装へ差し替え）
2. 【更新】`server/index.js`（`POST /api/recognize-pick` を `estimatePokemonFromOcrTexts` 連携へ更新、`GET /api/health` の `mode` 更新）
3. 【更新】`.env.example`（`OCR_SERVER_URL` と `MOCK_EXTRACT` の例を追記）

---

## 2. `server/services/onnxExtractor.js` の更新仕様

`extractPickAttributes(imageBuffer, mimeType = 'image/jpeg')` を以下の仕様で実装してください。

### ① 環境変数の参照

- `const OCR_SERVER_URL = process.env.OCR_SERVER_URL || 'http://127.0.0.1:8001';`
- `const IS_MOCK = process.env.MOCK_EXTRACT === 'true';`

### ② モックモード（`IS_MOCK === true` の場合のみ）

Python OCR サーバーを起動せずに開発・テストしたい場合のフォールバックとして残す：

- `getAllPokemons()` からランダムに 1 体（または `MOCK_NAME` / `MOCK_HP`）を選び、Python API と同じ出力形式のモックを返す：
  ```javascript
  return {
    orientation: { predicted_class: 0, confidence: 1.0, fallback_used: false },
    texts: [
      { text: targetName, score: 1.0, box: [] },
      ...(targetMove ? [{ text: targetMove, score: 1.0, box: [] }] : []),
      ...(targetHp ? [{ text: String(targetHp), score: 1.0, box: [] }] : []),
    ],
    isMock: true,
  };
  ```

### ③ 本実装（`IS_MOCK !== true`：Python 推論 API 呼び出し）

1. `FormData` を作成し、`new Blob([imageBuffer], { type: mimeType || 'image/jpeg' })` をフィールド名 `'image'`、ファイル名 `'pick.jpg'` で `append` する。
2. `fetch(`${OCR_SERVER_URL}/extract`, { method: 'POST', body: formData })` を実行する（タイムアウト対策として `AbortSignal.timeout(15000)` を付与すると安全）。
3. レスポンスが `!res.ok` の場合：
   - エラー本文を読み取り、分かりやすいメッセージ（例：`OCRサーバーからエラーが返されました (HTTP ${res.status})`）で `Error` を `throw` する（`err.status = res.status === 503 ? 503 : 502` を付与しておくと `server/index.js` で扱いやすい）。
4. 正常時：
   - レスポンス JSON（`{ orientation, texts }`）をパースし、`{ orientation: data.orientation || null, texts: Array.isArray(data.texts) ? data.texts : [], isMock: false }` を返す。

---

## 3. `server/index.js` の更新仕様

### ① `pokemonDb.js` からのインポート追加

- 既存のインポートに **`estimatePokemonFromOcrTexts`** を追加する。

### ② `GET /api/health` の更新

- `mode` フィールドを `process.env.MOCK_EXTRACT === 'true' ? 'mock' : 'ocr'` に変更する。

### ③ `POST /api/recognize-pick` の更新

既存の `upload.single('image')` と `req.file` チェックは維持し、`try / catch` 内を以下のように更新する：

1. `const extracted = await extractPickAttributes(req.file.buffer, req.file.mimetype);` を実行する。
2. `const matched = estimatePokemonFromOcrTexts(extracted.texts);` を実行する。
3. **`matched` が `null` の場合（DB に該当なし）：**
   - ステータス `200` で以下を返す（フロントエンド側で「ポケモンが みつかりませんでした」と案内される）：
     ```json
     {
       "pokemonId": null,
       "name": "",
       "confidence": 0,
       "pokemon": null,
       "orientation": "<extracted.orientation>",
       "extractedTexts": "<extracted.texts>",
       "isMock": "<extracted.isMock>"
     }
     ```
4. **`matched` が見つかった場合：**
   - ステータス `200` で以下を返す（既存の `EntryScreen.jsx` の照合仕様 `result.pokemonId` / `result.name` と完全互換）：
     ```json
     {
       "pokemonId": "<matched.pokemon.id>",
       "name": "<matched.pokemon.name>",
       "confidence": "<matched.confidence>",
       "pokemon": "<matched.pokemon>",
       "matchedDetails": "<matched.matchedDetails>",
       "orientation": "<extracted.orientation>",
       "extractedTexts": "<extracted.texts>",
       "isMock": "<extracted.isMock>"
     }
     ```
5. **`catch (err)` ブロック：**
   - `console.error('[recognize-pick error]', err);` を出力する。
   - 接続拒否（`err.cause?.code === 'ECONNREFUSED'`）や `err.status === 503` の場合は `503 Service Unavailable` で `{ error: 'OCRサーバーに接続できないか、モデルが未準備です' }` を返す。
   - それ以外は `500` で `{ error: '認識処理中にサーバーエラーが発生しました' }` を返す。

---

## 4. `.env.example` の更新

以下の設定例を記載する（既存の `.env` ファイル自体は上書きしないこと）：

```env
PORT=3001
OCR_SERVER_URL=http://127.0.0.1:8001
# true にすると Python OCR サーバーを使わずモック応答を返す
MOCK_EXTRACT=false
```

---

## 5. 実行・確認手順

1. `server/services/onnxExtractor.js`、`server/index.js`、`.env.example` を更新する。
2. `src/`、`server/db/`、`server/public/`、`ocr_server/` など編集禁止ファイルが一切変更されていないことを確認する。
3. `npm run server` で Express サーバーを起動し、以下を確認した上でサーバープロセスを終了し、完了報告を行うこと：
   - `GET http://localhost:3001/api/health` が `200 OK` で `{ status: 'ok', dbCount: ..., mode: 'ocr' }`（`MOCK_EXTRACT=true` 時なら `'mock'`）を返すこと。
   - 構文エラー・インポートエラーが一切ないこと。
