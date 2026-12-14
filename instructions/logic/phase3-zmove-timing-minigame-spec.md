# 開発指示書（フェーズ3）：Zワザ発動時のタイミング目押しミニゲーム実装

## 1. 目的とスコープ

フェーズ2で実装したギミック発動システム（Zワザ等）に対し、**「ギミック発動 ON で OK を押した直後に、サークル収縮型のタイミング目押しミニゲームを起動し、目押し結果に応じてダメージ倍率とカットイン演出を強化する」**機能を追加する。

オフライン対戦・オンライン対戦の双方で同じミニゲーム UI コンポーネントを使用し、オンライン対戦では判定されたボーナス倍率をサーバーへ送信してダメージ計算と演出に同期させる。

---

## 2. 厳守すべき開発ルール（`AGENTS.md` 準拠）

1. **コメント規約**:
   - 実装ステップ番号（`Step 1` 等）や変更履歴（「以前は〇〇だったが変更」等）は**絶対に書かない**。
   - 必要な場合のみ、タイミング計算や入力ロックなど仕様・制約の**理由（Why）**を1〜2行で簡潔に書く。
2. **互換性とアクセシビリティ**:
   - `prefers-reduced-motion: reduce` 環境や E2E テストでも操作不能にならないよう、クリック／タップ（および `Space` / `Enter` キー）で即座に判定できること。
   - 既存の `npm run build`、単体テスト、E2Eテスト（`npm run test:e2e`）がすべてパスすること。

---

## 3. 詳細仕様

### 3.1 目押し判定ランクとボーナス倍率（`battleLogic.js`）

目押しミニゲームの結果は `PERFECT` / `GOOD` / `MISS` の3段階とし、それぞれにギミック追加倍率（`gimmickChargeMult`）を設定する。

```js
export const GIMMICK_TIMING_RESULTS = {
  PERFECT: { rank: "PERFECT", label: "パーフェクト！", multiplier: 1.25 },
  GOOD: { rank: "GOOD", label: "グッド！", multiplier: 1.1 },
  MISS: { rank: "MISS", label: "ミス…", multiplier: 1.0 },
};
```

- **設計意図**：失敗（`MISS`）または時間切れでも `1.0` 倍（通常のギミック発動と同じダメージ）を保証し、入力が苦手なプレイヤーでも損をしないバランスにする。

### 3.2 サークル収縮ミニゲームの仕様（`GimmickTimingModal.jsx` / `.css`）

1. **表示タイミング**:
   - `BattleConfirmBox` で `useGimmick === true` の状態で「OK」を押した直後にモーダルとして表示する。
   - `useGimmick === false` の場合は表示せず、従来通り即座に行動確定へ進む。
2. **ゲームルールとアニメーション（合計約 `1800ms` で収縮）**:
   - 画面中央に固定の**ターゲットリング（基準円：直径 `96px`）**と、外側から中心に向かって縮小する**収縮リング（初期直径 `240px` → `0px`）**を描画する。
   - `requestAnimationFrame` を用いて経過時間 `elapsed`（`0ms 〜 1800ms`）から現在の収縮リング半径比 `progress = elapsed / 1800` を計算する。
   - **ジャストタイミング（`targetProgress = 0.75`、`1350ms` 地点）**で収縮リングがターゲットリングと完全に重なるようにサイズを線形補間する。
3. **判定ロジック（ズレ幅 `diff = Math.abs(progress - 0.75)`）**:
   - `diff <= 0.06`（ジャスト前後約 `±108ms`）：**`PERFECT`**（倍率 `1.25`）
   - `diff <= 0.16`（ジャスト前後約 `±288ms`）：**`GOOD`**（倍率 `1.10`）
   - 上記以外、または `1800ms` 経過（時間切れ）：**`MISS`**（倍率 `1.00`）
4. **操作とフィードバック**:
   - モーダル内の大きな「タップ！ / Zパワー チューニング！」ボタン（またはモーダル領域全体のタップ、`Enter` / `Space` キー）で1回だけ判定を確定する（二重タップ防止ロックを必ず入れる）。
   - 判定確定後、`550ms` 間だけ画面中央に結果バッジ（`PERFECT!! ×1.25` / `GOOD! ×1.10` / `MISS ×1.00`）と効果音を再生してから自動的にモーダルを閉じ、`onComplete(result)` を呼び出す。
   - 多言語対応（`ja.json` / `en.json`）のキーを用意する。

### 3.3 ダメージ計算への反映（`battleLogic.js`）

`calculateDamage(attacker, defender, options = {})` および `computeDamageResult(attacker, defenderField, options = {})` に `gimmickChargeMult`（数値、デフォルト `1.0`）を渡せるように拡張する。

- **適用方法**:
  - `useGimmick === true` のときのみ `chargeMult = Number(options.gimmickChargeMult) || 1.0` を有効とする（`useGimmick === false` のときは常に `1.0`）。
  - 最終ダメージ計算式に `chargeMult` を乗算する：
    ```js
    const rawDamage = Math.floor(
      base *
        effectiveness *
        spreadMult *
        guardMult *
        critMult *
        chargeMult *
        variance,
    );
    ```

### 3.4 カットイン演出の強化（`SpecialCutInOverlay.jsx` / `.css`）

- `animState` に `gimmickRank`（`"PERFECT"` / `"GOOD"` / `"MISS"` / `""`）を追加する。
- `gimmickRank === "PERFECT"` のときは、カットインの帯（`.scutin-band`）に `scutin-perfect` クラスを付与し、虹色〜金色の強いグロー枠と `PERFECT!!` サブラベルを表示して大成功を視覚的に盛り上げる。

### 3.5 オフライン対戦・オンライン対戦との連動

1. **オフライン対戦（`BattleScreen.jsx`）**:
   - P1 または P2 が `useGimmick === true` で確定ボタンを押したとき、即座にフェーズを進めず `timingTarget`（プレイヤー・選択インデックス）を state にセットして `GimmickTimingModal` を開く。
   - `GimmickTimingModal` の `onComplete(result)` 完了時に、`useGimmick: true`, `gimmickChargeMult: result.multiplier`, `gimmickRank: result.rank` を保持して次のフェーズ（P1なら `PHASE_HANDOVER_TO_P2`、P2ならターン実行）へ進む。
   - `resetSelection` / `resetAll` 時は `timingTarget` も `null` にクリアする。
2. **オンライン対戦（`OnlineBattleScreen.jsx` / `roomApi.js` / `battle-app/server/`）**:
   - `OnlineBattleScreen.jsx` でも `useGimmick === true` で「OK」を押した直後に `GimmickTimingModal` を起動する。
   - `onComplete(result)` 完了後に `submitSelect(roomCode, myPlayer, idx, { useGimmick: true, gimmickChargeMult: result.multiplier, gimmickRank: result.rank })` を送信する。
   - サーバー側（`battle-app/server/`）の `/select` 処理では、`gimmickChargeMult` を許可された値（`[1.0, 1.1, 1.25]` のいずれか、不正値は `1.0` に丸める）としてバリデーションした上で保存し、ターン解決時のダメージ計算と `lastTurnResult.attacks` の `gimmickRank` に渡す。
   - CPUモード（`mode === "cpu"`）で CPU がギミックを使う場合は、ランダムで `MISS` (40%) / `GOOD` (40%) / `PERFECT` (20%) を抽選して `gimmickChargeMult` と `gimmickRank` を設定する。

---

## 4. 変更対象ファイルと作業手順

### 手順 1: `battle-app/src/utils/battleLogic.js`

1. `GIMMICK_TIMING_RESULTS` 定数と判定ヘルパー `evaluateGimmickTiming(progress)`（`progress` から `PERFECT` / `GOOD` / `MISS` オブジェクトを返す純粋関数）を追加する。
2. `INITIAL_ANIM_STATE` に `gimmickRank: ""` を追加する。
3. `calculateDamage` と `computeDamageResult` に `options.gimmickChargeMult` の乗算処理を組み込む。

### 手順 2: ミニゲームコンポーネントの新規作成（`GimmickTimingModal.jsx` / `GimmickTimingModal.css`）

1. `battle-app/src/components/battle/GimmickTimingModal.jsx` と `GimmickTimingModal.css` を新規作成する。
2. `requestAnimationFrame` による収縮アニメーション、タップ／キー判定、二重入力ガード、`550ms` の結果表示後の `onComplete` 呼び出し、アンマウント時のクリーンアップを実装する。
3. `battleSfx.js` の既存効果音（`playUiSfx("confirm")` / `"select"` / `"cancel"` または `playCutInSfx()`）を活用してタップ音・結果音を鳴らす。

### 手順 3: 多言語ファイル（`battle-app/src/i18n/locales/ja.json`, `en.json`）

1. ミニゲーム内の案内文・ボタンラベル・判定結果ラベル用のキーを追加する。

### 手順 4: カットイン演出の強化（`SpecialCutInOverlay.jsx` / `.css`）

1. `animState.gimmickRank === "PERFECT"` 時の強調表示（`scutin-perfect` クラスと `PERFECT!!` バッジ）を追加する。

### 手順 5: オフライン・オンライン対戦画面およびサーバー側の連動

1. `BattleScreen.jsx` に `GimmickTimingModal` の起動・完了フローと `gimmickChargeMult` / `gimmickRank` の受け渡しを実装する。
2. `roomApi.js`、`OnlineBattleScreen.jsx`、`battle-app/server/` 配下に `gimmickChargeMult` / `gimmickRank` の送信・サーバーバリデーション・ダメージ計算適用・CPU抽選を実装する。

### 手順 6: 単体テスト・E2Eテストの検証

1. **`battle-app/verify-unit.mjs`** に以下のテストを追加する：
   - `evaluateGimmickTiming`: `0.75`（ジャスト）で `PERFECT`（`1.25`）、`0.85` で `GOOD`（`1.1`）、`0.2` で `MISS`（`1.0`）が返ること。
   - `calculateDamage`: `useGimmick: true, gimmickChargeMult: 1.25` のとき、通常ギミック（`1.0`）の 1.25 倍のダメージになること、`useGimmick: false` のときは `gimmickChargeMult: 1.25` を渡しても無視されること。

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

# 3. E2Eテスト
npm run test:e2e
```
