# 指示書：Step TTS-1 Web Speech API 音声ガイド（`battleTts.js`）＆ 各画面ガイダンス実装

あなたは React / Web Speech API フロントエンドエンジニアです。
5歳の子供でも文字を読まずに直感的に遊べるよう、ブラウザ標準の **Web Speech API（`window.speechSynthesis`）** を使った音声ガイドモジュール `src/utils/battleTts.js` を作成し、**ロビー画面・エントリー画面・オフラインバトル画面・オンラインバトル画面**の各フェーズに合わせて「今なにをすべきか」を端的に読み上げる機能を実装してください。

## 0. 最重要ルール（スコープ厳守・既存機能保護）

すでに正常動作しているオフライン対戦・オンライン対戦（PvP / CPU）・カメラ認識・8bit SE・エフェクト・バックエンドを壊さないため、以下を厳守してください。

- **作成・編集対象ファイル（5ファイルのみ）：**
  1. 【新規】`src/utils/battleTts.js`（Web Speech API ラッパー・ミュート管理・読み上げ整形）
  2. 【更新】`src/components/OnlineLobbyScreen.jsx`（または `src/OnlineLobbyScreen.jsx`）
  3. 【更新】`src/EntryScreen.jsx`（または `src/components/EntryScreen.jsx`）
  4. 【更新】`src/BattleScreen.jsx`（または `src/components/BattleScreen.jsx`）
  5. 【更新】`src/components/OnlineBattleScreen.jsx`（または `src/OnlineBattleScreen.jsx`）
- **編集禁止ファイル：** `src/utils/battleSfx.js`、`AttackEffectOverlay.jsx`、`SpecialCutInOverlay.jsx`、`CameraScanModal.jsx`、`BenchSelectModal.jsx`、`ResultModal.jsx`、`server/` 配下、`ocr_server/` 配下、`vite.config.js`、`package.json` は**一切編集しないでください**。
- **外部ライブラリ・音声ファイル禁止：** ブラウザ標準の `window.speechSynthesis` と `SpeechSynthesisUtterance` のみを使用してください。
- **非同期・ノンブロッキング：** 読み上げ完了を `await` してバトル進行を止めないこと（既存のテンポ・アニメーション時間を維持する）。

---

## 1. `src/utils/battleTts.js` の新規作成

既存の `battleSfx.js` と同じ使い勝手で呼び出せる音声ガイドモジュールを作成してください。

### ① ミュート状態管理

- `localStorage` キー：`pokemon_battle_tts_muted`（デフォルトは `false`＝音声 ON）。
- `getTtsMuted()` / `setTtsMuted(muted)` をエクスポートする。
- `setTtsMuted(true)` が呼ばれたときは、現在再生中の音声を即座に `stopSpeaking()` で停止する。

### ② 読み上げテキストの簡易整形（`normalizeSpeechText(text)`）

- 画面の分かち書きや英字略称が不自然に読まれないよう、読み上げ前に軽く整形する：
  - `P1` → `プレイヤー1`、`P2` → `プレイヤー2`、`CPU` → `コンピューター`、`HP` → `エイチピー`、`OK` → `オッケー`
  - 連続する空白を除去または短い区切りに整える。

### ③ 発話・停止・ロック解除関数

1. **`speak(text, { interrupt = true, rate = 1.05, pitch = 1.15 } = {})`**
   - `typeof window === 'undefined' || !('speechSynthesis' in window)`、またはミュート中、または `text` が空なら何もしない（絶対にエラーでクラッシュさせない）。
   - `interrupt === true` の場合、連打によるセリフ渋滞を防ぐため **`window.speechSynthesis.cancel()`** を呼んでから新しい `SpeechSynthesisUtterance` を生成・再生する。
   - `uttr.lang = 'ja-JP'`、`uttr.rate = rate`、`uttr.pitch = pitch`（少し高めで元気な声）。
   - `window.speechSynthesis.getVoices()` から `v.lang && v.lang.toLowerCase().startsWith('ja')` に一致する日本語音声があれば `uttr.voice` に設定する。
   - すべて `try { ... } catch { /* ignore */ }` で安全に囲む。
2. **`stopSpeaking()`**
   - `window.speechSynthesis.cancel()` を安全に呼び出す（画面アンマウント時のクリーンアップ用）。
3. **`unlockTts()`**
   - iOS / Safari の自動再生制限対策として、最初のボタンタップ時などに呼び出すと、未解除時のみ空文字またはごく短い無音発話を実行して音声エンジンを起こす（`unlocked` フラグで 1 回のみ実行）。

---

## 2. 各画面への音声ガイダンス組み込み仕様

**最重要ポイント（重複読み上げ防止）：**
オンライン画面では 1 秒ごとにポーリングで再描画が走るため、**「同じフェーズ・同じ案内を何度も繰り返し喋らない」** よう、`lastSpokenKeyRef = useRef("")` 等でキー管理し、**状態が変化した瞬間だけ 1 回 `speak(...)` を呼ぶ**こと。また、各画面のアンマウント時（`useEffect` クリーンアップ）に `stopSpeaking()` を呼ぶこと。

### ① ロビー画面（`OnlineLobbyScreen.jsx`）

- 入室メニュー表示時（`roomCode === null`）：
  - 「ルームをつくるか、あいことばをいれてね」
- ルーム作成後・P2 入室待ち（`roomCode !== null && mode !== 'cpu' && !oppJoined`）：
  - 「ルームができたよ！あいてにばんごうをおしえてね」
- 自分のパーティ登録済み・相手待ち（`hasSubmittedTeam && status !== 'SELECT'`）：
  - 「あいてのじゅんびをまっているよ」
- 各ボタン押下時に `unlockTts()` を呼ぶ。

### ② エントリー画面（`EntryScreen.jsx`）

- 画面表示時（初回マウント時）：
  - 1 プレイヤーモード（オンライン）：「たたかうポケモンを6たいえらんでね」
  - オフライン 2 人モード：「プレイヤー1とプレイヤー2のポケモンをえらんでね」
- 6 体揃った瞬間（未達成 → 達成に変わった 1 回のみ）：
  - 「6たいそろったよ！けっていをおしてね」
- ポケモン選択ボタン・おまかせボタン押下時に `unlockTts()` を呼ぶ。

### ③ オフラインバトル画面（`BattleScreen.jsx`）

- **ヘッダーに「こえ ON/OFF」トグルボタンを追加：**
  - 既存の `🔊 SE: ON` ボタンの隣に、同じデザインテイストで `🗣️ こえ: ON` / `🔇 こえ: OFF` ボタンを配置する。
- **フェーズ別の端的な音声ガイド：**
  - `PHASE_SELECT_P1` 開始時：「プレイヤー1のターン！たたかうポケモンをタップしてね」
  - `PHASE_SELECT_P2` 開始時：「プレイヤー2のターン！たたかうポケモンをタップしてね」
  - `PHASE_HANDOVER_TO_P2` / `PHASE_HANDOVER_REPLACE_P2` 表示時：「プレイヤー2にわたしてね」
  - ポケモン仮選択時（`pendingIndex` が変わったとき）：`「${p.name}！これでよければオッケーをおしてね」`（同時に `unlockTts()`）
  - 攻撃発動時（`executeSingleAttack` の `announce` フェーズ）：`「${attacker.name}の${attacker.moveName}！」`
  - ひんし確定時：`「${faintedName}はたおれた！」`
  - 控え交代モーダル表示時（`PHASE_REPLACE_P1` / `PHASE_REPLACE_P2`）：「つぎにだすポケモンをえらんでね」
  - リザルト表示時（`PHASE_RESULT`）：
    - `winner === 'P1'` → 「プレイヤー1のかち！やったね！」
    - `winner === 'P2'` → 「プレイヤー2のかち！やったね！」
    - `DRAW` → 「ひきわけ！」

### ④ オンラインバトル画面（`OnlineBattleScreen.jsx`）

- **ヘッダーに「こえ ON/OFF」トグルボタンを追加：**
  - オフライン画面と同様に `🔊 SE: ON` の隣に `🗣️ こえ: ON` / `🔇 こえ: OFF` ボタンを配置する。
- **フェーズ別の端的な音声ガイド（ポーリング重複防止必須）：**
  - 自分の選択待ち（`!isAnimating && status === 'SELECT' && !hasSelected`）：「たたかうポケモンをタップしてね」
  - ポケモン仮選択時（`pendingIndex` が変わったとき）：`「${p.name}！これでよければオッケーをおしてね」`（同時に `unlockTts()`）
  - 選択確定後・相手待ち（`!isAnimating && status === 'SELECT' && hasSelected`）：「あいてをまっているよ」
  - 演出再生中の攻撃発動時（`announce` フェーズ）：`「${atk.attackerName}の${atk.moveName}！」`
  - 演出再生中のひんし・後攻スキップ時：`「${name}はたおれた！」`
  - 自分の控え交代モーダル表示時（`showMyReplaceModal`）：「つぎにだすポケモンをえらんでね」
  - 相手の控え交代待ち時（`waitingOppReplace`）：「あいてがポケモンをえらんでいるよ」
  - リザルト表示時（`!isAnimating && status === 'RESULT' && battleResult`）：
    - `battleResult.winner === myPlayer` → 「きみのかち！やったね！」
    - `battleResult.winner === 'DRAW'` → 「ひきわけ！」
    - それ以外 → 「ざんねん、あいてのかち！」

---

## 3. 実行・確認手順

1. `src/utils/battleTts.js` を作成し、`OnlineLobbyScreen.jsx`、`EntryScreen.jsx`、`BattleScreen.jsx`、`OnlineBattleScreen.jsx` を更新する。
2. 編集禁止ファイル（`battleSfx.js`、`AttackEffectOverlay.jsx`、`server/`、`ocr_server/` 等）が一切変更されていないことを確認する。
3. `npm run build` を実行し、ビルドエラー・構文エラーがないことを確認する。
4. 完了報告にて、実装した `battleTts.js` の仕様・各画面の音声ガイド一覧・ポーリング重複防止の仕組みを簡潔に報告すること。
