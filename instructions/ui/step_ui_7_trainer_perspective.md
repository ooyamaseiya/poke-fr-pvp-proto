# 指示書：Step UI-7 トレーナー視点スタジアム（CSS 3D パース＋遠景＋遠近サイズ調整）

あなたは React / CSS / SVG フロントエンドエンジニアです。
現在「真上からの見下ろし視点」になっている `BattleScreen` のフィールドを、**ポケモンを後ろから見ているトレーナー視点（斜め後ろから奥を見渡すスタジアム視点）** へ刷新してください。

## 0. 最重要ルール（スコープ厳守・既存機能保護）

すでに正常動作しているカメラ認識・エントリー画面・バックエンド・管理画面・個別攻撃モーション・タイプ別エフェクト・カットイン・8bit SE を壊さないため、以下を厳守してください。

- **編集対象ファイル（最小限のみ）：**
  1. `src/BattleScreen.jsx`（または `src/components/BattleScreen.jsx`）
  2. `BattleScreen` 用の CSS ファイル（例：`src/BattleScreen.css` または `src/App.css` のバトル関連セクション）
- **編集禁止ファイル：** `EntryScreen.jsx`、`CameraScanModal.jsx`、`AttackEffectOverlay.jsx`、`SpecialCutInOverlay.jsx`、`src/utils/battleSfx.js`、`src/utils/pickDetector.js`、`src/utils/pickApi.js`、`server/` 配下、`ocr_server/` 配下、`vite.config.js`、`package.json` は**一切編集しないでください**。
- **外部アセット・新規ライブラリ禁止：** 画像ファイルや外部ライブラリは追加せず、CSS（3D Transform）とインライン SVG のみで実装してください。
- **文字・スプライトの歪み防止：** 3D パース（`rotateX`）は**地面（芝生＋白線＋センターサークル）の背景レイヤーのみ**に適用し、ポケモン本体・HPバー・エフェクト・UI テキストは通常の 2D レイヤーに配置して絶対に潰れないようにしてください。

---

## 1. バトルステージのレイヤー構成（奥から手前へ）

バトルステージ（`position: relative; overflow: hidden;`）の内部を、以下の 4 レイヤー構造に整理してください。

1. **Layer 1：空とスタジアム遠景（上部 約 32%〜38%、`z-index: 1`）**
   - 爽やかな昼のスタジアムの空（例：`linear-gradient(180deg, #4fa3e3 0%, #87cefa 58%, #d8f0ff 100%)`）をベースにする。
   - 地平線（ステージの上から `32%〜36%` 付近）に沿って、**スタジアムの観客席シルエット・ライトポール・白いフェンス** を軽量なインライン SVG または CSS で描く。
   - 地平線付近に薄い白のもや（`linear-gradient`）をわずかにかけると、奥行き（空気遠近法）が自然に出る。
2. **Layer 2：CSS 3D パース芝生フィールド（下部 約 64%〜68%、`z-index: 2`）**
   - Step UI-6 で実装した「短い芝生」と「白線＋モンスターボール風センターサークル SVG」を、3D パース用の親ラッパーに収める。
   - **3D パース設定の例：**

     ```css
     .battle-ground-perspective {
       position: absolute;
       inset: 0;
       perspective: 680px;
       perspective-origin: 50% 34%; /* 地平線の高さに合わせる */
       pointer-events: none;
       overflow: hidden;
     }

     .battle-ground-plane {
       position: absolute;
       left: -25%;
       width: 150%;
       top: 32%;
       height: 95%;
       transform-origin: 50% 0%;
       transform: rotateX(58deg);
       /* 既存の芝生グラデーション＋芝目ストライプをここへ適用 */
     }
     ```

   - この `.battle-ground-plane` の中に、白線＋モンスターボール風二重円の SVG（`width: 100%; height: 100%;`）を配置する。
   - **ポイント：** `rotateX(58deg)` によって、SVG 上では正円（`<circle>`）で描いたセンターサークルが、画面上では自然に「奥に向かってすぼまる楕円」になり、左右の白線も遠近法で奥へ収束する。
   - ※画面サイズが変わっても左右の端が途切れないよう、`.battle-ground-plane` の幅は `140%〜160%`（`left: -20%〜-30%`）と広めに確保すること。

3. **Layer 3：ポケモン配置レイヤー（2D 通常空間、`z-index: 5`）**
   - 3D パースの外側に配置し、ポケモン本体と HP バーを歪みなく表示する。
   - **奥（敵チーム・前姿）：** 地平線より少し手前（ステージ上部〜中上部）に配置。
   - **手前（味方チーム・後ろ姿）：** ステージ下部（手前の芝生上）に配置。
4. **Layer 4：エフェクト＆カットイン（`z-index: 15` / `25`）**
   - 既存の `<AttackEffectOverlay>` と `<SpecialCutInOverlay>` をそのまま維持する。

---

## 2. 遠近サイズ調整（手前は大きく、奥は小さく）

トレーナー視点の立体感を強めるため、敵側（奥）と味方側（手前）で表示サイズと接地影に差をつけてください。

- **奥（敵チーム：`side === 'enemy'`）：**
  - ポケモンスプライトのサイズをやや小さめ（基準の約 `0.82〜0.88` 倍）にする。
  - 足元の楕円影もやや小さく、薄めにする。
- **手前（味方チーム：`side === 'player'`）：**
  - ポケモンスプライトのサイズをやや大きめ（基準の約 `1.10〜1.18` 倍）にし、後ろ姿が頼もしく見えるバランスにする。
  - 足元の楕円影をやや大きめ・濃いめにして接地感を出す。
- **レイアウト崩れ防止：**
  - チームが 3 体（または最大 6 体）並んだときでも、味方同士・敵同士が重なりすぎて HP バーが読めなくならないよう、幅と余白を調整すること。

---

## 3. 攻撃モーション（物理突進）の奥行き化

Step UI-2 / UI-5 で実装した物理技の予備動作（`data-anim-role="attacker"][data-anim-phase="windup"]`）を、トレーナー視点の奥行きに合わせて微調整してください。

- **味方（手前 → 奥へ踏み込む）：**
  - 上方向（奥）へ移動しつつわずかに縮小する（例：`45% { transform: translate(6px, -18px) scale(0.93); }`）。
- **敵（奥 → 手前へ迫る）：**
  - 下方向（手前）へ移動しつつわずかに拡大する（例：`45% { transform: translate(-6px, 18px) scale(1.08); }`）。
- ※特殊技の発光・変化技のバウンド・被弾時の点滅シェイク・画面揺れは既存仕様を維持すること。

---

## 4. 実行・確認手順

1. `BattleScreen.jsx` とバトル用 CSS を上記仕様で更新する。
2. 編集禁止ファイル（`EntryScreen.jsx`、`CameraScanModal.jsx`、`AttackEffectOverlay.jsx`、`SpecialCutInOverlay.jsx`、`battleSfx.js`、`server/`、`ocr_server/` 等）が一切変更されていないことを確認する。
3. `npm run build` を実行し、ビルドエラー・構文エラーがないことを確認する。
4. 完了報告にて、3D パース地面・空とスタジアム遠景・遠近サイズ調整の実装内容を簡潔に報告すること。
