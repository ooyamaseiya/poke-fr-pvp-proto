# 指示書：Step UI-5 & 6 攻撃モーションの個別化 ＋ 芝生フィールド＆モンスターボール風白線

あなたは React / CSS / SVG フロントエンドエンジニアです。
`BattleScreen` の演出とフィールド背景をブラッシュアップするため、以下の 3 点の修正をまとめて実装してください。

1. **攻撃モーションの個別化：** 攻撃時に前に出る（突進・発光）アニメーションがチーム全ポケモンに適用されている不具合を修正し、**攻撃するポケモンのみ**に適用する（あわせて被弾モーションも対象ポケモンのみに適用されることを確認する）。
2. **短い芝生フィールド：** ポケモンたちが立っている地面を、スタジアムの短い芝生のような質感にする。
3. **白線＋モンスターボール風センターサークル：** 両チームの前に引かれている点線を白の実線に変更し、中央にモンスターボールを連想させる 2 つの円（外円・内円）を描く。

## 0. 最重要ルール（スコープ厳守・既存機能保護）

すでに正常動作しているカメラ認識・エントリー画面・バックエンド・管理画面・エフェクト・8bit SE を壊さないため、以下を厳守してください。

- **編集対象ファイル（最小限のみ）：**
  1. `src/BattleScreen.jsx`（または `src/components/BattleScreen.jsx`）
  2. `BattleScreen` 用の CSS ファイル（例：`src/BattleScreen.css` または `src/App.css` のバトル関連セクション）
- **編集禁止ファイル：** `EntryScreen.jsx`、`CameraScanModal.jsx`、`AttackEffectOverlay.jsx`、`SpecialCutInOverlay.jsx`、`src/utils/battleSfx.js`、`src/utils/pickDetector.js`、`src/utils/pickApi.js`、`server/` 配下、`ocr_server/` 配下、`vite.config.js`、`package.json` は**一切編集しないでください**。
- **外部アセット・新規ライブラリ禁止：** 画像ファイルや外部ライブラリは追加せず、CSS とインライン SVG のみで実装してください。

---

## 1. タスク A：攻撃モーションを「攻撃する 1 体のみ」に限定する

### ① `animState` に個体識別子を追加（`BattleScreen.jsx`）

- `INITIAL_ANIM_STATE` に、攻撃側・被弾側それぞれの個体識別子を追加する：
  ```javascript
  attackerIndex: null, // または attackerId: null（チームの描画ループで一意に判定できる値）
  defenderIndex: null, // または defenderId: null
  ```
- 攻撃シーケンス（`executeSingleAttack` 等）を開始する際、今回攻撃するポケモンのインデックス（または ID）と、攻撃を受けるポケモンのインデックス（または ID）を `animState` に確実にセットする。

### ② `data-anim-*` 属性の付与先を「各ポケモンの個別スロット」に変更

- もし現在、チーム全体のコンテナ要素（味方側・敵側ラッパー）に `data-anim-role` や `data-anim-phase` が付いている場合は、**チーム全体コンテナからそれらを外す**。
- 各ポケモンを描画している個別のスロット／スプライトラッパー要素に対して、以下のように**該当する 1 体だけ**に `'attacker'` / `'defender'` が付くよう判定する：
  ```jsx
  const isAttacker =
    animState.attackerSide === side && animState.attackerIndex === index;
  const isDefender =
    animState.defenderSide === side && animState.defenderIndex === index;
  ```
  ```jsx
  data-side={side}
  data-anim-role={isAttacker ? 'attacker' : isDefender ? 'defender' : 'idle'}
  data-anim-phase={isAttacker || isDefender ? animState.phase : 'idle'}
  data-move-category={animState.moveCategory || '物理'}
  ```
- CSS 側（`[data-anim-role="attacker"][data-anim-phase="windup"]` や `[data-anim-role="defender"][data-anim-phase="hit"]`）が、個別スロット要素で正しく発火することを確認する。

---

## 2. タスク B：地面を「短い芝生」のように表現する

バトルステージ内のポケモンが立っている地面エリアに、スタジアムの短い芝生をイメージした背景スタイルを適用してください。

- **ベースカラー＆芝目表現（CSS のみ）：**
  - 鮮やかな芝生グリーンをベースに、奥（敵側）から手前（味方側）にかけてわずかに明暗差をつけた線形グラデーション（例：`#4ea854` → `#3f9147` → `#357f3d`）。
  - その上に、`repeating-linear-gradient` を重ねて **スタジアム特有の薄い芝刈りストライプ** と、細かいピッチ（`4px〜6px` 程度）の **短い芝目テクスチャ** を表現する。
- **接地感の演出：**
  - 各ポケモンの足元（スプライトの下部）に、薄い暗緑〜黒半透明の楕円影（例：`radial-gradient(ellipse at center, rgba(15, 40, 18, 0.42) 0%, rgba(15, 40, 18, 0) 70%)`）を配置し、芝生の上に立っている立体感を出す。
- **視認性の確保：**
  - ポケモンの HP バー、名前、エフェクト、白線が芝生の緑に埋もれないよう、芝生の色味を少し落ち着いたトーンに調整すること。

---

## 3. タスク C：点線を「白線」へ変更 ＋ 中央にモンスターボール風の 2 つの円を描く

### ① 既存の点線を削除・置換

- 現在、両チームの前（中央付近）に引かれている点線（`border-style: dashed` や CSS 擬似要素など）を削除する。

### ② スタジアムライン用 SVG レイヤーの追加

バトルフィールドの背景レイヤー（芝生の上、ポケモンやエフェクトより下の `z-index`、かつ `pointer-events: none`）に、レスポンシブに広がるインライン SVG（例：`viewBox="0 0 1000 500"`、`preserveAspectRatio="none"` または比率維持）を配置し、以下を **はっきりした白の実線**（`stroke="rgba(255, 255, 255, 0.88)"`、必要に応じて微かな影）で描画してください。

1. **フィールド外周の白線（任意・控えめ）：** ステージの四方を囲む薄い白枠ライン（あるとスタジアム感が増す）。
2. **中央の横白線（センターライン）：**
   - 左端から中央の「外側の円」の左端まで、および「外側の円」の右端から右端までを結ぶ白の実線（さらに外円と内円の間も白線でつなぎ、モンスターボールの中央帯を連想させる構成にする）。
3. **中央の 2 つの同心円（モンスターボール風センターサークル）：**
   - **外側の大きな円：** 中央に配置（例：半径 `88` 程度、白の実線 `stroke-width="6"`）。
   - **内側の小さな円：** 同じ中心に配置（例：半径 `28` 程度、白の実線 `stroke-width="6"`、塗りは芝生色または半透明白のリング状にして、モンスターボールのボタン部分を連想させる）。
   - フィールドに少し奥行き感を出したい場合は、円をわずかに横長の楕円（`rx > ry`、例：`rx="115" ry="72"` と `rx="36" ry="22"`）にすると、斜め見下ろしのスタジアム地面に自然になじむ。

---

## 4. 実行・確認手順

1. `BattleScreen.jsx` およびバトル用 CSS を上記仕様で更新する。
2. 編集禁止ファイル（`EntryScreen.jsx`、`CameraScanModal.jsx`、`AttackEffectOverlay.jsx`、`SpecialCutInOverlay.jsx`、`battleSfx.js`、`server/`、`ocr_server/` 等）が一切変更されていないことを確認する。
3. `npm run build` を実行し、ビルドエラー・構文エラーがないことを確認する。
4. 完了報告にて、以下の 3 点がそれぞれどのように実装されたかを簡潔に報告すること：
   - 攻撃モーションが該当 1 体のみに適用される仕組み
   - 短い芝生フィールドの実装内容
   - 白線とモンスターボール風二重円（センターサークル）の実装内容
