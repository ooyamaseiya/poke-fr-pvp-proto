# 指示書：Step UI-3 タイプ別・分類別攻撃エフェクト（`AttackEffectOverlay`）の実装

あなたは React / SVG / CSS フロントエンドエンジニアです。
Step UI-1 で用意した `BattleScreen` の演出状態（`animState`）および `.battle-effect-layer` 差し込み口を使い、**技タイプ（18タイプ）と技分類（物理・特殊・変化）に応じた攻撃エフェクトを描画する `AttackEffectOverlay` コンポーネント**を実装してください。

## 0. 最重要ルール（スコープ厳守・既存機能保護）

すでに正常動作しているカメラ認識・エントリー画面・バックエンド・管理画面・Step UI-1/2 の演出を壊さないため、以下を厳守してください。

- **作成・編集対象ファイル（最小限のみ）：**
  1. 【新規】`src/components/AttackEffectOverlay.jsx`（または既存コンポーネント構成に合わせて `src/AttackEffectOverlay.jsx`）
  2. 【新規】`src/components/AttackEffectOverlay.css`（または `src/AttackEffectOverlay.css`）
  3. 【更新】`src/BattleScreen.jsx`（`.battle-effect-layer` の差し込み口に `<AttackEffectOverlay animState={animState} />` を組み込むのみ。シーケンス制御やダメージ計算は変更しないこと）
- **編集禁止ファイル：** `EntryScreen.jsx`、`CameraScanModal.jsx`、`src/utils/pickDetector.js`、`src/utils/pickApi.js`、`server/` 配下、`ocr_server/` 配下、`vite.config.js`、`package.json` は**一切編集しないでください**。
- **外部アセット・新規ライブラリ禁止：** 画像ファイルや外部アニメーションライブラリは追加せず、**インライン SVG ＋ CSS `@keyframes`** のみで完結させてください。

---

## 1. 18タイプカラーパレットとテンプレート振り分け設計

### ① 18タイプ配色マップ（`TYPE_THEME_MAP`）

`moveType`（日本語タイプ名）ごとに、`primary`（メイン色）、`secondary`（サブ色）、`glow`（発光色）を定義してください。未設定・未知のタイプは `ノーマル` へフォールバックすること。

| タイプ     | `primary` | `secondary` |  `glow`   |
| :--------- | :-------: | :---------: | :-------: |
| ノーマル   | `#E2E8F0` |  `#94A3B8`  | `#FFFFFF` |
| ほのお     | `#F97316` |  `#EF4444`  | `#FDE047` |
| みず       | `#38BDF8` |  `#2563EB`  | `#BAE6FD` |
| でんき     | `#FACC15` |  `#F59E0B`  | `#FEF9C3` |
| くさ       | `#4ADE80` |  `#16A34A`  | `#BBF7D0` |
| こおり     | `#67E8F9` |  `#06B6D4`  | `#ECFEFF` |
| かくとう   | `#EA580C` |  `#B91C1C`  | `#FDBA74` |
| どく       | `#C084FC` |  `#7E22CE`  | `#E9D5FF` |
| じめん     | `#D97706` |  `#92400E`  | `#FDE68A` |
| ひこう     | `#93C5FD` |  `#3B82F6`  | `#EFF6FF` |
| エスパー   | `#F472B6` |  `#DB2777`  | `#FCE7F3` |
| むし       | `#A3E635` |  `#65A30D`  | `#ECFCCB` |
| いわ       | `#CA8A04` |  `#78716C`  | `#FEF08A` |
| ゴースト   | `#818CF8` |  `#4338CA`  | `#C7D2FE` |
| ドラゴン   | `#6366F1` |  `#4F46E5`  | `#A5B4FC` |
| あく       | `#64748B` |  `#1E293B`  | `#CBD5E1` |
| はがね     | `#CBD5E1` |  `#64748B`  | `#F8FAFC` |
| フェアリー | `#F9A8D4` |  `#EC4899`  | `#FDF2F8` |

### ② 動きのテンプレート（5種類）の自動選択ロジック

`resolveEffectTemplate(moveType, moveCategory)` を実装し、以下のルールでテンプレートを決定してください。

1. `moveCategory === '変化'` → **`'aura'`**（上昇オーラリング）
2. `moveCategory === '特殊'` の場合：
   - `ほのお` / `でんき` / `どく` / `ゴースト` / `あく` → **`'burst'`**（被弾側での爆発・稲妻・波動パーティクル）
   - `こおり` / `エスパー` / `フェアリー` / `はがね` → **`'sparkle'`**（光沢フラッシュ＋星形・結晶スパーク）
   - その他（`みず`, `くさ`, `ドラゴン`, `ノーマル` 等） → **`'beam'`**（攻撃側から被弾側へ伸びるビーム＋着弾リング）
3. `moveCategory === '物理'`（または未指定）の場合：
   - `はがね` / `こおり` / `フェアリー` → **`'sparkle'`**（金属・結晶の鋭い閃光＋衝撃リング）
   - その他（`かくとう`, `ノーマル`, `いわ`, `じめん`, `ひこう`, `むし`, `ほのお` 等） → **`'slash'`**（斜めの斬撃・打撃フラッシュ＋衝撃波リング）

---

## 2. `AttackEffectOverlay` コンポーネントの仕様

### ① Props と表示条件

- Props：`{ animState }`
- `animState?.phase !== 'effect'` のときは `null` を返して何も描画しない（DOM に残さず、次の攻撃時に確実に CSS アニメーションを再発火させるため）。
- 攻撃方向：`const isPlayerAttack = animState.attackerSide === 'player';`
  - 味方攻撃（`player → enemy`）：起点は左下（`x: 24%, y: 74%` 付近）、被弾点（ターゲット）は右上（`x: 74%, y: 30%` 付近）。
  - 敵攻撃（`enemy → player`）：起点は右上（`x: 74%, y: 30%` 付近）、被弾点（ターゲット）は左下（`x: 24%, y: 74%` 付近）。
  - ※実際の `BattleScreen` のポケモン配置に合わせて、ターゲット中心座標が自然に重なるよう微調整すること。

### ② SVG ベースでの 5 テンプレート描画仕様

`viewBox="0 0 100 100"`、`preserveAspectRatio="none"`（または正方形要素をターゲット座標へ絶対配置）の軽量な SVG ＋ CSS 要素で、**再生時間 `440ms` 以内**に収まるよう実装してください。

1. **`slash`（斬撃・打撃系）**
   - ターゲット中心に斜め交差する 2 本の鋭い光線（`stroke-dasharray` / `scale` アニメーション）＋ 広がる衝撃リング（`<circle>`）＋ 4〜6 個の小さなドット火花。
2. **`beam`（飛翔・ビーム系）**
   - 起点からターゲットへ向かう太めのエネルギー線（外枠 `primary` ＋ 芯 `glow`、`stroke-dashoffset` で一瞬で伸びて消える）＋ ターゲット位置での着弾フラッシュリング。
3. **`burst`（爆発・波動系）**
   - ターゲット中心から放射状に広がる二重の衝撃波リング ＋ 6〜8 個のドット調パーティクル（`rect` または `circle` が外側に弾けてフェードアウト）。
   - `でんき` の場合はジグザグの稲妻パス（`<polyline>`）を重ねると見栄えが良い。
4. **`sparkle`（金属・光沢系）**
   - ターゲット周囲に 3〜5 個の十字星（4芒星 `<polygon>`）が時間差でキラッと拡大・回転・発光 ＋ 中央の鋭い斜めフラッシュ。
5. **`aura`（変化・オーラ系）**
   - 攻撃側の足元から上方向へ 2〜3 本の楕円リングと粒がふわっと上昇して消える演出。

### ③ CSS 変数による配色注入

- ルート要素に `--fx-primary`, `--fx-secondary`, `--fx-glow` をインライン `style` で渡すことで、全テンプレートの CSS アニメーションが 18 タイプの色を自動反映できるようにすること。
- ルート要素は `position: absolute; inset: 0; pointer-events: none; z-index: 15; overflow: hidden;` とする。
- `@media (prefers-reduced-motion: reduce)` では移動・点滅を抑えたシンプルなフェードリングのみにする安全配慮を入れる。

---

## 3. `BattleScreen.jsx` への組み込み

- Step UI-1 で用意した `.battle-effect-layer` の位置に `<AttackEffectOverlay animState={animState} />` を配置する。
- 既存の `animState` の受け渡しや他のフェーズ（`announce`, `windup`, `hit`, `hp_drop`）の動作には一切影響を与えないこと。

---

## 4. 実行・確認手順

1. `AttackEffectOverlay.jsx` と `AttackEffectOverlay.css` を作成し、`BattleScreen.jsx` へ組み込む。
2. 編集禁止ファイル（`EntryScreen.jsx`、`CameraScanModal.jsx`、`server/`、`ocr_server/` 等）が一切変更されていないことを確認する。
3. `npm run build` を実行し、ビルドエラー・構文エラーがないことを確認する。
4. 完了報告にて、実装した 5 テンプレートの概要・18タイプ対応状況・変更ファイルを簡潔に報告すること。
