# 指示書：Step B-2 ONNX推論ヘルパー・高解像度クロップ・サーバー送信の実装

あなたはフロントエンドおよびブラウザML（ONNX Runtime Web）のエンジニアです。
完成済みのONNXモデル（`public/models/pick_detector.onnx`）をブラウザ上で実行する推論ヘルパー、認識サーバーへ画像を送信するAPIクライアント、および Step B-1 の `CameraScanModal` に対する**「ガイド枠の正確なクロップ（推論用224×224 / 送信用高解像度）」対応**を実装してください。

## 0. 最重要ルール（スコープ厳守）

作業範囲を明確に保ち、既存のバトル・エントリー画面を壊さないため、以下を厳守してください。

- **既存ゲーム画面の編集禁止：** `App.jsx`、`BattleScreen.jsx`、エントリー画面、`BenchSelectModal`、`ResultModal` は**一切編集しないでください**（エントリー画面との合体は次の Step B-3 で行います）。
- **作成・編集対象ファイル：**
  1. 【新規】`src/utils/pickDetector.js`（または `.ts`）：ONNX推論ヘルパー
  2. 【新規】`src/utils/pickApi.js`（または `.ts`）：サーバー送信クライアント
  3. 【更新】`src/CameraScanModal.jsx`（または `src/components/CameraScanModal.jsx`）：ガイド枠のクロップ計算と高解像度キャプチャ対応
  4. 【必要時のみ更新】`vite.config.js`（または `.ts`）：`onnxruntime-web` の最適化除外設定

## 1. 環境・モデル仕様（厳守）

- **パッケージ導入：** `npm install onnxruntime-web` を実行して導入する。
- **ONNXモデルの配置先：** `public/models/pick_detector.onnx`（ブラウザからは `${import.meta.env.BASE_URL}models/pick_detector.onnx` で参照する）。
- **モデルの入出力仕様：**
  - **タスク：** 2クラス画像分類（ガイド枠内にピック裏面が適切に収まっているか）
  - **入力テンソル：** `[1, 3, 224, 224]`（`float32` / RGB / NCHW）
  - **入力の値域：** `0.0 〜 1.0`（`pixel / 255.0` のみ。ImageNet正規化はモデル内部に組み込み済みのためJS側で行わないこと）
  - **出力テンソル：** `[1, 1]`（Sigmoid適用済みの確率値 `0.0 〜 1.0`）
- **Vite設定の注意点：**
  - Vite環境で `onnxruntime-web` のWASM読み込みエラーを防ぐため、必要に応じて `vite.config` に `optimizeDeps: { exclude: ['onnxruntime-web'] }` を追記すること。

## 2. 新規作成①：ONNX推論ヘルパー（`src/utils/pickDetector.js`）

以下の仕様でモジュールを作成してください。

### ① セッションのシングルトン管理

- `ort.InferenceSession.create(modelUrl, { executionProviders: ['wasm'] })` でモデルを読み込み、モジュールスコープ変数にキャッシュする（毎回ロードしない）。
- `loadPickDetectorModel()` 関数をエクスポートし、読み込み中・読み込み済みの多重ロードを防ぐ。

### ② 前処理と推論関数 `detectPickBack(canvas224, threshold = 0.85)`

- 引数として **224×224 に描画済みの `HTMLCanvasElement`** を受け取る。
- `ctx.getImageData(0, 0, 224, 224).data`（RGBA配列）から、NCHW形式の `Float32Array(1 * 3 * 224 * 224)` を作成する：

  ```javascript
  const width = 224;
  const height = 224;
  const channelSize = width * height;
  const floatData = new Float32Array(3 * channelSize);

  for (let i = 0; i < channelSize; i++) {
    const r = imageData[i * 4] / 255.0;
    const g = imageData[i * 4 + 1] / 255.0;
    const b = imageData[i * 4 + 2] / 255.0;
    floatData[i] = r;
    floatData[channelSize + i] = g;
    floatData[2 * channelSize + i] = b;
  }
  ```

- `new ort.Tensor('float32', floatData, [1, 3, 224, 224])` を生成する。
- **入出力名の安全な取得：** モデル側のノード名に依存しないよう、`const inputName = session.inputNames[0];`、`const outputName = session.outputNames[0];` を使用する。
- `const results = await session.run({ [inputName]: inputTensor });` を実行し、`const score = Number(results[outputName].data[0]);` を取得する。
- 戻り値として `{ isDetected: score >= threshold, score }` を返す。

## 3. 新規作成②：サーバー送信クライアント（`src/utils/pickApi.js`）

高解像度にクロップされたピック画像を認識サーバーへ送信するモジュールを作成してください。

- **エンドポイント設定：**
  - `const API_URL = import.meta.env.VITE_PICK_API_URL || '/api/recognize-pick';`
- **送信関数 `recognizePickImage(imageDataUrl)`：**
  - `imageDataUrl`（JPEG Data URL）を `fetch(imageDataUrl).then(r => r.blob())` で `Blob` に変換し、`FormData`（フィールド名 `'image'`、ファイル名 `'pick.jpg'`）に詰めて `POST` 送信する。
  - ステータスが `!response.ok` の場合は分かりやすいエラーを `throw` する。
  - レスポンスJSON（例：`{ pokemonId, name, confidence }`）をそのまま返す。

## 4. 更新：`CameraScanModal` のガイド枠クロップ対応（推論224×224 ＆ 送信高解像度）

Step B-1で作成した `CameraScanModal` を更新し、**「推論には224×224、サーバー送信には元カメラ映像の高解像度クロップ」**を行うようにしてください。

### ① `object-fit: cover` を考慮したガイド枠の元映像座標計算

`<video>` 要素は `object-fit: cover` で表示されているため、見た目のガイド枠（中央・幅 `55%` × 高さ `75%`）に対応する**元カメラ映像（`video.videoWidth × video.videoHeight`）上の正確な矩形 `(sx, sy, sw, sh)`** を以下の計算式で算出するヘルパー関数 `getGuideCropRect(videoEl)` を実装する：

```javascript
function getGuideCropRect(
  videoEl,
  guideWidthRatio = 0.55,
  guideHeightRatio = 0.75,
) {
  const vw = videoEl.videoWidth;
  const vh = videoEl.videoHeight;
  const cw = videoEl.clientWidth;
  const ch = videoEl.clientHeight;

  const videoAspect = vw / vh;
  const containerAspect = cw / ch;

  // object-fit: cover で実際に画面に見えている元映像の範囲
  let visibleW = vw;
  let visibleH = vh;
  let offsetX = 0;
  let offsetY = 0;

  if (videoAspect > containerAspect) {
    // 映像の方が横長 → 左右がトリミングされている
    visibleW = vh * containerAspect;
    offsetX = (vw - visibleW) / 2;
  } else {
    // 映像の方が縦長 → 上下がトリミングされている
    visibleH = vw / containerAspect;
    offsetY = (vh - visibleH) / 2;
  }

  // 見えている範囲の中央（guideWidthRatio × guideHeightRatio）を切り出す
  const sw = Math.round(visibleW * guideWidthRatio);
  const sh = Math.round(visibleH * guideHeightRatio);
  const sx = Math.round(offsetX + (visibleW - sw) / 2);
  const sy = Math.round(offsetY + (visibleH - sh) / 2);

  return { sx, sy, sw, sh };
}
```

※ガイド枠のCSSサイズ（幅・高さの割合）と `guideWidthRatio` / `guideHeightRatio` が一致していることを確認すること。

### ② 2種類のCanvasの使い分け

1. **推論用Canvas（固定 `224 × 224`）：**
   - 定期監視ループ（約 `250ms` 間隔）では、`getGuideCropRect(videoEl)` で得た `(sx, sy, sw, sh)` を `224 × 224` の非表示canvasに `ctx.drawImage(videoEl, sx, sy, sw, sh, 0, 0, 224, 224)` で描画し、`onFrame(inferenceCanvas)` に渡す。
   - ※`onFrame` の戻り値は `boolean` または `{ isDetected: boolean, score?: number }` の両方を受け入れられるようにすると柔軟で安全。
2. **高解像度送信用Canvas（元映像解像度 `sw × sh`）：**
   - 自動検出OK（2回連続検出）または「しゅどうで さつえい」ボタン押下時は、推論用の224×224画像ではなく、**送信用Canvasのサイズを `width = sw`, `height = sh` に設定**し、`ctx.drawImage(videoEl, sx, sy, sw, sh, 0, 0, sw, sh)` で**元解像度のままガイド枠領域を切り抜く**。
   - `captureCanvas.toDataURL('image/jpeg', 0.92)` を生成して `onCapture(highResDataUrl)` を呼び出す。

## 5. 実行・確認手順

1. `onnxruntime-web` をインストールし、`src/utils/pickDetector.js` と `src/utils/pickApi.js` を作成する。
2. `CameraScanModal` を上記のクロップ仕様（推論224×224・送信高解像度）に更新する。
3. 既存のゲーム画面ファイル（`App.jsx`、`BattleScreen.jsx` 等）が変更されていないことを確認する。
4. `npm run build` 等で構文・型・ビルドエラーがないことを確認し、完了報告を行う。
