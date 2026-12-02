# 指示書：CameraScanModal デバッグオーバーレイ（確率スコア＆224×224クロップ可視化）の追加

あなたはフロントエンドエンジニアです。
カメラでのピック検出が反応しない原因（ピンボケ・反射によるスコア不足か、クロップ位置のズレか）を瞬時に切り分けられるよう、`CameraScanModal` に**「ONNX 推論のリアルタイム確率スコア」と「実際にモデルへ渡されている 224×224 クロップ画像」を画面隅に表示するデバッグオーバーレイ**を追加してください。

## 0. 最重要ルール（スコープ厳守）

既存のゲーム画面・バックエンド・推論ロジックを壊さないため、以下を厳守してください。

- **編集対象ファイル：** `CameraScanModal.jsx`（または `src/components/CameraScanModal.jsx`）および、必要であればその専用 CSS ファイルのみ。
- **編集禁止ファイル：** `App.jsx`、`EntryScreen.jsx`、`BattleScreen.jsx`、`src/utils/pickDetector.js`、`src/utils/pickApi.js`、`server/` 配下、`ocr_server/` 配下は**一切編集しないでください**。
- **既存の撮影・自動検出フローを維持：** 2回連続検出での自動撮影や「しゅどうで さつえい」ボタンの動作は一切変えないでください。

---

## 1. 追加する State と Ref（`CameraScanModal`）

`CameraScanModal` 内に以下を追加してください。

- `showDebug`（`boolean`）：デバッグオーバーレイの表示 ON/OFF。開発中にすぐ確認できるよう初期値は `true`（または `import.meta.env.DEV`）とする。
- `debugInfo`（オブジェクト）：
  ```javascript
  {
    score: null,          // number | null（直近の推論スコア 0.0〜1.0）
    isDetected: false,    // boolean（直近の判定結果）
    consecutiveCount: 0,  // number（現在の連続検出回数）
    cropRect: null,       // { sx, sy, sw, sh, vw, vh } | null
  }
  ```
- `debugCanvasRef`（`useRef(null)`）：画面隅に表示する 224×224 クロップ確認用の `<canvas>` 要素への参照。

---

## 2. 推論ループ内でのデバッグ情報更新

既存の定期監視ループ（約 `250ms` 間隔で `getGuideCropRect` → `inferenceCanvas` 描画 → `onFrame(inferenceCanvas)` を実行している箇所）に、以下の 2 つを組み込んでください。

### ① 224×224 クロップ画像のプレビュー描画

`inferenceCanvas` にガイド枠領域を 224×224 で描画した直後、`showDebug` が `true` かつ `debugCanvasRef.current` が存在する場合、その内容をそのまま `debugCanvasRef.current` へコピー描画する：

```javascript
if (debugCanvasRef.current) {
  const dCtx = debugCanvasRef.current.getContext("2d");
  if (dCtx) {
    dCtx.clearRect(0, 0, 224, 224);
    dCtx.drawImage(inferenceCanvas, 0, 0);
  }
}
```

### ② 推論スコアとクロップ座標の更新

`const frameResult = await onFrame(inferenceCanvas);` の結果を受け取った直後に、`score` と `isDetected` を安全に取り出して `setDebugInfo(...)` を更新する：

- `frameResult` がオブジェクト（`typeof frameResult === 'object' && frameResult !== null`）の場合：
  - `isDetected = Boolean(frameResult.isDetected)`
  - `score = typeof frameResult.score === 'number' ? frameResult.score : null`
- `frameResult` が `boolean` の場合：
  - `isDetected = frameResult`
  - `score = null`
- あわせて `cropRect: { sx, sy, sw, sh, vw: videoEl.videoWidth, vh: videoEl.videoHeight }` と現在の連続検出回数 `consecutiveCount` を `debugInfo` に反映する。

※モーダルを閉じた時（`isOpen === false`）は `debugInfo` を初期状態にリセットすること。

---

## 3. デバッグオーバーレイ UI の配置とスタイル

カメラプレビュー領域の隅（例：左上または左下）に、ガイド枠や操作ボタンを邪魔しないコンパクトなオーバーレイを配置してください。

### ① ON/OFF トグルボタン

- カメラプレビューの右上（または左上隅）に小さなボタン `DBG: ON` / `DBG: OFF` を配置し、クリックで `setShowDebug((prev) => !prev)` を切り替える。

### ② デバッグパネル本体（`showDebug === true` のときのみ表示）

- **配置・スタイル：**
  - `position: absolute; bottom: 80px; left: 8px;`（下部ボタン群と重ならない位置に調整すること）
  - `background: rgba(0, 0, 0, 0.75); color: #00ff88; padding: 6px; border-radius: 6px; font-family: monospace; font-size: 11px; z-index: 20;`
  - 誤タップ防止のため **`pointer-events: none;`** を指定する。
- **表示内容：**
  1. **224×224 クロップ確認用 Canvas：**
     ```jsx
     <canvas
       ref={debugCanvasRef}
       width={224}
       height={224}
       style={{
         width: "96px",
         height: "96px",
         display: "block",
         border: debugInfo.isDetected
           ? "2px solid #00ff88"
           : "2px solid #ff5555",
         marginBottom: "4px",
       }}
     />
     ```
  2. **確率スコア＆判定ステータス：**
     - `Score: 0.842 (84.2%)`（`score === null` の場合は `Score: --`）
     - `Detect: OK / NG (連続: 1)`（`isDetected` が `true` のときは緑色、`false` のときは白または赤系で視認しやすく表示）
  3. **クロップ座標・元解像度（1行）：**
     - `debugInfo.cropRect` がある場合：`Video: 1280x720` / `Crop: 320x430 (480,145)` のように表示。

---

## 4. 実行・確認手順

1. `CameraScanModal` を上記仕様で更新する。
2. `EntryScreen.jsx`、`BattleScreen.jsx`、`src/utils/`、`server/`、`ocr_server/` などが一切変更されていないことを確認する。
3. `npm run build` で構文・ビルドエラーがないことを確認し、完了報告を行うこと。
