# 指示書：Step BGM-1 フェーズ別 BGM 再生システム（`.mp3` / `.wav` 対応）＆ `README.md` 追記

あなたは React / Web Audio（HTMLAudioElement）フロントエンドエンジニアです。
ユーザーが用意した著作権フリーの `.mp3` または `.wav` ファイルを配置するだけで、ゲームのフェーズごとに BGM が自動切り替え再生される仕組みを実装してください。また、配置ディレクトリとファイル名のルールを `README.md` に明記してください。

## 0. 最重要ルール（スコープ厳守・既存機能保護）

すでに正常動作しているオフライン対戦・オンライン対戦（PvP / CPU）・カメラ認識・8bit SE・TTS 音声ガイド・エフェクト・バックエンドを壊さないため、以下を厳守してください。

- **作成・編集対象ファイル：**
  1. 【新規】`public/bgm/.gitkeep`（BGM ファイル配置用ディレクトリの作成）
  2. 【新規】`src/utils/battleBgm.js`（BGM 再生・ループ・フェーズ切替・ミュート管理・自動再生制限解除）
  3. 【更新】`src/App.jsx`（タイトル／ロビー／エントリー画面での BGM 制御）
  4. 【更新】`src/BattleScreen.jsx`（バトル中・リザルト時の BGM 切替＋ヘッダーに BGM ON/OFF ボタン追加）
  5. 【更新】`src/components/OnlineBattleScreen.jsx`（または `src/OnlineBattleScreen.jsx`：同上）
  6. 【更新】`README.md`（BGM ファイルの配置場所・ファイル名ルール・対応形式の追記）
- **編集禁止ファイル：** `src/utils/battleSfx.js`、`src/utils/battleTts.js`、`AttackEffectOverlay.jsx`、`SpecialCutInOverlay.jsx`、`CameraScanModal.jsx`、`server/` 配下、`ocr_server/` 配下、`vite.config.js`、`package.json` は**一切編集しないでください**。
- **新規ライブラリ禁止：** ブラウザ標準の `Audio`（`HTMLAudioElement`）のみを使用してください。
- **ファイル未配置時の安全動作：** `public/bgm/` に音声ファイルが 1 つも入っていない状態（または一部だけ入っている状態）でも、コンソールに未処理エラーを出さず静かに無音で動作し続けること。

---

## 1. BGM 配置ディレクトリとファイル名ルール

- **配置ディレクトリ：** `public/bgm/`（Vite により `/bgm/<ファイル名>` として配信される）
- **対応フォーマット：** `.mp3` または `.wav`（同じフェーズで両方存在する場合は `.mp3` を優先し、`.mp3` が見つからない・読み込めない場合は自動的に `.wav` を試行する）
- **フェーズ別ファイル名（固定）：**
  1. `title.mp3` / `title.wav` — タイトル・ロビー・エントリー（パーティ選択）画面
  2. `battle.mp3` / `battle.wav` — バトル中（オフライン・オンライン共通）
  3. `victory.mp3` / `victory.wav` — 試合終了（勝利時）※ループなし（`loop: false`）
  4. `defeat.mp3` / `defeat.wav` — 試合終了（敗北・引き分け時）※ループなし（`loop: false`）

---

## 2. `src/utils/battleBgm.js` の新規作成

既存の `battleSfx.js` / `battleTts.js` と統一感のあるユーティリティとして実装してください。

### ① ミュート状態管理

- `localStorage` キー：`pokemon_battle_bgm_muted`（デフォルトは `false`＝BGM ON）。
- `getBgmMuted()` / `setBgmMuted(muted)` をエクスポートする。
- `setBgmMuted(true)` が呼ばれたときは再生中の `Audio` を即座に停止（`pause()`）する。
- `setBgmMuted(false)` が呼ばれたときは、現在指定されているトラック（`currentTrack`）があれば再生を再開する。

### ② 再生・切替・停止関数

1. **`playBgm(trackName, { loop = true, volume = 0.3 } = {})`**
   - **TTS（音声ガイド）や 8bit SE の聞き取りやすさを優先**し、デフォルト音量は控えめ（`0.3` 程度）にする。
   - **途切れ防止：** すでに同じ `trackName` が再生中（または待機中）であれば、最初からやり直さずそのまま継続する。
   - 別の `trackName` へ切り替えるときは、前の `Audio` を停止（`pause()`＋`currentTime = 0`）してから新しいトラックをロードする。
   - **`.mp3` → `.wav` 自動フォールバック：**
     - まず `/bgm/${trackName}.mp3` で再生を試みる。
     - `error` イベント（404 等）が発生したら `/bgm/${trackName}.wav` に切り替えて再試行する。
     - `.wav` も失敗した場合は、そのトラックは未配置とみなして静かに終了する（無限ループさせないこと）。
   - **ブラウザ自動再生制限（Safari / スマホ）対策：**
     - `audio.play()` が `NotAllowedError` 等で reject された場合、エラーにせず `pendingPlay = true` として記憶する。
     - `window` に `{ once: true }` の `pointerdown` / `keydown` リスナーを 1 回だけ登録し、ユーザーが画面をタップ・クリックした瞬間に自動で再生を開始する。
2. **`stopBgm()`**
   - 再生中の `Audio` を停止し、`currentTrack = null` に戻す。

---

## 3. 各画面への組み込み仕様

### ① `App.jsx`（タイトル／ロビー／エントリー画面）

- 現在の画面状態（タイトル・ロビー・エントリー）が表示されている間、`useEffect` で `playBgm('title', { loop: true })` を呼び出す。
- バトル画面（オフライン／オンライン）へ遷移したときはバトル画面側の制御に委ねる。

### ② `BattleScreen.jsx`（オフラインバトル画面）

- **ヘッダーに BGM ON/OFF ボタンを追加：**
  - 既存の `🔊 SE: ON` / `🗣️ こえ: ON` ボタンの隣に、同じスタイルで `🎵 BGM: ON` / `🔇 BGM: OFF` ボタンを配置する。
- **フェーズ連動：**
  - 通常バトル中（`turnPhase !== PHASE_RESULT`）：`playBgm('battle', { loop: true })`
  - リザルト表示時（`turnPhase === PHASE_RESULT && battleResult`）：
    - `battleResult.winner === 'DRAW'` → `playBgm('defeat', { loop: false })`
    - それ以外（P1 または P2 の勝利） → `playBgm('victory', { loop: false })`
  - 再戦（`resetAll`）で `PHASE_SELECT_P1` に戻ったら自動的に `playBgm('battle', { loop: true })` に切り替わること。

### ③ `OnlineBattleScreen.jsx`（オンラインバトル画面）

- **ヘッダーに BGM ON/OFF ボタンを追加：** オフライン画面と同様に配置する。
- **フェーズ連動：**
  - 通常バトル中（`isAnimating || roomState.status !== 'RESULT'`）：`playBgm('battle', { loop: true })`
  - リザルト表示時（`!isAnimating && roomState.status === 'RESULT' && roomState.battleResult`）：
    - `roomState.battleResult.winner === myPlayer` → `playBgm('victory', { loop: false })`
    - それ以外（敗北または引き分け） → `playBgm('defeat', { loop: false })`
  - 再戦で `status === 'SELECT'` に戻ったら自動的に `playBgm('battle', { loop: true })` に切り替わること。

---

## 4. `README.md` への追記仕様

プロジェクトルートの `README.md` に「BGM の設定方法（任意）」セクションを追記し、以下を分かりやすく記載してください。

- **配置先ディレクトリ：** `public/bgm/`
- **対応ファイル形式：** `.mp3` または `.wav`（両方ある場合は `.mp3` が優先されます）
- **ファイル名一覧テーブル：**
  | ファイル名（`.mp3` または `.wav`） | 再生されるフェーズ | ループ |
  | :--- | :--- | :---: |
  | `title.mp3` / `title.wav` | タイトル・ロビー・ポケモン選択画面 | あり |
  | `battle.mp3` / `battle.wav` | バトル中（オフライン・オンライン共通） | あり |
  | `victory.mp3` / `victory.wav` | 試合終了（勝利時） | なし |
  | `defeat.mp3` / `defeat.wav` | 試合終了（敗北・引き分け時） | なし |
- **注意事項：** ファイルが配置されていないフェーズは無音で動作し、エラーにはなりません。著作権フリーの音源をご自身で配置してご利用ください。

---

## 5. 実行・確認手順

1. `public/bgm/.gitkeep` と `src/utils/battleBgm.js` を作成し、`App.jsx`、`BattleScreen.jsx`、`OnlineBattleScreen.jsx`、`README.md` を更新する。
2. 編集禁止ファイル（`battleSfx.js`、`battleTts.js`、`server/`、`ocr_server/` 等）が一切変更されていないことを確認する。
3. `npm run build` を実行し、ビルドエラー・構文エラーがないことを確認する。
4. 完了報告にて、実装した `battleBgm.js` の仕様・各画面の切替タイミング・`README.md` への追記内容を簡潔に報告すること。
