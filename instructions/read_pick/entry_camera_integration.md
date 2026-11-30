# 指示書：Step B-3 エントリー画面へのカメラ読み取り機能の合体

あなたはレトロゲーム（ゲームボーイカラー・ポケットモンスター金銀世代）のフロントエンドエンジニアです。
Step B-1・B-2で作成した `CameraScanModal`、ONNX推論ヘルパー（`pickDetector`）、サーバー送信クライアント（`pickApi`）を**既存のエントリー画面（P1/P2 6体選択画面）に統合**し、カメラでフレンダピックを読み取ってチームへ登録できるようにしてください。

## 0. 最重要ルール（スコープ厳守）

既存のバトルや手動選択の動作を壊さず確実に完了させるため、以下を厳守してください。

- **既存バトル画面の編集禁止：** `BattleScreen.jsx`、`BattleScreen.css`、`BenchSelectModal`、`ResultModal` は**一切編集しないでください**。
- **手動選択機能の維持（フォールバック）：** すでに実装されている「ポケモン一覧をタップして6体選ぶ機能」は削除せず、そのまま残してください（カメラが使えない環境や認識しづらいときのフォールバックとして併用します）。
- **変更対象ファイル：** 原則として**エントリー画面のコンポーネント**（`EntryScreen.jsx` または `App.jsx` 内のエントリー部分、および必要に応じてそのCSS）のみを最小限の差分で編集してください。

## 1. 追加するState（エントリー画面）

エントリー画面内に以下のStateを追加してください。

- `isCameraOpen`（`boolean`, 初期値 `false`）：`CameraScanModal` の開閉状態
- `isSubmitting`（`boolean`, 初期値 `false`）：サーバーへ画像送信中フラグ
- `scanStatusMessage`（`string`, 初期値 `''`）：モーダル内に表示する状態・エラーメッセージ
- `isModelReady`（`boolean`, 初期値 `false`）：ONNXモデルの読み込み完了フラグ
- `entryNotice`（`string`, 初期値 `''`）：スキャン成功時などにエントリー画面側へ短く表示する通知（例：`リザードンを とうろくした！`）

## 2. UIの追加（「📷 カメラで スキャン」ボタン）

現在エントリー中のプレイヤー（P1 または P2）のチーム選択エリアの上部（または見やすい位置）に、金銀風のボタンを1つ追加してください。

- **ラベル：** `📷 ピックを スキャン`
- **無効化条件（`disabled`）：** 現在のプレイヤーの選択済みポケモン数がすでに **6体** に達している場合は `disabled` にする。
- **ボタン押下時（`handleOpenCamera`）：**
  1. `setScanStatusMessage('モデルを じゅんびちゅう...')` をセットして `setIsCameraOpen(true)` でモーダルを開く。
  2. `loadPickDetectorModel()` を非同期で実行する：
     - 成功時：`setIsModelReady(true)`、`setScanStatusMessage('')`（モーダル標準の案内メッセージに戻す）。
     - 失敗時（モデル未配置やWASMエラー時）：クラッシュさせず、`setIsModelReady(false)` にしたまま `setScanStatusMessage('じどうけんしゅつ オフ。しゅどうボタンで とってね！')` を表示する（手動撮影ボタンでテスト・利用できるようにする）。

## 3. `CameraScanModal` の接続と認識フロー

エントリー画面のJSX内に `CameraScanModal` を配置し、以下のように接続してください。

```jsx
<CameraScanModal
  isOpen={isCameraOpen}
  isSubmitting={isSubmitting}
  statusMessage={scanStatusMessage}
  onFrame={isModelReady ? handleCameraFrame : undefined}
  onCapture={handleCameraCapture}
  onClose={handleCloseCamera}
/>
```

### ① `handleCameraFrame(canvas224)`（ONNX自動検出）

- `detectPickBack(canvas224)` を呼び出し、その結果（`isDetected` またはオブジェクト）を返す。
- 例外が発生した場合は `console.error` のみ行い `false` を返して画面を止めないこと。

### ② `handleCameraCapture(highResDataUrl)`（サーバー送信 → チーム登録）

1. すでに `isSubmitting` が `true` なら多重送信防止のため即座に `return`。
2. `setIsSubmitting(true)`、`setScanStatusMessage('ピックを にんしき ちゅう...')` をセットする。
3. `try` ブロック内で `const result = await recognizePickImage(highResDataUrl);` を実行する。
4. **アプリ内マスターデータとの照合：**
   - 既存のポケモンデータ一覧から、以下の優先順位で該当ポケモンを検索する：
     1. `result.pokemonId` と `pokemon.id` が一致するもの（文字列・数値の型差を吸収するため `String(...)` 比較を推奨）
     2. 見つからない場合、`result.name` と `pokemon.name` が一致するもの
5. **照合結果による分岐：**
   - **該当ポケモンが見つからない場合：**
     - `setScanStatusMessage('ポケモンが みつかりませんでした。もういちど ためしてね！')` を表示し、モーダルは開いたままにする。
   - **すでに6体選択済み、または既存ルールで追加不可（重複禁止など）の場合：**
     - 既存の手動選択と同じルールに従い、追加できない旨を `setScanStatusMessage` で通知する（例：`すでに えらばれている ポケモンだよ！`）。
   - **登録成功の場合：**
     - 既存の手動選択と同じロジックで、現在のプレイヤー（P1 または P2）のチーム配列にそのポケモンを追加する。
     - `setEntryNotice(`${matchedPokemon.name} を スキャンで とうろくした！`)` を表示する。
     - 誤って同じピックを連続送信しないよう、**1体登録するごとに一旦 `setIsCameraOpen(false)` でモーダルを閉じる**（プレイヤーが6体枠に入ったのを確認して次の操作へ進める安全設計）。
6. **`catch` ブロック（通信エラー等）：**
   - `console.error(err)` を行い、`setScanStatusMessage('つうしんエラー。もういちど ためしてね！')` を表示する（モーダルは閉じず再試行できるようにする）。
7. **`finally` ブロック：**
   - 必ず `setIsSubmitting(false)` を実行する。

### ③ `handleCloseCamera()`

- `setIsCameraOpen(false)`、`setIsSubmitting(false)`、`setScanStatusMessage('')` を実行する。

## 4. 実行・確認手順

1. エントリー画面を最小限の差分で更新する。
2. `BattleScreen.jsx` など他の既存ファイルが変更されていないことを確認する。
3. ビルド・起動し、以下の点を確認して完了報告を行うこと。
   - エントリー画面に「📷 ピックを スキャン」ボタンが表示され、6体未満のときに押すと `CameraScanModal` が開くこと。
   - モデル読み込み成功時は自動検出（`onFrame`）が有効になり、読み込み失敗時でもエラーメッセージを出した上で「しゅどうで さつえい」ボタンが使えること。
   - 撮影・サーバー送信後に該当ポケモンが現在のプレイヤー（P1/P2）のチーム枠に追加され、そのまま既存の「手動選択」と混ぜて6体揃えてバトル画面へ進めること。
   - サーバー未起動や通信エラー時でもアプリがクラッシュせず、メッセージ表示後にモーダルを閉じて手動選択へ戻れること。
