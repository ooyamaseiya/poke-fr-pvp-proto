# 実装指示書：多言語対応（i18n）＆ ずんだもん音声一括生成・再生対応

この指示書は、`battle-app` のハードコーディングされた画面テキスト・音声ガイダンスを多言語対応（日本語 `ja` / 英語 `en`）のメッセージカタログへ切り出し、さらに日本語メッセージ定義をもとに `voicevox-engine` からずんだもん音声を一括生成してゲーム内で再生できるようにするための手順書です。

実装の際は `AGENTS.md`（Historyコメント禁止・Whyのみ記述、旧仕様の残骸削除、検証コマンド実行）を厳守してください。

---

## 1. 全体構成

```text
battle-app/
├── public/
│   └── voices/
│       └── ja/                  # 生成スクリプトが出力するずんだもん音声 (.wav)
├── scripts/
│   └── generate-voices.mjs      # ja.json を読み込んで voicevox-engine から音声を一括生成
├── src/
│   ├── i18n/
│   │   ├── locales/
│   │   │   ├── ja.json          # 日本語メッセージ＆ずんだもん音声テキスト（Single Source of Truth）
│   │   │   └── en.json          # 英語メッセージ
│   │   └── i18n.jsx             # 言語コンテキスト・t(key, params) フック・言語切替コンポーネント
│   └── utils/
│       └── battleTts.js         # 言語に応じた音声再生（jaの固定ガイダンスは音声ファイル、それ以外はTTS）
└── package.json                 # "generate:voices" スクリプト追加
```

※ 音声生成スクリプトは、追加の Python パッケージインストールが不要な **Node.js (`scripts/generate-voices.mjs`)** で実装します（Node 22 標準の `fetch` と `node:fs` を使用）。

---

## 2. ステップ1：メッセージカタログの作成（`src/i18n/locales/`）

UI表示用テキストと音声ガイダンス用テキストをキーで一元管理します。
以下の2ファイルを新規作成してください。

### 2-1. `battle-app/src/i18n/locales/ja.json`

```json
{
  "app": {
    "title": "POKE BATTLE",
    "subtitleLine1": "2人で1つのスマホ、",
    "subtitleLine2": "1戦！",
    "modeOffline": "1だいで たいせん（オフライン）",
    "modeOnline": "2だいで つうしんたいせん（オンライン）",
    "credit": "VOICEVOX:ずんだもん"
  },
  "audio": {
    "seOn": "🔊 SE: ON",
    "seOff": "🔇 SE: OFF",
    "seTitle": "効果音 ON/OFF",
    "voiceOn": "🗣️ こえ: ON",
    "voiceOff": "🔇 こえ: OFF",
    "voiceTitle": "音声ガイド ON/OFF",
    "bgmOn": "🎵 BGM: ON",
    "bgmOff": "🔇 BGM: OFF",
    "bgmTitle": "BGM ON/OFF"
  },
  "entry": {
    "titleSingle": "{player} の パーティとうろく（つうしんたいせん）",
    "titleMulti": "プレイヤー{player} の選び方",
    "subtitle": "ポケモンのカードをタップして追加する（重複もOK）",
    "scanBtn": "📷 ピックを スキャン",
    "scanAria": "カメラでピックをスキャン",
    "scanNotice": "{name} を スキャンで とうろくした！",
    "slotLead": "先発",
    "slotBench": "控え",
    "slotEmpty": "空",
    "slotRemoveAria": "{name} を削除",
    "slotEmptyAria": "空枠",
    "cardAddAria": "{name} を追加",
    "speedAria": "すばやさ{spd}段階",
    "cancelBtn": "やめる（ロビーへ もどる）",
    "randomSixBtn": "🎲 おまかせ6たい セット",
    "randomBtn": "ランダムで6たい えらぶ",
    "confirmBtn": "これで けつい！"
  },
  "camera": {
    "title": "ピックの うらめんを スキャン",
    "statusPrep": "モデルを じゅんびちゅう...",
    "statusManualOnly": "じどうけんしゅつ オフ。しゅどうボタンで とってね！",
    "statusRecognizing": "ピックを にんしき ちゅう...",
    "statusNotFound": "ポケモンが みつかりませんでした。もういちど ためしてね！",
    "statusFull": "すでに えらばれている ポケモンだよ！",
    "statusNetError": "つうしんエラー。もういちど ためしてね！",
    "statusSubmitting": "サーバーへ そうしんちゅう...",
    "statusDetected": "ピックを はっけん！ そのまま まってね！",
    "statusScanning": "わくに ピックの うらめんを あわせてね！",
    "cameraError": "カメラを きどうできませんでした。カメラの きょかを かくにんしてね！",
    "manualCaptureBtn": "しゅどうで さつえい",
    "closeBtn": "とじる"
  },
  "handover": {
    "windowTitle": "手渡し",
    "screenLine1": "P2に",
    "screenLine2": "スマホを",
    "screenLine3": "わたしてね！",
    "battleTitle": "P2に スマホを わたしてね！",
    "battleSubSelect": "P1の せんたくは かくされているよ",
    "battleBtnSelect": "P2 じゅんび OK！",
    "battleSubReplace": "P2の ポケモンが たおれたよ！ ひかえから えらんでね",
    "battleBtnReplace": "P2 こうたい じゅんび OK！"
  },
  "lobby": {
    "title": "つうしんたいせん",
    "subtitleLine1": "2だい で 1つのルーム。",
    "subtitleLine2": "4桁の ルームコード が 合言葉だよ！",
    "createBtn": "ルームを つくる（P1）",
    "joinLabel": "ルームに はいる（P2）",
    "codePlaceholder": "4桁",
    "codeAria": "ルームコード",
    "joinBtn": "さんか する",
    "cpuLabel": "CPUと たいせん（1人テスト）",
    "aiLevelAria": "AIレベル",
    "aiRandom": "ランダム（テスト用）",
    "aiNormal": "ふつう（AI）",
    "cpuBtn": "CPUと たいせん",
    "backTitleBtn": "タイトルへ もどる",
    "errInvalidCode": "4桁の ルームコードを 入力してね",
    "errDisconnected": "ルームの つうしんが ちゅうだんされました。（{detail}）",
    "roomTitle": "{player} の つうしんロビー",
    "roomCodeCpu": "ROOM: {code} [CPU]",
    "roomCodeNormal": "ルーム: {code}",
    "meBadge": "じぶん: {player}",
    "oppLabel": "あいて: ",
    "oppCpuReady": "CPU ({level}) じゅんびOK",
    "oppJoined": "入室ずみ",
    "oppWaiting": "待機中…",
    "aiLevelNormal": "ふつう",
    "aiLevelRandom": "ランダム",
    "readyOk": "じゅんびOK",
    "readySelecting": "えらびちゅう",
    "noteRegisterFirst": "自分の パーティを まず とうろくしてね",
    "noteNoWait": "（あいての 入室を まつ 必要は ないよ）",
    "registerTeamBtn": "パーティを とうろくする",
    "myTeamTitle": "じぶんの パーティ（とうろくずみ）",
    "waitCpu": "CPUの たいせん じゅんびが かんりょうしました。はじまる まつ…",
    "waitTellCodePrefix": "あいてに ルームコード ",
    "waitTellCodeSuffix": " を おしえてね！",
    "waitOppTeam": "あいてが パーティを とうろくするのを まっています…"
  },
  "battle": {
    "benchP1": "P1ひかえ: {count}",
    "benchP2": "P2ひかえ: {count}",
    "resetHpBtn": "HPリセット",
    "resetHpTitle": "テスト用：全HP回復して最初からやり直す",
    "backBtn": "もどる",
    "meBadge": "あなた: {player}",
    "selectP1": "P1の ターン！ こうげきする ポケモンを タップしてね！",
    "selectP2": "P2の ターン！ こうげきする ポケモンを タップしてね！",
    "selectOnlineMy": "あなたの ターン！ こうげきする ポケモンを タップしてね！",
    "selectOnlineMyOppReady": "あなたの ターン！ こうげきする ポケモンを タップしてね！（あいては せんたくずみ！）",
    "waitOnlineOpp": "せんたく かんりょう！ あいての せんたくを まっています…",
    "replacePrompt": "ひんしの ポケモンが います！ ひかえの ポケモンを えらんでね！",
    "waitOppReplace": "あいてが つぎに だす ポケモンを えらんでいます…",
    "battleEnd": "バトル しゅうりょう！",
    "speedTieOffline": "すばやさが おなじ(▲{spd})！ ランダムで せんこうは {first} の {name} に きまった！",
    "speedDiffOffline": "P1(▲{p1Spd}) vs P2(▲{p2Spd})！ せんこうは {first} の {name}！",
    "speedTieOnline": "すばやさが おなじ！ ランダムで せんこうは {first} の {name}！",
    "speedDiffOnline": "{first} の {name} の すばやさが はやい！ せんこうは {first}！",
    "attackAnnounce": "{player} の {name} の {move}！",
    "damageDealt": "あいての ポケモンたちに ダメージ！",
    "faintedMsg": "{name} は たおれた！",
    "replaceP1Msg": "P1の ポケモンが たおれた！ つぎに だす ポケモンを えらんでね！",
    "replaceP2Msg": "P2の ポケモンが たおれた！ つぎに だす ポケモンを えらんでね！",
    "leadAllFainted": "せんぱつ 3たいが ぜんめつした！ リセットしてね",
    "reselectBtn": "もういちど えらぶ",
    "reselectResetBtn": "もういちど えらぶ（HPリセット）",
    "errRoomNotFound": "ルームが みつかりません。『もどる』から やりなおしてね",
    "confirmMove": "わざ: {move}",
    "defaultMove": "たいあたり",
    "confirmCategory": "分類: {category}",
    "confirmPower": "威力: {power}",
    "confirmAtk": "こうげき: {atk}",
    "confirmSpd": "すばやさ: {spd}",
    "confirmOk": "OK",
    "orderFirst": "1st せんこう",
    "orderSecond": "2nd こうこう",
    "fatigueTitle": "疲労中（あと{turns}ターン）",
    "evalGreat": "こうかばつぐん",
    "evalNormal": "ふつう",
    "evalWeak": "いまひとつ",
    "evalNone": "こうかなし",
    "speedFast": "⚡せんこう",
    "speedTie": "どうそく",
    "speedSlow": "こうこう"
  },
  "benchModal": {
    "title": "{player} の こうたい",
    "sub": "つぎに だす ポケモンを えらんでね！",
    "selectAria": "{name} を選択",
    "empty": "ひかえの ポケモンが いません"
  },
  "resultModal": {
    "winTitle": "{player} の かち！",
    "drawTitle": "ひきわけ！",
    "koLabel": "たおした かず",
    "koP1": "P1 {count}たい",
    "koP2": "{count}たい P2",
    "hpLabel": "のこりHP ごうけい",
    "rematchBtn": "おなじ チームで もういちど",
    "returnTitleBtn": "タイトルへ もどる"
  },
  "voice": {
    "entry_single": "たたかうポケモンを6たいえらんでねなのだ！",
    "entry_multi": "プレイヤー1とプレイヤー2のポケモンをえらんでねなのだ！",
    "entry_complete": "6たいそろったよ！けっていをおしてねなのだ！",
    "lobby_menu": "ルームをつくるか、あいことばをいれてねなのだ！",
    "lobby_waiting_opp": "ルームができたよ！あいてにばんごうをおしえてねなのだ！",
    "lobby_waiting_team": "あいてのじゅんびをまっているよなのだ！",
    "turn_p1": "プレイヤー1のターン！たたかうポケモンをタップしてねなのだ！",
    "turn_p2": "プレイヤー2のターン！たたかうポケモンをタップしてねなのだ！",
    "turn_my": "たたかうポケモンをタップしてねなのだ！",
    "wait_opp": "あいてをまっているよなのだ！",
    "handover_p2": "プレイヤー2にわたしてねなのだ！",
    "replace_my": "つぎにだすポケモンをえらんでねなのだ！",
    "replace_opp": "あいてがポケモンをえらんでいるよなのだ！",
    "win_p1": "プレイヤー1のかち！やったねなのだ！",
    "win_p2": "プレイヤー2のかち！やったねなのだ！",
    "win_my": "きみのかち！やったねなのだ！",
    "lose_my": "ざんねん、あいてのかち！なのだ！",
    "draw": "ひきわけなのだ！"
  },
  "voiceDynamic": {
    "confirm_pokemon": "{name}！これでよければオッケーをおしてね",
    "attack_announce": "{name}の{move}！",
    "fainted": "{names}はたおれた！"
  }
}
```

### 2-2. `battle-app/src/i18n/locales/en.json`

`ja.json` と同じキー構造で英語訳を定義してください（E2Eテスト等で既存ロケータが壊れないよう注意点は後述の「E2Eテスト互換性の注意」を参照してください）。

- `voice` セクションも英語の案内文（例：`"entry_single": "Select 6 Pokemon to battle!"`, `"turn_p1": "Player 1's turn! Tap a Pokemon to attack!"` など）を定義します。

---

## 3. ステップ2：i18n プロバイダとフックの実装（`src/i18n/i18n.jsx`）

### 機能要件

- `localStorage`（キー: `"pokemon_battle_lang"`）で言語設定（`"ja"` または `"en"`、デフォルト `"ja"`）を永続化する。
- `<I18nProvider>` でアプリ全体をラップし、`useI18n()` フックから以下を提供する：
  - `lang`: `"ja" | "en"`
  - `setLang(nextLang)`: 言語切り替え
  - `t(key, params)`: ドット区切りキー（例: `"entry.titleMulti"`）でメッセージを取得し、`{param}` を置換して返す。見つからない場合は `ja.json` にフォールバックし、それもなければ `key` を返す。
- タイトル画面（`ModeSelectScreen`）に言語切替ボタン（例: `日本語 / English`）とクレジット表記（`VOICEVOX:ずんだもん`）を配置する。

---

## 4. ステップ3：ずんだもん音声一括生成スクリプトの作成（`scripts/generate-voices.mjs`）

### 機能要件

- `battle-app/src/i18n/locales/ja.json` の `"voice"` オブジェクトのすべてのエントリ（`[key, text]`）を読み込む。
- 各テキストに対して VOICEVOX Engine の HTTP API を呼び出し、`battle-app/public/voices/ja/${key}.wav` に保存する。
  1. `POST ${baseUrl}/audio_query?text=${encodeURIComponent(text)}&speaker=${speakerId}`
  2. レスポンスの JSON をそのままボディにして `POST ${baseUrl}/synthesis?speaker=${speakerId}`（`Content-Type: application/json`）
  3. バイナリ（`arrayBuffer()`）をファイルへ書き込み
- **デフォルト設定**：
  - 接続先 URL：環境変数 `VOICEVOX_URL` または引数 `--url` で指定可能。未指定時のデフォルトは **`http://voicevox-engine:50021`**（Dev Container 環境向け）。
  - 話者 ID：引数 `--speaker` で指定可能。デフォルトは **`3`**（ずんだもん・ノーマル）。
  - 話速：必要であれば `--speed`（デフォルト `1.1` 程度、ゲームテンポに合わせる場合 `audioQuery.speedScale` を調整可能にする）。
- 出力ディレクトリ `battle-app/public/voices/ja` が無ければ自動作成（`mkdirSync(..., { recursive: true })`）する。
- `battle-app/package.json` の `scripts` に以下を追加する：
  ```json
  "generate:voices": "node scripts/generate-voices.mjs"
  ```

---

## 5. ステップ4：音声再生モジュールの改修（`src/utils/battleTts.js`）

### 機能要件

- 既存の `getTtsMuted`, `setTtsMuted`, `stopSpeaking`, `unlockTts` のインターフェース・挙動（`ttsMuted` が `true` なら一切再生しない等）を維持する。
- 新たに以下の関数をエクスポートする：
  1. **`speakKey(voiceKey, { interrupt = true } = {})`**：
     - 現在の言語設定（`localStorage.getItem("pokemon_battle_lang") || "ja"`）を確認する。
     - `lang === "ja"` の場合：
       - `/voices/ja/${voiceKey}.wav` を `new Audio(...)` で再生する（再生中音声があれば `interrupt` に応じて停止）。
       - 万一音声ファイルが存在しない・再生エラーが起きた場合は、`ja.json` の `voice[voiceKey]` テキストを使って従来の Web Speech API にフォールバックする。
     - `lang !== "ja"`（英語など）の場合：
       - `locales[lang].voice[voiceKey]` のテキストを取得し、Web Speech API（`lang = "en-US"`）で読み上げる。
  2. **`speakDynamic(dynamicKey, params, { interrupt = true, rate = 1.05, pitch = 1.15 } = {})`**：
     - 現在の言語の `locales[lang].voiceDynamic[dynamicKey]` を取得し、`{name}` 等を置換したテキストを Web Speech API（`ja-JP` または `en-US`）で読み上げる。
  3. 既存の `speak(text, options)` も互換性維持のため残す（言語に応じて `uttr.lang` を切り替え）。

---

## 6. ステップ5：各画面コンポーネントの i18n ＆ `speakKey` 適用

以下のコンポーネントのハードコーディングされた文字列を `t(...)` に置き換え、`speak(...)` を `speakKey(...)` / `speakDynamic(...)` に置き換えてください。

1. `battle-app/src/App.jsx`（`ModeSelectScreen` に言語切替ボタンと `VOICEVOX:ずんだもん` クレジットを追加）
2. `battle-app/src/components/EntryScreen.jsx`
   - `speak(...)` → `speakKey("entry_single")` / `speakKey("entry_multi")` / `speakKey("entry_complete")`
3. `battle-app/src/components/CameraScanModal.jsx`
4. `battle-app/src/components/HandoverScreen.jsx`
5. `battle-app/src/components/OnlineLobbyScreen.jsx`
   - `speak(...)` → `speakKey("lobby_menu")` / `speakKey("lobby_waiting_opp")` / `speakKey("lobby_waiting_team")`
6. `battle-app/src/components/BattleScreen.jsx`
   - `speak(...)` → `speakKey("turn_p1")` / `speakKey("turn_p2")` / `speakKey("handover_p2")` / `speakKey("replace_my")` / `speakKey("win_p1")` / `speakKey("win_p2")` / `speakKey("draw")`
   - 動的テキスト → `speakDynamic("confirm_pokemon", { name: pendingPokemon.name })`
7. `battle-app/src/components/OnlineBattleScreen.jsx`
   - `speak(...)` → `speakKey("turn_my")` / `speakKey("wait_opp")` / `speakKey("replace_my")` / `speakKey("replace_opp")` / `speakKey("win_my")` / `speakKey("lose_my")` / `speakKey("draw")`
   - 動的テキスト → `speakDynamic("confirm_pokemon", ...)` / `speakDynamic("fainted", ...)`
8. `battle-app/src/utils/battleAnimation.js`
   - `speak(speakAttackText)` / `speak(...)` → `speakDynamic("attack_announce", ...)` / `speakDynamic("fainted", ...)`
9. `battle-app/src/components/BenchSelectModal.jsx`
10. `battle-app/src/components/ResultModal.jsx`
11. `battle-app/src/components/battle/BattleAudioControls.jsx`
12. `battle-app/src/components/battle/BattleConfirmBox.jsx`
13. `battle-app/src/components/battle/BattleStage.jsx`

### サーバーレスポンス由来のメッセージについて

- オンライン対戦の勝敗理由（`battleResult.reason`）などサーバー側（`server/`）から日本語文字列で返ってくるものについては、今回は無理にサーバー側を改造せず、そのまま表示して構いません（クライアント側のUI文言・音声ガイドを優先して i18n 化してください）。

---

## 7. E2Eテスト互換性に関する重要注意

- デフォルト言語は必ず **`"ja"`** にしてください。
- `ja.json` の文言は、既存のボタンラベルや見出しテキスト（例：`"1だいで たいせん（オフライン）"`, `"これで けつい！"`, `"OK"`, `"もどる"` 等）を**一言一句変えないでください**（Playwright の `getByText` / `getByRole` による既存 E2E テストが日本語文言で要素を検索しているためです）。
- `speakKey` 再生時、`new Audio(...).play()` がヘッドレスブラウザや音声ファイル未生成環境で `Promise` rejection を起こしても、`.catch(() => {})` で握りつぶし、未処理エラー（`pageerror`）が発生しないようにしてください。

---

## 8. 完了条件・検証手順

実装完了後、`battle-app` ディレクトリで以下を順に実行し、すべてパスすることを確認してください。

1. **ずんだもん音声の一括生成（`voicevox-engine` 起動中の場合）**

   ```bash
   npm run generate:voices
   ```

   - `public/voices/ja/*.wav` に `ja.json` の `voice` キー数分の `.wav` ファイルが生成されていることを確認。
   - （※ もし実行時に `voicevox-engine` が起動していない場合は、`curl http://voicevox-engine:50021/version` の疎通を確認してから再実行すること）

2. **本番ビルド確認**

   ```bash
   npm run build
   ```

3. **単体テスト実行**

   ```bash
   node test-fatigue.mjs
   node verify-effectiveness.mjs
   ```

4. **E2E テスト実行**
   ```bash
   npm run test:e2e
   ```

```

多言語対応とずんだもん音声一括生成・再生の実装指示書を作成しました。Markdown ファイルとしてダウンロードし、Opencode に渡して実装を進めてください。
```
