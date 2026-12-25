# ギミック別ミニゲーム 実装指示書

## 1. 概要と目的

既存の `GimmickMiniGameModal.jsx` ディスパッチャーを拡張し、これまで暫定で全ギミック共通（`GimmickTimingModal`）にしていたミニゲームを、ギミックごとに個別コンポーネントへ差し替える。

> **設計方針（デバイス保護）**: 子供が勢いよく画面を叩いて端末にダメージが入るのを防ぐため、**連打系の操作は採用しない**。タップ・スワイプ・短時間の操作で完結し、失敗・時間切れでも `MISS`（倍率 `1.0`）を保証する。

| ギミック       | ミニゲーム名                 | コンポーネント名         | 操作方法                                   |
| :------------- | :--------------------------- | :----------------------- | :----------------------------------------- |
| `Zワザ`        | Zパワー チューニング（既存） | `GimmickTimingModal.jsx` | リングが重なる瞬間にタップ                 |
| `メガシンカ`   | メガエネルギー・シュート     | `MegaShootModal.jsx`     | 光球を上/斜めにスワイプして標的に当てる    |
| `ダイマックス` | ダイマックス・ゲージストップ | `DmaxGaugeModal.jsx`     | 往復するバーを中央ゾーンでタップして止める |
| `テラスタル`   | テラスタル・パターン共鳴     | `TeraPatternModal.jsx`   | 光った順番にクリスタルをタップする         |

---

## 2. 共通仕様（全コンポーネント遵守）

### 2.1 Props インターフェース

```ts
{
  isOpen: boolean;
  gimmickType: string;
  onComplete: (result: { rank: "PERFECT" | "GOOD" | "MISS", label: string, multiplier: number }) => void;
}
```

- 戻り値の `result` オブジェクトは、`battleLogic.js` の `GIMMICK_TIMING_RESULTS`（`PERFECT`: `1.25`, `GOOD`: `1.1`, `MISS`: `1.0`）をそのまま使用する。

### 2.2 演出・アクセシビリティ

- 判定結果確定後は `RESULT_SHOW_MS = 550` ms だけ結果バッジ（`PERFECT!!` / `GOOD!` / `MISS`）を表示してから `onComplete(result)` を呼ぶ。
- 効果音は既存の `battleSfx.js`（`playCutInSfx` / `playUiSfx("confirm")` / `playUiSfx("cancel")`）を流用する。
- `prefers-reduced-motion: reduce` に配慮し、動きの激しい演出は抑える。

---

## 3. 実装ステップ

### Step 1: 判定ヘルパー関数の追加（`battleLogic.js`）

**対象**: `battle-app/src/utils/battleLogic.js`

各ミニゲームの判定ロジックを純粋関数として追加し、ユニットテストしやすくする。

1. `evaluateMegaShoot(hits, totalTargets = 3)`
   - `hits >= totalTargets` → `GIMMICK_TIMING_RESULTS.PERFECT`
   - `hits >= Math.ceil(totalTargets / 2)`（3個中2個など） → `GIMMICK_TIMING_RESULTS.GOOD`
   - それ以外 → `GIMMICK_TIMING_RESULTS.MISS`
2. `evaluateDmaxGauge(position)`（`position` は `0.0` 〜 `1.0`、中央は `0.5`）
   - `Math.abs(position - 0.5) <= 0.08` → `GIMMICK_TIMING_RESULTS.PERFECT`
   - `Math.abs(position - 0.5) <= 0.20` → `GIMMICK_TIMING_RESULTS.GOOD`
   - それ以外 → `GIMMICK_TIMING_RESULTS.MISS`
3. `evaluateTeraPattern(isAllMatched, correctCount, totalSteps = 3)`
   - `isAllMatched` または `correctCount >= totalSteps` → `GIMMICK_TIMING_RESULTS.PERFECT`
   - `correctCount >= Math.max(1, totalSteps - 1)` → `GIMMICK_TIMING_RESULTS.GOOD`
   - それ以外 → `GIMMICK_TIMING_RESULTS.MISS`

---

### Step 2: メガシンカ用「スワイプ・シューティング」の作成

**対象**: `battle-app/src/components/battle/MegaShootModal.jsx`（新規） / `MegaShootModal.css`（新規）

1. **画面構成**:
   - 上部エリア: 3個の標的（メガストーン風の円形ターゲット）を横並びまたは少しずらして配置。
   - 下部エリア: スワイプで発射する光球（キーストーン風のオーブ）。
   - 制限時間バー（例: `4000` ms）。
2. **操作ロジック（Pointer Events）**:
   - `onPointerDown` で開始座標 `(startX, startY)` を記録。
   - `onPointerUp` で終了座標との差分 `(dx, dy)` を算出。
   - 上方向へのスワイプ（`dy < -30`）を検知したら、`(dx, dy)` の角度から発射方向を決定し、標的のX座標範囲と一致していれば命中（`hits + 1`）とする。
   - **PC/キーボードフォールバック**: 標的を直接クリック/タップしても発射・命中判定できるとデバッグやE2Eが容易になる（または左右キー＋Enter）。
3. **終了条件**:
   - 3個の標的に全て当てた（`hits === 3`）、または制限時間（`4000` ms）経過で判定し、`evaluateMegaShoot(hits, 3)` の結果をバッジ表示して `onComplete` を呼ぶ。

---

### Step 3: ダイマックス用「ゲージ往復ストップ」の作成

**対象**: `battle-app/src/components/battle/DmaxGaugeModal.jsx`（新規） / `DmaxGaugeModal.css`（新規）

1. **画面構成**:
   - 横長のエネルギーバー（中央に `GOOD` ゾーン、`PERFECT` の金ゾーンを表示）。
   - 左右に往復するカーソル（`requestAnimationFrame` で `0.0` 〜 `1.0` を往復）。
   - 下部に大きな「ストップ！」ボタン。
2. **アニメーション・操作ロジック**:
   - 往復周期は例として `1100` ms（片道 `550` ms）程度。三角波 `t => (t < 0.5 ? t * 2 : 2 - t * 2)` で滑らかに往復させる。
   - ボタンタップ、または `Space` / `Enter` キーで停止し、その瞬間の `position` を `evaluateDmaxGauge(position)` で判定する。
   - `judgedRef` で二重タップを防止する。

---

### Step 4: テラスタル用「パターン入力」の作成

**対象**: `battle-app/src/components/battle/TeraPatternModal.jsx`（新規） / `TeraPatternModal.css`（新規）

1. **画面構成**:
   - 4色のクリスタルボタン（2×2グリッド）。色だけでなく形・アイコン・番号でも区別できるようにする（色覚多様性への配慮）。
   - ステータス表示（「おぼえてね！」→「おなじ じゅんばんで タップ！」）。
2. **フェーズ管理**:
   - `memorize` フェーズ: ランダムに生成した長さ `3` のシーケンス（例: `[1, 3, 0]`）を、`600` ms 間隔で順番にハイライト点灯させる。
   - `input` フェーズ: プレイヤーが順番にタップする。
     - 正解するたびに `correctCount` を増やし、3回連続正解で即座に `PERFECT`。
     - 途中で間違えたらその時点で `input` を終了し、`evaluateTeraPattern(false, correctCount, 3)` で判定（2個正解なら `GOOD`、0〜1個なら `MISS`）。
   - 制限時間（`input` 開始から `5000` ms）を超えたら、その時点の `correctCount` で判定する。
3. **終了条件**:
   - `result` フェーズでバッジを `550` ms 表示して `onComplete` を呼ぶ。

---

### Step 5: i18n 文言の追加

**対象**: `battle-app/src/i18n/locales/ja.json`, `battle-app/src/i18n/locales/en.json`

それぞれのモーダル用のタイトル・ヒント・ボタン文言を追加する。

- `megaShoot`: `title`, `hint`, `badgePerfect`, `badgeGood`, `badgeMiss`
- `dmaxGauge`: `title`, `hint`, `stopBtn`, `badgePerfect`, `badgeGood`, `badgeMiss`
- `teraPattern`: `title`, `hintMemorize`, `hintInput`, `badgePerfect`, `badgeGood`, `badgeMiss`

---

### Step 6: `GimmickMiniGameModal.jsx` のマッピング更新

**対象**: `battle-app/src/components/battle/GimmickMiniGameModal.jsx`

以下のように新規コンポーネントへ差し替える。

```jsx
import GimmickTimingModal from "./GimmickTimingModal.jsx";
import MegaShootModal from "./MegaShootModal.jsx";
import DmaxGaugeModal from "./DmaxGaugeModal.jsx";
import TeraPatternModal from "./TeraPatternModal.jsx";

const GIMMICK_MINIGAME_MAP = {
  メガシンカ: MegaShootModal,
  ダイマックス: DmaxGaugeModal,
  テラスタル: TeraPatternModal,
  Zワザ: GimmickTimingModal,
};
```

---

### Step 7: テスト・動作確認

1. **ユニットテスト（`battle-app/verify-unit.mjs`）**:
   - `evaluateMegaShoot`, `evaluateDmaxGauge`, `evaluateTeraPattern` の境界値（`PERFECT` / `GOOD` / `MISS`）テストを追加し、全件 PASS することを確認する。
2. **手動 / スマホ実機確認**:
   - 各ギミック発動時に、正しいミニゲームモーダルが表示されること。
   - **メガシンカ**: 上スワイプで光球が飛び、標的命中数に応じて倍率が変わること。
   - **ダイマックス**: 往復するバーを中央で止めたとき `PERFECT` になり、二重タップが効かないこと。
   - **テラスタル**: 光る順番の記憶 → 入力 → 正解/不正解/時間切れで結果バッジが出てバトルへ戻ること。
   - **Zワザ**: 既存の `GimmickTimingModal` が変わらず動作すること。

---

## 4. 変更対象ファイル一覧

| 種別       | ファイルパス                                                     | 変更内容                             |
| :--------- | :--------------------------------------------------------------- | :----------------------------------- |
| Utils      | `battle-app/src/utils/battleLogic.js`                            | 3種の判定ヘルパー関数を追加          |
| UI（新規） | `battle-app/src/components/battle/MegaShootModal.jsx` / `.css`   | メガシンカ用スワイプ・シューティング |
| UI（新規） | `battle-app/src/components/battle/DmaxGaugeModal.jsx` / `.css`   | ダイマックス用ゲージ往復ストップ     |
| UI（新規） | `battle-app/src/components/battle/TeraPatternModal.jsx` / `.css` | テラスタル用パターン入力             |
| UI         | `battle-app/src/components/battle/GimmickMiniGameModal.jsx`      | `GIMMICK_MINIGAME_MAP` の差し替え    |
| i18n       | `battle-app/src/i18n/locales/ja.json` / `en.json`                | 3種のミニゲーム用文言を追加          |
| Test       | `battle-app/verify-unit.mjs`                                     | 判定ヘルパー関数のユニットテスト追加 |
