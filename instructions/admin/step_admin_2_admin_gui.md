# 指示書：Step Admin-2 管理者コンソール GUI（`/admin`）の実装

あなたはフルスタックエンジニアです。
Step Admin-1 で作成した管理用 API（`/api/admin/...`）をブラウザから GUI 操作できる、**独立した管理者コンソール画面（`http://localhost:3001/admin`）**を実装してください。

## 0. 最重要ルール（スコープ厳守・既存アプリ保護）

既存のゲーム画面や対戦ロジック、DB ロジックを絶対に壊さないため、以下を厳守してください。

- **既存フロントエンド・DB・OCR サーバーの編集禁止：** `src/` 配下、`server/db/` 配下、`ocr_server/` 配下、`vite.config.js`、`package.json` は**一切編集しないでください**。
- **新規パッケージのインストール禁止：** 管理画面はビルド不要の純粋な HTML / CSS / Vanilla JavaScript のみで実装してください。
- **作成・更新対象ファイル（2ファイルのみ）：**
  1. 【新規】`server/public/admin.html`（HTML / CSS / JS を 1 ファイルに完結させる）
  2. 【更新】`server/index.js`（`GET /admin` で `server/public/admin.html` を配信するルートを数行追記するのみ）

---

## 1. `server/index.js` の更新（配信ルート追加のみ）

既存のエンドポイントや設定は一切変更せず、以下のルートだけを追記してください。
※既存の `server/index.js` のモジュール形式（ESM / CJS）および `path` の使い方に必ず合わせること（ESM の場合は `fileURLToPath(import.meta.url)` で `__dirname` を取得）。

```javascript
app.get("/admin", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "admin.html"));
});
```

---

## 2. `server/public/admin.html` の実装仕様

PC・タブレットのブラウザで使いやすい、清潔で視認性の高い 2 カラム（画面幅が狭い場合は縦 1 カラム）の管理画面を 1 ファイルで作成してください。

### 全体レイアウト

- **ヘッダー：**
  - タイトル：`フレンダピック DB 管理者コンソール`
  - 右側に登録件数バッジ（例：`登録件数: 12 件`）と「一覧を再読み込み」ボタン。
- **通知バー（メッセージエリア）：**
  - 登録成功・削除成功・OCR 取得完了・エラー等のフィードバックを表示するエリア（成功は緑系、エラーは赤系で視認しやすく表示）。

### パネル①：ピック登録・編集エリア（左側）

#### A. 正立画像からスペック自動取得（任意）

- 見出し：`1. ピック画像から自動取得（正立画像）`
- `<input type="file" accept="image/*" id="pickImageInput">` を配置。
- 画像が選択されたら、`FileReader` または `URL.createObjectURL` で小さなプレビュー画像（最大高さ `180px` 程度）を表示する。
- **「スペックを自動取得」ボタン：**
  - 画像未選択時はエラーメッセージを出して送信しない。
  - 押下中はボタンを `disabled` にして `解析中...` と表示する。
  - `FormData`（フィールド名 `'image'`）で `POST /api/admin/analyze-pick` へ送信する。
  - **成功時：**
    - レスポンスの `suggested`（`name`, `maxHp`, `spd`, `moveName`）を下の入力フォームへ自動セットする（`null` / `undefined` の項目は空欄またはデフォルト値を維持）。
    - レスポンスの `rawTexts` 配列を「OCR 読み取り結果（目視確認用）」ボックスに一覧表示する（各テキストと `score` を表示）。
    - 通知バーに `自動取得が完了しました。値を目視で確認して「DBに登録」を押してください。` と表示する。
  - **失敗時（OCR サーバー未起動の 503 等）：**
    - サーバーからのエラーメッセージを通知バーに表示し、そのまま下のフォームから手動入力・登録できるようにする。

#### B. スペック確認・手動登録フォーム

画像を使わず最初からここへ入力して**完全手動登録**することも、自動取得の結果を目視修正して登録することもできる共通フォーム。

- 現在のモード表示バッジ：`新規登録モード` または `編集中（ID: xxx）`
- 入力フィールド一覧：
  1. **ID（任意）：** `<input type="text" id="fieldId" placeholder="空欄なら自動生成">`
     - ※編集中は対象レコードの `id` が入る。
  2. **ポケモン名（必須）：** `<input type="text" id="fieldName" required placeholder="例: リザードン">`
  3. **HP（必須）：** `<input type="number" id="fieldMaxHp" required min="1" placeholder="例: 160">`
  4. **すばやさ段階（任意・初期値 3）：** `<input type="number" id="fieldSpd" min="1" max="10" value="3">`
  5. **技名（任意）：** `<input type="text" id="fieldMoveName" placeholder="例: だいもんじ">`
  6. **スプライトURL・正面（任意）：** `<input type="text" id="fieldSpriteFront" placeholder="任意">`
  7. **スプライトURL・背面（任意）：** `<input type="text" id="fieldSpriteBack" placeholder="任意">`
- アクションボタン（2つ）：
  1. **`DBに登録 / 更新`**（メインボタン・`type="submit"`）：
     - `POST /api/admin/pokemons` に JSON で `{ id, name, maxHp: Number(...), spd: Number(...), moveName, spriteFront, spriteBack }` を送信する（`id` が空文字の場合は送信しないか `undefined` にして自動生成させる）。
     - 成功時：成功メッセージを表示し、フォームを初期状態にクリアして、右側のDB一覧を再読み込みする。
  2. **`フォームをクリア（新規へ）`**（サブボタン・`type="button"`）：
     - 入力内容・画像プレビュー・OCR生テキスト表示・編集中状態をすべてリセットする。

### パネル②：登録済みポケモン DB 一覧（右側）

- 見出し：`2. 登録済みポケモン一覧`
- 簡易絞り込み入力欄（`<input type="text" id="searchInput" placeholder="名前・技名・IDで絞り込み...">`）：入力に合わせて一覧をリアルタイムにフィルタリングする。
- テーブル表示（スクロール可能）：
  - 列：`ID` / `名前` / `HP` / `すばやさ` / `技名` / `操作`
  - 各行の「操作」列に2つのボタンを配置：
    1. **`編集`**：クリックすると、そのポケモンの全項目を左側のフォームに読み込み、`編集中` モードにする（フォーム上部へスムーズスクロールすると親切）。
    2. **`削除`**：クリックすると `window.confirm(\`${p.name}（${p.id}）を削除しますか？\`)`で確認し、OK なら`DELETE /api/admin/pokemons/${encodeURIComponent(p.id)}` を実行して一覧を再読み込みする。
- XSS 防止のため、テーブル描画や OCR 生テキスト表示では `textContent` または適切な HTML エスケープ関数を使用すること。

---

## 3. 実行・確認手順

1. `server/public/admin.html` を作成し、`server/index.js` に `GET /admin` ルートを追記する。
2. `src/`、`server/db/`、`ocr_server/` などの既存ファイルが変更されていないことを確認する。
3. `npm run server` で Express サーバーを起動し、以下を確認した上で完了報告を行うこと：
   - `GET http://localhost:3001/admin` が `200 OK` で HTML を返すこと。
   - `server/public/admin.html` 内の JavaScript に構文エラーがないこと。
   - `GET /api/admin/pokemons`、`POST /api/admin/pokemons`、`DELETE /api/admin/pokemons/:id` と整合するパス・JSON キーで実装されていること。
