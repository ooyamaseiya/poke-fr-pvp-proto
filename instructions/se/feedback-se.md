# 実装指示書: Web Audio API によるボタン操作SE（UI効果音）の追加

## 1. 目的

`battle-app`（React + Vite）のすべてのボタンおよび選択可能UI要素に対して、Web Audio API を用いたレトロゲーム風の操作SE（効果音）を追加し、聴覚的なフィードバックを与える。

## 2. 事前確認（コード変更前に必ず実行すること）

実装を始める前に、以下のファイルの中身を読み取り、既存の音声管理の仕組みを把握すること。

1. `battle-app/src/utils/battleSfx.js`
   - すでに `AudioContext` の生成・管理やミュート設定が存在するか確認する。
2. `battle-app/src/App.jsx`
   - アプリ全体のルート構造と、既存のイベントリスナーや音声初期化処理を確認する。

## 3. 設計方針（重要）

各コンポーネントの `onClick` を個別に書き換えると修正漏れやバグの原因になるため、**グローバルイベント委譲（Event Delegation）＋ `data-sfx` 属性による音色切り替え**を採用する。

- `document` レベルで `click` イベントを監視し、クリックされた要素（またはその親要素）が操作可能なUI要素であればSEを再生する。
- デフォルトは汎用クリック音（`click`）を鳴らし、特定のボタンだけ `data-sfx="confirm"` や `data-sfx="cancel"` を付与して音色を変える。

## 4. 実装ステップ

### Step 1: UI効果音再生関数の実装

`battle-app/src/utils/battleSfx.js` に以下の関数を追記する（既存の `AudioContext` 取得関数・ミュート判定があればそれを必ず再利用すること。無い場合はシングルトンで `AudioContext` を管理する）。

#### 実装する関数

- `playUiSfx(type = 'click')`
  - 以下の4種類の音色を Web Audio API（`OscillatorNode` + `GainNode`）で合成する。外部音声ファイルは使用しない。
  - 全体の音量は控えめ（最大ゲイン `0.08`〜`0.12` 程度）にし、BGMやバトルSEの邪魔をしないこと。

| `type`      | 用途                         | 波形 (`type`) | 周波数・エンベロープ仕様                                                                          |
| :---------- | :--------------------------- | :------------ | :------------------------------------------------------------------------------------------------ |
| `'click'`   | 通常のボタン・タブ           | `square`      | 660Hz → 880Hz に 0.04秒で変化。全体長 0.06秒、Gain 0.08 → 0.001 へ指数減衰。                      |
| `'confirm'` | 決定・OK・バトル開始         | `square`      | 2音構成。1音目: 880Hz (0.00s〜0.05s)、2音目: 1320Hz (0.05s〜0.14s)。各 Gain 0.10 → 0.001 へ減衰。 |
| `'cancel'`  | 戻る・閉じる・解除           | `triangle`    | 440Hz → 260Hz に 0.09秒で下降。Gain 0.10 → 0.001 へ指数減衰。                                     |
| `'select'`  | ポケモンカード・スロット選択 | `square`      | 523Hz → 784Hz に 0.05秒で上昇。全体長 0.07秒、Gain 0.08 → 0.001 へ減衰。                          |

#### Web Audio API の安全対策（必須）

- `AudioContext` が `suspended` 状態の場合は `ctx.resume()` を呼ぶこと。
- ブラウザ制限や非対応環境でエラーが出てもアプリがクラッシュしないよう、再生処理全体を `try { ... } catch { /* ignore */ }` で囲むこと。
- クリックノイズ（プチッという音）を防ぐため、`gain.setValueAtTime(0.001, now)` を使い、停止時は `0` ではなく `0.001` に向かって `exponentialRampToValueAtTime` で減衰させてから `osc.stop()` すること。

### Step 2: グローバルクリックリスナーの組み込み

`battle-app/src/App.jsx` の `useEffect` 内で、`document` に `click` イベントリスナー（キャプチャフェーズ `{ capture: true }` 推奨）を登録し、アンマウント時に必ず `removeEventListener` で解除する。

#### 発火対象の判定ロジック

1. `event.target` が `Element` でない場合は無視する。
2. `event.target.closest('button, [role="button"], .battle-card-selectable, .slot-filled')` で対象要素を取得する。見つからなければ無視する。
3. 対象要素が以下のいずれかに該当する場合は**鳴らさない**：
   - `el.disabled === true`
   - `el.getAttribute('aria-disabled') === 'true'`
   - `el.dataset.sfx === 'none'`
4. 鳴らす音色の決定優先順位：
   1. `el.dataset.sfx` が指定されていればその値（`'confirm'`, `'cancel'`, `'select'`, `'click'`）を使用。
   2. クラスに `battle-card-selectable` または `pokemon-card` または `slot-filled` が含まれていれば `'select'`。
   3. それ以外は `'click'`。
5. `playUiSfx(sfxType)` を呼び出す。

### Step 3: 主要ボタンへの `data-sfx` 属性の付与

以下のコンポーネントを確認し、代表的な「決定系」「キャンセル系」のボタンにのみ `data-sfx` 属性を追加する（すべてのボタンを触る必要はない）。

- **決定系 (`data-sfx="confirm"`)**
  - `TitleScreen.jsx` / `EntryScreen.jsx`: スタートボタン、エントリー確定ボタン
  - `BattleScreen.jsx` / `OnlineBattleScreen.jsx`: こうげき確定ボタン（`.battle-confirm-ok`）
  - `OnlineLobbyScreen.jsx`: ルーム作成・参加・対戦開始ボタン
- **キャンセル・戻る系 (`data-sfx="cancel"`)**
  - `BattleScreen.jsx` / `OnlineBattleScreen.jsx`: 戻るボタン（`.battle-back`）
  - `CameraScanModal.jsx` / `ResultModal.jsx` / `BenchSelectModal.jsx`: 「とじる」「もどる」ボタン

## 5. 制約事項・禁止事項

- `battle-app/dist/` 配下のファイルはビルド成果物のため、**絶対に直接編集しないこと**。
- 既存のバトルロジック、通信処理、BGM/TTS処理の挙動を壊さないこと。
- 新しい npm パッケージはインストールしないこと（ブラウザ標準の Web Audio API のみ使用）。

## 6. 完了条件・検証手順

実装完了後、以下のコマンドを実行してエラーがないことを確認すること。

1. `cd battle-app && npm run build` がエラーなく成功すること。
2. 変更したファイルの `git diff` を確認し、意図しない削除や不要な変更が含まれていないこと。
