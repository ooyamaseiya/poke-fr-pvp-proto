# 指示書：Step B-4-3a Python 推論 API サーバー（向き判定 ONNX ＋ RapidOCR）の構築

あなたは Python バックエンドおよびコンピュータビジョン（ONNX Runtime / RapidOCR / FastAPI）のエンジニアです。
フレンダピックの高解像度クロップ画像を受け取り、**「Stage 1：向き判定 ONNX モデル（`frienda_orient_cls.onnx`）による正立補正」→「Stage 2：RapidOCR 日本語モデルによる文字抽出」**を実行して JSON で返す、独立した軽量 Python 推論 API サーバーを `ocr_server/` 配下に構築してください。

## 0. 最重要ルール（スコープ厳守・既存アプリ保護）

既存のフロントエンド・Express サーバー・SQLite DB を一切壊さないため、以下を厳守してください。

- **既存ファイルの編集は一切禁止：** `src/`、`server/`、`package.json`、`vite.config.js` など、`ocr_server/` 以外のファイルは**絶対に編集しないでください**。
- **Express との接続・DB 検索の拡張はまだ実装しない：** それらは次のステップ（Step B-4-3b / B-4-3c）で行います。今回は **`ocr_server/` 単体で `POST http://127.0.0.1:8001/extract` が仕様通りの JSON を返すこと** だけをゴールにしてください。

## 1. 作成するディレクトリ・ファイル構成

プロジェクトルートに `ocr_server/` を作成し、以下のファイル構成にしてください。

```text
ocr_server/
├── models/
│   └── .gitkeep              # ※ここにユーザーが frienda_orient_cls.onnx を配置する
├── requirements.txt          # 依存パッケージ一覧
├── app.py                    # FastAPI サーバー本体（Stage 1 + Stage 2）
└── test_extract.py           # 画像ファイルを投げて結果を確認する単体テストスクリプト
```

## 2. 依存パッケージ（`ocr_server/requirements.txt`）

以下のパッケージを記載してください。

```text
fastapi
uvicorn[standard]
python-multipart
onnxruntime
rapidocr
numpy
opencv-python-headless
```

## 3. 推論パイプライン詳細仕様（`ocr_server/app.py`）

### ① モデルロード（起動時に1回だけ読み込み）

- **向き判定モデルパス：** 環境変数 `ORIENT_MODEL_PATH`（デフォルト：`ocr_server/models/frienda_orient_cls.onnx`、`app.py` からの相対パス解決で確実に参照すること）。
- FastAPI の起動時（`lifespan` または起動処理）に以下を初期化する：
  1. `frienda_orient_cls.onnx` が存在すれば `onnxruntime.InferenceSession(model_path, providers=["CPUExecutionProvider"])` でロードする（未配置時は起動自体をクラッシュさせず警告ログを出し、`/health` で `orient_model_loaded: false` を返し、`/extract` 時は明確な `503` エラーを返す）。
  2. RapidOCR（日本語モデル）を初期化する：
     ```python
     from rapidocr import RapidOCR, LangRec
     ocr_engine = RapidOCR(params={"Rec.lang_type": LangRec.JAPAN})
     ```
     ※環境内の `rapidocr` バージョンで `LangRec` がインポートできない場合のみ、通常の `RapidOCR()` にフォールバックする `try / except` を入れておくこと。

### ② Stage 1：向き判定と逆回転（`predict_orientation` / `rotate_to_upright`）

入力画像（OpenCV の BGR `np.ndarray`）に対して以下を実行する。

1. **前処理（仕様厳守）：**
   - BGR → RGB に変換（`cv2.cvtColor(bgr_img, cv2.COLOR_BGR2RGB)`）。
   - `224 × 224` にリサイズ（`cv2.resize(rgb_img, (224, 224), interpolation=cv2.INTER_LINEAR)`）。
   - `float32` に変換し **`/ 255.0`** のみ適用（ImageNet 正規化は ONNX モデル内部に組み込み済みのため、Python 側では絶対に行わないこと）。
   - HWC → NCHW へ変換し、形状 `[1, 3, 224, 224]` の `np.float32` 配列を作成。
2. **ONNX 推論：**
   - 入力名 `input`（`session.get_inputs()[0].name`）、出力名 `output`（`session.get_outputs()[0].name`）で実行。
   - 出力 `[1, 4]` は Softmax 適用済みの確率値（合計 1.0）としてそのまま `probs = outputs[0][0]`（長さ 4 の float 配列）を取得する。
3. **逆回転ルール（OpenCV の明示定数で方向ミスを防止）：**
   - `class 0`（正立 0°） → そのまま返す
   - `class 1`（時計回りに 90° 回転） → **反時計回りに 90° 回転**（`cv2.rotate(img, cv2.ROTATE_90_COUNTERCLOCKWISE)`）
   - `class 2`（上下逆さま 180°） → **180° 回転**（`cv2.rotate(img, cv2.ROTATE_180)`）
   - `class 3`（時計回りに 270° 回転） → **時計回りに 90° 回転**（`cv2.rotate(img, cv2.ROTATE_90_CLOCKWISE)`）

### ③ Stage 2：RapidOCR 実行とフォールバック判定（`run_ocr`）

1. **RapidOCR 出力の正規化：**
   - 正立補正後の高解像度画像（元の解像度を維持したまま、224×224 に縮小した画像は使わないこと）を `ocr_engine(upright_img)` に渡す。
   - `rapidocr` のバージョン差を吸収し、必ず以下のリスト形式に変換する：
     ```python
     # 1要素の形式
     {
       "text": str(text).strip(),
       "score": round(float(score), 4),
       "box": [[int(round(p[0])), int(round(p[1]))] for p in box]
     }
     ```
   - ※新 `rapidocr`（`RapidOCROutput` オブジェクト：`res.boxes`, `res.txts`, `res.scores` を持つ形式）と、旧タプル形式（`res, _ = ocr_engine(...)` で `[box, text, score]` が返る形式）の両方に対応できるよう分岐を入れておくこと。空文字の検出結果は除外する。
2. **確率 0.70 未満のフォールバックロジック：**
   - 確率降順で上位 2 クラス `(top1_cls, top1_prob)`、`(top2_cls, top2_prob)` を取得する。
   - **`top1_prob >= 0.70` の場合：**
     - `top1_cls` で逆回転 → OCR を **1 回だけ**実行する。
     - `fallback_used = False`、`predicted_class = top1_cls`、`confidence = round(float(top1_prob), 4)`。
   - **`top1_prob < 0.70` の場合：**
     - `top1_cls` と `top2_cls` の**両方**で逆回転 → OCR を実行する。
     - 各候補の評価指標を以下のルールで比較し、優れている方を採用する：
       - 評価スコア ＝ `(検出テキスト数, 平均スコア)`（または `テキスト数 × 平均スコア` で比較し、テキスト数が多い・平均スコアが高い方を採用。両方 0 件なら `top1_cls` を採用）。
     - `fallback_used = True`、`predicted_class = 採用したクラス`、`confidence = round(float(採用したクラスの確率), 4)`。

## 4. API エンドポイント仕様

- **ホスト・ポート：** `127.0.0.1`、ポート `8001`（環境変数 `OCR_PORT` で変更可能）
- **エンドポイント：**
  1. **`GET /health`**
     - レスポンス：`{ "status": "ok", "orient_model_loaded": true }`（モデル未配置時は `false`）
  2. **`POST /extract`**
     - リクエスト：`multipart/form-data` の `image` フィールド（`UploadFile = File(...)`）
     - 画像デコード失敗時：`400 Bad Request`
     - 向き判定モデル未ロード時：`503 Service Unavailable`
     - 正常時（`200 OK`）：以下の JSON 形式を厳守して返す。
       ```json
       {
         "orientation": {
           "predicted_class": 1,
           "confidence": 0.98,
           "fallback_used": false
         },
         "texts": [
           {
             "text": "トゲチック",
             "score": 0.96,
             "box": [
               [10, 20],
               [150, 20],
               [150, 50],
               [10, 50]
             ]
           },
           {
             "text": "ようせいのかぜ",
             "score": 0.91,
             "box": [
               [10, 80],
               [180, 80],
               [180, 110],
               [10, 110]
             ]
           },
           {
             "text": "102",
             "score": 0.99,
             "box": [
               [200, 20],
               [250, 20],
               [250, 50],
               [200, 50]
             ]
           }
         ]
       }
       ```

## 5. 単体テストスクリプト（`ocr_server/test_extract.py`）

コマンドラインから任意の画像パスを渡して `POST http://127.0.0.1:8001/extract` をテストできる簡単なスクリプトを作成してください（標準ライブラリ `urllib` または `requests` 使用、外部依存を増やさないため標準ライブラリ推奨）。

- 使い方例：`python ocr_server/test_extract.py path/to/sample_pick.jpg`
- 返ってきた JSON を `ensure_ascii=False, indent=2` で見やすく標準出力に表示する。

## 6. 実行・確認手順

1. `ocr_server/` 配下に `requirements.txt`、`app.py`、`test_extract.py`、`models/.gitkeep` を作成する。
2. `src/`、`server/`、`package.json`、`vite.config.js` など既存ファイルが一切変更されていないことを確認する。
3. Python 構文エラーがないこと（`python -m py_compile ocr_server/app.py ocr_server/test_extract.py`）を確認する。
4. 依存パッケージがインストール済みの環境であれば `uvicorn ocr_server.app:app --host 127.0.0.1 --port 8001`（または `cd ocr_server && uvicorn app:app --host 127.0.0.1 --port 8001`）で起動し、`GET http://127.0.0.1:8001/health` が `200 OK` を返すことを確認して完了報告を行うこと。
