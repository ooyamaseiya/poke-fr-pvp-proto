# 実装プラン: 前後画像の自動取得を RustFS 経由に変更

対象: `battle-app/server` 管理者UI（ポケモン登録時の前姿・後ろ姿画像の自動取得）

## 1. 背景・現状

### 現状のフロー

管理者UI（`server/public/admin.js`）のピック番号フィールド blur 時に自動発火：

```
fieldPickCode blur → detectPickImages() → GET /api/admin/pick-images/:pickCode
  → server: findPickImages(pickCode)（server/services/pickImageStore.js）
  → ローカルディスク battle-app/public/picks/ をスキャン
  → 「pickCode_front.*」/「pickCode_back.*」（png/jpg/jpeg/webp）を探索
  → /picks/<file> を返す（フォームに自動反映）
```

`findPickImages` の呼び出し箇所（3 箇所）:

- `GET /api/admin/pick-images/:pickCode`（`server/routes/admin.js:140`）
- `POST /api/admin/pokemons`（登録時の spriteFront / spriteBack 自動解決、`server/routes/admin.js:55`）
- `POST /api/admin/analyze-pick`（OCR 後の補完、`server/routes/admin.js:224`）

### RustFS 関連の現状

- `server/services/rustfsStore.js` は **`uploadObject`（PUT）のみ実装。GET（ダウンロード）機能なし**。
- アップロードは既に 2 箇所で実施済み:
  - `POST /api/admin/pick-images/:pickCode/:side`（手動アップロード。失敗は警告のみ、ローカル `/picks/` 配信がフォールバック）
  - `server/services/gimmickSpriteGenerator.js`（生成したギミックスプライトをアップロード）
- オブジェクトキーはバケット直下の basename（例: `2-4-005_front.png`、`/picks/` プレフィックスなし）。
- `.env` に `RUSTFS_ENDPOINT` / `RUSTFS_BUCKET` / `RUSTFS_ACCESS_KEY` / `RUSTFS_SECRET_KEY` が設定済み。

### 配信の現状

- メインアプリは `src/utils/basePath.js` の `resolvePickUrl()` により
  `/picks/<basename>` → `VITE_PICKS_BASE_URL/<basename>`（.env で RustFS HTTPS 指定制約済み）。
  **バトル画面側は既に RustFS から取得済み。**
- **管理者UI は `resolvePickUrl` を使っておらず**、`updateSidePreview`・カードサムネイルが
  `img.src = '/picks/...'` をそのまま使用 → 同一オリジンの `express.static(PICKS_DIR)` 経由。
- **RustFS のみ存在する画像は管理者画面でプレビュー / サムネイル 404 になる**（本改修で解消するギャップ）。
- `generateGimmickSprites` は入力元として**ローカル** `${pickCode}_front.png` を読むため、
  ベース画像が RustFS のみだと生成が即警告失敗する（本改修で解消するギャップ）。

## 2. 設計方針

- DB 契約（`spriteFront` / `spriteBack` = `/picks/<basename>`）は**変更しない**。
- メインアプリの `resolvePickUrl` / `VITE_PICKS_BASE_URL` 設計は**変更しない**。
- `savePickImage` のローカル書込み + RustFS 二重アップロード挙動は**変更しない**。
- 自動取得の優先順位: **RustFS 優先 → ローカル `findPickImages` フォールバック**
  （RustFS 未設定・通信失敗・オブジェクト未検出の場合。登録は中断せず警告を付与）。

## 3. 実装ステップ

### Step 1: `server/services/rustfsStore.js` に GET 機能を追加

1. `buildSigV4Headers` の HTTP メソッドをパラメータ化（現在 `PUT\n` がハードコード）。
2. `listObjects(prefix, maxKeys)` を追加（**ListObjectsV2 方式**）:
   - `GET /{bucket}?list-type=2&prefix=<prefix>&max-keys=<n>` を SigV4 署名付きで実行
   - canonical query string はキー順ソート + URI エンコードで署名対象に含める
   - レスポンス XML から `<Key>` を抽出し、キー文字列の配列を返す
   - side ごとに 1 リクエストでキーを確定（拡張子推測の不要化）
3. `downloadObject(key)` を追加:
   - `GET /{bucket}/<key>` を署名付きで実行、ボディを Buffer として返す
   - 非 2xx（特に 404）は Error 送出（呼び出し側がフォールバックを判断）

代替案（非採用）: 拡張子候補（.png / .jpg / .jpeg / .webp）を HEAD で逐次探索する方式。
未検出時に最大 8 リクエストになるため、ListObjectsV2 方式を採用する。

### Step 2: 解決ヘルパー `resolvePickImages(pickCode)` を追加

新規エクスポート（`server/services/pickImageStore.js` に async 版を追加、または新サービスファイル）:

1. RustFS 有効（`isRustfsEnabled()`）の場合:
   - `listObjects('<pickCode>_front.')` / `listObjects('<pickCode>_back.')` でキーを特定
   - 検出されたキーの basename を `/picks/<basename>` 形式に変換
2. RustFS 未設定・通信失敗・未検出の場合:
   - 現行 `findPickImages(pickCode)`（ローカル）にフォールバック
   - 通信失敗時は警告文字列を伴って返す（登録自体は続行）
3. 戻り値の型: `Promise<{ front: string | null, back: string | null, warning: string | null }>`
   （`front` / `back` は従来どおり `/picks/<basename>` 形式）

`server/routes/admin.js` の 3 箇所の `findPickImages` 呼び出しを `resolvePickImages` に置換:

- `GET /api/admin/pick-images/:pickCode` → レスポンスに `warning` を追加
- `POST /api/admin/pokemons` → 解決失敗時は従来どおり `spriteFront` / `spriteBack` 未解決で続行し、
  警告をレスポンスに付与
- `POST /api/admin/analyze-pick` → 同様に解決結果を `suggested` に反映

### Step 3: 管理者UIで RustFS のみ画像を表示可能にする

`server/index.js` に `/picks/*` の **RustFS フォールバック配信ミドルウェア** を追加:

- `express.static(PICKS_DIR)` で解決できない `GET /picks/<file>` かつ `isRustfsEnabled()` の場合:
  - `downloadObject(basename)` で RustFS から取得して応答
  - 取得したデータをメモリキャッシュに保持（スプライトは 72x72 の小画像のため）
  - 取得失敗は 404（従来と同じ挙動）
- フロントエンド変更ゼロで、管理者UI のプレビュー・カードサムネイルが RustFS 画像でも表示可能になる
- 本番の `/picks/` 直接参照 404 も同時に解消する

### Step 4: `server/services/gimmickSpriteGenerator.js` の対応

ベース `front.png` がローカル未存在の場合の処理を以下の順序に変更:

1. ローカル `${pickCode}_front.png` が存在 → 現行どおりローカルを直接使用
2. ローカル未存在かつ RustFS 有効 → `downloadObject('<pickCode>_front.<ext>')`
   （`listObjects('<pickCode>_front.')` でキーを特定）で一時ファイル（os.tmpdir）に落として、
   `build_mega_sprites.py` の入力として使用
3. 両方未検出 → 従来どおり警告で生成中止
4. 生成物のアップロード挙動（`uploadObject`）は変更しない

一時ファイルは処理後に削除する。

### Step 5: テスト・検証

`server/services/testRustfsStore.js` を拡張（既存のモック S3 サーバーに ListObjectsV2 レスポンス対応）:

- `listObjects`:
  - リクエストパス / クエリ（`?list-type=2&max-keys=5&prefix=...`）・署名ヘッダ形式の検証
  - XML `<Key>` 抽出の検証（キー複数・空リスト）
  - 404 / 非 2xx 経路は Error 送出
- `downloadObject`:
  - 200 時のボディ一致、404 時の Error 送出
- `resolvePickImages`:
  - RustFS 命中 → `/picks/<basename>` を返す
  - RustFS 未命中 → ローカル `findPickImages` にフォールバック
  - RustFS 未設定 → ローカルのみ
- `gimmickSpriteGenerator`:
  - ローカル未存在 + RustFS 命中 → 一時ファイル経由で生成・アップロード成功

回帰確認コマンド:

```bash
node server/services/testRustfsStore.js
node server/db/testDb.js
npm run build
npm run test:e2e
```

## 4. 変更しないもの

- DB 契約（`/picks/<basename>`）
- メインアプリの `resolvePickUrl` / `VITE_PICKS_BASE_URL` 設計
- `savePickImage` のローカル書込み + 二重アップロード挙動
- `prepare_picks.py` / `build_mega_sprites.py` のスクリプト本体
