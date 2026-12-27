# 指示書: `battle-app/public/picks` の画像アセット参照先を外部 RustFS（HTTPS）へ移行する

## 1. 目的とゴール

現在ローカルの `battle-app/public/picks/` から配信しているポケモン画像アセット（`*_front.png`, `*_back.png`, `*_mega_front.png`, `*_mega_back.png` 等）の参照先を、**外部の RustFS（S3互換オブジェクトストレージ / HTTPS接続）** へ切り替えられるようにする。

※ 画像ファイル自体の RustFS への一括アップロードは管理者 UI から手動で行うため、**アップロードスクリプトの作成および `docker-compose.yml` への RustFS コンテナ追加は行わない**。

### 完了条件

1. 環境変数 `VITE_PICKS_BASE_URL`（フロント用）および将来 API 連携用のサーバー専用変数テンプレートが `.env.example` と `.env.compose.example` に定義されている。
2. `battle-app/src/utils/basePath.js` に、`/picks/` のパスを `VITE_PICKS_BASE_URL` 配下の URL に変換する `resolvePickUrl(path)` ヘルパーが追加されている（未設定時はローカル `/picks/` にフォールバック）。
3. フロントエンドの画像参照箇所（`EntryScreen.jsx`, `roomApi.js`）が `resolvePickUrl()` を使用するように更新されている。
4. ビルド・単体テスト・E2E テストがすべて通過する。

---

## 2. 前提・制約（必読）

1. **エージェント規約（`AGENTS.md`）の遵守**:
   - コメントは History（ステップ番号や変更履歴）や自明な What を書かず、**Why（理由・制約・外部仕様）** のみ簡潔に書く。
2. **環境変数の分離ルール（セキュリティ最重要）**:
   - フロントエンド（ブラウザ）に渡すのは、画像表示用の公開ベース URL **`VITE_PICKS_BASE_URL` のみ** とする。
   - `RUSTFS_ENDPOINT` / `RUSTFS_BUCKET` / `RUSTFS_ACCESS_KEY` / `RUSTFS_SECRET_KEY` は **サーバーサイド専用** とし、**絶対に `VITE_` プレフィックスを付けない**（JS バンドルへの認証情報混入を防ぐため）。
   - 実運用ドメインや認証情報はリポジトリにコミットしない。実際の値は `.env` に配置し、`.env.example` / `.env.compose.example` にはコメントアウトまたはプレースホルダーのみ記載する。
3. **ネットワーク制約**:
   - 外部 RustFS のドメインはユーザー側で `squid` のホワイトリストに追加済み。
   - エージェント側で `squid` や `dnsmasq` の設定を変更しないこと。
4. **互換性とロールバック性の維持**:
   - `VITE_PICKS_BASE_URL` が未設定の環境（ローカル開発・E2E モックテスト等）では、従来通り `withBase("/picks/...")` にフォールバックさせること。
   - **ローカルの `battle-app/public/picks/*.png` は削除しない**（管理者 UI でのアップロード完了・表示確認後に別タスクで削除するため）。

---

## 3. 作業手順

### Step 1: 環境変数テンプレートの更新

1. **`battle-app/.env.example`** に以下を追記する。

   ```env
   # 外部 RustFS の公開ベース URL（フロントエンド用 / HTTPS・末尾スラッシュなし）
   # 未指定時はローカルの /picks/ を参照する
   # VITE_PICKS_BASE_URL=https://your-rustfs-host.example.com/poke-picks

   # サーバーサイド専用（将来 API 連携する場合のみ設定。絶対に VITE_ を付けないこと）
   # RUSTFS_ENDPOINT=https://your-rustfs-host.example.com
   # RUSTFS_BUCKET=poke-picks
   # RUSTFS_ACCESS_KEY=your_access_key
   # RUSTFS_SECRET_KEY=your_secret_key
   ```

2. **`.env.compose.example`** に以下を追記する。

   ```env
   # 外部 RustFS の公開ベース URL（フロントエンド用 / HTTPS・末尾スラッシュなし）
   # 未指定時はローカルの /picks/ を参照する
   # VITE_PICKS_BASE_URL=https://your-rustfs-host.example.com/poke-picks

   # サーバーサイド専用（将来 API 連携する場合のみ設定。絶対に VITE_ を付けないこと）
   # RUSTFS_ENDPOINT=https://your-rustfs-host.example.com
   # RUSTFS_BUCKET=poke-picks
   # RUSTFS_ACCESS_KEY=your_access_key
   # RUSTFS_SECRET_KEY=your_secret_key
   ```

---

### Step 2: URL 解決ヘルパー `resolvePickUrl` の追加

`battle-app/src/utils/basePath.js` の既存 `withBase()` は変更せず、新たに `resolvePickUrl(path)` を追記する。

```js
export function resolvePickUrl(path) {
  if (typeof path !== "string" || path === "") return path;
  if (/^(https?:|data:|blob:|\/\/)/.test(path)) return path;
  const picksBase = (import.meta.env.VITE_PICKS_BASE_URL || "").replace(
    /\/+$/,
    "",
  );
  if (picksBase && path.startsWith("/picks/")) {
    return `${picksBase}/${path.slice("/picks/".length)}`;
  }
  return withBase(path);
}
```

- **Why**:
  - `VITE_PICKS_BASE_URL` 未設定時は従来通り `withBase()` でローカル配信を参照し、E2E テストやローカル環境を壊さないため。
  - すでに `https://` 等で始まる絶対 URL が渡された場合は二重変換せずそのまま返すため。

---

### Step 3: フロントエンドの画像 URL 参照箇所の更新

以下の 2 ファイルで、ポケモンのスプライト画像 URL に `withBase(...)` を適用している箇所を `resolvePickUrl(...)` に置き換える。

1. **`battle-app/src/components/EntryScreen.jsx`**
   - `import { resolvePickUrl } from "../utils/basePath.js";` に変更する（`withBase` が他で使われていなければ削除）。
   - `MASTER` 配列生成時の `sprites.front` / `sprites.back` を `resolvePickUrl(...)` に変更する。
   - `handleCameraCapture` 内の `resolvedPokemon.sprites.front` / `back` を `resolvePickUrl(...)` に変更する。

2. **`battle-app/src/utils/roomApi.js`**
   - `import { resolvePickUrl } from "./basePath.js";` に変更する（`withBase` は `API_BASE` で使用中のため両方 import する）。
   - `normalizePokemonSprites(p)` 内の以下をすべて `resolvePickUrl(...)` に変更する。
     - `p.sprites.front` / `p.sprites.back`
     - `p.megaForm.sprites.front` / `p.megaForm.sprites.back`
     - `p.gimmickSprites.front` / `p.gimmickSprites.back`

---

### Step 4: その他の `/picks/` 直接参照の確認

- リポジトリ全体で `grep -rn "/picks/" battle-app/src/` を実行し、`pokemonMaster.js` 以外に `/picks/` を直接 `<img src="...">` 等へ渡している箇所がないか確認する。
- `pokemonMaster.js` および DB（`pokemon.sqlite`）に保存する値は **相対パス `/picks/xxx.png` のまま維持** する（将来バケット名やドメインが変わっても DB を書き換えずに済むため）。

---

## 4. 検証手順（完了前に必ず実行）

```bash
cd battle-app

# 1. 本番ビルド（未指定時: ローカル /picks/ フォールバック）
npm run build

# 2. 本番ビルド（VITE_PICKS_BASE_URL 指定時: 外部 HTTPS 参照）
VITE_PICKS_BASE_URL=https://example.com/poke-picks npm run build

# 3. 単体テスト
node verify-unit.mjs
node test-fatigue.mjs
node verify-effectiveness.mjs

# 4. E2E テスト
npm run test:e2e
```

---

## 5. 完了報告に含める内容

1. 変更したファイルの一覧と変更概要。
2. `grep -rn "/picks/" battle-app/src/` の確認結果（想定外の直参照がないか）。
3. 検証コマンド（ビルド 2 パターン・単体テスト・E2E テスト）の結果。
4. 申し送り事項：管理者 UI から `battle-app/public/picks/*.png` を RustFS へアップロードし、実環境で `VITE_PICKS_BASE_URL` を設定して表示確認が完了した後に、ローカルの `battle-app/public/picks/*.png` の削除を別タスクで検討する。
