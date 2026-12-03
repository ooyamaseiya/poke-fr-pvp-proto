# 指示書：Step UI-4 特殊技カットイン演出 ＋ 金銀風 8bit 効果音（Web Audio API）

あなたは React / Web Audio API / CSS フロントエンドエンジニアです。
Step UI-1〜3 で構築した `BattleScreen` の演出シーケンスに仕上げとして、以下の 2 つを実装してください。

1. **特殊技（Zワザ等）カットイン演出（`SpecialCutInOverlay`）：** `animState.isSpecial === true` の攻撃時に、画面暗転＋集中線風フラッシュ＋ギミック種別＆技名バナーのカットインを再生する。
2. **金銀風 8bit 効果音（`battleSfx.js`）：** 外部音声ファイルを使わず、ブラウザ標準の **Web Audio API（矩形波・三角波・ホワイトノイズ）** で、攻撃・ヒット・ばつぐん・いまひとつ・カットイン・ひんしのレトロ効果音を鳴らす（ミュート ON/OFF ボタン付き）。

## 0. 最重要ルール（スコープ厳守・既存機能保護）

すでに正常動作しているカメラ認識・エントリー画面・バックエンド・管理画面・Step UI-1〜3 の演出を壊さないため、以下を厳守してください。

- **作成・編集対象ファイル（最小限のみ）：**
  1. 【新規】`src/utils/battleSfx.js`（Web Audio API 8bit 効果音モジュール）
  2. 【新規】`src/components/SpecialCutInOverlay.jsx`（または既存構成に合わせて `src/SpecialCutInOverlay.jsx`）
  3. 【新規】`src/components/SpecialCutInOverlay.css`（または `src/SpecialCutInOverlay.css`）
  4. 【更新】`src/BattleScreen.jsx`（カットインフェーズの組み込み、各フェーズでの SE 呼び出し、ミュート切替ボタンの追加のみ）
- **編集禁止ファイル：** `EntryScreen.jsx`、`CameraScanModal.jsx`、`AttackEffectOverlay.jsx`、`src/utils/pickDetector.js`、`src/utils/pickApi.js`、`server/` 配下、`ocr_server/` 配下、`vite.config.js`、`package.json` は**一切編集しないでください**。
- **外部アセット・新規ライブラリ禁止：** `.mp3` / `.wav` ファイルや外部音響ライブラリは一切追加せず、Web Audio API と CSS のみで実装してください。

---

## 1. 金銀風 8bit 効果音モジュール（`src/utils/battleSfx.js`）

ブラウザの自動再生ポリシー（Autoplay Policy）でエラーが出ないよう、安全に `AudioContext` を遅延生成・`resume()` するユーティリティを作成してください。

### ① AudioContext 管理とミュート制御

- `let audioCtx = null;`
- `let isMuted = false;`（初期値は `false`、または `localStorage` に保存・復元してもよい）
- `getAudioContext()`：未作成なら `new (window.AudioContext || window.webkitAudioContext)()` を生成。`state === 'suspended'` なら `resume()` を試みる。非対応環境や例外時は `null` を返して静かに無視する（絶対にアプリをクラッシュさせない）。
- `setSfxMuted(muted)` / `getSfxMuted()` をエクスポートする。

### ② 実装する 6 種類の 8bit 効果音（すべて音量控えめ・クリッピング防止）

マスターゲインは `0.12〜0.18` 程度に抑え、音の終わりに短いエンベロープ（`exponentialRampToValueAtTime`）をかけてプチノイズを防ぐこと。

1. **`playCutInSfx()`（特殊技カットイン）**
   - 矩形波（`square`）で低音から高音へ駆け上がるアルペジオ（例：`C5 → E5 → G5 → C6` を約 `350ms` で再生）＋ 短いノイズフラッシュ。
2. **`playAttackSfx(moveCategory)`（攻撃発動・`effect` フェーズ開始時）**
   - `特殊`：矩形波の周波数スイープ（例：`880Hz → 320Hz`、`180ms`）でビーム・波動感。
   - `物理`（その他）：短いホワイトノイズ＋低めの矩形波（`260Hz → 110Hz`、`140ms`）で打撃・斬撃感。
   - `変化`：三角波（`triangle`）の上昇音（`440Hz → 660Hz → 880Hz`、`220ms`）。
3. **`playHitSfx(effectiveness)`（被弾・`hit` フェーズ開始時）**
   - **こうかばつぐん（`effectiveness > 1`）：** 強めのノイズ＋矩形波の鋭い 2 連ヒット音（金銀の「ズバババン！」感、`260ms`）。
   - **通常（`effectiveness === 1`）：** 短いノイズ＋中音矩形波の「バシッ！」音（`140ms`）。
   - **いまひとつ（`effectiveness < 1`）：** 鈍く低い三角波／矩形波（`180Hz → 120Hz`、`130ms`）。
4. **`playFaintSfx()`（ひんし時）**
   - 矩形波の下降スライド（例：`440Hz → 110Hz`、`380ms`）でレトロなダウン音。

---

## 2. 特殊技カットイン演出（`SpecialCutInOverlay.jsx` / `.css`）

### ① 表示条件と Props

- Props：`{ animState }`
- `animState?.phase !== 'cutin'` のときは `null` を返す。
- 表示内容：
  - **ギミック種別バッジ：** `animState.gimmickType || 'SPECIAL'`（例：`Zワザ`、`テラスタル`、`ダイマックス` 等）
  - **ポケモン名＋技名バナー：** 例：「コバルオン」／「ちょうぜつらせんれんげき！」
  - **タイプカラー反映：** `animState.moveType` に応じたアクセントカラー（またはゴールド〜シアン系の高輝度グラデーション）を帯に適用する。

### ② アニメーション仕様（再生時間 `750ms` 以内）

- ルート要素：`position: absolute; inset: 0; pointer-events: none; z-index: 25; overflow: hidden;`
- **背景暗転：** `rgba(0, 0, 0, 0.72)` が一瞬でフェードインし、終了間際に抜ける。
- **斜めカットイン帯：** 画面中央に斜め（`skewY(-6deg)` 等）の光沢帯が左（味方攻撃）または右（敵攻撃）から勢いよくスライドインして中央で一瞬ピタッと止まり、フラッシュして消える。
- **集中線／閃光ライン：** CSS の `repeating-linear-gradient` や 2〜3 本の白いスピードラインを横切らせて迫力を出す。
- `@media (prefers-reduced-motion: reduce)` ではスライド・点滅を抑えたシンプルな暗転＋バナー表示のみにする。

---

## 3. `BattleScreen.jsx` への組み込み

### ① `animState` へのフィールド追加（必要であれば）

- `INITIAL_ANIM_STATE` に `gimmickType: ''` と `attackerName: ''` を追加し、`executeSingleAttack` 内で `attacker.gimmickType || ''` と `attacker.name` をセットする。

### ② 特殊技カットインフェーズ（`'cutin'`）の挿入

- `executeSingleAttack` の中で、**`isSpecial === true` の場合のみ**、`announce` と `windup` の間に `'cutin'` フェーズを挟む：
  1. `phase: 'announce'`（`450ms`）
  2. **（`isSpecial` が `true` のときのみ）** `phase: 'cutin'` ＋ `playCutInSfx()`（`750ms`）
  3. `phase: 'windup'`（`220ms`）
  4. `phase: 'effect'` ＋ `playAttackSfx(moveCategory)`（`450ms`）
  5. `phase: 'hit'` ＋ `playHitSfx(effectiveness)`（`350ms`）
  6. `phase: 'hp_drop'`（`550ms`）
- ひんし（HP `0`）確定時に `playFaintSfx()` を呼び出す。

### ③ `<SpecialCutInOverlay animState={animState} />` の配置

- バトルステージ内（`<AttackEffectOverlay animState={animState} />` の直後）に配置する。

### ④ 効果音ミュート切替ボタンの配置

- バトル画面のヘッダー隅（操作の邪魔にならない位置）に、小さなトグルボタン（例：`🔊 SE: ON` / `🔇 SE: OFF`）を配置し、クリックで `setSfxMuted` と State を切り替える。

---

## 4. 実行・確認手順

1. `src/utils/battleSfx.js`、`SpecialCutInOverlay.jsx`、`SpecialCutInOverlay.css` を作成し、`BattleScreen.jsx` へ組み込む。
2. 編集禁止ファイル（`EntryScreen.jsx`、`CameraScanModal.jsx`、`AttackEffectOverlay.jsx`、`server/`、`ocr_server/` 等）が一切変更されていないことを確認する。
3. `npm run build` を実行し、ビルドエラー・構文エラーがないことを確認する。
4. 完了報告にて、実装した SE 一覧・カットイン演出の動作条件・変更ファイルを簡潔に報告すること。
