# 修正指示書：ずんだもん音声ファイルが再生されず元々のTTSが鳴る不具合の修正

## 1. 問題の概要

VOICEVOX によるずんだもん音声ファイルは生成済みだが、画面操作時に音声ファイルではなく元々の Web Speech API（`speechSynthesis`）が「〜なのだ！」のテキストを読み上げてしまっている。

## 2. 事前調査（必ず最初に実行すること）

コードを変更する前に、以下を確認して原因を特定すること。

1. `battle-app/public/voices` 配下のディレクトリ構造と、生成済みの全音声ファイル名・拡張子（`.wav` / `.mp3`）を一覧確認する。
2. 以下のファイルをすべて読み込み、現在の呼び出し関係を確認する：
   - `battle-app/src/utils/battleTts.js`
   - `battle-app/src/i18n/` 配下の全ファイル（`ja.json` 等）
   - `speak` または `battleTts` を import している全コンポーネント（`EntryScreen.jsx`, `OnlineLobbyScreen.jsx`, `BattleScreen.jsx`, `OnlineBattleScreen.jsx` 等）

## 3. 修正要件

1. **固定ガイダンスの確実な音声ファイル再生（日本語設定時）**
   - 言語設定が日本語（`ja`）の場合、固定ガイダンスは**必ず `public/voices/` 配下の生成済み音声ファイル（`Audio`）で再生**すること。
   - 画面コンポーネント側から翻訳済みテキスト（`"〜なのだ！"`）を渡してしまっている場合は、メッセージキー（例：`speakKey("turn_p1")`）で呼び出す形に統一し、実際の音声ファイルパスと 1 対 1 で確実に一致させること。
2. **日本語固定ガイダンスでの Web Speech API フォールバック禁止**
   - 日本語モードで固定ガイダンスを再生する際、`Audio` 再生に失敗しても**絶対に `window.speechSynthesis` へフォールバックしない**こと。
   - 再生エラー時は `console.error("[battleTts] voice play failed:", src, err)` のようにパス付きでログ出力するだけに留めること（Web Speech API は、英語モード時およびポケモン名・技名を含む動的メッセージにのみ使用する）。
3. **既存の音声制御との整合性維持**
   - ヘッダーの「🗣️ こえ: ON/OFF」（`ttsMuted`）ミュート状態、連続タップ時の前の音声の停止（`pause()` / `currentTime = 0`）、iOS/Safari 向けのアンロック処理が正しく機能することを維持する。

## 4. 検証手順

修正完了後、以下を実行して問題がないことを確認すること。

1. `cd battle-app && npm run build` がエラーなく成功すること。
2. 既存の単体テスト・E2Eテスト（`node test-fatigue.mjs`, `node verify-effectiveness.mjs`, `npm run test:e2e`）がすべて PASS すること。
3. 完了報告にて、実際に参照している音声ファイルパスと修正した原因（キー不一致・パス不一致・フォールバック等）を簡潔に報告すること。
