# ブラウザ標準 TTS 完全廃止・ずんだもん WAV 音声再生への完全移行 実装指示書

## 0. 原因と目的

- **現状の不具合**: `battle-app/src/utils/battleTts.js` において、固定フレーズ（`speakKey`）は `/voices/ja/${voiceKey}.wav` を再生しているが、攻撃ポケモン選択時や技宣言時に呼ばれる動的フレーズ（`speakDynamic`）がブラウザ標準の `window.speechSynthesis`（Web Speech API）を呼び出しているため、機械音声（デフォルトTTS）が再生されてしまっている。また、`speakKey` でも WAV 読み込みエラー時に `speak()` へフォールバックする経路が残っている。
- **目的**: `window.speechSynthesis` の使用およびフォールバックを**完全に廃止**し、ポケモン選択確認・技選択確認・攻撃宣言・ひんし通知を含む**すべての音声をずんだもん（VOICEVOX）の `.wav` ファイル再生に完全移行**する。

## 1. 作業前の必須ルール（AGENTS.md 遵守）

- **コメント規約**: 変更履歴（`Step XX` や「以前は〜だった」）やコードを読めば分かる自明な説明は書かないこと。音声連結のタイミングや外部仕様（VOICEVOX API 等）など「理由（Why）」のみ1〜2行で記載すること。
- **残骸の削除**: `speechSynthesis` 関連の関数（`canSpeak`, `normalizeSpeechText`, `unlockTts` 内の無音発話など）は残さず削除または `<audio>` ベースに整理すること。
- **既存実装の確認**: 実装前に `battle-app/src/utils/battleTts.js`、`battle-app/scripts/generate-voices.mjs`、`battle-app/src/data/pokemonMaster.js`、`battle-app/server/` 配下の DB / API 実装、`BattleScreen.jsx`、`OnlineBattleScreen.jsx`、`BattleConfirmBox.jsx` を確認すること。

---

## 2. 実装要件

### 要件1: VOICEVOX 音声一括生成スクリプト（`scripts/generate-voices.mjs`）の拡張

- **対象ファイル**: `battle-app/scripts/generate-voices.mjs`（および `battle-app/src/i18n/locales/ja.json`）
- **仕様**:
  - 既存の `jaLocale.voice` の生成に加え、動的シーンで組み合わせ再生するためのパーツ WAV を `battle-app/public/voices/ja/` 配下に生成できるようにする。
  - **生成対象**:
    1. **固定ボイス（既存）**: `public/voices/ja/{voiceKey}.wav`（`ja.json` の `voice` 全キー）
    2. **動的接続パーツ（新規）**: `public/voices/ja/parts/{partKey}.wav`
       - `confirm_prompt`: 「これでよければオッケーをおしてねなのだ！」
       - `particle_no`: 「の」
       - `fainted_suffix`: 「はたおれたのだ！」
       - `and_conjunction`: 「と」
    3. **ポケモン名ボイス（新規）**: `public/voices/ja/pokemon/{id}.wav`
       - `POKEMON_MASTER`（および `server/db/pokemon.sqlite` が存在する場合は全レコード）の各ポケモンについて、`{name}！` のテキストで音声合成し、`id` をファイル名にして保存する。
    4. **技名ボイス（新規）**: `public/voices/ja/move/{moveKey}.wav`
       - 通常技（`moveName`）およびギミック技（Zワザ等の技名フィールドがあればすべて）を重複排除して抽出し、`{moveName}！` のテキストで音声合成して保存する。
       - ※ 日本語ファイル名による環境差異・URLエンコード不具合を防ぐため、決定的なファイル名（`move/m_001.wav` 等）と JSON マニフェスト `public/voices/ja/manifest.json`（`{ pokemon: { "グラードン": "pokemon/0383.wav", ... }, moves: { "だんがいのつるぎ": "move/m_001.wav", ... } }`）を出力し、クライアント側で名前から確実に WAV パスを引けるようにする。
  - 既に存在する `.wav` ファイルはスキップし、`--force` オプション指定時のみ再生成する。

---

### 要件2: `battleTts.js` の WAV 専用キュー再生化（ブラウザ TTS の完全撤廃）

- **対象ファイル**: `battle-app/src/utils/battleTts.js`
- **仕様**:
  1. **`window.speechSynthesis` の完全削除**:
     - `speak()`, `normalizeSpeechText()`, `canSpeak()`, `window.speechSynthesis.speak(...)`, `window.speechSynthesis.cancel()` をすべて削除する。
     - WAV ファイルが未生成・404 の場合でも**絶対にブラウザ標準 TTS にフォールバックしない**こと（`console.warn` を出して無音で安全に終了する）。
  2. **連続 WAV キュー再生関数 `playVoiceSequence(paths, { interrupt = true })` の実装**:
     - 複数の WAV パス配列（例: `["/voices/ja/pokemon/0383.wav", "/voices/ja/parts/confirm_prompt.wav"]`）を受け取り、`HTMLAudioElement` で 1 つずつ順番に再生する。
     - `audio.onended`（およびエラー時の `audio.onerror`）で次のトラックへ進み、途中で `stopSpeaking()` や新しい `playVoiceSequence` / `speakKey`（`interrupt: true`）が呼ばれたら、再生中の `Audio` を即座に `pause()` してキューを破棄する（再生トークン ID 等で競合を防止すること）。
  3. **`speakKey` と `speakDynamic` の WAV 化**:
     - `speakKey(voiceKey, options)`: `playVoiceSequence([`/voices/ja/${voiceKey}.wav`], options)` を呼ぶ。
     - `speakDynamic(dynamicKey, params, options)`: `manifest.json`（起動時に 1 回 `fetch("/voices/ja/manifest.json")` でキャッシュ、またはビルド時に import）を参照し、以下のシーケンスを `playVoiceSequence` で再生する。
       - `confirm_pokemon`（ポケモン選択時）: `[ポケモン名WAV, "/voices/ja/parts/confirm_prompt.wav"]`
       - `confirm_move`（技選択時：通常技 / ギミック技）: `[ポケモン名WAV, "/voices/ja/parts/particle_no.wav", 技名WAV, "/voices/ja/parts/confirm_prompt.wav"]`
       - `attack_announce`（攻撃宣言時）: `[ポケモン名WAV, "/voices/ja/parts/particle_no.wav", 技名WAV]`
       - `fainted`（ひんし時）: 倒れたポケモン名リストを `["/voices/ja/parts/and_conjunction.wav"]` で連結し、末尾に `"/voices/ja/parts/fainted_suffix.wav"` を追加して再生。
  4. **ミュート設定（`ttsMuted`）の厳守**:
     - `ttsMuted === true` のときは即座に return し、`setTtsMuted(true)` が呼ばれたら即座に `stopSpeaking()` で再生中の `<audio>` を停止する。

---

### 要件3: 画面コンポーネント側の呼び出し統一と実 WAV 生成

- **対象ファイル**:
  - `battle-app/src/components/BattleScreen.jsx`
  - `battle-app/src/components/OnlineBattleScreen.jsx`
  - `battle-app/src/components/battle/BattleConfirmBox.jsx`（技選択時の確認音声呼び出しがある場合）
  - `battle-app/src/App.jsx`（アプリ起動時に音声マニフェストをプリロードする場合）
- **仕様**:
  - `BattleScreen.jsx` と `OnlineBattleScreen.jsx` で、攻撃ポケモン選択時・技選択時・攻撃時・ひんし時の音声再生がすべて WAV ベースの `speakDynamic` / `speakKey` 経由で動作することを確認する。
  - 攻撃ポケモンを連続でタップし直した場合や、ポケモン選択直後に「OK」を押して攻撃宣言へ移った場合、前の確認音声が即座に停止（`interrupt: true`）し、新しい音声が重ならずに再生されること。
  - 環境内で VOICEVOX Engine（`http://voicevox-engine:50021`）が起動している場合は、`node scripts/generate-voices.mjs` を実行して実際のずんだもん WAV ファイルと `manifest.json` を生成すること（起動していない場合は生成手順とスクリプトがそのまま実行可能な状態であることを確認すること）。

---

## 3. 完了前の検証コマンド

変更完了後、リポジトリ内で `speechSynthesis` の残存がないか検索し、ビルドおよびテストを実行して回帰がないことを確認すること。

```bash
cd battle-app

# 1. ブラウザ標準 TTS が完全に除去されていることを確認（0件であること）
grep -rn "speechSynthesis" src/

# 2. 本番ビルド確認
npm run build

# 3. 単体テスト・E2E テスト確認
node test-fatigue.mjs
node verify-effectiveness.mjs
node verify-unit.mjs
npm run test:e2e
```
