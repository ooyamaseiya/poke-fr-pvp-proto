# 実装指示書：8bitドット絵風 汎用技エフェクト SVG パーツカタログ（17種）の生成

## 1. 目的

金銀世代風のピクセルアート UI（`DotGothic16`・`72×72px` ドット絵・8bit 効果音）と完全に調和するよう、**擬似ドット絵（ピクセルグリッド縛り）のインライン SVG と `steps()` コマ送り CSS アニメーション**による **17種類の汎用エフェクトパーツ** を実装する。

すべて CSS 変数（`--fx-primary`, `--fx-secondary`, `--fx-glow`）で配色を制御し、タイプ色を変えるだけであらゆる技に流用できるようにする。

※本タスクではフロントエンドのみを変更し、サーバー側（`server/`）および DB は一切変更しないこと。

## 2. 変更・新規作成ファイル

1. `src/data/fxCatalog.js`（新規作成：パーツID・日本語ラベル・レイヤー区分の一覧定数）
2. `src/components/AttackEffectOverlay.jsx`（17種類の擬似ドット絵 SVG パーツ描画 ＋ `fxLayers` 配列の重ね合わせ描画）
3. `src/components/AttackEffectOverlay.css`（新規パーツ用の `steps()` コマ送り `@keyframes` 追加）

---

## 3. 8bit レトロ描画の厳守ルール（最重要）

現代のベクター画像のように画面から浮くのを防ぐため、新規作成する全 SVG パーツは以下のルールを厳守すること。

1. **滑らかな曲線・正円・アンチエイリアスの禁止**:
   - `<circle>`, `<ellipse>`, `<path d="... C/Q/A ...">`（ベジェ曲線や円弧）は**使用禁止**。
   - すべての図形は **`<rect>`（正方形・長方形ドット）の集合**、または**90度・45度のカクカクした階段状 `<polygon>` / `<polyline>`** で構成する。
   - `<svg>` ルート要素に `shapeRendering="crispEdges"` を指定し、輪郭のアンチエイリアス（ぼやけ）を無効化する。
2. **ピクセルグリッド基準の座標設計**:
   - `viewBox="0 0 100 100"`（`preserveAspectRatio="none"`）上で、ドット単位の最小グリッドを **`2×2`（または `2.5×2.5`）** として `<rect width="2" height="2" ... />` を並べてドット絵を描く（ローカル座標の基準 `0, 0` に対して相対配置した `<g transform="translate(x, y)">` を使うと、味方・敵・全スロットへ簡単に配置できる）。
3. **金銀風 3色＋濃紺フチ構成**:
   - 各パーツは `var(--fx-glow)`（ハイライト・白系）、`var(--fx-primary)`（メインタイプ色）、`var(--fx-secondary)`（影・サブタイプ色）の3色に、要所で濃紺のドットフチ（`#181818`）を添えて立ち絵のドット絵と馴染ませる。
4. **`steps()` によるコマ送りアニメーション**:
   - 滑らかな `ease-out` / `linear` ではなく、`animation-timing-function: steps(4, end)`（または `steps(3)` 〜 `steps(5)`）を基本とし、ゲームボーイカラー実機のようなカクカクとしたコマ送り感を出す。

---

## 4. 実装要件

### 要件①：パーツカタログ定数の作成（`src/data/fxCatalog.js`）

将来の AI 推論プロンプトおよび管理UIから参照できるよう、以下の `FX_LAYER_CATALOG` をエクスポートする。

```js
export const FX_LAYER_CATALOG = {
  // レイヤー1：発生・チャージ系（攻撃側 origin に描画）
  layer1: [
    {
      id: "aura_rise",
      label: "足元オーラ上昇",
      desc: "足元からドット光の輪と粒が上昇する（バフ・気合溜め）",
    },
    {
      id: "charge_orb",
      label: "光球チャージ",
      desc: "四隅から中心へドット粒が集まりコアが点滅する（ビーム・大技の溜め）",
    },
    {
      id: "ground_stomp",
      label: "踏み込み波紋",
      desc: "足元の地面に四角い衝撃枠が段階的に広がる（物理・地面技）",
    },
    {
      id: "dark_mist",
      label: "暗黒・毒のモヤ",
      desc: "ドット塊の煙・気泡が交互に点滅しながら湧き上がる（ゴースト・どく・あく）",
    },
  ],
  // レイヤー2：軌道・フィールド全体系（origin → targets、または陣地全体）
  layer2: [
    {
      id: "beam_ray",
      label: "直線ビーム",
      desc: "発射元から対象へ階段状の太いドット光線が貫く",
    },
    {
      id: "wind_storm",
      label: "吹雪・疾風",
      desc: "相手陣地全体を横切るドット風線と点滅フラッシュ幕",
    },
    {
      id: "ground_wave",
      label: "地走り衝撃波",
      desc: "地面を走る直角ジグザグのドット亀裂ライン",
    },
    {
      id: "meteor_rain",
      label: "流星・弾幕降り",
      desc: "上空から対象へ向かって段階的に落下するドット光弾",
    },
    {
      id: "wave_surge",
      label: "波濤・炎の壁",
      desc: "凹凸のドットブロック列が相手陣地へ押し寄せる",
    },
  ],
  // レイヤー3：着弾・ヒット系（防御側 targets 各座標に描画）
  layer3: [
    {
      id: "slash_cross",
      label: "交差斬撃",
      desc: "階段状に交差する鋭いドット斬撃と火花ドット",
    },
    {
      id: "burst_ring",
      label: "衝撃波リング",
      desc: "中心から放射状に広がるドット枠と8方向ドット火花",
    },
    {
      id: "sparkle_star",
      label: "十字星フラッシュ",
      desc: "十字型のドット星（＋と×の切り替え）がキラッと点滅する",
    },
    {
      id: "ice_crystals",
      label: "氷晶散乱",
      desc: "ドット絵の菱形・雪結晶ブロックが弾け飛ぶ",
    },
    {
      id: "bolt_strike",
      label: "稲妻ストライク",
      desc: "上空から落ちる直角カギ型のドット雷撃",
    },
    {
      id: "rock_drop",
      label: "岩石落とし",
      desc: "黒フチ付きのゴツゴツしたドット岩塊が落下して4破片に砕ける",
    },
    {
      id: "pillar_erupt",
      label: "エネルギー柱噴出",
      desc: "対象の下から上へ段階的に突き上げるドット柱（水柱・火柱・岩柱）",
    },
    {
      id: "claw_triple",
      label: "3本爪の引っかき",
      desc: "並行する3本の階段状ドット爪痕が左上→右下へ走る",
    },
  ],
};
```

---

### 要件②：17種類の擬似ドット絵 SVG パーツ仕様（`AttackEffectOverlay.jsx` & `AttackEffectOverlay.css`）

すべてのパーツは `2×2` 単位の `<rect>` 群または直角・階段状の `<polygon>` で組み立てること。

#### 【レイヤー1：発生・チャージ系（攻撃側 `origin` に描画）】

1. **`aura_rise`**: `origin` の足元に横長のドット枠（`<rect>` で組んだ扁平リング3段）＋ `2×2` ドット粒 4 個が `steps(4)` で上へ昇って消える。
2. **`charge_orb`**: `origin` の上下左右・斜め 8 方向（距離 `12`）から中心へ向かって `2×2` ドット粒が階段状に集まり、中心の `6×6` ドットコア（外枠 `--fx-primary`、芯 `--fx-glow`）が 2 回点滅する。
3. **`ground_stomp`**: `origin` の足元に横長長方形のドット枠（`14×4` → `24×6` → `34×8` と `steps(3)` で拡大）が広がり、`2×2` の砂煙ドットが左右に跳ねる。
4. **`dark_mist`**: `origin` 周辺に大小の十字型・階段型ドット塊（`4×4`〜`6×6`、`--fx-secondary` と `--fx-primary`）を 5 個配置し、`steps(4)` で左右にガタガタ揺れながら上昇して消える。

#### 【レイヤー2：軌道・フィールド全体系】

5. **`beam_ray`**: `origin` から `targets` 各座標へ、外枠 `--fx-primary`・芯 `--fx-glow` の直線ビームを描画し、ビーム周囲に `2×2` のエネルギー粒ドットを 3〜4 個配置して `steps(4)` で明滅させる。
6. **`wind_storm`**: 相手陣地エリア（味方攻撃なら上部 `y=12〜48`、敵攻撃なら下部 `y=52〜88`）に半透明フラッシュ幕（`<rect>`）＋ 水平・段差付きのドット風線（長さ `16〜24`、太さ `2` の `<rect>` 群 8 本）が `steps(4)` で高速横断する。
7. **`ground_wave`**: `origin` から `targets`（代表点または各点）へ向かって、直角に折れ曲がる階段状の地割れライン（`<polyline>`、`#181818` フチ＋ `--fx-primary` 本体）が `steps(4)` で走る。
8. **`meteor_rain`**: 各 `target` の斜め上（`dx=-12, dy=-20`）から `target` へ向かって、`#181818` フチ付きの階段状ドット弾（`6×6`、`--fx-primary` と `--fx-glow`）が `steps(4)` で段階落下する。
9. **`wave_surge`**: 相手陣地横幅いっぱいに凹凸のドットブロック（高さ `4`〜`8` の `<rect>` を横一列に並べた鋸歯状の壁、上端 `--fx-glow`・本体 `--fx-primary`・下端 `--fx-secondary`）を2段重ね、攻撃方向へ `steps(4)` で押し寄せる。

#### 【レイヤー3：着弾・ヒット系（`targets` の全対象スロットに描画）】

10. **`slash_cross`**: 各 `target` 中心に `2×2` ドットを斜めに階段配置した X 字斬撃（`--fx-glow` 芯＋ `--fx-primary` 縁）＋ `2×2` 火花ドット 6 個が `steps(4)` で弾ける。
11. **`burst_ring`**: 各 `target` 中心にドット組の八角形・四角形衝撃枠（`steps(4)` で拡大）＋ 8方向へ飛び散る `2×2` ドット火花。
12. **`sparkle_star`**: 各 `target` 周囲に 4 個のドット十字星（縦横 `6×2`＋`2×6` の十字 `<rect>` と、斜め4点ドットの `<g>` を `steps(3)` で点滅切り替え）を配置。
13. **`ice_crystals`**: 各 `target` 周囲に 4 個のドット絵雪結晶（中心 `2×2`＋上下左右の枝ドットで作った `8×8` パターン、`--fx-glow` と `--fx-primary`）が `steps(4)` で外側へ弾け飛ぶ。
14. **`bolt_strike`**: 各 `target` の真上（`y - 26`）から `target` へ落ちる直角カギ型のドット雷撃（`<polyline>`、`#181818` フチ＋ `--fx-glow` 芯＋ `--fx-primary` 縁）が `steps(3)` で点滅する。
15. **`rock_drop`**: 各 `target` の上空（`y - 18`）から `target` へ落下する**ドット絵の岩塊**（`<rect>` を階段状に重ねたゴツゴツの塊、`#181818` ドットフチ＋ `--fx-secondary` 影＋ `--fx-primary` ハイライト）＋ 着弾後に四隅へ飛び散る `3×3` ドット破片 4 個（`steps(4)`）。
16. **`pillar_erupt`**: 各 `target` の足元から上方向へ突き上げる縦長のドット柱（幅 `8`、高さ `26`、左右 `#181818` フチ・外側 `--fx-primary`・中央 `--fx-glow` の縦帯 `<rect>` 群）が `steps(4)` で下から上へ伸びて消える。
17. **`claw_triple`**: 各 `target` 上に並行する 3 本の階段状ドット爪痕（`2×2` ドットを5段ずつ斜めに並べた3列、`--fx-glow` と `--fx-primary`）が `steps(4)` で左上→右下へ走る。

---

### 要件③：レイヤー重ね合わせ描画と既存互換（`AttackEffectOverlay.jsx`）

1. `AttackEffectOverlay` は以下の優先順位で描画するエフェクトを決定する：
   - **優先1（レイヤー配列指定）**: `Array.isArray(animState.fxLayers) && animState.fxLayers.length > 0` の場合、配列内の有効なパーツIDを順番にすべて重ねて `<g>` 描画する（最大3〜4層）。
   - **優先2（従来の自動フォールバック）**: `fxLayers` が空・未指定の場合は、従来の `moveType` × `moveCategory` 自動判定（`aura_rise` / `burst_ring` / `sparkle_star` / `beam_ray` / `slash_cross`）で描画する。
2. 配色テーマは `resolveTheme(animState.fxColorType || animState.moveType)` で解決する。
3. **再生時間制約**: `effect` フェーズの標準待機時間（450ms）に収まるよう、各 CSS アニメーションの `delay + duration` は **440ms 以内** とすること。
4. **アクセシビリティ**: `@media (prefers-reduced-motion: reduce)` 環境下では激しい移動・点滅を止め、対象スロット上のシンプルなドット枠フェードのみ表示されるようにする。

## 5. 完了条件

1. `npm run build` がエラーなく成功すること。
2. `src/data/fxCatalog.js` に17パーツがカテゴリ別に定義・エクスポートされていること。
3. 新規 SVG パーツに `<circle>` / `<ellipse>` / 曲線パスが使われておらず、8bit ドット調で描画されること。
4. 既存のバトル画面（`fxLayers` 未指定時）で従来通りエフェクトが正常に表示され、デグレードしていないこと。
