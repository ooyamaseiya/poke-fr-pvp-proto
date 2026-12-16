# 修正指示書：スプラッシュ表示時間の調整と技・ポケモン名読み上げの完全排除

## 目的

以下の3点を確実に実施してください。

1. **バトルフェーズ間のスプラッシュ表示時間を約3秒（`3000`ms）に変更する**
2. **技を出したときの音声読み上げ（TTS / ずんだもん音声再生・ポケモン名の読み上げ）をコードから完全に排除する**
3. **読み上げコードの完全排除を確認したあと、不要になった音声ファイル（`battle-app/public/voices/pokemon/*.wav`）を削除する**

---

## ステップ1：事前調査（コード検索）

※ ファイルを編集・削除する前に、必ずリポジトリ全体から関連箇所を検索・特定してください。

1. `battle-app/src/` 配下で以下のキーワードを検索し、該当ファイルと行番号をすべてリストアップする。
   - `speak(`
   - `voices/pokemon` または `.wav`
   - `Audio(`
2. `battle-app/src/` 配下で以下を検索し、バトルフェーズ間のスプラッシュ（ターン間・交代・手渡し・カットイン等の自動遷移）のタイマー処理を特定する。
   - `setTimeout`
   - `waitStep`
   - `delayMs`
   - `splash` / `handover`

---

## ステップ2：バトルフェーズ間のスプラッシュ表示時間を 3秒（3000ms）に変更

バトルフェーズ間に挟まれるスプラッシュ（自動遷移する演出・中継表示）の表示時間を `3000`（3秒）に設定してください。

- **確認・修正対象ファイル**:
  - `battle-app/src/components/BattleScreen.jsx`
  - `battle-app/src/components/OnlineBattleScreen.jsx`
  - `battle-app/src/components/HandoverScreen.jsx`（`delayMs` 等の自動遷移タイマーがあれば `3000` に変更）
  - `battle-app/src/utils/battleAnimation.js`（必要に応じてスプラッシュ相当のステップ待機時間を確認）
  - その他、スプラッシュ表示用に新規・既存で存在しているコンポーネント

- **修正ルール**:
  - バトル中のフェーズ遷移（ターン開始・交代・手渡し・スプラッシュ表示など）で自動的に次のフェーズへ進むタイマー（`setTimeout` や `waitStep(...)`）が `3000`ms 未満（例: `1000`〜`2500`ms など）になっている箇所を `3000` に変更する。
  - ユーザーがボタン（「OK」など）を押して手動で進む画面の場合は、自動遷移タイマーの有無を確認し、スプラッシュとして自動表示している箇所のみ `3000`ms に調整する。

---

## ステップ3：技発動時およびポケモン名の読み上げ処理をコードから完全排除

技を出したときの音声読み上げ（`speak(...)` の呼び出しや、ずんだもん `.wav` 音声の再生処理）をすべて削除・無効化してください。

- **対象ファイル 1: `battle-app/src/utils/battleAnimation.js`**
  - `playAttackSequence` 関数内の `announce` フェーズ等にある `speak(speakAttackText);` および `.wav` 音声再生処理を削除する。
  - `speakAttackText` 引数は呼び出し元とあわせて削除するか、互換性のため引数に残す場合でも内部で一切使用しないようにする。
  - ファイル内で `speak` が不要になった場合は `import { speak } from "./battleTts.js";` を削除する。

- **対象ファイル 2: `battle-app/src/components/BattleScreen.jsx` および `battle-app/src/components/OnlineBattleScreen.jsx`**
  - 技の宣言・攻撃発動・ポケモン名の読み上げを行っている `speak(...)` 呼び出し、および `voices/pokemon/*.wav` を再生するコード（`new Audio(...)` 等）をすべて削除する。
  - `speakAttackText` 等のプロパティを渡している箇所があれば削除する。

- **対象ファイル 3: その他のファイル（ステップ1の検索結果に基づく）**
  - `battle-app/src/` 内の他ファイル（`utils/` や `components/` 等）に `voices/pokemon` を参照してポケモン名や技名を読み上げるヘルパー関数・再生処理がある場合は、その処理もすべて削除する。

- **維持すべきファイル・関数（削除禁止）**:
  - `battle-app/src/utils/battleTts.js` 自体は他画面やヘッダーの音声ON/OFFトグル（`useBattleAudio.js` / `BattleAudioControls.jsx`）から参照されているため、**ファイル自体の削除やエクスポート関数（`getTtsMuted`, `setTtsMuted`, `speak`, `stopSpeaking`, `unlockTts`）の削除は行わないこと**。

---

## ステップ4：読み上げコード排除の確認と `.wav` ファイルの削除

**※ 必ずステップ3のコード修正を完了し、コード内に参照が残っていないことを確認してから削除を実行してください。**

1. **参照残存チェック**:
   - プロジェクト全体で `voices/pokemon` や `.wav`、技・ポケモン名の読み上げ用 `speak(` が残っていないことを検索して確認する。
2. **音声ファイルの削除**:
   - 参照が完全に排除されたことを確認したうえで、`battle-app/public/voices/pokemon/` 配下のすべての `.wav` ファイル（`battle-app/public/voices/pokemon/*.wav`）を削除する。
   - フォルダが空になった場合は、必要に応じて `battle-app/public/voices/pokemon` ディレクトリ自体も整理してよい（他に保持すべき `.gitkeep` 等があれば確認する）。

---

## 完了条件（セルフチェック）

作業完了後、以下をすべて確認して報告してください。

1. `battle-app` ディレクトリでビルドが通り、構文エラーや未定義参照エラーが発生しないこと（`npm run build` 等で確認）。
2. バトルフェーズ間のスプラッシュ表示が約3秒（`3000`ms）表示されること。
3. 技を出したときにポケモン名・技名の読み上げ（Web Speech API およびずんだもん `.wav` 再生の両方）が一切実行されないこと。
4. `battle-app/public/voices/pokemon/*.wav` がすべて削除されており、コード内にリンク切れ（404リクエスト）が発生しないこと。
