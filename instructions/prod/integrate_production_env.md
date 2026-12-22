# 指示書：`poke-fr-pvp` のサブパス配信（`/poke-fr-pvp/`）対応

## 1. 目的

`https://repo.tailbb0c25.ts.net/poke-fr-pvp/` 配下で配信されている `battle-app` フロントエンドから発生する、ルート絶対パス由来の 404 / 405 エラーをすべて解消する。

具体的には、ビルド時バンドル対象（`/assets/...`）だけでなく、ソースコード・テンプレート・設定等に含まれる `/bgm/...`・`/api/...`・その他 `public/` 配下ファイルへの参照を `/poke-fr-pvp/` 配下で正しく動作させ、かつバックエンド（`battle-server`）側の既存エンドポイント（`/api/...`）を壊さずに中継できるようにする。

---

## 2. 環境構成

### リバースプロキシ（Caddy）

ホスト上で以下のルーティングが動いている。

```caddy
repo.tailbb0c25.ts.net {
    tls internal

    redir /poke-fr-pvp /poke-fr-pvp/ 308
    handle /poke-fr-pvp/* {
        reverse_proxy 127.0.0.1:4173
    }

    handle {
        reverse_proxy 127.0.0.1:3000
    }
}
```

- `/poke-fr-pvp/*` → `127.0.0.1:4173`（`battle-frontend` コンテナ / `vite preview`）
- それ以外すべて → `127.0.0.1:3000`（リポジトリサーバー）

### コンテナ構成（rootless Podman Compose / Ansible でデプロイ）

- `ocr-server`: ポート `8001`
- `battle-server`: ポート `3001`（`npm run server`）。`./battle-app/server:/app/server:z` と `./battle-app/public:/app/public:z` をマウント
- `battle-frontend`: ポート `4173`（`npm run preview -- --host 0.0.0.0 --port 4173`）。環境変数 `API_PROXY_TARGET=http://battle-server:3001`。`./battle-app/public:/app/public:ro,z` と `battle_node_modules:/app/node_modules` をマウント（`vite.config.js` や `src/`・`dist/` はイメージ内にビルドされる）
- `.dockerignore` で `battle-app/dist` は除外されているため、ビルドはコンテナイメージ作成時に実行される
- `battle-app/vite.config.js` では `onnxruntime-web` の WASM が `optimizeDeps.exclude` に設定されている

---

## 3. ここまでの経緯と現在のエラー

1. **解消済み：`Blocked request. This host ("repo.tailbb0c25.ts.net") is not allowed.`**
   - `vite.config.js` の `preview.allowedHosts` に `"repo.tailbb0c25.ts.net"` は記載済みだったが、Ansible Playbook 側でイメージ再ビルド・コンテナ再作成がスキップされていた。
   - Playbook を毎回 `build` → `down` → `up -d`（`-e force_rebuild=true` で `--no-cache` 切替可）する形へ修正し、`force_rebuild` 実行で解消した。

2. **解消済み：`https://repo.tailbb0c25.ts.net/assets/index-ByGuYTnn.js` が 404**
   - Vite のデフォルト `base: "/"` により `index.html` がルート絶対パス `/assets/...` を参照し、Caddy がポート `3000` のリポジトリサーバーへ流していた。
   - `vite.config.js` に `base: "/poke-fr-pvp/"` を追加して改善した。

3. **現在発生中のエラー**
   - `https://repo.tailbb0c25.ts.net/bgm/title.mp3` → **404**
   - `https://repo.tailbb0c25.ts.net/api/rooms/` → **405**

4. **原因**
   - Vite の `base` が自動で書き換えるのは主にバンドルされる JS/CSS や `index.html` 内の参照のみ。
   - コード中に文字列として直書きされた `/bgm/...` や `/api/...` はそのままルート宛になり、Caddy のデフォルト `handle`（ポート `3000` のリポジトリサーバー）へ流れている。`/api/rooms/` が 404 ではなく 405 なのは、リポジトリサーバー自身の `/api/...` ルートに誤って到達しているため。
   - ポート分けによる回避はホスト側 iptables 管理の手間が増えるため不採用とし、**サブパス `/poke-fr-pvp/` 運用のままソースコード側で対応する**方針に決定した。

---

## 4. 変更してはいけない範囲（制約）

- `Caddyfile` は変更しないこと（`/assets/*` や `/api/*` を Caddy で横取りするとポート `3000` のリポジトリサーバーと衝突するため禁止）。
- ホストの iptables / ファイアウォール設定、Ansible Playbook、Compose ファイル、`Dockerfile`、`.dockerignore` は、明確な不具合を発見しない限り変更しないこと。
- `battle-server` 側の Express ルート定義（`/api/...`）は変更しないこと（Vite の `proxy.rewrite` で吸収する）。
- 既存の `preview.allowedHosts: ["repo.tailbb0c25.ts.net"]` と `optimizeDeps.exclude: ["onnxruntime-web"]` は維持すること。
- 関連のないリファクタリングや大規模フォーマット変更は行わず、最小限の差分で修正すること。

---

## 5. 作業手順

### Step 1：現状調査（推測せず実際に検索して洗い出す）

以下のファイル・ディレクトリを確認し、ルート相対パス（`/` 始まり）を参照している箇所を**すべて**リストアップする。

1. `battle-app/vite.config.js` の現在の内容を確認する（`base` の有無・`proxy` の状態）。
2. `battle-app/public/` 配下のディレクトリ・ファイル構成を確認する（`bgm/` 以外に画像・音声・ONNX モデル・WASM・JSON 等があるか）。
3. `battle-app/src/`、`battle-app/index.html`、CSS ファイル、`battle-app/public/` 内テキストファイル（`manifest` 等）を対象に、以下のようなルート相対パス参照を検索する（シングルクォート・ダブルクォート・テンプレートリテラルのすべて）。
   - `fetch(...)` / `axios` / `EventSource` / `WebSocket` の `/api/...` や `/...`
   - `"/bgm/..."` や `public/` 配下のディレクトリ名を `/` 始まりで参照している箇所（`new Audio`, `<img>`, `<audio>`, `<video>`, `<link>`, `<script>`, `new URL`, CSS の `url("/...")`）
   - `onnxruntime-web` の `wasmPaths` や ONNX モデルファイルの読み込みパス
   - SPA ルーターの `basename`、`window.location.href` / `window.location.pathname`、`history.pushState` / リダイレクト処理
4. `battle-app/server/` を確認し、API レスポンスや生成データの中にフロントへ返すルート相対 URL（例：`"/uploads/..."` や `"/..."`）がないかチェックする。
5. `battle-app/package.json` の `scripts` と `dockerfiles/battle-app.Dockerfile` を読み、ビルドコマンドと成果物の配置方法を確認する（読み取りのみ）。

### Step 2：`battle-app/vite.config.js` の修正

1. `const BASE_PATH = "/poke-fr-pvp/";` を定義し、`base: BASE_PATH` を設定する（末尾のスラッシュ必須）。
2. `server.proxy` と `preview.proxy` の両方に `"/poke-fr-pvp/api"` を追加し、`rewrite` で先頭の `/poke-fr-pvp` を剥がして `battle-server`（`/api/...`）へ転送する。既存の `"/api"` 設定も互換性のために残して構わない。

```js
const BASE_PATH = "/poke-fr-pvp/";

// server.proxy / preview.proxy 共通の定義例
const proxyConfig = {
  "/poke-fr-pvp/api": {
    target: API_PROXY_TARGET,
    changeOrigin: true,
    rewrite: (path) => path.replace(/^\/poke-fr-pvp/, ""),
  },
  "/api": {
    target: API_PROXY_TARGET,
    changeOrigin: true,
  },
};
```

3. Step 1 で WebSocket 通信や `/api` 以外のバックエンドプロキシ対象が見つかった場合は、`ws: true` や該当プレフィックスの `/poke-fr-pvp/<prefix>` ルールも同様に追加する。
4. `preview.allowedHosts: ["repo.tailbb0c25.ts.net"]` は必ず維持する（必要なら `server.allowedHosts` にも同じ値を設定してよい）。

### Step 3：フロントエンド（および必要時のみサーバーレスポンス）のパス修正

1. 各地へ `"/poke-fr-pvp/"` をハードコードせず、Vite が提供する **`import.meta.env.BASE_URL`**（`base: "/poke-fr-pvp/"` の場合は末尾 `/` 付きの `"/poke-fr-pvp/"`）を使う。
2. 二重スラッシュ（`//`）や外部 URL 誤変換を防ぐため、既存の同様のユーティリティが無ければ小さな共通ヘルパーを作成して統一する（例：`battle-app/src/utils/basePath.js` 等、プロジェクトの規約に合わせる）。

````js
// 例: 外部URL (http/https/data/blob) はそのまま返し、ルート相対パスのみ BASE_URL 配下に解決する
export function withBase(path) {
  if (/^(https?:|data:|blob:|\/\/)/.test(path)) {
    return path;
  }
  const base = import.meta.env.BASE_URL; // 末尾 "/" 付き
  return `${base}${path.replace(/^\/+/, "")}`; } ```  3. Step 1 で洗い出した箇所を修正する。 - API 呼び出し：`/api/...` → `withBase("/api/...")`（テンプレートリテラル `` `/api/rooms/${id}` `` 等も漏れなく変換）
   - 静的アセット：`/bgm/title.mp3` など `public/` 配下の参照 → `withBase("/bgm/title.mp3")` 等
   - `index.html`：ルート相対パスがあれば `%BASE_URL%...` に変更（相対パスで問題ないものは適宜合わせる）
   - CSS の `url("/...")`：`public/` 配下のルート相対パスが変換されずに残る場合は修正する（JS 側でのスタイル適用や相対パス化など、`dist/assets/*.css` の出力で確認する）
   - `onnxruntime-web` の WASM / モデルパス：該当があれば `withBase(...)` で解決する
   - SPA ルーター：使用している場合は `basename={import.meta.env.BASE_URL}` 等を設定する（末尾 `/` の扱いはルーターの仕様に合わせる）
   - サーバーが返却する画像・ファイル等のルート相対 URL が Step 1 で見つかった場合：バックエンドの API ルート定義（`/api/...`）は変更せず、フロントで受け取って描画・取得する箇所に `withBase(...)` を適用する（または影響範囲が最小になる方法で統一し、理由を報告する）

### Step 4：検証
変更後、以下を実行して問題がないことを確認する。

1. **残存チェック**：`battle-app/src/` と `battle-app/index.html` を再検索し、`/api/`・`/bgm/`・`public/` 内ディレクトリへの未変換ルート相対パスが残っていないことを確認する。
2. **ビルド確認**：`battle-app/` で `npm run build` を実行し、成功することを確認する。
3. **ビルド成果物チェック**：
   - `battle-app/dist/index.html` のスクリプト・スタイル参照が `/poke-fr-pvp/assets/...` になっていること
   - `battle-app/dist/assets/*.js`・`*.css` に未変換の `"/bgm/"` や `"/api/"`（ルート相対の呼び出し文字列）が残っていないこと（`rewrite` 用やコメント等は除く）
   - `battle-app/dist/bgm/title.mp3` が存在すること
4. **ローカル preview 確認（実行可能な場合）**：`npm run preview` を一時起動し、以下を確認後にプロセスを終了する。
   - `GET http://127.0.0.1:4173/poke-fr-pvp/` → `200`
   - `GET http://127.0.0.1:4173/poke-fr-pvp/bgm/title.mp3` → `200`
   - （`battle-server` なしで試せる場合はプロキシ先の疎通エラーが起きること＝`/poke-fr-pvp/api/...` がプロキシ対象にマッチしていることの確認で可）
5. **既存テスト・Lint**：`battle-app/package.json` に定義されているテストや lint スクリプトがあれば実行する（実行しなかったものは理由を記載）。

---

## 6. 完了時の報告内容

作業終了後、以下を簡潔に報告すること。

1. 変更したファイル一覧と変更内容の要約
2. Step 1 で検出したルート相対パスの一覧（修正済み／意図的に残した箇所とその理由）
3. `npm run build`・成果物チェック・残存チェック・テスト/lint の実行結果
4. サーバー側デプロイ時や動作確認時にユーザーが気をつけるべき点（該当があれば）
````
