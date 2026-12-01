# 指示書：Step Admin-1 管理者コンソール用バックエンド API（DB CRUD ＆ 正立画像スペック自動取得）の実装

あなたは Node.js（Express / SQLite）および Python（FastAPI / RapidOCR）のバックエンドエンジニアです。
管理者コンソールからフレンダピック DB（SQLite）を GUI 操作できるようにするため、**①正立画像専用の OCR エンドポイント（向き判定モデル不要）**、**②SQLite の登録・更新・削除関数**、**③Express の管理用 REST API** を実装してください。

## 0. 最重要ルール（スコープ厳守・既存アプリ保護）

既存のゲーム画面や対戦ロジックを壊さないため、以下を厳守してください。

- **フロントエンド（`src/`）の編集は一切禁止：** `src/` 配下のファイルや `vite.config.js` は絶対に編集しないでください。
- **管理画面の HTML/UI はまだ作らない：** GUI は次のステップ（Step Admin-2）で作成します。今回は **バックエンド API のみ** を実装してください。
- **既存の認識 API（`POST /api/recognize-pick`）は壊さない：** 既存のエンドポイントはそのまま維持し、管理用エンドポイントは `/api/admin/...` として追加してください。
- **モジュール形式の統一：** `server/` 配下のファイルは既存の `server/index.js`・`server/db/pokemonDb.js` の形式（ESM または CJS）に必ず揃えてください。

## 1. 変更対象ファイル一覧

以下の 3 ファイルのみを最小限の差分で更新してください。

1. `ocr_server/app.py`（正立画像専用エンドポイント `POST /ocr-upright` の追加）
2. `server/db/pokemonDb.js`（1件登録・更新・削除関数の追加）
3. `server/index.js`（`/api/admin/...` エンドポイント群の追加）

---

## 2. `ocr_server/app.py` の更新（正立画像専用 OCR）

向き判定モデル（`frienda_orient_cls.onnx`）が未配置・学習中の状態でも、正立画像から文字抽出できるように以下のエンドポイントを追加してください。

- **エンドポイント：** `POST /ocr-upright`
- **リクエスト：** `multipart/form-data` の `image` フィールド（`UploadFile = File(...)`）
- **処理内容：**
  1. 受け取った画像を OpenCV（`cv2.imdecode`）で BGR 画像としてデコードする（失敗時は `400 Bad Request`）。
  2. **Stage 1（向き判定・回転）はスキップ**し、そのまま既存の `run_ocr(bgr_img)`（RapidOCR 日本語モデル）を実行する。
  3. 以下の JSON を `200 OK` で返す：
     ```json
     {
       "texts": [
         {
           "text": "トゲチック",
           "score": 0.96,
           "box": [
             [10, 20],
             [150, 20],
             [150, 50],
             [10, 50]
           ]
         }
       ]
     }
     ```
- ※`frienda_orient_cls.onnx` が未ロードであっても、`ocr_engine` がロードされていれば正常動作すること。

---

## 3. `server/db/pokemonDb.js` の更新（CRUD 関数の追加）

既存の関数（`initDb`, `getAllPokemons`, `getPokemonCount`, `estimatePokemonFromDb`）は維持したまま、以下の 2 関数を追加してエクスポートしてください。

### ① `upsertPokemon(data)`（新規登録・上書き更新）

- 引数 `data`：`{ id, name, maxHp, spd, moveName, spriteFront, spriteBack }`
- `id` が空または未指定の場合は、`pick_${Date.now()}` のようなユニークIDを自動生成する。
- `INSERT INTO pokemons (id, name, max_hp, spd, move_name, sprite_front, sprite_back) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET ...`（または `INSERT OR REPLACE`）で保存する。
- 保存したレコードをフロントエンド互換形式（`{ id, name, maxHp, spd, moveName, sprites: { front, back } }`）で返す。

### ② `deletePokemon(id)`（削除）

- `DELETE FROM pokemons WHERE id = ?` を実行し、削除件数（`changes > 0` なら `true`、なければ `false`）を返す。

---

## 4. `server/index.js` の更新（管理用 API の追加）

環境変数 `OCR_SERVER_URL`（デフォルト：`http://127.0.0.1:8001`）を参照し、以下の管理用エンドポイントを追加してください。

### ① `GET /api/admin/pokemons`

- `getAllPokemons()` の結果を `200 OK` で JSON 配列として返す。

### ② `POST /api/admin/pokemons`（新規登録・更新）

- リクエストボディ（JSON）：`{ id?, name, maxHp, spd, moveName, spriteFront?, spriteBack? }`
- **バリデーション：**
  - `name`（必須・空文字不可）
  - `maxHp`（必須・正の整数）
  - `spd`（任意・未指定時は `3`）
  - `moveName`（任意・未指定時は `''`）
  - 不正な場合は `400 Bad Request` で `{ error: '...' }` を返す。
- `upsertPokemon(...)` を呼び出し、保存結果を `200 OK`（または `201 Created`）で返す。

### ③ `DELETE /api/admin/pokemons/:id`

- `deletePokemon(req.params.id)` を実行する。
- 削除成功なら `200 OK` で `{ deleted: true, id: req.params.id }`、対象が存在しなければ `404 Not Found` を返す。

### ④ `POST /api/admin/analyze-pick`（正立画像 → スペック自動抽出）

- `upload.single('image')` で正立ピック画像を受け取る（画像なしは `400`）。
- Node.js 標準の `fetch` と `FormData`（`new Blob([req.file.buffer], { type: req.file.mimetype || 'image/jpeg' })`）を使い、`${OCR_SERVER_URL}/ocr-upright` へ `POST` 送信する。
- OCR サーバーが起動していない・通信エラーの場合は、`503 Service Unavailable` で `{ error: 'OCRサーバーに接続できませんでした（手動入力は利用可能です）' }` を返す。
- **OCR 結果（`texts` 配列）からのスペック初期推定（ヒューリスティック）：**
  管理者が目視確認しやすいよう、抽出された `texts` から以下の単純ルールで初期候補を組み立てる：
  1. **`rawTexts`：** `texts` 配列をそのまま保持（管理画面で OCR 生結果を確認できるようにするため）。
  2. **`hp` 候補：** `texts` の中から 2〜3 桁の数字（例：`/\b([1-9][0-9]{1,2})\b/`）を抽出。`"HP"` に近い・または最初に見つかった妥当な数値（例：`30〜400` の範囲）を数値として採用（なければ `null`）。
  3. **`name` 候補：** 全角カタカナを 2 文字以上含むテキスト（例：`/[ァ-ヶー]{2,}/`）のうち、最もスコアが高いまたは上部に位置するものを採用（なければ空文字 `''`）。
  4. **`moveName` 候補：** `name` 候補以外の日本語テキスト（ひらがな・カタカナ・漢字を含む 2 文字以上）から最もスコアが高いものを採用（なければ空文字 `''`）。
- レスポンス（`200 OK`）：
  ```json
  {
    "suggested": {
      "name": "トゲチック",
      "maxHp": 102,
      "spd": 3,
      "moveName": "ようせいのかぜ"
    },
    "rawTexts": [
      { "text": "トゲチック", "score": 0.96, "box": [...] }
    ]
  }
  ```

---

## 5. 実行・確認手順

1. `ocr_server/app.py`、`server/db/pokemonDb.js`、`server/index.js` を更新する。
2. `src/` 配下の既存ファイルが一切変更されていないことを確認する。
3. Python 構文チェック（`python -m py_compile ocr_server/app.py`）を行う。
4. `npm run server` で Express サーバーを起動し、以下を確認した上で完了報告を行うこと：
   - `GET http://localhost:3001/api/admin/pokemons` が `200 OK` で DB のポケモン一覧を返すこと。
   - `POST http://localhost:3001/api/admin/pokemons` でテスト用ポケモンを 1 件登録でき、`DELETE http://localhost:3001/api/admin/pokemons/<id>` で削除できること。
