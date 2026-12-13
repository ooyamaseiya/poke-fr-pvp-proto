# 実装指示書：Step B「技登録コンソール（`/admin/moves`）編集フォームのパラメータ拡張 ＆ デフォルト値設定」

## 1. 目的

Step A で追加した 4 つの技エフェクト調整パラメータ（`fxDurationMs` / `fxIntervalMs` / `fxScale` / `fxShake`）を、管理者コンソール（`/admin/moves`）の登録・編集フォームから直感的に入力・編集・保存できるようにする。
また、新規作成時やリセット時に標準的なデフォルト値が自動セットされるようにし、入力の手間を省く。

※リアルタイムプレビューのバトル画面準拠レイアウト化（プレイヤー1左下・プレイヤー2右上配置）は **Step C** で行うため、本ステップ（Step B）では **フォーム UI の追加・デフォルト値制御・API 送受信の接続** に集中すること。

## 2. 事前確認（コード変更前に必ず実行すること）

実装前に以下のファイルを読み込み、現在の `/admin/moves` の HTML 構造・JS フォーム処理・API 送信仕様を確認すること。

1. `server/public/moves.html`
2. `server/public/moves.js`
3. `server/public/admin.css`
4. `server/routes/admin.js`（`POST /api/admin/moves` の受け取り仕様）

## 3. 実装要件

### 要件①：デフォルト値定数の定義（`server/public/moves.js`）

フォームの初期値・クリア時・未入力補完で共通して使うデフォルト値オブジェクトを定義する。

```js
const MOVE_FX_DEFAULTS = {
  fxDurationMs: 450, // 演出時間（ms）
  fxIntervalMs: 350, // 技ごとの間隔・余韻（ms）
  fxScale: 0.7, // サイズ倍率（バトル画面で大きすぎない標準サイズ）
  fxShake: "normal", // 画面揺れ強度（"none" | "normal" | "strong"）
};
```

### 要件②：編集フォームへの 4 項目の入力欄追加（`server/public/moves.html`）

既存の「技登録・編集フォーム」内のエフェクト設定セクションに、以下の 4 つの入力フィールドを追加する（既存の `admin.css` の `.grid-2` / `.field-row` スタイルに合わせる）。

1. **演出時間 (`fxDurationMs`)**:
   - `<input type="number" id="fieldFxDurationMs" min="150" max="2000" step="50" value="450" />`
   - ラベル：`演出時間 (ms)` / ヒント：`エフェクトを表示する長さ（標準: 450ms）`
2. **技ごとの間隔 (`fxIntervalMs`)**:
   - `<input type="number" id="fieldFxIntervalMs" min="100" max="2000" step="50" value="350" />`
   - ラベル：`技ごとの間隔 (ms)` / ヒント：`被弾リアクション・次行動までの間（標準: 350ms）`
3. **サイズ倍率 (`fxScale`)**:
   - `<input type="number" id="fieldFxScale" min="0.2" max="2.0" step="0.05" value="0.7" />`
   - ラベル：`エフェクトサイズ倍率` / ヒント：`描画サイズの大きさ（標準: 0.7 / 1.0で等倍）`
4. **レイヤー3 画面揺れ (`fxShake`)**:
   - `<select id="fieldFxShake">`
     - `<option value="none">なし (none)</option>`
     - `<option value="normal" selected>ふつう (normal)</option>`
     - `<option value="strong">つよい (strong)</option>`
   - ラベル：`着弾時の画面揺れ` / ヒント：`レイヤー3着弾時のステージ振動の強さ`
5. **補助ボタン（「標準値をセット」）**:
   - エフェクト調整セクション内に `<button type="button" id="resetFxParamsBtn" class="btn btn-mini">エフェクト数値を標準に戻す</button>` を配置する。

### 要件③：フォームの読込・送信・クリア・一覧表示の連動（`server/public/moves.js`）

1. **新規作成・フォームクリア時 (`clearForm`)**:
   - `fieldFxDurationMs` に `450`、`fieldFxIntervalMs` に `350`、`fieldFxScale` に `0.7`、`fieldFxShake` に `"normal"` をセットする。
   - 「エフェクト数値を標準に戻す」ボタン押下時も、これら 4 項目を `MOVE_FX_DEFAULTS` の値に戻す。
2. **既存技の編集時 (`startEdit`)**:
   - 選択された技オブジェクトから `fxDurationMs` / `fxIntervalMs` / `fxScale` / `fxShake` を各入力欄へ反映する（未設定・`null` の場合は `MOVE_FX_DEFAULTS` の値を入れる）。
3. **保存送信時 (`POST /api/admin/moves`)**:
   - バリデーションと数値変換を行い、ペイロードに以下を含めて送信する：
     - `fxDurationMs`: 正の整数（空欄時は `450`）
     - `fxIntervalMs`: `0` 以上の整数（空欄時は `350`）
     - `fxScale`: `0.1` 以上の数値 `Number(...)`（空欄時は `0.7`）
     - `fxShake`: `"none"` / `"normal"` / `"strong"` のいずれか（空欄時は `"normal"`）
4. **登録済み技一覧カードの表示拡張**:
   - 一覧の各技カード（または詳細バッジ）に、`サイズ: 0.7x / 時間: 450ms / 間隔: 350ms / 揺れ: ふつう` のように現在の設定値がひと目で分かるサマリー表示を追加する。

## 4. 制約事項・禁止事項

- `battle-app/dist/` 配下のファイルは編集しないこと。
- フロントエンドのゲーム画面（`src/` 配下）は本ステップでは変更しないこと。
- 既存の技登録・編集・削除・PokeAPI自動補完・テスト再生の動作を壊さないこと。

## 5. 完了条件・検証手順

1. サーバーを起動（`cd battle-app && npm run server`）し、ブラウザで `http://localhost:3001/admin/moves` を開く。
2. 初期状態で「演出時間: 450」「技ごとの間隔: 350」「エフェクトサイズ倍率: 0.7」「着弾時の画面揺れ: ふつう」がデフォルト入力されていることを確認する。
3. 数値を変更（例：サイズ `0.5`、時間 `600`、間隔 `400`、揺れ `つよい`）して保存し、ページ再読み込み後に「編集」ボタンを押したとき、保存した値がフォームと一覧カードに正しく反映されていることを確認する。
