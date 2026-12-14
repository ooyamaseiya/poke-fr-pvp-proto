# Podman + docker-compose.yml 構築指示書（本番ビルド配信構成）

## 1. 目的とゴール

現在ローカル環境で以下の2コマンドを手動実行して起動しているポケモンフレンダ対戦アプリケーションを、**Podman (`podman compose` / `podman-compose`)** 上で単一コマンド (`podman compose up -d --build`) により起動・運用できるよう、ルート直下に `docker-compose.yml` および関連ファイル（Dockerfile・`.dockerignore`・環境変数テンプレート）を新規作成する。

- 現状の起動方法:
  1. `cd battle-app/ && npm run server && npm run dev`（APIサーバー + Vite フロントエンド）
  2. `cd ocr_server && uvicorn app:app --host 127.0.0.1 --port 8001`（FastAPI + RapidOCR サーバー）

なお、本構成は**実機（スマートフォン・タブレット等）から安定して高速にプレイするための本番ビルド配信構成**とする。フロントエンドはイメージビルド時に `npm run build` で最適化された静的アセット (`dist/`) を生成し、`npm run preview` で配信する。

### 完了条件（Definition of Done）

1. ルート直下の `docker-compose.yml`、各 Dockerfile、`.dockerignore`、`.env.compose.example` が仕様通りに作成されていること。
2. 開発コンテナ内での検証において、`podman compose config`（または `podman-compose config`）による YAML の構文チェックおよび環境変数展開がエラーなく完了すること（※コンテナ内からの `podman compose up` やビルド実行は行わないこと）。
3. ホスト環境で `podman compose up -d --build` を実行した際に、コンテナ間通信（`battle-frontend` → `battle-server` → `ocr-server`）および SQLite・画像データの永続化が破綻しない設定になっていること。
4. 既存の `.devcontainer/` 配下のファイルや、既存の単体テスト・E2Eテスト (`npm run build`, `node test-fatigue.mjs`, `node verify-effectiveness.mjs`, `npm run test:e2e`) に一切悪影響を与えないこと。

---

## 2. 事前コード調査（実装前に必ず実行すること）

ファイルを作成する前に、以下のファイルを読み取り、設定値やディレクトリパスを確定させること。

1. **`battle-app/server/` 配下の全ファイル**（特に `battle-app/server/index.js` とその関連モジュール）
   - 確認事項:
     - SQLite (`better-sqlite3`) の DB ファイル出力パス（例: `battle-app/server/data/*.sqlite` 等）。
     - 管理者機能やスキャン機能で保存される画像・アセットの保存ディレクトリ（例: `battle-app/public/picks/` や `uploads/` 等）。
     - 参照している環境変数名とデフォルト値（`PORT`, `OCR_SERVER_URL`, `MOCK_EXTRACT` 等）。
     - `server/index.js` がリッスンしているホスト（`0.0.0.0` でリッスンしているか、または `app.listen(PORT)` で全インターフェース待受になっているか）。
2. **`ocr_server/app.py` および `ocr_server/requirements.txt`**
   - 確認事項:
     - `ORIENT_MODEL_PATH`（デフォルト: `models/frienda_orient_cls.onnx`）の存在確認。
     - `DEBUG_OCR_SAVE_IMAGES`（デフォルト有効、`ocr_server/debug_last/` へ書き出し）の扱い。
     - `/health` エンドポイント（`GET /health`）のレスポンス仕様。
3. **`battle-app/vite.config.js` および `battle-app/package.json`**
   - 確認事項:
     - `vite.config.js` の `preview.proxy` に `API_PROXY_TARGET` 環境変数による `/api` プロキシ設定が存在すること。
     - `package.json` の `"preview": "vite preview"` スクリプトにより、ビルド済み `dist/` を配信できること。

---

## 3. コンテナ構成設計（3サービス構成）

本番ビルド配信および責務分離のため、以下の **3サービス構成** をルート直下の `docker-compose.yml` に定義する。

| サービス名        | 役割                                 | ベースイメージ          | 公開ポート (Host:Container) | 内部通信 URL                |
| :---------------- | :----------------------------------- | :---------------------- | :-------------------------- | :-------------------------- |
| `ocr-server`      | Python FastAPI + ONNX + RapidOCR     | `python:3.12-slim`      | `8001:8001`                 | `http://ocr-server:8001`    |
| `battle-server`   | Node.js Express API + SQLite         | `node:22-bookworm-slim` | `3001:3001`                 | `http://battle-server:3001` |
| `battle-frontend` | Vite 本番ビルド配信 (`vite preview`) | `node:22-bookworm-slim` | `4173:4173`                 | -                           |

※ `battle-server` と `battle-frontend` は同一の Dockerfile (`dockerfiles/battle-app.Dockerfile`) を共有し、`command` のみを `docker-compose.yml` で切り替える構成とすること。
※ `vite preview` のデフォルトポートは `4173` であるため、コンテナ内ポートは `4173` とし、ホスト公開ポートは環境変数 `FRONTEND_PORT`（デフォルト `4173`、必要に応じて `.env.compose` で `5173` 等に変更可能）で制御できるようにすること。

---

## 4. 新規作成するファイル一覧と詳細仕様

既存の `.devcontainer/docker-compose.yml` および `dockerfiles/webapp.Dockerfile` は変更しないこと。以下のファイルを新規作成する。

### 4.1 `.dockerignore`（ルート直下）

ビルドコンテキストの肥大化と、`better-sqlite3` のバイナリ不整合を防ぐため、ルート直下に `.dockerignore` を作成する。

- 除外対象:
  - `.git`
  - `.devcontainer`
  - `**/node_modules`
  - `**/__pycache__`
  - `**/*.pyc`
  - `battle-app/dist`
  - `battle-app/test-results`
  - `battle-app/playwright-report`
  - `raw_images`
  - `raw_screenshots`
  - `output`
  - `.env`
  - `.env.*`（`!.env.example` および `!.env.compose.example` は残す）

### 4.2 `dockerfiles/ocr.Dockerfile`

`ocr_server` 用の Dockerfile を作成する。

- **ベースイメージ**: `FROM python:3.12-slim`
- **システムパッケージ**:
  - `opencv-python-headless` および `onnxruntime` 実行に必要な最小限の共有ライブラリ（`libglib2.0-0`, `libgomp1`, `curl`）を `apt-get` でインストールし、キャッシュを削除する。
- **Python 依存パッケージ**:
  - 作業ディレクトリを `/app` とする。
  - `ocr_server/requirements.txt` を先にコピーし、`pip install --no-cache-dir -r requirements.txt` を実行する（Docker レイヤーキャッシュ効率化）。
  - `ocr_server/` のソースコードおよび `models/frienda_orient_cls.onnx` を `/app` にコピーする。
- **起動コマンド**:
  - **重要**: コンテナ外部（`battle-server`）から接続できるよう、ホストは必ず `0.0.0.0` を指定する（元の `127.0.0.1` は使用しない）。
  - `CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8001"]`

### 4.3 `dockerfiles/battle-app.Dockerfile`

`battle-server` と `battle-frontend` で共通利用する Dockerfile を作成する。

- **ベースイメージ**: `FROM node:22-bookworm-slim`
- **システムパッケージ**:
  - `better-sqlite3` のネイティブビルドが必要になった場合に備え、`python3`, `make`, `g++`, `curl` をインストールする。
- **Node 依存パッケージと本番ビルド**:
  - 作業ディレクトリを `/app` とする。
  - `battle-app/package.json` と（存在すれば）`battle-app/package-lock.json` をコピーし、`npm install` を実行する。
  - `battle-app/` 配下のファイルを `/app` にコピーする。
  - イメージビルド時に本番用静的アセットを生成するため、`RUN npm run build` を実行し、`/app/dist` を作成しておくこと。
- **デフォルト起動コマンド**:
  - `CMD ["npm", "run", "server"]`

### 4.4 `docker-compose.yml`（ルート直下）

Podman の Compose 仕様に完全準拠するため、**トップレベルの `version:` キーは記述しない**こと。

1. **`ocr-server` サービス**:
   - `build`: `context: .`, `dockerfile: dockerfiles/ocr.Dockerfile`
   - `ports`: `"${OCR_PORT:-8001}:8001"`
   - `environment`:
     - `ORIENT_MODEL_PATH=/app/models/frienda_orient_cls.onnx`
     - `DEBUG_OCR_SAVE_IMAGES=${DEBUG_OCR_SAVE_IMAGES:-1}`
   - `volumes`:
     - `./ocr_server/debug_last:/app/debug_last`
     - `ocr_rapidocr_cache:/root/.cache`（RapidOCR 初回起動時のモデルダウンロードキャッシュ永続化用）
   - `healthcheck`:
     - `test: ["CMD", "curl", "-f", "http://127.0.0.1:8001/health"]`
     - `interval: 10s`, `timeout: 5s`, `retries: 5`, `start_period: 15s`
   - `restart: unless-stopped`

2. **`battle-server` サービス**:
   - `build`: `context: .`, `dockerfile: dockerfiles/battle-app.Dockerfile`
   - `command: npm run server`
   - `ports`: `"${SERVER_PORT:-3001}:3001"`
   - `environment`:
     - `PORT=3001`
     - `OCR_SERVER_URL=http://ocr-server:8001`（**注意**: `127.0.0.1` ではなくサービス名 `ocr-server` を指定すること）
     - `MOCK_EXTRACT=${MOCK_EXTRACT:-false}`
   - `volumes`:
     - `./battle-app/server:/app/server`
     - `./battle-app/public:/app/public`
     - `battle_node_modules:/app/node_modules`（ホスト側 `node_modules` とのバイナリ競合防止）
     - ※事前調査（セクション2）で特定した SQLite DB ディレクトリやアップロード保存先が上記マウント範囲外にある場合は、必ず名前付きボリュームまたはバインドマウントを追加すること。
   - `depends_on`:
     - `ocr-server`: `condition: service_healthy`
   - `healthcheck`:
     - `test: ["CMD", "curl", "-f", "http://127.0.0.1:3001/api/moves"]`（事前調査で `/api/health` 等があればそちらを優先）
     - `interval: 10s`, `timeout: 5s`, `retries: 5`, `start_period: 10s`
   - `restart: unless-stopped`

3. **`battle-frontend` サービス**:
   - `build`: `context: .`, `dockerfile: dockerfiles/battle-app.Dockerfile`
   - `command: npm run preview -- --host 0.0.0.0 --port 4173`
   - `ports`: `"${FRONTEND_PORT:-4173}:4173"`
   - `environment`:
     - `API_PROXY_TARGET=http://battle-server:3001`（`vite.config.js` の `preview.proxy` の転送先をコンテナ間通信用URLに上書き）
   - `volumes`:
     - `./battle-app/public:/app/public:ro`（サーバー側で動的に追加・更新されるピック画像等の静的アセットを配信に反映するため）
     - `battle_node_modules:/app/node_modules`
     - ※`src/` はイメージビルド時に `/app/dist` へコンパイル済みのためバインドマウントしないこと。コード変更時は `podman compose up -d --build` でイメージを再ビルドする運用とする。
   - `depends_on`:
     - `battle-server`: `condition: service_healthy`
   - `restart: unless-stopped`

4. **`volumes` セクション**:
   - `battle_node_modules:`
   - `ocr_rapidocr_cache:`

### 4.5 `.env.compose.example`（ルート直下）

`podman compose --env-file .env.compose up` 等で利用できる環境変数サンプルを作成する（`.gitignore` で `.env.*` が無視されるため、`.gitignore` の `!.env.example` と同様に `!.env.compose.example` を `.gitignore` に追記すること）。

```env
FRONTEND_PORT=4173
SERVER_PORT=3001
OCR_PORT=8001
MOCK_EXTRACT=false
DEBUG_OCR_SAVE_IMAGES=1
```

---

## 5. Podman 固有の注意事項（実装時チェックリスト）

1. **`127.0.0.1` / `localhost` の禁止（コンテナ間通信）**:
   - コンテナ内の `127.0.0.1` は「そのコンテナ自身」を指す。
   - `uvicorn` のバインドアドレスは必ず `--host 0.0.0.0` とする。
   - `vite preview` のバインドアドレスは必ず `--host 0.0.0.0` とする。
   - `OCR_SERVER_URL` は必ず `http://ocr-server:8001` とする。
   - `API_PROXY_TARGET` は必ず `http://battle-server:3001` とする。
2. **ネイティブモジュール (`better-sqlite3`) の保護**:
   - ホスト側の `battle-app/node_modules` をコンテナにバインドマウントすると、OS/Nodeバージョン差異により `better-sqlite3` が `ERR_DLOPEN_FAILED` で停止する。必ず名前付きボリューム `battle_node_modules:/app/node_modules` でマスクすること。
3. **SELinux 環境（Fedora / RHEL 系ホスト）での Podman 対応**:
   - バインドマウント先（`./battle-app/server`, `./battle-app/public`, `./ocr_server/debug_last` 等）にコンテナから書き込む必要があるため、必要に応じてボリューム指定の末尾オプション（例: `:z`）の要否を考慮し、書き込み権限エラーが起きない構成にする（共有マウントになる `:z` を使用する場合は複数コンテナで共有する `./battle-app/public` との整合性に注意すること）。
4. **コメント規約 (`AGENTS.md` 準拠)**:
   - 新規作成するファイルにコメントを書く場合は、「なぜその設定が必要か（Why・制約）」のみを簡潔に記述し、作業履歴や自明な説明は書かないこと。

---

## 6. 実装後の検証手順

開発コンテナ内ではネストしたコンテナの起動・ビルドは行わず、**YAML 構文・変数展開チェック (`podman compose config`) と既存コードの回帰テストまで**を実施して完了報告を行うこと。

1. **Compose 設定・変数展開チェック（コンテナ内で実行）**:

   ```bash
   # デフォルト値での構文・変数展開チェック
   podman compose config

   # .env.compose.example を読み込んだ状態での構文・変数展開チェック
   podman compose --env-file .env.compose.example config
   ```

   ※ 環境に `podman` コマンドが存在しない場合は、上記を実行しようとした結果と目視による YAML 構文・参照パス整合性の確認結果を完了報告に記載すること。
   ※ `podman compose build` や `podman compose up` はコンテナ内では実行しないこと。

2. **既存コードの回帰テスト（`battle-app/` で実行）**:

   ```bash
   cd battle-app && npm run build && node test-fatigue.mjs && node verify-effectiveness.mjs && npm run test:e2e
   ```

3. **（参考）ホスト側での実機起動手順**:
   完了報告には、ホスト側で実行する以下の確認コマンドを案内として添えること。
   - `podman compose --env-file .env.compose.example up -d --build`
   - `curl -f http://127.0.0.1:8001/health` および `curl -f http://127.0.0.1:4173/api/moves` による疎通確認
