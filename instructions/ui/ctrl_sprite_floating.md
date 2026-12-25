# バトル画面のポケモン接地・浮遊表示の安定化 指示書

## 1. 目的と方針

バトル画面で P2 側（敵側）のポケモンが地面から浮いて見える問題を解消し、今後ポケモンを追加しても「数値の個別調整なし」で安定して表示できるようにする。

以下の 3 点の組み合わせで対応する。

1. **CSS の基準点修正**: `.battle-card` の `transform-origin` を下端中央に固定し、画像に `object-fit: contain; object-position: center bottom;` を適用して接地を安定させる。
2. **スプライト画像の透明余白トリミング**: 画像ごとの下部透明余白のバラつきをスクリプトで機械的に除去する。
3. **「浮遊フラグ（2択）」の導入**: 個別オフセット値ではなく `isFloating`（boolean）のみを持たせ、浮遊ポケモンだけ一律で少し浮かせて影を薄く・小さくし、「意図的に浮いている」見た目に統一する。

---

## 2. 作業ステップ

### ステップ1: `src/components/BattleScreen.css` の修正（CSS 基準点・影・浮遊クラス）

#### 1-1. `.battle-card` に `transform-origin` を追加

中央ポケモンに適用されている `scale(0.92)` で下端が上に持ち上がらないよう、下端中央基準にする。

```css
.battle-card {
  position: absolute;
  transform: translate(-50%, -100%);
  transform-origin: 50% 100%;
  pointer-events: auto;
}
```

#### 1-2. スプライト画像を下寄せ・アスペクト比維持に修正

`.battle-sprite-front` と `.battle-sprite-back` に `object-fit` と `object-position` を追加する。

```css
.battle-sprite-front {
  width: 100%;
  height: 100%;
  object-fit: contain;
  object-position: center bottom;
}
.battle-sprite-back {
  width: 100%;
  height: 100%;
  object-fit: contain;
  object-position: center bottom;
}
```

#### 1-3. P2 側（enemy）の影を足元に近づけて視認性を上げる

`.battle-card[data-side="enemy"] .battle-sprite-wrap::after` を以下のように調整する。

```css
.battle-card[data-side="enemy"] .battle-sprite-wrap::after {
  width: 68%;
  height: 10%;
  bottom: 0%;
  background: radial-gradient(
    ellipse at center,
    rgba(15, 40, 18, 0.45) 0%,
    rgba(15, 40, 18, 0) 70%
  );
}
```

#### 1-4. 浮遊ポケモン専用スタイル（`.battle-card-floating`）を追加

`BattleScreen.css` の末尾（または `.battle-sprite-wrap::after` の直後）に追加する。

```css
@keyframes battle-float-bob {
  0%,
  100% {
    transform: translateY(-10%);
  }
  50% {
    transform: translateY(-14%);
  }
}

.battle-card-floating .battle-sprite {
  transform: translateY(-10%);
}

.battle-card-floating .battle-sprite-wrap::after {
  width: 50%;
  opacity: 0.6;
}

.battle-card-floating:not([data-anim-phase="hit"]):not(
    [data-anim-phase="windup"]
  )
  .battle-sprite {
  animation: battle-float-bob 2.2s ease-in-out infinite;
}

.battle-card-floating .battle-sprite-fainted {
  transform: none;
  animation: none;
}

@media (prefers-reduced-motion: reduce) {
  .battle-card-floating .battle-sprite {
    animation: none !important;
  }
}
```

---

### ステップ2: `src/components/battle/BattleStage.jsx` の修正

`PokemonCard` コンポーネントで、`pokemon.isFloating` が `true` の場合に `battle-card-floating` クラスを付与する。

変更箇所（`PokemonCard` の `return` 内、ルート `<div>` の `className`）:

```jsx
  return (
    <div
      className={`battle-card ${extraClassName || ""} ${
        selectable ? "battle-card-selectable" : ""
      } ${pokemon.isFloating ? "battle-card-floating" : ""}`.trim()}
      onClick={selectable ? () => onSelect?.(index) : undefined}
      role={selectable ? "button" : undefined}
      tabIndex={selectable ? 0 : undefined}
      onKeyDown={selectable ? handleKeyDown : undefined}
      aria-pressed={ariaPressed}
      data-side={side}
      data-anim-role={isAttacker ? "attacker" : isDefender ? "defender" : "idle"}
      data-anim-phase={isAttacker || isDefender ? animState.phase : "idle"}
      data-move-category={animState.moveCategory || "物理"}
    >
```

---

### ステップ3: `scripts/export-pokemon-master.mjs` と `src/data/pokemonMaster.js` の対応

#### 3-1. `scripts/export-pokemon-master.mjs` の修正

DB の `pokemons` テーブルに `is_floating` カラムがある場合（将来追加された場合も含む）と、未追加の場合の両方で安全に動くようにする。

`entries = rows.map((row) => { ... })` の return オブジェクトに以下を追加:

```js
    isFloating: Boolean(row.is_floating),
```

`entriesSource` の `fields` 配列に以下を追加:

```js
      `isFloating: ${p.isFloating}`,
```

#### 3-2. 既存 `src/data/pokemonMaster.js` の暫定反映（DB 未更新の場合）

`npm run export:pokemon` を実行する前に動作確認したい場合は、`src/data/pokemonMaster.js` の各エントリに `isFloating` を追加する。

- 浮遊しているポケモン（例: `ギラティナ`、`カイリュー`）は `isFloating: true`
- それ以外は `isFloating: false`

---

### ステップ4: スプライト画像の下部透明余白トリミングスクリプトの作成

#### 4-1. 対象ファイル

- `public/picks/*_front.png`
- `public/picks/*_back.png`
- ※ `*_pick_back.png`（ピック裏面画像）はカメラ認識用のため**絶対にトリミングしないこと**。

#### 4-2. 実装方法

新規ファイル `scripts/trim-sprites.mjs` を作成する。

- 外部パッケージ（`sharp` 等）がインストールされているか確認し、無ければ Python（`Pillow`）か Node の軽量パッケージ（例: `pngjs`）を使う。
- 処理内容:
  1. 対象 PNG を読み込む。
  2. アルファ値（透明度）が `0` より大きいピクセルのうち、上下左右の最小・最大座標（バウンディングボックス）を求める。
  3. 余白をトリミングして上書き保存する（**元の画像サイズが変わるのが不安な場合は、下部透明余白のみを切り落として再配置する**か、`--dry-run` オプションを付けて事前確認できるようにする）。
- 実行前に必ずバックアップを取るか、Git で差分を確認できる状態で実行する。

---

### ステップ5: DB（`server/db/pokemon.sqlite`）へのカラム追加（サーバー側作業）

※ `server/` ディレクトリは本リポジトリ確認対象外のため、実際のテーブル定義に合わせて実施する。

1. `pokemons` テーブルに `is_floating INTEGER NOT NULL DEFAULT 0` を追加するマイグレーションを実行する。
2. 登録・編集 API および管理画面フォームに「浮遊している（`is_floating`）」チェックボックスを追加する。
   - 省力化したい場合、タイプに `ひこう` を含むポケモンはフォームの初期値を ON にする。
3. 既存データで浮いているポケモン（`カイリュー`、`ギラティナ` 等）の `is_floating` を `1` に更新する。
4. `npm run export:pokemon` を実行して `src/data/pokemonMaster.js` を再生成する。

---

## 3. 動作確認チェックリスト

1. `npm run build` がエラーなく通ること。
2. バトル画面で P2 側（奥）の3体について:
   - 中央のポケモン（`scale(0.92)`）が左右の2体と比べて上に浮いていないこと。
   - 地面に立つポケモン（例: `バンギラス`、`レジギガス`、`エンブオー` 等）の足元が影の中心付近に接地していること。
   - `isFloating: true` のポケモン（例: `カイリュー`、`ギラティナ`）がわずかに浮いて上下に揺れ、影が控えめに表示されること。
3. ひんし時（`pokemon.isFainted === true`）に浮遊アニメーションが止まること。
4. `prefers-reduced-motion: reduce` 環境で浮遊アニメーションが停止すること。
5. `public/picks/*_pick_back.png` が変更されていないこと（カメラ認識に影響しないこと）。
