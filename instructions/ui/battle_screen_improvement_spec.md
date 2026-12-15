# BattleScreen UI・技選択・ギミックチャレンジ改善 実装指示書

## 0. 作業前の必須ルール（AGENTS.md 遵守）

- **コメント規約**: 変更履歴（`Step XX` や「以前は〜だった」）やコードを読めば分かる自明な説明は書かないこと。タイミング制約や外部仕様など「理由（Why）」のみ1〜2行で記載すること。
- **残骸の削除**: 置き換えた古い UI・CSS セレクタ・未使用の i18n キーは残さず削除すること。
- **既存実装の確認**: まず現在の `battle-app/src/` 配下（特に `BattleScreen.jsx`, `OnlineBattleScreen.jsx`, `battle/BattleStage.jsx`, `battle/BattleConfirmBox.jsx`, `BattleScreen.css`, `i18n/locales/ja.json`, `i18n/locales/en.json`, および `server/` 配下のポケモンデータ・ギミック仕様）を読み、ギミック関連のプロパティ名・状態変数名・API ペイロードの現状を把握してから実装に入ること。

---

## 1. 実装要件

### 要件1: 素早さ（SPD）を HUD の名前・HP エリアに数字で表示する

- **対象ファイル**:
  - `battle-app/src/components/battle/BattleStage.jsx`（`HudCard` コンポーネント）
  - `battle-app/src/components/BattleScreen.css`
  - `battle-app/src/i18n/locales/ja.json`, `battle-app/src/i18n/locales/en.json`
- **仕様**:
  - バトル画面のポケモンステータス表示エリア（`HudCard`：自分側 `.hud-player` と相手側 `.hud-enemy` の両方）に、素早さ（`pokemon.spd`）を **数字** で常時表示する（例: `すばやさ: 3` または `SPD 3`）。
  - 既存のタイプバッジ・ポケモン名・HPバー・HP数値・疲労バッジ（`💦`）・相性バッジ（`.hud-eval`）と重なったりレイアウト崩れを起こしたりしないよう、`.hud-card-top` または `.hud-card-bottom` 内に配置し、スマホ幅（360px〜420px）でも1行または2行で綺麗に収まるように CSS を調整する。

---

### 要件2: 最下部のメッセージエリアに「通常技」と「ギミック技」のタイプ・名前を表示し、選択時に確認メッセージと音声を流す

- **対象ファイル**:
  - `battle-app/src/components/battle/BattleConfirmBox.jsx`
  - `battle-app/src/components/BattleScreen.jsx`
  - `battle-app/src/components/OnlineBattleScreen.jsx`
  - `battle-app/src/components/BattleScreen.css`
  - `battle-app/src/utils/battleTts.js`
  - `battle-app/src/i18n/locales/ja.json`, `battle-app/src/i18n/locales/en.json`
- **仕様**:
  1. **技選択肢の表示（最下部 `.battle-message` エリア）**:
     - ポケモンをタップして選択状態（`pendingPokemon`）にした際、最下部のメッセージエリア（`BattleConfirmBox`）に以下の2種類の技を並べて表示する。
       - **通常技**: `TypeBadge`（`pokemon.moveType`）＋ 技名（`pokemon.moveName`）
       - **ギミック技（Zワザなど）**: `TypeBadge`（ギミック技のタイプ）＋ 技名（ギミック技名）
     - ※ ポケモンがギミック技を持っていない場合や、ギミック使用回数が残っていない場合は、ギミック技ボタンを `disabled` にするか非表示にする（既存のギミック仕様・データ構造に合わせること）。
  2. **技の選択状態と確認メッセージ・音声の再生**:
     - ユーザーが **通常技** または **ギミック技** のいずれかをタップして選択すると、選択された技（`selectedMoveKind: "normal" | "gimmick"`）がハイライト（選択状態）になる。
     - **技を選択した瞬間**に、以下の2つを実行する：
       1. メッセージエリア内に確認メッセージを表示する（例: `「{ポケモン名} の {選択した技名}！ これで よければ OKを おしてね！」`）。
       2. `speakDynamic`（`battleTts.js`）で同じ内容の確認音声を流す（既存の `confirm_pokemon` を拡張するか、`confirm_move` キーを `ja.json` / `en.json` の `voiceDynamic` に追加して `{name}` と `{move}` を読み上げる）。
     - 初期状態（ポケモンをタップした直後）は「通常技」をデフォルト選択状態にして確認メッセージ・音声を流すか、技をタップしたタイミングで切り替えて再度確認メッセージ・音声を流す。
     - **OK ボタン** を押すと、選択中の技種別（通常技 or ギミック技）で攻撃が確定・実行される（オンライン対戦時は `submitSelect` のペイロードにギミック使用フラグ等を正しく渡すこと）。

---

### 要件3: ギミック技のチャレンジは、ボタンを押すまで繰り返す

- **対象ファイル**:
  - ギミック技チャレンジの UI / ロジックが実装されているコンポーネント（`BattleScreen.jsx`, `OnlineBattleScreen.jsx`, またはギミックチャレンジ用オーバーレイ／モーダルコンポーネント）
  - `battle-app/src/components/BattleScreen.css`（または該当 CSS）
- **仕様**:
  - ギミック技（Zワザ等）を選択・確定した際に発生する「ギミック技チャレンジ（ルーレット／ゲージ／タイミング押し等の演出）」において、**一定時間で自動終了（タイムアウト確定）させず、ユーザーがチャレンジ用のアクションボタン（「おす！」「ストップ！」等）を押すまでアニメーション・ゲージ移動・判定サイクルを無限にループ（繰り返し）させる**。
  - **実装上の注意**:
    - `setTimeout` で自動的にチャレンジを打ち切る処理がある場合は削除し、`requestAnimationFrame` または `setInterval` でループ継続させる。
    - ボタンを押した瞬間の状態（成功／大成功など）を確定値として取得し、ループを停止して次の攻撃アニメーションフェーズへ進むこと。
    - コンポーネントのアンマウント時やターンリセット（`resetAll` / `resetSelection`）時には、必ずタイマー／アニメーションフレームをクリーンアップしてメモリリークや二重動作を防ぐこと。

---

## 2. 実装手順の目安

1. **調査**: `BattleScreen.jsx`, `OnlineBattleScreen.jsx`, `BattleStage.jsx`, `BattleConfirmBox.jsx`, `ja.json`, `en.json` およびサーバー側のギミック処理を確認し、ギミック技のフィールド名（`gimmickType`, `gimmickMoveName`, `gimmickMoveType` 等）と既存のギミック処理の所在を特定する。
2. **i18n 更新**: `ja.json` と `en.json` に、素早さラベル・確認メッセージ・音声テンプレート（`voiceDynamic.confirm_move` 等）を追加する。
3. **HUD 素早さ表示**: `BattleStage.jsx` の `HudCard` に素早さ（数字）を追加し、`BattleScreen.css` でレイアウトを整える。
4. **技選択 & 確認メッセージ・音声**: `BattleConfirmBox.jsx` に通常技・ギミック技の選択ボタン（タイプバッジ＋技名）と確認メッセージ表示を実装し、選択変更時に `speakDynamic` で音声を再生する。`BattleScreen.jsx` と `OnlineBattleScreen.jsx` の両方で選択状態（通常 / ギミック）を受け取れるように接続する。
5. **ギミックチャレンジのループ化**: ギミック発動時のチャレンジ処理を確認し、ユーザーのボタン押下までアニメーション・判定サイクルが繰り返されるように修正する。

---

## 3. 完了前の検証コマンド

変更が完了したら、`battle-app` ディレクトリで以下をすべて実行し、エラーやテスト失敗がないことを確認してから完了報告を行うこと。

```bash
cd battle-app

# 1. 本番ビルド確認
npm run build

# 2. 単体テスト確認
node test-fatigue.mjs
node verify-effectiveness.mjs
node verify-unit.mjs

# 3. E2E テスト確認
npm run test:e2e
```
