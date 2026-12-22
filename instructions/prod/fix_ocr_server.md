# 調査・修正指示書：ピック認識時の HTTP 503 エラーの原因特定と解決

## 1. 目的

`https://repo.tailbb0c25.ts.net/poke-fr-pvp/` 環境でカメラからピックを読み取った際、ブラウザ側の検出・認識後に発生する **`HTTP 503`** エラーの真因をコードとログから特定し、最小限の変更で解決する。

あわせて、以下を明確に確認・報告する。

1. 未登録ピック（DB未ヒット）が `503` の原因になっていないか
2. 読み取り開始時に「モデルの準備」に時間がかかっている原因（※修正は行わず調査結果の報告のみ）

---

## 2. 発生中のエラーと環境構成

### 発生エラー（ブラウザコンソール）

```text
[Error] Error: ピック認識サーバーから正常なレスポンスが戻りませんでした（HTTP 503）
Jf — index-CN_qEHsA.js:2885:38229
（anonymous関数） (index-CN_qEHsA.js:2885:43396)
```

### 状況

- サブパス配信（`/poke-fr-pvp/`）対応は完了済み。
- ピック読み取り画面でモデルの準備に時間がかかる。準備完了後のピック検出（認識）までは成功するが、その直後のサーバー認識リクエストで上記 `HTTP 503` が発生する。

### 本番コンテナ構成（rootless Podman Compose）

- **Caddy**: `/poke-fr-pvp/*` → `127.0.0.1:4173`（それ以外は `127.0.0.1:3000`）
- **`battle-frontend`**（ポート `4173`）: `npm run preview -- --host 0.0.0.0 --port 4173`。`API_PROXY_TARGET=http://battle-server:3001`
- **`battle-server`**（ポート `3001`）: `npm run server`。`OCR_SERVER_URL=http://ocr-server:8001`、`MOCK_EXTRACT=${MOCK_EXTRACT:-false}`。`./battle-app/server:/app/server:z` と `./battle-app/public:/app/public:z` と `battle_node_modules:/app/node_modules` をマウント - **`ocr-server`**（ポート `8001`）: `ORIENT_MODEL_PATH=/app/models/frienda_orient_cls.onnx`、`DEBUG_OCR_SAVE_IMAGES=${DEBUG_OCR_SAVE_IMAGES:-1}`。`./ocr_server/debug_last:/app/debug_last:z` と `ocr_rapidocr_cache:/root/.cache` をマウント
- ヘルスチェックは `ocr-server` が `GET http://127.0.0.1:8001/health`、`battle-server` が `GET http://127.0.0.1:3001/api/health`。

---

## 3. 厳守ルール（制約事項）

- **推測で修正しないこと**：必ず Step 1 で関連コードを実際に読み込み、`503` を返している具体的な行を特定してから修正に入る。
- **ごまかし修正の禁止**：`MOCK_EXTRACT=true` に切り替えて回避する、エラーを握りつぶす、などの対処は禁止。
- **既存対応を壊さないこと**：
  - `/poke-fr-pvp/` サブパス対応（`vite.config.js` の `base`・`preview.proxy.rewrite`・`allowedHosts`・`withBase` 等）は維持する。
  - `Caddyfile` は変更しない。
- **スコープを広げるな**：ブラウザ側モデルの高速化・プリロード改修は今回の作業に含めない（報告のみ）。変更は `HTTP 503` の真因解消に必要な最小差分に留める。
- **未登録ピックの確認**：DB照合で 0 件だったときの実際の HTTP ステータスとレスポンスボディをコードで確認すること。

---

## 4. 作業手順

### Step 1：コードベースの事前調査（読み取りのみ）

以下を実際に読み取り／検索し、呼び出し経路と `503` 発生条件をすべて列挙する。

1. **フロントエンド（`battle-app/src/`）**
   - `ピック認識サーバーから正常なレスポンスが戻りませんでした` を grep して該当ファイルを特定する。
   - リクエスト先 URL（サブパス `/poke-fr-pvp/api/recognize-pick` 等が正しく付いているか）、メソッド、送信フォーマット（`multipart/form-data` 等）、タイムアウト設定を確認する。
   - （調査のみ）ブラウザ側 ONNX モデル（`onnxruntime-web` / `.onnx` / `.wasm`）の読み込み先パスと、初期化に時間がかかりそうな箇所（モデルファイルサイズ、CDN参照の有無、再初期化の有無、キャッシュ設定など）をメモする。

2. **Express バックエンド（`battle-app/server/`）**
   - `503` を検索し、`/api/recognize-pick` 周辺で `HTTP 503` を返す**全分岐**を特定する。
   - `OCR_SERVER_URL` を実際に読み取っているか、`127.0.0.1:8001` や `localhost:8001` がハードコードされていないか、`fetch()` 先 URL の連結（末尾スラッシュや `/extract` の重複・欠落）を確認する。
   - `ocr-server` へのリクエストのタイムアウト値・エラーハンドリング（`ocr-server` の `500` やネットワークエラーを `503` に変換していないか、ログに原因詳細を出しているか）を確認する。
   - DB 検索で該当ポケモンが 0 件（未登録ピック）だった場合の返却ステータス・JSON を確認する。

3. **Python OCR サーバー（`ocr_server/`）**
   - `ocr_server/app.py` を読み込み、`503` を返す箇所、`/health` と `/extract` の実装を確認する。
   - モデルファイル読み込み（`ORIENT_MODEL_PATH` の扱い、RapidOCR の日本語・英語モデルパス、起動時ロードか初回リクエスト時ロードか、ネットワーク経由 DL の有無）を確認する。
   - `DEBUG_OCR_SAVE_IMAGES` 有効時の `debug_last` へのファイル保存処理に例外ガードがあるか（権限エラー等で `/extract` が落ちないか）を確認する。
   - RapidOCR が 0 件検出（`None`）を返したときの安全ガードが入っているかもあわせて確認する。

4. **コンテナ定義（読み取りのみ）**
   - `dockerfiles/ocr.Dockerfile`、`dockerfiles/battle-app.Dockerfile`、ルートの `docker-compose.yml`（または `podman-compose.yml`）を確認する。
   - `dockerfiles/ocr.Dockerfile` で `models/frienda_orient_cls.onnx` や RapidOCR のモデルファイルがイメージ内へコピーされているか、`.dockerignore` で除外されていないかを確認する。
   - `battle-server` から `ocr-server` への環境変数名・ポート・ヘルスチェック条件に食い違いがないか確認する。

---

### Step 2：実行環境・ログの確認

- この指示書の末尾に `repo` ホストのログが添付されている場合は、それを根拠に Step 1 の分岐のどれが発生したか確定する。
- ログが未添付で、かつコード単体では真因が確定しない場合は、**当てずっぽうでコードを編集せず**、`repo` ホストで確認すべき具体的なコマンド（コンテナログ確認・`ocr-server` 内のモデル有無・`battle-server` コンテナからの `curl http://ocr-server:8001/health` およびテスト画像による `POST /extract` 等）を提示して結果を求めること。

---

### Step 3：特定した真因に応じた最小限の修正

コード／ログで確定した原因のみを修正する（該当しない項目は触らない）。代表例：

- **A. `OCR_SERVER_URL` 未参照・URL構築ミス**：`process.env.OCR_SERVER_URL`（末尾 `/` 正規化＋未指定時のみ `http://127.0.0.1:8001`）を正しく参照するよう修正する。
- **B. `ocr-server` 側のモデル未配置／パス不一致／初期化失敗**：`ORIENT_MODEL_PATH` や RapidOCR モデル参照、または `Dockerfile` の `COPY`（必要ならオフライン環境で失敗しない設定）を修正する。
- **C. タイムアウト不足／エラーログ不足**：CPU 推論の実測所要時間に見合ったタイムアウトへ調整し、`battle-server` のログに `ocr-server` から返った HTTP ステータス・エラー本文または例外原因（`cause` / `code`）が必ず残るようにする。
- **D. `debug_last` 書き込み例外**：画像保存失敗で `/extract` 全体が落ちないよう `try / except` で保護し、警告ログのみ出して推論結果は返すようにする。
- **E. フロントエンドのエラー表示／サブパス不整合**：`/poke-fr-pvp/api/recognize-pick` への経路が崩れていれば修正する。
- **F. 未登録ピックの扱い**：万が一未登録ピックで `503` が返るバグが見つかった場合は、既存のフロントエンド仕様に沿った「未一致」レスポンス（200 または 404）へ修正する。

※ コンテナ内の `battle-server` / `ocr-server` を修正しても、`docker-compose.yml` にバインドマウントされていない箇所（`ocr_server/app.py` 等）はデプロイ時にイメージ再ビルドが必要である点を報告に明記すること。

---

### Step 4：検証

1. 変更した JS / Python ファイルの構文チェック・既存テストを実行する。
   - Python 変更時：`python3 -m py_compile ocr_server/app.py`（および利用可能なら `ocr_server` の単体テスト）
   - JS 変更時：該当テストスクリプトがあれば実行（フロントエンド変更時は `battle-app/` で `npm run build` も実行）
2. モックや一時リクエストで確認できる範囲で、`ocr-server` への接続・エラー時のログ出力・未登録ピック時のレスポンスが期待どおりであることを確認する。

---

## 5. 完了時の報告内容

作業終了後、以下を簡潔に報告すること。

1. **HTTP 503 の真因**（該当ファイル名・行番号と根拠。未確定でログ待ちの場合はその旨）
2. **「未登録のピック」かどうか**（コード上の未ヒット時ステータスと挙動）
3. **変更したファイル一覧と修正内容の要約**（デプロイ時にイメージ再ビルドが必要かどうかも記載）
4. **検証コマンドと結果**
5. **（調査のみ）ピック読み取り前の「モデル準備」に時間がかかる理由**と、別タスクで改善するならどこから手をつけるのが効果的かの簡潔なメモ

---

## 6. 参考ログ（任意：`repo` ホストで取得したログがあればここに貼る）

<!-- ここに podman compose ps / logs の出力を貼り付け -->
