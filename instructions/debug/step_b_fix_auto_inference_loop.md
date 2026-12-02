# 指示書：CameraScanModal 自動推論ループ未起動の調査・修正

あなたは React フロントエンドエンジニアです。
現在、`CameraScanModal` を開いてカメラを起動した際、エラーは出ていないにもかかわらず **デバッグ表示の 224×224 プレビューが黒いまま、`Score` が `--` のまま動かず、手動撮影ボタンを押したときだけ `Score` とプレビューが動く** という不具合が発生しています。

これは、ONNX 推論やクロップ処理自体は正常であるものの、**カメラ起動後の自動推論ループが開始されていない（または開始条件のすれ違いで即終了している）** 状態です。以下の手順で原因を特定し、最小限の差分で修正してください。

## 0. 最重要ルール（スコープ厳守）

すでに正常動作している機能を壊さないため、以下を厳守してください。

- **編集対象ファイル（必要なもののみ）：**
  1. `src/CameraScanModal.jsx`（または `src/components/CameraScanModal.jsx`）
  2. `src/EntryScreen.jsx`（`isModelReady` や `onFrame` の受け渡しに問題がある場合のみ）
- **編集禁止ファイル：** `BattleScreen.jsx`、`src/utils/pickDetector.js`、`src/utils/pickApi.js`、`server/` 配下、`ocr_server/` 配下、`vite.config.js` は**一切編集しないでください**。
- **既存機能の維持：** 手動撮影ボタン、高解像度クロップ送信、2回連続検出での自動撮影、デバッグオーバーレイ表示はすべて維持してください。

---

## 1. 原因調査チェックリスト（まずコードを確認すること）

修正前に、`EntryScreen.jsx` と `CameraScanModal.jsx` の以下 3 点を必ず確認し、該当する原因を特定してください。

1. **カメラ準備完了（`videoReady`）と `useEffect` のすれ違い（最有力）**
   - `CameraScanModal` 内で `videoRef.current.srcObject = stream` を設定した直後は、`video.videoWidth === 0`（または `video.readyState < 2`）であることが多い。
   - 推論ループを開始する `useEffect` が `if (!video || video.videoWidth === 0) return;` のように早期リターンしており、その後 `loadedmetadata` / `playing` 時に再トリガーされる State（例：`isCameraReady`）が存在しないため、ループが二度と始まっていないのではないか？
2. **`onFrame` / `isModelReady` の受け渡しと依存配列の漏れ**
   - `EntryScreen.jsx` で `loadPickDetectorModel()` の完了後に `setIsModelReady(true)` が正しく呼ばれているか。
   - `EntryScreen.jsx` から `onFrame={isModelReady ? handleCameraFrame : undefined}` を渡している場合、`CameraScanModal.jsx` 側の推論ループ `useEffect` の依存配列に **`onFrame`** が含まれているか（依存配列にないと、モーダルを開いた直後に `onFrame === undefined` で抜けた後、モデル読み込み完了で `onFrame` が関数になってもループが開始されない）。
3. **推論中フラグ（`isRunningRef` 等）や `isSubmitting` のガード条件**
   - ループ開始前にフラグが `true` のまま残っていないか、または `try / finally` で確実にリセットされているか。

---

## 2. 修正仕様（確実な自動推論ループの実装）

特定した原因に対し、以下の構成になるよう `CameraScanModal.jsx`（および必要なら `EntryScreen.jsx`）を修正してください。

### ① カメラ映像の準備完了 State `isCameraReady` を管理する

- `const [isCameraReady, setIsCameraReady] = useState(false);` を追加する。
- `isOpen` が `false` になったとき、またはカメラ停止時に必ず `setIsCameraReady(false)` にリセットする。
- カメラ起動処理で `videoEl.srcObject = stream` と `await videoEl.play()` を行った後、映像サイズ（`videoEl.videoWidth > 0`）が確定したタイミング（`loadedmetadata` / `onPlaying` または `play()` 完了後）で **`setIsCameraReady(true)`** をセットする。

### ② 自動推論ループの `useEffect` を確実に起動・クリーンアップする

- ループ用 `useEffect` の開始条件を明確にする：

  ```javascript
  useEffect(() => {
    if (!isOpen || !isCameraReady || !onFrame || isSubmitting) {
      return;
    }

    let cancelled = false;
    let isProcessing = false;

    const timerId = window.setInterval(async () => {
      if (cancelled || isProcessing) return;
      const videoEl = videoRef.current;
      if (!videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0)
        return;

      isProcessing = true;
      try {
        // 1. ガイド枠を 224x224 の inferenceCanvas へクロップ描画
        // 2. showDebug が true なら debugCanvasRef.current へコピー描画
        // 3. const result = await onFrame(inferenceCanvas) を実行
        // 4. debugInfo（score, isDetected, consecutiveCount, cropRect）を更新
        // 5. 2回連続検出で高解像度クロップを作成し onCapture(highResDataUrl) を呼ぶ
      } catch (err) {
        console.error("[CameraScanModal auto-detect error]", err);
      } finally {
        isProcessing = false;
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearInterval(timerId);
    };
  }, [isOpen, isCameraReady, onFrame, isSubmitting]);
  ```

- **重要ポイント：**
  - 依存配列に `isOpen`, `isCameraReady`, `onFrame`, `isSubmitting` を含めること（`EntryScreen.jsx` 側の `handleCameraFrame` は不要な再生成を防ぐため `useCallback` でメモ化しておくとより安全）。
  - `showDebug` はループ内で最新の値を参照できるよう `useRef`（例：`showDebugRef.current = showDebug`）経由で参照すると、トグル切り替えのたびに `setInterval` が再起動せずスムーズに動作する。

### ③ `EntryScreen.jsx` 側の確認（問題がある場合のみ修正）

- `handleOpenCamera` 内で `loadPickDetectorModel()` が成功したときに確実に `setIsModelReady(true)` が呼ばれ、`onFrame` が `CameraScanModal` へ渡されることを確認する。
- `handleCameraFrame` が `detectPickBack(canvas224)` の戻り値（`{ isDetected, score }`）をそのまま `return` していることを確認する（`boolean` だけを返していると `score` が `null` になるため、オブジェクトごと返すこと）。

---

## 3. 実行・確認手順

1. 原因を特定し、`CameraScanModal.jsx`（および必要に応じて `EntryScreen.jsx`）を修正する。
2. 編集禁止ファイルが変更されていないことを確認する。
3. `npm run build` で構文・ビルドエラーがないことを確認する。
4. 完了報告にて、**特定した原因**と**修正内容**を簡潔に報告すること。
