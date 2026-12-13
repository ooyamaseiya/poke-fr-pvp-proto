# 実装指示書：Step A「技エフェクト調整パラメータ基盤（サイズ倍率・演出時間・間隔・画面揺れ）」

## 1. 目的

技ごとの演出をより細かく調整できるようにするため、SQLite DB（`moves` テーブル）・バックエンド API・フロントエンドのバトル演出処理に以下の 4 つのパラメータ基盤を追加する。

1. **演出時間（`fxDurationMs`）**: エフェクト自体を表示する時間（デフォルト: `450`ms）
2. **技ごとの間隔（`fxIntervalMs`）**: エフェクト再生後、被弾・HP減少へ移るまでの間（余韻）および一連のテンポ調整（デフォルト: `350`ms）
3. **サイズ倍率（`fxScale`）**: バトル画面でエフェクトが大きすぎる問題を解消するため、各ターゲット／発射元を基準に縮小・拡大する倍率（デフォルト: `0.7`）
4. **画面揺れ強度（`fxShake`）**: レイヤー3（着弾）時のバトル画面全体の揺れ演出の指定（`"none"` / `"normal"` / `"strong"`、デフォルト: `"normal"`）

※管理画面（`/admin/moves`）の入力フォーム拡張は **Step B**、プレビュー画面の配置変更は **Step C** で行うため、本ステップ（Step A）では **DB・API・バトル再生ロジック・デフォルト値補完** に集中すること。

## 2. 事前確認（コード変更前に必ず実行すること）

実装前に以下のファイルを読み込み、現在の `moves` テーブル構造・API 実装・`AttackEffectOverlay.jsx`・`battleAnimation.js`・`BattleStage.jsx` の実装を確認すること。

1. `server/db/pokemonDb.js`
2. `server/routes/admin.js`
3. `src/utils/battleLogic.js`
4. `src/utils/battleAnimation.js`
5. `src/utils/moveApi.js`（存在する場合）
6. `src/components/AttackEffectOverlay.jsx`
7. `src/components/battle/BattleStage.jsx`
8. `src/components/BattleScreen.jsx` / `src/components/OnlineBattleScreen.jsx`

## 3. 実装要件

### 要件①：SQLite `moves` テーブルのマイグレーションと CRUD 拡張（`server/db/pokemonDb.js`）

既存の登録済み技データを消さずに新しいカラムを安全に追加する。

1. `initDb()` 内の `moves` テーブルマイグレーション（`PRAGMA table_info(moves)` による存在チェック＋`ALTER TABLE`）に以下の 3 カラムを追加する（`fx_duration_ms` は既存カラムがあれば維持、なければ追加）：
   - `fx_duration_ms INTEGER DEFAULT 450`
   - `fx_interval_ms INTEGER DEFAULT 350`
   - `fx_scale REAL DEFAULT 0.7`
   - `fx_shake TEXT DEFAULT 'normal'`
2. `toMoveFrontend(row)`（または `getAllMoves()` の返却変換）に以下のフィールドを含める（未設定・NULL時はデフォルト値へフォールバック）：
   ```js
   fxDurationMs: typeof row.fx_duration_ms === 'number' && row.fx_duration_ms > 0 ? row.fx_duration_ms : 450,
   fxIntervalMs: typeof row.fx_interval_ms === 'number' && row.fx_interval_ms >= 0 ? row.fx_interval_ms : 350,
   fxScale: typeof row.fx_scale === 'number' && row.fx_scale > 0 ? row.fx_scale : 0.7,
   fxShake: ['none', 'normal', 'strong'].includes(row.fx_shake) ? row.fx_shake : 'normal',
   ```
3. `upsertMove(data)` で上記の 4 項目（`fxDurationMs`, `fxIntervalMs`, `fxScale`, `fxShake`）を保存・更新できるようにする（値が未指定・不正値の場合はデフォルト値 `450` / `350` / `0.7` / `'normal'` をセット）。
4. `server/routes/admin.js` の `POST /api/admin/moves` で受け取ったボディからこれら 4 項目が `upsertMove` へ正しく渡ることを確認する。

### 要件②：フロントエンド状態とレシピ取得の拡張（`battleLogic.js` / `moveApi.js` / 両バトル画面）

1. `src/utils/battleLogic.js` の `INITIAL_ANIM_STATE` にデフォルト値を追加する：
   ```js
   fxDurationMs: 450,
   fxIntervalMs: 350,
   fxScale: 0.7,
   fxShake: "normal",
   ```
2. `src/utils/moveApi.js`（または `BattleScreen.jsx` / `OnlineBattleScreen.jsx` の技レシピ取得箇所）で、`/api/moves` から取得した技データに `fxDurationMs` / `fxIntervalMs` / `fxScale` / `fxShake` を含めて返すようにする。
3. `src/components/BattleScreen.jsx` および `src/components/OnlineBattleScreen.jsx` の `baseAnim` 生成時に、技レシピの値をマージする（レシピ未登録技は `450` / `350` / `0.7` / `"normal"` を適用）。

### 要件③：演出時間・間隔と画面揺れの連動（`battleAnimation.js` / `BattleStage.jsx`）

1. **`src/utils/battleAnimation.js` の `playAttackSequence` 更新**:
   - `effect` フェーズの待機時間を `const effectDuration = Number(baseAnim.fxDurationMs) || 450;` とし、`await waitStep(effectDuration)` で待機する。
   - `hit` フェーズ（被弾リアクション＋画面揺れ）の待機時間を `const intervalDuration = typeof baseAnim.fxIntervalMs === "number" ? baseAnim.fxIntervalMs : 350;` とし、`await waitStep(intervalDuration)` で待機する（これにより技ごとの演出時間と技ごとの間隔・余韻を個別に制御できるようにする）。
2. **`src/components/battle/BattleStage.jsx` の画面揺れ（`data-hit-intensity`）更新**:
   - 従来の判定に加えて `animState.fxShake` を最優先で反映する：
     ```js
     const hitIntensity =
       animState.fxShake === "none"
         ? "weak"
         : animState.fxShake === "strong"
           ? "strong"
           : animState.fxShake === "normal"
             ? "normal"
             : animState.isSpecial || animState.effectiveness > 1
               ? "strong"
               : animState.effectiveness < 1
                 ? "weak"
                 : "normal";
     ```
   - ※既存の `BattleScreen.css` では `data-hit-intensity="strong"` で強揺れ、`"normal"` で通常揺れ、`"weak"` で揺れなしになるため、既存の CSS アニメーションをそのまま活かせる。

### 要件④：エフェクト描画サイズの倍率調整（`AttackEffectOverlay.jsx`）

1. `AttackEffectOverlay` にて `const scale = typeof animState.fxScale === "number" && animState.fxScale > 0 ? animState.fxScale : 0.7;` を取得する。
2. ルート要素のスタイルに CSS 変数 `--fx-scale: ${scale}` を追加し、`data-fx-scale={scale}` を付与する。
3. 各パーツの描画位置がズレないよう、**ターゲット中心 `(tx, ty)` または発射元中心 `(ox, oy)` を基準にスケーリング**を適用する：
   - **ローカル座標 `(0, 0)` 基準で作られている着弾系・発生系パーツ**（`<g transform={`translate(${tx}, ${ty})`}>` 形式のもの）は、`<g transform={`translate(${tx}, ${ty}) scale(${scale})`}>` とするだけで位置ズレなく中心基準で縮小・拡大できる。
   - **絶対座標 `(tx + dx, ty + dy)` で直接描画しているパーツ**がある場合も、座標オフセットに `scale` を掛けるか、`<g transform={`translate(${tx}, ${ty}) scale(${scale}) translate(${-tx}, ${-ty})`}>` でラップして、ターゲット中心から外へズレないようにすること。
   - フィールド全体系（`wind_storm` のフラッシュ幕など）は画面全体を覆うため、そのままのサイズ（または風線太さのみ調整）で問題ない。

## 4. 制約事項・禁止事項

- `battle-app/dist/` 配下のファイルは編集しないこと。
- 新しい npm パッケージはインストールしないこと。
- 既存の DB データ（登録済みポケモン・技）を削除・破壊しないこと（`ALTER TABLE` によるカラム追加のみ）。
- オフライン・サーバー未起動時でもエラーを出さず、デフォルト値（`450ms` / `350ms` / `0.7` / `"normal"`）で動作すること。

## 5. 完了条件・検証手順

1. `cd battle-app && npm run build` がエラーなく成功すること。
2. サーバーを起動（`npm run server`）し、`GET /api/moves` のレスポンス JSON に `fxDurationMs: 450`, `fxIntervalMs: 350`, `fxScale: 0.7`, `fxShake: "normal"` が含まれていることを確認する。
3. バトル画面で攻撃した際、デフォルト倍率（`0.7`）でエフェクトが以前よりコンパクトなサイズでターゲット中心に描画され、画面揺れも正常に動作すること。
