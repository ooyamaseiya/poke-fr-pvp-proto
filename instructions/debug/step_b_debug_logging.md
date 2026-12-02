# 指示書：切り分け用詳細ロギング＆最新デバッグ画像保存の実装

あなたは Python（FastAPI）および Node.js（Express）のバックエンドエンジニアです。
現在、カメラから送信されたピック画像に対して「ポケモンが みつかりませんでした」となる原因（画質・ピンボケ・回転ミス・OCR 読み取り不足・DB 照合スコア不足のどれか）を即座に特定できるよう、**Python OCR サーバーと Express 側に診断用の詳細ロギングおよび最新画像のデバッグ保存機能**を追加してください。

## 0. 最重要ルール（スコープ厳守・既存機能保護）

すでに動作している画面・API レスポンス形式を壊さないため、以下を厳守してください。

- **編集対象ファイル（3ファイルのみ）：**
  1. `ocr_server/app.py`
  2. `server/db/pokemonDb.js`
  3. `server/index.js`
- **編集禁止ファイル：** `src/` 配下、`server/public/`、`server/services/`、`package.json`、`vite.config.js` は**一切編集しないでください**。
- **API レスポンスの後方互換維持：** `POST /extract` および `POST /api/recognize-pick` のレスポンス JSON 構造は一切変更しないでください（ログ出力とデバッグ画像保存のみ追加）。
- **新規パッケージのインストール禁止：** 標準ライブラリおよび既存の `cv2` のみを使用してください。

---

## 1. Python OCR サーバー側の更新（`ocr_server/app.py`）

### ① 最新デバッグ画像の保存ヘルパー追加

- 保存先ディレクトリ：`ocr_server/debug_last/`（`app.py` からの相対パスで解決し、存在しなければ自動作成）。
- 環境変数 `DEBUG_OCR_SAVE_IMAGES` が `"0"` または `"false"` でない限り有効（デフォルト有効）。
- `POST /extract` の処理内で、以下の 2 枚を毎回同じファイル名で上書き保存する（保存時のエラーで本処理が落ちないよう `try / except` で囲むこと）：
  1. `ocr_server/debug_last/last_input.jpg`（受信・デコード直後の元画像）
  2. `ocr_server/debug_last/last_upright.jpg`（Stage 1 で向き補正し、最終的に採用された正立画像）

### ② `POST /extract` の詳細コンソールログ出力

リクエストごとに、以下の情報を見やすく 1 ブロックで標準出力（`print(..., flush=True)` または `logger.info`）に出力してください。

```text
================ [OCR /extract] ================
Input image: 640x480 (45120 bytes)
Orientation: predicted_class=1, confidence=0.9420, fallback_used=False
  probs: [0.012, 0.942, 0.031, 0.015]
Saved debug images: ocr_server/debug_last/last_input.jpg, last_upright.jpg
Extracted texts (3 items):
  - [jp:0.9600] "トゲチック"
  - [jp:0.8900] "ようせいのかぜ"
  - [en:0.9900] "102"
================================================
```

- ※抽出件数が 0 件の場合は `Extracted texts (0 items): (none)` と明記すること。

---

## 2. Express 側（DB 複合ファジー検索）の更新（`server/db/pokemonDb.js`）

`estimatePokemonFromOcrTexts(texts, options = {})` 内に、スコアリングの途中経過と**上位 3 件の候補内訳**を出力する診断ログを追加してください。

- **ログ出力条件：** `options.debugLog !== false`（デフォルトで出力。環境変数 `DEBUG_OCR_LOG === 'false'` のときのみ抑止）。
- **スコアリングの集計：**
  - 全ポケモンのスコアを計算する際、1 位だけでなく `{ pokemon, confidence, nameScore, moveScore, hpScore }` を配列に保持し、`confidence` 降順でソートして**上位 3 件（`top3`）**を取得する。
- **出力フォーマット例：**
  ```text
  -------- [DB Fuzzy Search] --------
  Input texts (3): [jp] "トゲチツク", [jp] "ようせいのかせ", [en] "102"
  Number candidates: [102]
  Top 3 matches (threshold=0.45):
    #1 トゲチック (id=togetic): total=0.410 (name=0.210, move=0.000, hp=0.200)
    #2 ピカチュウ (id=pikachu): total=0.120 (name=0.120, move=0.000, hp=0.000)
    #3 リザードン (id=charizard): total=0.050 (name=0.050, move=0.000, hp=0.000)
  Result: NOT MATCHED (best=0.410 < threshold=0.45)
  -----------------------------------
  ```

  - ※しきい値以上の場合は `Result: MATCHED -> トゲチック (confidence=0.920)` のように出力する。
- **戻り値の維持：** 既存の戻り値（一致時は `{ pokemon, confidence, matchedDetails }`、不一致時は `null`）は一切変更しないこと。

---

## 3. Express 側（API エンドポイント）の更新（`server/index.js`）

`POST /api/recognize-pick` 内に、リクエスト開始〜結果確定までの簡潔なサマリーログを追加してください。

- 受信時：`[recognize-pick] received image (${req.file.size} bytes, ${req.file.mimetype})`
- Python 応答後：`[recognize-pick] ocr done: texts=${extracted.texts.length}, orient=${JSON.stringify(extracted.orientation)}`
- 照合完了後：`[recognize-pick] matched=${matched ? `${matched.pokemon.name} (${matched.confidence})` : 'null'}`

---

## 4. 実行・確認手順

1. `ocr_server/app.py`、`server/db/pokemonDb.js`、`server/index.js` を更新する。
2. 編集禁止ファイル（`src/`、`server/public/` 等）が変更されていないことを確認する。
3. 以下をターミナルで実行し、すべて正常に動作することを確認して完了報告を行うこと：
   - `python -m py_compile ocr_server/app.py`
   - `node server/db/testOcrSearch.js`（全 5 パターンが PASS し、かつ上位 3 件の診断ログが出力されること）
