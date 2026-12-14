# 開発指示書（フェーズ2）：ギミック2回選択制・カットイン演出連動の実装

## 1. 目的とスコープ

本フェーズでは、フレンダ特有のギミック（メガシンカ・テラスタル・Zワザ・ダイマックス・タッグ技等）を**「1バトル中に2回まで、プレイヤーの任意のタイミングで使える切り札」**として実装し、発動時の攻撃力ボーナスとカットイン演出を連動させる。

### 対象項目

1. **ギミック発動ルールと状態管理**：各プレイヤーにつき1バトル2回まで・1ポケモンにつき1回までの使用制限。
2. **ダメージ計算へのギミック補正統合**：ギミック発動時のみ `atk + 20` の補正を乗算する。
3. **バトルUI（`BattleConfirmBox` / ヘッダー）**：攻撃確定ボックスでの「ギミック発動 ON/OFF」選択ボタンと、ヘッダーの残り使用回数表示。
4. **カットイン演出連動（`SpecialCutInOverlay`）**：ギミック発動を選択した攻撃でのみカットイン演出・効果音を再生する。
5. **オンライン対戦サーバー同期**：サーバー側でのギミック残り回数・使用済み判定・カットインフラグの同期と検証。

---

## 2. 厳守すべき開発ルール（`AGENTS.md` 準拠）

1. **コメント規約**:
   - 実装ステップ番号（`Step 1` 等）や変更履歴（「以前は〇〇だったが変更」等）は**絶対に書かない**。
   - 必要な場合のみ、仕様や制約の**理由（Why）**を1〜2行で簡潔に書く。
2. **既存アニメーション・演出の尊重**:
   - `SpecialCutInOverlay.jsx` と `battleAnimation.js` の既存実装（`baseAnim.isSpecial` が `true` のときに `750ms` の `cutin` フェーズと `playCutInSfx()` が走る仕組み）をそのまま活用する。
   - E2Eテスト（`npm run test:e2e`）および単体テストがすべてパスする状態を保つこと。

---

## 3. 詳細仕様

### 3.1 ギミック発動ルール

- **最大使用回数（`MAX_GIMMICK_USES = 2`）**:
  - 各プレイヤー（P1 / P2）は、1回のバトル中に最大 **2回** までギミックを発動できる。
- **発動可能条件（`canUseGimmick(pokemon, remainingUses)`）**:
  1. プレイヤーのギミック残り回数が `1` 以上であること（`remainingUses > 0`）。
  2. 攻撃するポケモンがギミックを持っていること（`Boolean(pokemon?.gimmickType)` が `true`）。
  3. そのポケモンが本バトル中にまだギミックを使用していないこと（`!pokemon?.hasUsedGimmick`）。
- **発動効果**:
  - 攻撃確定時にギミック発動を ON にしていた場合：
    - プレイヤーの残りギミック回数を `-1` する。
    - そのポケモンの `hasUsedGimmick` を `true` にする（交代やターン経過でもリセットしない）。
    - ダメージ計算の攻撃力に `+20`（`GIMMICK_ATK_BONUS = 20`）を加算する。
    - 攻撃演出（`baseAnim.isSpecial`）を `true` にし、`SpecialCutInOverlay`（カットイン演出）を再生する。
  - ギミック発動が OFF（または発動不可）の場合：
    - `gimmickType` を持つポケモンであっても、`atk` ボーナスは乗らず、`baseAnim.isSpecial` は `false`（通常攻撃演出）となる。

### 3.2 フィールドポケモン状態と定数（`battleLogic.js`）

```js
export const MAX_GIMMICK_USES = 2;
export const GIMMICK_ATK_BONUS = 20;
```

- `makeField(team)` および控えからの交代出し（`replaceFromBench` / サーバー側 `replace`）で生成するポケモンオブジェクトに `hasUsedGimmick: false` を初期値として付与する。
- 判定ヘルパー関数を `battleLogic.js` に追加する：
  ```js
  export function canUseGimmick(pokemon, remainingUses) {
    return (
      Number(remainingUses) > 0 &&
      Boolean(pokemon?.gimmickType) &&
      !pokemon?.hasUsedGimmick
    );
  }
  ```

### 3.3 ダメージ計算・UI予測の拡張（`battleLogic.js`）

1. **`calculateBaseDamage(attacker, defender, options = {})`**:
   - `options.useGimmick === true`（または後方互換として `attacker?.useGimmick === true`）のときのみ `GIMMICK_ATK_BONUS`（`20`）を加算する。
   ```js
   const rawAtk = Number(attacker?.atk) || 100;
   const useGimmick = Boolean(options.useGimmick ?? attacker?.useGimmick);
   const gimmickBonus =
     useGimmick && attacker?.gimmickType ? GIMMICK_ATK_BONUS : 0;
   const effectiveAtk = rawAtk + gimmickBonus;
   ```
2. **`calculateDamage(attacker, defender, options = {})` / `computeDamageResult(attacker, defenderField, options = {})`**:
   - `options.useGimmick` を `calculateBaseDamage` に引き渡す。
3. **`evaluateAttackTarget(attacker, defender, options = {})`**:
   - 攻撃確定ボックスでプレイヤーがギミックトグルを ON にしているとき（`options.useGimmick === true`）、相手HUD上の相性・ダメージ評価にもギミック込みの基礎ダメージが反映されるように `options.useGimmick` を渡す。

### 3.4 UI仕様（`BattleConfirmBox.jsx` / `BattleScreen.jsx` / `OnlineBattleScreen.jsx`）

1. **ヘッダーでの残り回数表示**:
   - P1・P2それぞれの残りギミック回数をヘッダーに分かりやすく表示する（例：`⚡2/2` や `✨2` など、モバイル幅360pxでもレイアウトが崩れないコンパクトな表記）。
2. **`BattleConfirmBox.jsx` のギミック発動トグルボタン**:
   - `canUseGimmick(pokemon, remainingGimmickUses)` が `true` の場合のみ、確認ボックス内にトグルボタンを表示する。
   - **初期状態**: デフォルトは **OFF**（誤爆防止のため、使いたいときだけタップして ON にする）。
   - **表示ラベル例**:
     - OFF 時：`⚡ {pokemon.gimmickType} を つかう（のこり{remainingGimmickUses}）`
     - ON 時：`🔥 {pokemon.gimmickType} はつどう！（のこり{remainingGimmickUses}）`（黄色やアクセント枠で強調）
   - `onConfirm` コールバックは `onConfirm({ useGimmick })` のように選択状態を親コンポーネントへ渡す（引数なし呼び出しでも `useGimmick: false` として動くよう後方互換を保つこと）。
3. **多言語テキスト（`ja.json` / `en.json`）**:
   - ギミックボタン・ヘッダー表示用のキーを追加する（`battle.gimmickToggleOff`, `battle.gimmickToggleOn`, `battle.gimmickUsesLabel` 等）。

### 3.5 オフライン・オンラインのフロー連動

1. **オフライン対戦（`BattleScreen.jsx`）**:
   - `p1GimmickUses` / `p2GimmickUses`（初期値 `MAX_GIMMICK_USES = 2`）を state で管理する（`resetAll` 時は `2` にリセット）。
   - P1・P2それぞれの選択フェーズで `useGimmick` の選択状態を保持し、ターン実行時に先攻・後攻それぞれの攻撃で `useGimmick` を適用する。
   - 発動した場合、該当プレイヤーの残り回数を `-1` し、フィールド上の該当ポケモンの `hasUsedGimmick` を `true` に更新し、`baseAnim.isSpecial = true` としてカットイン演出を再生する。
   - **重要（先攻撃破時の扱い）**: 後攻側がギミック発動を選択していたが、先攻側の攻撃で後攻ポケモンが攻撃前にひんしになった場合、後攻の攻撃は不発となるため**ギミック使用回数は消費しない**。
2. **オンライン対戦（`OnlineBattleScreen.jsx` & `battle-app/server/`）**:
   - クライアントの `submitSelect(roomCode, player, index, { useGimmick })` から `useGimmick`（boolean）をサーバーの `/select` API へ送信する。
   - サーバー側のルーム状態（`players.P1`, `players.P2`）に `gimmickUses`（初期値 `2`）を持たせる。
   - サーバー側の `/select` 受付時およびターン解決時に `canUseGimmick` を検証し、不正な発動（残り回数0や使用済みポケモンでの指定）は `false` にフォールバックまたはエラーとする。
   - ターン解決時、実際に攻撃を実行したタイミングで `gimmickUses` を `-1` し、`pokemon.hasUsedGimmick = true` に更新する（先攻に倒されて攻撃不発だった場合は消費しない）。
   - `lastTurnResult.attacks` の各攻撃データに `isSpecial: didUseGimmick` をセットして返すことで、`OnlineBattleScreen.jsx` 側の `SpecialCutInOverlay` が自動的に再生される。
   - CPU対戦モード（`mode === "cpu"`）では、CPUの行動選択時に `canUseGimmick` が `true` のポケモンがいれば一定の確率（例：30%）または相性等倍以上でギミックを発動するようにする。
   - 再戦（`/rematch`）時は両プレイヤーの `gimmickUses` を `2` に、全ポケモンの `hasUsedGimmick` を `false` にリセットする。

---

## 4. 変更対象ファイルと作業手順

### 手順 1: `battle-app/src/utils/battleLogic.js`

1. `MAX_GIMMICK_USES = 2`, `GIMMICK_ATK_BONUS = 20` と `canUseGimmick(pokemon, remainingUses)` を追加する。
2. `makeField(team)` で `hasUsedGimmick: false` を初期化する。
3. `calculateBaseDamage`, `calculateDamage`, `computeDamageResult`, `evaluateAttackTarget` に `options.useGimmick` を組み込む。

### 手順 2: 多言語ファイル（`battle-app/src/i18n/locales/ja.json`, `en.json`）

1. ギミック発動ボタン・残り回数表示用の翻訳キーを追加する。

### 手順 3: `battle-app/src/components/battle/BattleConfirmBox.jsx` & `BattleScreen.css`

1. `remainingGimmickUses` と `useGimmick` / `onToggleGimmick` props を追加し、`canUseGimmick` が `true` のときトグルボタンを描画する。
2. 360px幅のスマートフォン画面でもはみ出さないようスタイルを調整する。

### 手順 4: `battle-app/src/components/BattleScreen.jsx` & `BattleStage.jsx`

1. `BattleScreen.jsx` に `p1GimmickUses` / `p2GimmickUses` と選択中の `useGimmick` state を追加し、ターン解決・疲労・交代・リセット処理と連動させる。
2. `BattleStage.jsx` の `evaluateAttackTarget` 呼び出しに、現在選択中の `useGimmick` を渡して予測表示を連動させる。

### 手順 5: オンライン対戦（`battle-app/src/utils/roomApi.js`, `OnlineBattleScreen.jsx`, `battle-app/server/`）

1. `roomApi.js` の `submitSelect` が `{ useGimmick }` を送信できるよう拡張する。
2. `battle-app/server/` 配下のルーム管理・ターン解決ロジックに `gimmickUses`（初期値 `2`）・`hasUsedGimmick`・`useGimmick` 検証・ダメージ計算・CPUのギミック使用・リマッチ時のリセットを実装する。
3. `OnlineBattleScreen.jsx` でヘッダーの残り回数表示、`BattleConfirmBox` への props 受け渡し、選択状態のリセットを実装する。

### 手順 6: 単体テストの追加と検証

1. **`battle-app/verify-unit.mjs`** に以下のテストを追加する：
   - `canUseGimmick`: 残り回数あり＋ギミック持ち＋未使用で `true`、回数 `0` で `false`、使用済み（`hasUsedGimmick: true`）で `false`、`gimmickType` 空文字で `false`。
   - `calculateDamage` / `calculateBaseDamage`: `useGimmick: true` のとき `atk + 20` でダメージが計算され、`useGimmick: false` のときは `gimmickType` を持っていても加算されないこと。

---

## 5. エラーチェック・完了条件

作業完了後、`battle-app` ディレクトリで以下のコマンドをすべて実行し、**エラー・失敗 0 件**を確認すること。

```bash
cd battle-app

# 1. 本番ビルド
npm run build

# 2. 単体テスト
node test-fatigue.mjs
node verify-effectiveness.mjs
node verify-unit.mjs

# 3. E2Eテスト（オフライン対戦・オンライン対戦・CPU対戦の回帰チェック）
npm run test:e2e
```
