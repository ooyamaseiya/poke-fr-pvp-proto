# バトルアプリ UI改修指示書：縦画面専用レスポンシブデザイン対応

## 1. 目的

現在 `max-width: 420px` で横幅が固定されているアプリ全体およびバトル画面を、**小型スマホ（幅 360px〜）からタブレット縦画面（幅 〜820px 程度）まで、画面サイズに応じて自然に拡大・最適化されるレスポンシブデザイン**へ改修する。

- **対応方針**：スマホ・タブレットともに**縦画面のみ対応**とする。
- 横画面専用の2カラムレイアウトや横長専用座標は作成しない。
- PCブラウザや極端に横長な画面で開かれた場合でもレイアウトが破綻しないよう、コンテナの最大幅はタブレット縦幅相当（`820px`）を上限ガードとして設ける。

---

## 2. 変更対象ファイルとスコープ

### 変更対象

1. `src/index.css`（アプリ共通シェル `.app-shell`・エントリー画面グリッド等）
2. `src/components/BattleScreen.css`（バトル画面・ステージ・キャラサイズ・HUD・メッセージ枠）
3. `src/components/BenchSelectModal.css`（控え選択モーダル）
4. `src/components/ResultModal.css`（リザルトモーダル）
5. `src/components/CameraScanModal.css`（カメラ撮影モーダル）

### 変更しない範囲（制約）

- `BattleScreen.jsx` / `OnlineBattleScreen.jsx` / `BattleStage.jsx` のロジックやDOM構造は原則変更しない。
- `AttackEffectOverlay.jsx` の `viewBox="0 0 100 100"` ベースの座標計算や、`server/` 配下は変更しない。
- ポケモンの配置座標（`left` / `top` の `%` 指定）や `--horizon: 63%` の構図バランスは維持する。
- 金銀風デザイン（`DotGothic16`、太い黒枠、`image-rendering: pixelated`）を維持する。

---

## 3. 詳細仕様

### ① アプリ全体とバトル画面の横幅固定解除

- `src/index.css` の `.app-shell` および `src/components/BattleScreen.css` の `.battle-screen` にある `max-width: 420px;` を変更する。
- 新しい最大幅：`max-width: 820px;`（`width: 100%; margin: 0 auto;` を維持）。
- これにより、スマホ（360px〜430px）およびタブレット縦画面（768px〜820px）では画面幅いっぱいに表示される。

### ② バトルステージのコンテナクエリ化とキャラサイズのスケーリング（最重要）

横幅が広がった際にポケモンが小さく見えないよう、`.battle-field` の幅・高さを基準にキャラサイズを自動スケーリングさせる。

- `.battle-field` に以下を追加する：
  ```css
  .battle-field {
    container-type: size;
  }
  ```
- 固定の `px` で定義されている `--enemy-size` と `--player-size` を、`cqw`（ステージ幅の1%）と `cqh`（ステージ高さの1%）を用いた `clamp()` に置き換える。
  - **敵サイズ（基準：420px幅で約106px）**：
    ```css
    --enemy-size: clamp(76px, min(25cqw, 20cqh), 190px);
    ```
  - **味方サイズ（基準：420px幅で約182px）**：
    ```css
    --player-size: clamp(128px, min(43cqw, 34cqh), 320px);
    ```
- 足元の接地影（`::after`）のサイズも、キャラサイズに対して自然な比率になるよう `%` 指定を維持・調整する。
- 物理突進アニメーション（`battle-lunge-player` / `battle-lunge-enemy`）の移動量は、可能であれば `%`（例：`translate(12%, -10%)`）にして、画面サイズが変わっても違和感のない移動幅にする。

### ③ バトル画面のヘッダー・HUD・メッセージ枠のスケーリング

タブレット縦画面（幅 600px 以上）でも文字やUIが小さすぎないように、`clamp()` または `@media (min-width: 600px)` で段階的にスケールアップする。

- **相手HUD（`.hud-enemy`）**：
  - 既存の `max-width: 190px` 等の固定上限を緩和し、`width: 46%; max-width: 320px;` 程度にする。
  - 小さな前向き立ち絵は `clamp(26px, 6.5vw, 44px)` 程度にスケーリングする。
- **味方HUD専用エリア（`.battle-player-hud-area`）**：
  - 横3列グリッド（`grid-template-columns: repeat(3, 1fr)`）を維持しつつ、タブレット幅では `padding` や `gap`、文字サイズを少し広げて押しやすくする。
- **ヘッダー（`.battle-header`）とメッセージウィンドウ（`.battle-message`）**：
  - 文字サイズを `clamp(12px, 2.8vw, 18px)` 程度に調整し、タブレット縦画面でも読みやすい大きさにする。
  - `.battle-header` の高さは内容が折り返されても崩れないよう `min-height: 40px; height: auto;` を基本とする。

### ④ エントリー画面・モーダルのレスポンシブ化

- **エントリー画面（`src/index.css`）**：
  - `.pokemon-grid` はスマホでは2列（`repeat(2, 1fr)`）、`@media (min-width: 600px)` では3列または4列（`repeat(3, 1fr)`）に変更して一覧性を高める。
  - `.slot-grid`（先発3・控え3の6枠）は3列×2行を維持し、タブレット幅ではスロット画像（`.slot-img`）を少し大きく表示する。
- **各モーダル（`BenchSelectModal.css` / `ResultModal.css` / `CameraScanModal.css`）**：
  - `max-width: 380px;` を `max-width: 540px;`（`width: 92%;`）へ拡張し、タブレット縦画面で不自然に小さく見えないようにする。

---

## 4. 受け入れ条件・動作確認チェックリスト

ブラウザの開発者ツール（レスポンシブモード）で以下の3サイズを切り替え、表示と操作を確認すること。

- [ ] **小型スマホ（360×640 / 375×667）**：文字やHUDが画面外にはみ出さず、味方3体・敵3体すべてがタップ選択可能であること。
- [ ] **標準スマホ（420×900）**：これまでのデザインバランス（地平線・キャラサイズ・見切れ具合・HUD配置）とほぼ同等の見た目が維持されていること。
- [ ] **タブレット縦画面（768×1024 / 820×1180）**：画面幅いっぱいに広がり、ポケモン・台座・HUD・メッセージ枠が綺麗にスケールアップして表示されること。
- [ ] 攻撃エフェクト（斬撃・ビーム・吹雪など）が、どの画面サイズでもキャラの胴体付近にズレなく着弾すること。
- [ ] エントリー画面および各モーダル（控え選択・リザルト・カメラ）がタブレット幅で極端に小さくならず、快適に操作できること。
- [ ] 既存の自動テスト（`verify-flow.mjs` / `verify-fatigue.mjs` / `verify-p2-replace.mjs` 等）が通ること。
