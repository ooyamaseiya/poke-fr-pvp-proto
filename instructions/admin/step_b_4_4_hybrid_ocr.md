# 指示書：Step B-4-4 RapidOCR 英語・日本語 並列ハイブリッド構成へのアップデート

あなたは Python（FastAPI / RapidOCR）および Node.js バックエンドエンジニアです。
現在構築済みの `ocr_server/app.py` と `server/db/pokemonDb.js` をアップデートし、**RapidOCR の日本語モデル（`jp`）と英語モデル（`en`）を並列実行して役割分担マージするハイブリッド構成**を実装してください。

## 0. 最重要ルール（スコープ厳守・既存機能保護）

すでに動作確認済みのゲーム画面・管理画面・Express ルーティングを壊さないため、以下を厳守してください。

- **編集禁止ファイル：** `src/` 配下、`server/index.js`、`server/services/onnxExtractor.js`、`server/public/`、`vite.config.js`、`package.json` は**一切編集しないでください**。
- **後方互換の維持：** `POST /extract` および `POST /ocr-upright` のレスポンス JSON 構造は維持し、`texts` 配列の各要素に `"lang": "jp"` または `"lang": "en"` を追加する形にしてください。
- **新規パッケージのインストール禁止：** Python 標準ライブラリの `concurrent.futures.ThreadPoolExecutor` と既存の `rapidocr` のみを使用してください。

## 1. 変更対象ファイル一覧（3ファイルのみ）

1. 【更新】`ocr_server/app.py`（`ocr_jp` と `ocr_en` の2インスタンス常駐・並列実行・マージ）
2. 【更新】`server/db/pokemonDb.js`（`lang` を活用した数値・日本語の優先スコアリング対応）
3. 【更新】`server/db/testOcrSearch.js`（`lang: 'en'` / `'jp'` 混在データの単体テスト追加）

---

## 2. `ocr_server/app.py` の更新仕様

### ① 2つの OCR インスタンスを起動時に常駐

起動処理（`lifespan` 等）で、日本語用と英語用の 2 インスタンスをそれぞれ初期化してメモリに常駐させてください。

```python
from rapidocr import RapidOCR, LangRec

# 日本語モデル（ポケモン名・技名用）
ocr_jp = RapidOCR(params={"Rec.lang_type": LangRec.JAPAN})

# 英語モデル（HP・こうげき等の数値・英字用）
ocr_en = RapidOCR(params={"Rec.lang_type": LangRec.EN})
```

※環境内の `rapidocr` バージョンで `LangRec.EN` が利用できない場合は、警告ログを出した上で `ocr_en = None` とし、日本語モデルのみでフォールバック動作するように `try / except` を入れてください。

### ② 並列実行＋役割分担マージ関数 `run_hybrid_ocr(bgr_img)`

既存の `run_ocr(bgr_img)` を置き換える（または内部から呼び出す）形で、以下の並列ハイブリッド関数を実装してください。

1. **並列実行：**
   - `ThreadPoolExecutor(max_workers=2)` を使い、`ocr_jp` と `ocr_en`（`None` でない場合）を同じ正立画像に対して同時に実行する。
2. **各結果の正規化と `lang` タグ付与：**
   - 日本語モデルの結果には `"lang": "jp"`、英語モデルの結果には `"lang": "en"` を付与する：
     ```python
     {
       "text": str(text).strip(),
       "score": round(float(score), 4),
       "lang": "jp",  # または "en"
       "box": [[int(round(p[0])), int(round(p[1]))] for p in box]
     }
     ```
3. **ノイズ除去と役割分担フィルタリング（マージ）：**
   - `ocr_en` の結果からは、**英数字（数字・アルファベット）を 1 文字以上含むテキスト**（例：`re.search(r"[0-9A-Za-z]", item["text"])`）のみを採用する（英語モデルが日本語を無理やり記号等に誤読したゴミを除外するため）。
   - `ocr_jp` の結果からは、空文字を除いたテキストを採用する（`ocr_en` が有効な場合、数字のみのテキストは `ocr_en` 側を優先するため `ocr_jp` からは除外してもよいが、安全のため残す場合は `lang: "jp"` として区別できるようにしておく）。
   - 両者を 1 つの `texts` リストに統合して返す。

### ③ 各エンドポイントへの適用

- **`POST /extract`：** Stage 1 の向き判定・正立補正（0.70 未満の 2 位フォールバック含む）の後、Stage 2 として `run_hybrid_ocr(upright_img)` を呼び出す。
  - ※フォールバック時の評価スコア計算では、`texts` 全体の件数・平均スコアを用いて比較する。
- **`POST /ocr-upright`：** 正立画像に対してそのまま `run_hybrid_ocr(bgr_img)` を呼び出す（管理者コンソールでも英語モデルによる高精度な数値取得の恩恵を受けられるようにする）。
- **`GET /health`：** 既存のフィールドに加え、`"ocr_jp_loaded": bool`, `"ocr_en_loaded": bool` を返す。

---

## 3. `server/db/pokemonDb.js` の更新仕様

既存の `estimatePokemonFromOcrTexts(texts, options = {})` について、各要素に `lang`（`"en"` / `"jp"`）が付与されている場合に精度を高めるよう以下を更新してください。
※`lang` が未指定の旧形式データや文字列配列が渡された場合も、これまで通り動作する後方互換を維持すること。

### ① 数値候補の抽出（`extractNumberCandidates(texts)` の改善）

- `texts` の中に `lang === 'en'` の要素が 1 つ以上含まれている場合：
  - **まず `lang === 'en'` の要素のみ**から 2〜3 桁の数値（`20 <= num <= 500`）を抽出して優先候補 `enNumbers` とする。
  - `enNumbers` が 1 件以上見つかった場合はそれを数値候補として採用する（日本語モデルの数字誤読ノイズを排除する）。
  - `enNumbers` が 0 件だった場合のみ、全要素から抽出するフォールバックを行う。

### ② 名前・技名の照合（`estimatePokemonFromOcrTexts` の改善）

- 日本語のポケモン名・技名との類似度計算では、`lang === 'jp'` または `lang` 未指定のテキストを対象とする（英語モデルが出した英字ノイズとの不要な比較を減らす）。
- もし将来的に英語名照合を行いたくなった場合でも拡張しやすいよう、テキストフィルタリング処理は分かりやすく記述する。

---

## 4. 単体テストの追加（`server/db/testOcrSearch.js`）

既存の 4 パターンのテストは維持したまま、以下の **5 パターン目** を追加してください。

- **テスト 5（ハイブリッド `lang: 'en'` / `'jp'` 混在）：**
  - `lang: 'jp'` 側にポケモン名・技名＋誤読した数字（例：`999` や別の数字）を入れ、`lang: 'en'` 側に正しい HP を入れた `texts` 配列を渡す。
  - `lang: 'en'` の正しい HP が優先採用され、対象ポケモンが高スコアで特定できること（`matchedDetails.hpScore === 0.2` になること）を確認する。

---

## 5. 実行・確認手順

1. `ocr_server/app.py`、`server/db/pokemonDb.js`、`server/db/testOcrSearch.js` を更新する。
2. 編集禁止ファイル（`src/`、`server/index.js`、`server/public/` 等）が一切変更されていないことを確認する。
3. ターミナルで以下を実行し、すべて成功することを確認して完了報告を行うこと：
   - `python -m py_compile ocr_server/app.py`（Python 構文エラーなし）
   - `node server/db/testOcrSearch.js`（全 5 パターンが PASS すること）
