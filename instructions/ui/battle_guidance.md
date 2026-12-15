# 指示書: バトル中の音声ガイダンス整理（ポケモン名連呼の解消と3パターンのガイドへの集約）

## 1. 背景と原因

### 現状の不具合（ポケモン名が連呼される原因）

1. `BattleScreen.jsx` および `OnlineBattleScreen.jsx` の `useEffect` において、`pendingPokemon` や `selectedMoveKind` の変化に反応して `speakDynamic("confirm_pokemon", ...)` / `speakDynamic("confirm_move", ...)` が呼ばれています。
2. さらに `OnlineBattleScreen.jsx` では 1秒ごとのポーリングで `displayMyField` の配列参照が更新されるため、`pendingIndex` が選択されている間、毎秒 `pendingPokemon` の参照が変わったと判定され、`confirm_pokemon`（`{ポケモン名}！これでよければオッケーをおしてねなのだ！`）が無限に連呼されます。
3. また、`battleTts.js` の `playVoiceSequence` は 1トラック再生ごとに `new Audio(src)` を生成して順番に鳴らす仕組みのため、ポケモン名＋技名＋確認文の連結再生でテンポが悪くなっています。

### 新しい音声ガイダンス方針

バトル中の選択フェーズにおける音声ガイダンスは、**以下の3つのタイミング・内容のみ**にシンプル化します（ポケモン名・技名の読み上げは行わず、固定の静的ボイスキー `speakKey(...)` のみで完結させます）。

1. **ターン開始時（攻撃ポケモン未選択時）**:
   - 内容: 攻撃に使うポケモンを選択するよう促す音声（既存の `turn_p1` / `turn_p2` / `turn_my`）
2. **攻撃ポケモン選択時（確認ボックス表示中）**:
   - 条件: **攻撃が複数ある場合（ギミック技が選択可能な場合＝通常技とZワザ等の2択があるとき）のみ** 再生する。
   - 内容: どちらかを選択するよう促す新規音声（新規キー: `select_move_choice`）
   - ※ 技が1つしかない（ギミックが使えない）ポケモンを選択した場合は、確認ガイダンス音声は鳴らさない。
3. **相手待ち時（オンライン対戦で自分が決定済み・相手が未決定のとき）**:
   - 内容: 相手の決定を待つよう促す音声（既存の `wait_opp`）

> **注意**: 画面遷移・手渡し・交代・勝敗リザルト・攻撃宣言時の音声（`handover_p2`, `replace_my`, `replace_opp`, `win_*`, `lose_*`, `draw`, `attack_announce`, `fainted` など）は既存の仕様を維持し、**「攻撃ポケモン選択〜確認時のガイダンス」**を本指示書の通りに修正してください。

---

## 2. 変更対象ファイル一覧

1. `battle-app/src/i18n/locales/ja.json`
2. `battle-app/src/i18n/locales/en.json`
3. `battle-app/src/components/BattleScreen.jsx`
4. `battle-app/src/components/OnlineBattleScreen.jsx`
5. `battle-app/src/utils/battleTts.js`（不要になった `confirm_pokemon` / `confirm_move` 分岐の整理）
6. `battle-app/scripts/generate-voices.mjs`（必要に応じて再生成コマンドの案内・確認）

---

## 3. 詳細な修正手順

### Step 1: ロケールファイルに新規ボイスキーを追加する

`battle-app/src/i18n/locales/ja.json` と `battle-app/src/i18n/locales/en.json` の `"voice"` セクションに、技選択（2択）用のキー `"select_move_choice"` を追加してください。

#### `battle-app/src/i18n/locales/ja.json`

`"voice"` オブジェクト内に以下を追加します：

```json
    "select_move_choice": "つかうわざをえらんでねなのだ！",
```

#### `battle-app/src/i18n/locales/en.json`

`"voice"` オブジェクト内に以下を追加します：

```json
    "select_move_choice": "Choose which move to use!",
```

> **補足**: `scripts/generate-voices.mjs` は `jaLocale.voice` の全キーを自動走査して `public/voices/ja/{key}.wav` を生成する実装になっています。VOICEVOX エンジンが起動している環境であれば `npm run generate:voices` を実行すると `public/voices/ja/select_move_choice.wav` が自動生成されます（未生成でも `battleTts.js` が `console.warn` を出して安全にスキップするためアプリ動作は壊れません）。

---

### Step 2: `BattleScreen.jsx`（オフライン対戦）の音声ガイダンスを修正する

`battle-app/src/components/BattleScreen.jsx` を以下のように修正してください。

1. **インポートの整理**:
   - `canUseGimmick` を `../utils/battleLogic.js` からインポートしてください（既に `battleLogic.js` に定義・export されています）。
2. **`pendingPokemon` 用の `useEffect`（連呼の原因）を削除・統合**:
   - 現在存在する `lastPendingRef` と `pendingPokemon` を監視して `speakDynamic("confirm_pokemon", ...)` / `speakDynamic("confirm_move", ...)` を呼ぶ `useEffect` を**削除**してください。
3. **フェーズ・選択状態に応じた単一の `useEffect` に統合**:
   - `lastSpokenKeyRef` を使った音声発火ロジックを以下のように整理し、**状態キーが変化した瞬間だけ 1 回** `speakKey` を呼ぶようにしてください。
   - ギミック選択可能かどうかは `canUseGimmick(pendingPokemon, remainingUses)` で判定します（`remainingUses` は `turnPhase === PHASE_SELECT_P1 ? p1GimmickUses : p2GimmickUses`）。
   - 判定ロジックの優先順位：
     - `turnPhase === PHASE_SELECT_P1`:
       - `pendingPokemon` が存在する場合：
         - `canUseGimmick(pendingPokemon, p1GimmickUses)` が `true` なら、`key = "move-choice:P1:" + turn + ":" + pendingIndex`、`voiceKey = "select_move_choice"`
         - `false`（技が1つしかない）なら、**音声を鳴らさない**（`key = ""` とし、再選択しても同じターンで `turn_p1` が再発火しないよう `lastSpokenKeyRef.current` は上書きしない）
       - `pendingPokemon` が `null` の場合：
         - `key = "sel:P1:" + turn`、`voiceKey = "turn_p1"`
     - `turnPhase === PHASE_SELECT_P2`:
       - `pendingPokemon` が存在する場合：
         - `canUseGimmick(pendingPokemon, p2GimmickUses)` が `true` なら、`key = "move-choice:P2:" + turn + ":" + pendingIndex`、`voiceKey = "select_move_choice"`
         - `false` なら、**音声を鳴らさない**（`key = ""`）
       - `pendingPokemon` が `null` の場合：
         - `key = "sel:P2:" + turn`、`voiceKey = "turn_p2"`
     - その他のフェーズ（`PHASE_HANDOVER_*`, `PHASE_REPLACE_*`, `PHASE_RESULT`）は既存の `key` / `voiceKey` をそのまま維持する。

> **重要**: `key` に `pendingPokemon` オブジェクト参照ではなくプリミティブ値（`turn`, `pendingIndex`）を使うことで、不要な再発火を防ぎます。また、通常技のみのポケモンを選んだときに `lastSpokenKeyRef.current` を空にリセットしないことで、キャンセル（選択解除）時に `turn_p1` が何度も鳴り直すのも防ぎます。

---

### Step 3: `OnlineBattleScreen.jsx`（オンライン・CPU対戦）の音声ガイダンスを修正する

`battle-app/src/components/OnlineBattleScreen.jsx` も `BattleScreen.jsx` と同様の設計に統一し、ポーリングによる連呼を完全に防止してください。

1. **インポートの追加**:
   - `../utils/battleLogic.js` から `canUseGimmick` をインポートしてください。
2. **`pendingPokemon` 用の `useEffect` と `lastPendingRef` を削除**:
   - `lastPendingRef` および `speakDynamic("confirm_pokemon", ...)` / `speakDynamic("confirm_move", ...)` を呼ぶ `useEffect` を**削除**してください。
3. **フェーズ・選択状態に応じた `useEffect` の修正**:
   - 依存配列から `displayMyField` を除外し、プリミティブ値（`isAnimating`, `status`, `hasSelected`, `pendingIndex`, `showMyReplaceModal`, `waitingOppReplace`, `battleResultData?.winner`, `turn`, `myPlayer`）のみに依存させてください。
   - `status === "SELECT"` のときの分岐を以下のようにしてください：
     - `!hasSelected`（自分がまだ決定していない）:
       - `pendingIndex !== null` の場合：
         - `const targetPoke = displayMyField[pendingIndex];`
         - `const remUses = mySide?.gimmickUses ?? 2;`
         - `canUseGimmick(targetPoke, remUses)` が `true` なら、`key = "move-choice:my:" + turn + ":" + pendingIndex`、`voiceKey = "select_move_choice"`
         - `false`（技が1つしかない）なら、**音声を鳴らさない**（`key = ""`）
       - `pendingIndex === null` の場合：
         - `key = "select:my:" + turn`、`voiceKey = "turn_my"`
     - `hasSelected`（自分は決定済みで相手待ち）:
       - `key = "select:opp-wait:" + turn`、`voiceKey = "wait_opp"`
   - `REPLACE` / `RESULT` フェーズの分岐は既存のままとします。

---

### Step 4: `battleTts.js` の未使用分岐の整理

`battle-app/src/utils/battleTts.js` の `speakDynamic` 関数内にある `"confirm_pokemon"` と `"confirm_move"` の分岐は使われなくなるため削除してください（`"attack_announce"` と `"fainted"` はバトル演出で使用するため残してください）。

---

## 4. コーディング規約（リポジトリ共通ルール）

`AGENTS.md` に従い、以下を厳守してください。

- **コメント規約**: 変更履歴・ステップ番号（`Step X` 等）や「以前はポケモン名を連呼していたが変更」といった差分メモは書かないでください。
- **残骸を残さない**: `lastPendingRef` や不要になった変数は完全に削除してください。

---

## 5. 検証手順

修正後、`battle-app/` ディレクトリで以下を実行し、ビルド・単体テスト・E2E テストがすべて通ることを確認してください。

```bash
cd battle-app

# 1. 本番ビルド確認
npm run build

# 2. 単体テスト回帰確認
node test-fatigue.mjs
node verify-effectiveness.mjs
node verify-unit.mjs

# 3. E2E テスト実行
npm run test:e2e
```

### 手動・挙動確認のポイント

- ターン開始時に「たたかうポケモンをタップしてねなのだ！（または P1/P2 のターン！…）」が **1回だけ** 再生されること。
- ギミックなしのポケモン（ラプラス・ザシアン等）をタップしたとき、ポケモン名や確認音声が **鳴らない** こと。
- ギミックありのポケモン（ユキノオー・カイリュー等、かつギミック未使用・残回数あり）をタップしたとき、「つかうわざをえらんでねなのだ！」が **1回だけ** 再生され、そのまま放置しても（オンラインの1秒ポーリングが走っても）**連呼されない** こと。
- オンライン対戦で「OK」を押して決定したあと、相手が未決定なら「あいてをまっているよなのだ！」が **1回だけ** 再生されること。
