# 指示書：Step B-1 ONNX自動検出対応・カメラ撮影モーダルUI（独立コンポーネント）の作成

あなたはレトロゲーム（ゲームボーイカラー・ポケットモンスター金銀世代）のUI/UXデザイナー兼フロントエンドエンジニアです。
スマホのカメラに「フレンダピックの裏面」が入ったことをブラウザ上のONNXモデルで判定し、自動で撮影・サーバー送信するための土台として、**カメラ映像表示・定期フレーム取得フック・自動／手動キャプチャ機能を持つ独立モーダルコンポーネント（`CameraScanModal`）**を新規作成してください。

## 0. 最重要ルール（スコープ厳守・既存ファイル編集禁止）

エージェントの作業範囲を最小限に保ち、既存のバトル・エントリー画面を壊さないため、以下を厳守してください。

- **既存ファイルの変更は禁止：** `App.jsx`、`BattleScreen.jsx`、エントリー画面、`BenchSelectModal`、`ResultModal` など、すでにあるファイルは**一切編集しないでください**。
- **ONNX推論・サーバー送信はまだ実装しない：** `onnxruntime-web` の導入、ONNXモデルの読み込み、サーバーへの画像POST通信は**次のステップ（Step B-2）**で行います。今回は**「定期フレームを外部の判定関数（`onFrame`）へ渡し、検出OKなら自動キャプチャして親へ返すUIコンポーネント」**のみを作成してください。
- **新規ライブラリのインストール禁止：** ブラウザ標準の `navigator.mediaDevices.getUserMedia` と `<canvas>` API のみを使用してください。

## 1. 作成するファイル

既存のプロジェクト構成（`BenchSelectModal` や `ResultModal` と同じディレクトリ）に合わせて、以下の2ファイルを新規作成してください。
※プロジェクトがTypeScript（`.tsx`）の場合は拡張子を `.tsx` にして適切な型定義を付けてください。

1. `src/CameraScanModal.jsx`（または `src/components/CameraScanModal.jsx`）
2. `src/CameraScanModal.css`（または `src/components/CameraScanModal.css`）

## 2. コンポーネントのインターフェース（Props仕様）

Step B-2でONNX判定関数をそのまま差し込めるよう、以下のProps仕様で実装してください。

```javascript
// Propsの仕様
{
  (isOpen, // boolean: false の場合は null を返し、カメラと監視ループを確実に停止する
    onCapture, // function: (imageDataUrl: string) => void  自動または手動で撮影した画像（JPEG Data URL）を親へ通知する
    onClose, // function: () => void 「とじる」ボタン押下時に呼ぶ
    onFrame, // [任意] async (canvas: HTMLCanvasElement) => boolean
    //   定期フレームを受け取り、ピック裏面が枠内にあれば true を返す判定関数（Step B-2でONNX推論を接続）
    isSubmitting, // [任意] boolean: 親側でサーバー送信中のとき true。trueの間は自動検出・ボタン操作を一時停止し「そうしんちゅう...」を表示
    statusMessage); // [任意] string: 親側から状態メッセージを上書きしたい場合に使用
}
```

## 3. カメラ制御・定期フレーム監視・キャプチャ仕様

### ① カメラの起動と安全な停止（ライフサイクル管理）

- `isOpen` が `true` のとき、`useEffect` 内で背面カメラ優先のストリームを取得する：
  ```javascript
  navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: "environment" } },
    audio: false,
  });
  ```
  ※PCなど背面カメラがない端末でも動作するよう `ideal` を使用すること。
- `<video>` 要素には iOS Safari 対策として必ず **`autoPlay` `playsInline` `muted`** 属性を付与する。
- **クリーンアップ（最重要）：** `isOpen` が `false` になったとき、またはアンマウント時に、必ずすべてのトラックを停止（`stream.getTracks().forEach((t) => t.stop())`）し、定期監視タイマーもクリアすること。

### ② エラーハンドリング

- カメラ権限拒否や非HTTPS環境等で `getUserMedia` が失敗した場合は `try / catch` で捕捉し、画面がクラッシュしないようにする。
- エラー時は映像エリアに `カメラを きどうできませんでした。カメラの きょかを かくにんしてね！` と表示し、「とじる」ボタンで閉じられるようにする。

### ③ 定期フレーム取得と自動キャプチャ（`onFrame` 連携）

- 非表示の `<canvas>`（`useRef`）を1つ用意し、現在の `<video>` フレームを長辺最大 `640px`（アスペクト比維持）で描画するヘルパー関数 `drawVideoToCanvas()` を作成する。
- `isOpen === true`、カメラ準備完了（`video.videoWidth > 0`）、`!isSubmitting`、かつ **`onFrame` が渡されている場合のみ**、約 `250ms` 間隔の非同期ループ（多重実行を防ぐため `setInterval` ではなく、前回の `await onFrame(canvas)` 完了後に次の `setTimeout` を予約する方式を推奨）を実行する。
- **誤検知（ブレ）防止の連続検出カウント：**
  - `onFrame(canvas)` が `true` を返したら、内部状態 `detectState` を `'DETECTED'` にし、連続検出カウントを `+1` する。`false` ならカウントを `0` に戻し `'SCANNING'` にする。
  - **2回連続で `true`** になったら、その時点の `canvas.toDataURL('image/jpeg', 0.85)` を生成し、内部ロックを立てた上で `onCapture(imageDataUrl)` を自動実行する（多重送信防止のため、再実行を防ぐ）。
- **`onFrame` が未指定の場合：**
  - 自動ループは動かさず、下部の手動撮影ボタンのみで `drawVideoToCanvas()` → `onCapture(imageDataUrl)` を実行できるようにする（Step B-1単体でも安全に動作・確認できるようにするため）。

## 4. UI・デザイン要件（金銀風・スマホ縦画面最適化）

`BenchSelectModal` / `ResultModal` と統一感のある金銀風デザインにしてください。

- **オーバーレイ（背景）：**
  - 画面全体を覆う固定レイヤー（`position: fixed; inset: 0; background: rgba(0, 0, 0, 0.75); z-index: 130;`）。
- **モーダル本体（金銀風ウィンドウ）：**
  - 幅 `92%`（`max-width: 380px;`）、背景 `#F8F8F8`、文字・枠線 `#181818`、フォント `DotGothic16`。
  - 太めの黒枠（`border: 4px solid #181818;`）＋内側の影で二重枠を再現する。
- **ヘッダーエリア：**
  - 見出し：`ピックの うらめんを スキャン`
  - ステータス表示（`statusMessage` があればそれを優先、なければ状態に応じて表示）：
    - 通常／探索中：`わくに ピックの うらめんを あわせてね！`
    - 検出中（`DETECTED`）：`ピックを はっけん！ そのまま まってね！`
    - 送信中（`isSubmitting`）：`サーバーへ そうしんちゅう...`
- **カメラビューファインダーエリア：**
  - 幅100%、高さ `280px〜320px` 程度、黒背景、`position: relative; overflow: hidden;`。
  - `<video>` を `object-fit: cover; width: 100%; height: 100%;` で表示する。
  - **ピック裏面合わせ用ガイド枠（状態連動）：**
    - 映像中央に縦長（幅 `55%` × 高さ `75%` 程度、`pointer-events: none;`）の枠をオーバーレイ表示する。
    - 探索中：黄色の点線（`border: 3px dashed #F8C028;`）
    - 検出中（`DETECTED`）：緑の実線（`border: 4px solid #30B830;`）
    - 送信中（`isSubmitting`）：青の実線（`border: 4px solid #2860D8;`）＋半透明オーバーレイで処理中であることを示す。
- **操作ボタンエリア（下部）：**
  1. **`しゅどうで さつえい`**（自動検出が反応しづらい時やテスト用の補助ボタン。カメラ未準備または `isSubmitting` 時は `disabled`）
  2. **`とじる`**（サブボタン・押下で `onClose()` を実行）

## 5. 実行・完了手順

1. `CameraScanModal` のコンポーネントファイルとCSSファイルを作成する。
2. 既存ファイル（`App.jsx`、`BattleScreen.jsx` 等）が一切変更されていないことを確認する。
3. 構文エラーやビルドエラーがないか（`npm run build` 等で）確認し、問題なければ即座に完了報告を行う。
