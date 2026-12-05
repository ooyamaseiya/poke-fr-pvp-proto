# 実装指示書: ピック画像・立ち絵スプライトの一括準備スクリプト (`prepare_picks.py`)

## 1. 目的

ポケモンごとに3枚の元画像（表裏合体 `.webp` ＋ 前姿スクショ ＋ 後ろ姿スクショ）をフォルダに入れておくだけで、以下を自動実行するバッチスクリプト `prepare_picks.py` をリポジトリルートに新規作成する。

1. 表裏合体 `.webp` から **裏面ピックのみを自動切り出し** して PNG 化
2. 切り出した裏面画像から **`pickCode`（例: `3-2-001`）を自動取得**（`ocr_server` の `/ocr-upright` を利用）
3. 前・後ろのスクショ2枚から、既存 `build_sprites.py` のパイプラインを使って **72×72 ドット絵スプライト** を生成
4. 既存の管理画面（`battle-app/server/public/admin.html`）の自動検出ルールに合わせ、`battle-app/public/picks/` へ `<pickCode>_front.png` / `<pickCode>_back.png` / `<pickCode>_pick_back.png` として出力

---

## 2. 事前確認（コード変更前に必ず実行すること）

1. `build_sprites.py` を読み込み、`crop_ui`, `remove_background`, `trim_and_square`, `dotify` の関数シグネチャと引数仕様を確認する。
2. `ocr_server/app.py` の `POST /ocr-upright` のリクエスト形式（`multipart/form-data`, フィールド名 `image`）とレスポンス形式（`{ "texts": [{ "text": ..., "score": ..., "lang": ... }] }`）を確認する。
3. `battle-app/server/index.js` の `findPickImages` が期待するファイル名形式（`<pickCode>_front.png`, `<pickCode>_back.png`）を確認する。

---

## 3. 入出力仕様

### 入力ディレクトリ構造

```text
raw_images/
  ├── 1/
  │   ├── 3-2-001_kira.webp        # ピック表裏画像（拡張子 .webp）
  │   ├── Screenshot_001.png       # 1枚目: 前姿スクショ（front）
  │   └── Screenshot_002.png       # 2枚目: 後ろ姿スクショ（back）
  ├── 2/
  │   └── ...
```

- サブディレクトリ名は任意（`1`, `2`, `3` や UUID 等）。自然順または名前順でソートして処理する。
- 各サブディレクトリ内のファイル分類ルール：
  - **ピック画像**: 拡張子が `.webp`（大文字小文字不問）のファイル（1枚）
  - **スクショ画像**: `.webp` 以外の画像ファイル（`.png`, `.jpg`, `.jpeg`）。**ファイル名の昇順**でソートし、**1枚目＝`front`、2枚目＝`back`** として扱う。
  - `.webp` が見つからない、またはスクショが2枚未満のフォルダは警告ログを出してスキップする（処理全体を止めない）。

### 出力ディレクトリ・ファイル名

出力先デフォルト: `battle-app/public/picks/`

| 出力ファイル名             | 内容                                              | 用途                                         |
| :------------------------- | :------------------------------------------------ | :------------------------------------------- |
| `<pickCode>_front.png`     | 72×72 ドット絵（RGBA PNG）                        | バトル画面・管理画面の自動検出用             |
| `<pickCode>_back.png`      | 72×72 ドット絵（RGBA PNG）                        | バトル画面・管理画面の自動検出用             |
| `<pickCode>_pick_back.png` | 裏面ピックのみを切り出した正立 PNG（RGB・白背景） | 管理画面の「スペック自動取得」アップロード用 |

---

## 4. 実装詳細 (`prepare_picks.py`)

### Step 1: 裏面ピックの2段階クロップ関数 `extract_pick_back(webp_path)`

スーパートレジャーのキラキラ枠の有無で画像全体の縦横比が変わっても安定して切り出せるよう、以下の2段階クロップを実装する。

1. Pillow (`Image.open(webp_path).convert("RGBA")`) で画像を開く。幅 `w`、高さ `h` を取得。
2. **第1段階（粗切り）**: 下半分 `img.crop((0, int(h * 0.50), w, h))` を切り出す。
3. **第2段階（バウンディングボックス自動検出）**:
   - NumPy 配列に変換し、対象ピクセルマスクを作成する：
     - 透過画像（`alpha < 255` のピクセルが存在する場合）: `alpha > 10` を対象とする。
     - 不透明画像（白背景など）: `(r < 245) | (g < 245) | (b < 245)` を対象とする。
   - マスクの最小・最大 `(x0, y0, x1, y1)` を求め、上下左右に `8px` の余白（パディング）を付けてクリッピングする（画像範囲外に出ないよう `0` 〜 `幅/高さ` でクランプ）。
   - もしマスクが空の場合は、フォールバック固定比率 `(int(w * 0.27), int(h * 0.52), int(w * 0.73), h)` で元画像から切り出す。
4. **白背景合成**: OCR の精度を安定させるため、透過部分がある場合は白背景 `(255, 255, 255)` の RGB 画像にアルファ合成して返す。

### Step 2: `pickCode` の自動取得関数 `resolve_pick_code(pick_back_img, webp_path, ocr_url, folder_name)`

以下の優先順位で `pickCode` を決定する。正規表現は `r"\b(\d+-\d+-\d{2,3})\b"` を使用する。

1. **OCR サーバーへの問い合わせ（最優先）**:
   - `pick_back_img` をメモリ上で PNG バイト列に変換し、Python 標準ライブラリ `urllib.request`（`ocr_server/test_extract.py` の `build_multipart` と同じ方式）で `POST <ocr_url>`（デフォルト `http://127.0.0.1:8001/ocr-upright`）へ送信する（タイムアウト 15 秒）。
   - レスポンス JSON の `texts` 配列内の各 `text` から正規表現で `pickCode` を探す。
   - OCR サーバーに接続できない・エラーになった場合は例外をキャッチして警告ログを出し、次のフォールバックへ進む。
2. **元ファイル名からのフォールバック**:
   - `webp_path.name` から正規表現 `r"(\d+-\d+-\d{2,3})"` を探す（例: `3-2-001_kira.webp` → `3-2-001`）。
3. **最終フォールバック**:
   - 上記いずれも取得できなかった場合は `f"unknown_{folder_name}"` とし、処理終了時のサマリーで「pickCode 取得失敗」として一覧表示する。

### Step 3: スクショ2枚のドット絵化

- `build_sprites.py` から `crop_ui`, `remove_background`, `trim_and_square`, `dotify` をインポートして再利用する（処理ロジックを重複実装しないこと）。
- 1枚目スクショを `view="front"`、2枚目スクショを `view="back"` として順番に `crop_ui → remove_background → trim_and_square → dotify` を適用し、`<pickCode>_front.png` / `<pickCode>_back.png` として保存する。

### Step 4: 増分処理（スキップ）と CLI オプション

`argparse` で以下のオプションを用意する。

- `--input-dir`: 入力ルートディレクトリ（デフォルト: `raw_images`）
- `--output-dir`: 出力ディレクトリ（デフォルト: `battle-app/public/picks`）
- `--ocr-url`: OCR エンドポイント URL（デフォルト: `http://127.0.0.1:8001/ocr-upright`）
- `--test`: 最初の 1 フォルダのみ処理して終了（動作確認・切り出しチェック用）
- `--force`: 出力先ファイル（`<pickCode>_front.png`, `<pickCode>_back.png`, `<pickCode>_pick_back.png` の3つすべて）が既に存在する場合でも上書き再生成する（デフォルトは3つ揃っていればスキップ）

### Step 5: 実行ログ・サマリー出力

全フォルダ処理後に以下を標準出力へ表示する。

- 処理成功件数 / スキップ件数 / エラー・警告件数
- `unknown_` フォールバックになったフォルダの一覧（該当がある場合）

---

## 5. 制約事項・禁止事項

- 既存の `build_sprites.py`、`ocr_server/app.py`、`battle-app/server/public/admin.html` は変更しないこと。
- 新しい Python パッケージは追加しないこと（既存の `Pillow`, `numpy`, `rembg`, `scipy` および Python 標準ライブラリのみ使用）。
- `.gitignore` や `.repomixignore` に `raw_images/` が含まれていない場合は、必要に応じてユーザーへ案内するか、コード変更範囲を `prepare_picks.py` の新規作成のみに留めること。

---

## 6. 完了条件・検証手順

1. `python3 prepare_picks.py --help` がエラーなくヘルプを表示すること。
2. `python3 -m py_compile prepare_picks.py` で構文エラーがないこと。
3. テスト用の一時フォルダ（`raw_images` 配下など）がある場合、`python3 prepare_picks.py --test` を実行して `battle-app/public/picks/` に3ファイル（`_front.png`, `_back.png`, `_pick_back.png`）が正しく生成されることを確認すること。
