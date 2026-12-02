# 指示書：`ocr_server/app.py` の `TypeError: 'NoneType' object is not iterable` 修正

あなたは Python（FastAPI / RapidOCR）のバックエンドエンジニアです。
現在、`POST /extract` 実行時に `ocr_server/app.py` の `_normalise_rapidocr_result` 内で以下の 500 エラーが発生しています。

```text
  File "ocr_server/app.py", line 178, in _normalise_rapidocr_result
    for box, text, score in zip(result.boxes, result.txts, result.scores):
TypeError: 'NoneType' object is not iterable
```

これは、RapidOCR が画像から文字を 1 件も検出できなかった場合（ピンボケや空白領域など）に、`RapidOCROutput` オブジェクトの `boxes` / `txts` / `scores` 属性が `[]` ではなく **`None`** を返すことが原因です。
`ocr_server/app.py` を修正し、検出 0 件時でもクラッシュせず安全に空リスト `[]` を返すようにしてください。

## 0. 最重要ルール（スコープ厳守）

- **編集対象ファイル：** `ocr_server/app.py` のみ。
- **編集禁止ファイル：** `src/` 配下、`server/` 配下、`package.json`、`vite.config.js`、`ocr_server/requirements.txt` は**一切編集しないでください**。

---

## 1. 修正仕様（`ocr_server/app.py`）

### ① `_normalise_rapidocr_result(result)` の `None` 安全化

以下のケースすべてで `TypeError` が起きず安全に `[]` を返すように修正してください。

1. `result is None` の場合は即座に `return []`。
2. **`RapidOCROutput` オブジェクト形式（`boxes`, `txts`, `scores` 属性を持つ場合）：**
   - `boxes = getattr(result, "boxes", None)`
   - `txts = getattr(result, "txts", None)`
   - `scores = getattr(result, "scores", None)`
   - **`boxes is None or txts is None or scores is None`**（またはいずれかが空）の場合は `return []` とする。
   - ※NumPy 配列（`np.ndarray`）が返るケースもあるため、`if not boxes:` のような暗黙の真偽値判定（NumPy 配列で `ValueError: The truth value of an array...` になる）は避け、**`if boxes is None or len(boxes) == 0:`** のように明示的にチェックすること。
3. **旧タプル形式（`isinstance(result, tuple)` で `(items, elapse)` が返る場合）：**
   - `items = result[0]` が `None` または空の場合は `return []`。
   - `items` の各要素も `box is None` や `text is None` の場合はスキップする。
4. **各要素の変換ガード：**
   - `text` が `None` または `str(text).strip() == ""` の場合はスキップ。
   - `score` が `None` の場合は `0.0` として扱う。

### ② 呼び出し元の確認（念のため）

- `_run_ocr_with_lang` および `run_hybrid_ocr` において、日本語・英語どちらか一方（または両方）の結果が `[]` になっても、`POST /extract` および `POST /ocr-upright` が `200 OK` で `texts: []` を返せることを確認する（フォールバック時の平均スコア計算でゼロ除算が起きないこともあわせて確認する）。

---

## 2. 実行・確認手順

1. `ocr_server/app.py` の `_normalise_rapidocr_result`（および必要ならゼロ除算ガード）を修正する。
2. `ocr_server/app.py` 以外のファイルが変更されていないことを確認する。
3. 以下をターミナルで実行し、エラーが出ないことを確認して完了報告を行うこと：
   - `python -m py_compile ocr_server/app.py`
   - ワンライナー等で `_normalise_rapidocr_result` に `None` および `boxes=None, txts=None, scores=None` を持つダミーオブジェクトを渡して `[]` が返ることの確認。
