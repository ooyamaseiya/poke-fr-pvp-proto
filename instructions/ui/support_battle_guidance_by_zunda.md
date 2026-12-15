# 修正指示書：バトル画面の音声ガイダンスをずんだもん音声へ統一

## 1. 現状の問題

ルーム作成画面（`OnlineLobbyScreen.jsx`）やポケモン選択画面（`EntryScreen.jsx`）では生成済みのずんだもん音声（`.wav`）が再生されるが、バトル画面（`BattleScreen.jsx` および `OnlineBattleScreen.jsx`）に入ると、ターン案内などの固定ガイダンスまで既存の Web Speech API（`speechSynthesis`）で再生されてしまう。

## 2. 事前確認（必ず最初に実行すること）

1. `battle-app/public/voices/` 配下に生成済みの `.wav` ファイル一覧を確認する。
2. `battle-app/src/utils/battleTts.js` と `battle-app/src/i18n/locales/ja.json` を読み込み、現在どのキー・テキストが音声ファイルにマッピングされているか確認する。
3. すでにずんだもん音声が正しく鳴っている `EntryScreen.jsx` と `OnlineLobbyScreen.jsx` の呼び出し方を確認する。
4. `BattleScreen.jsx` と `OnlineBattleScreen.jsx` の `speak` 呼び出し箇所をすべて確認する。

## 3. 修正要件

1. **バトル画面の固定ガイダンスをすべてずんだもん音声（`.wav`）に統一する**
   `BattleScreen.jsx` と `OnlineBattleScreen.jsx` にある以下の固定ガイダンスを、`EntryScreen.jsx` / `OnlineLobbyScreen.jsx` と同じ方式（音声ファイル再生）に統一すること：
   - ターン選択案内（P1のターン / P2のターン / 自分のターン）
   - 相手待機案内（「あいてをまっているよ」）
   - スマホ受け渡し案内（「プレイヤー2にわたしてね」）
   - 控え交代案内（「つぎにだすポケモンをえらんでね」「あいてがポケモンをえらんでいるよ」）
   - 勝敗リザルト案内（P1の勝ち / P2の勝ち / 君の勝ち / 相手の勝ち / 引き分け）
   - 確認メッセージ（「これでよければオッケーをおしてね」※ポケモン名を含む動的読み上げではなく、固定のずんだもん音声ファイルで再生してよい）
2. **不足している音声ファイルがある場合の対応**
   - もし `public/voices/` にバトル画面用の `.wav` ファイルが不足している場合は、`ja.json` にキーを追記したうえで、音声生成スクリプト（`python3 scripts/generate_voices.py` 等）を再実行して不足分の `.wav` ファイルを生成すること。
   - もし VOICEVOX Engine が起動していない環境で生成できない場合は、既存ファイルまたはダミーではなく、生成コマンドと不足キー一覧を報告すること。
3. **動的セリフ（技発動・撃破）の扱い**
   - 攻撃宣言（「〇〇の△△！」）や撃破（「〇〇はたおれた！」）のようにポケモン名・技名が動的に変わる箇所のみ、従来の Web Speech API フォールバックを維持する（固定ガイダンスでは絶対に Web Speech API へフォールバックしないこと）。

## 4. 検証手順

1. `cd battle-app && npm run build` がエラーなく完了すること。
2. `node test-fatigue.mjs` / `node verify-effectiveness.mjs` / `npm run test:e2e` がすべて PASS すること。
3. `BattleScreen.jsx` と `OnlineBattleScreen.jsx` から呼び出されるすべての固定ガイダンスが、実在する `.wav` ファイルパスに解決されることを確認し、結果を報告すること。
