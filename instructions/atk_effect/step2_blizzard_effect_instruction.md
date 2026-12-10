# 実装指示書：Step 2「特定技の専用エフェクト基盤 ＋『ふぶき』専用エフェクト」

## 1. 目的

現在の攻撃エフェクト（`AttackEffectOverlay`）は、技タイプ（18種）× 技分類（物理・特殊・変化）から5種類の汎用テンプレートを自動選択する仕組みになっている。
本タスクでは、**技名（`animState.moveName`）を最優先で判定して専用エフェクトを描画する拡張基盤**を追加し、第1弾の試験実装として **「ふぶき」** の専用エフェクト（`blizzard`）を実装する。

## 2. 変更対象ファイル（厳守）

変更は以下の2ファイルのみに限定すること。DB、サーバー側（`server/`）、`BattleScreen.jsx`、`OnlineBattleScreen.jsx`、`battleAnimation.js` は変更しない（`animState.moveName` はすでに全経路から渡されている）。

1. `src/components/AttackEffectOverlay.jsx`
2. `src/components/AttackEffectOverlay.css`

## 3. 実装要件

### 要件①：技名マップによるテンプレート解決とフォールバック（`AttackEffectOverlay.jsx`）

1. 技名から専用テンプレート名を引くマップ `MOVE_EFFECT_MAP` を定義する。
   ```js
   const MOVE_EFFECT_MAP = {
     ふぶき: "blizzard",
   };
   ```
2. 専用テンプレート側でデフォルト配色を補完できる `TEMPLATE_DEFAULT_TYPE`（例: `{ blizzard: "こおり" }`）を用意する。
   - `animState.moveType` が設定されていればその配色を使い、未設定（空文字）または未知タイプの場合のみ `TEMPLATE_DEFAULT_TYPE[template]` の配色（こおり）へフォールバックする。
   - ※これにより、`pokemonMaster.js` のテストポケモン（`T004`: `moveName: "ふぶき"`, `moveType` 未設定）で動作確認した場合でも氷色で描画されるようにする。
3. `resolveEffectTemplate(moveType, moveCategory, moveName)` に第3引数 `moveName` を追加する。
   - `moveName` の前後空白をトリムし、`MOVE_EFFECT_MAP` に一致するキーがあればそのテンプレート名を最優先で返す。
   - 一致しない場合は、既存の `moveCategory` / `moveType` による5テンプレート判定（`aura` / `burst` / `sparkle` / `beam` / `slash`）にそのままフォールバックする。
4. `AttackEffectOverlay` の `<svg>` 内で `template === "blizzard"` のときに `<BlizzardFX isPlayerAttack={isPlayerAttack} target={target} />` を描画する。
5. ルート要素の `data-fx-template` 属性に `"blizzard"` が出力されることを確認する。

### 要件②：「ふぶき」専用エフェクト `BlizzardFX` のビジュアル設計（`AttackEffectOverlay.jsx`）

インライン SVG（`viewBox="0 0 100 100"`, `preserveAspectRatio="none"`）のみで、全体攻撃らしい「相手陣地全体を吹き荒れる猛吹雪」を表現する。

- **攻撃方向への対応（`isPlayerAttack`）**:
  - 味方攻撃（`isPlayerAttack === true`）：相手陣地側（上半分、`y = 14 〜 48` 付近）を左から右（または左下→右上）へ吹き抜ける。
  - 敵攻撃（`isPlayerAttack === false`）：味方陣地側（下半分、`y = 54 〜 88` 付近）を右から左（または右上→左下）へ吹き抜ける。
- **構成要素（SVG 要素の目安）**:
  1. **冷気フラッシュ幕（`<rect>`）**: 相手陣地エリアを覆う半透明の冷気フラッシュ（`--fx-secondary` / `--fx-primary`）。
  2. **強風ストリーク線（`<line>` × 5〜6本）**: 陣地横幅いっぱいに斜めに走る鋭い吹雪の風線（`stroke-dasharray` / `stroke-dashoffset` または `translate` で高速に吹き抜ける）。太さ・角度・`animationDelay` を微妙にずらして疾走感を出す。
  3. **氷晶・雪の結晶（`<polygon>` または 6方向クロス `<path>` × 6〜8個）**: 相手陣地の左・中・右（`x = 18, 50, 82` 付近）にバランスよく散らし、回転＋拡大＋スライドしながら消える（`--fx-glow` / `--fx-primary`）。
  4. **被弾リング（`<circle className="fx-ring" ... />`）**: `@media (prefers-reduced-motion: reduce)` 環境下での代替フェード表示として、被弾中心（`target`）に1つ配置する。

### 要件③：CSS アニメーション設計と制約（`AttackEffectOverlay.css`）

- **440ms 以内厳守**: `battleAnimation.js` の `effect` フェーズ待機時間は `450ms` 固定のため、`BlizzardFX` 内の全アニメーションは `animation-delay + animation-duration <= 440ms` に収めること。
- **配色**: ハードコードの色は避け、ルート要素から注入される CSS 変数（`var(--fx-primary)`, `var(--fx-secondary)`, `var(--fx-glow)`）を使用する。
- **SVG 変形基準**: 回転・拡大する要素には `transform-box: fill-box; transform-origin: center;` を適用する。
- **動体過敏対策**: 既存の `@media (prefers-reduced-motion: reduce)` ルールと競合せず、アニメーション抑制時に激しい移動・点滅が止まること。
- **既存スタイルの保護**: 既存の `slash` / `beam` / `burst` / `sparkle` / `aura` のクラス名・`@keyframes` は変更しないこと。

## 4. 制約・禁止事項

- 外部画像・外部アニメーションライブラリは一切追加しない。
- `animState?.phase !== "effect"` のときに `null` を返す既存仕様を維持する（DOM に残さないことで毎回の再発火を保証）。
- 既存の単体テストやビルドを壊さないこと。

## 5. 完了条件・動作確認手順

実装後、以下を確認して結果を報告すること。

1. `npm run build` がエラーなく成功すること。
2. 既存テスト（`node verify-unit.mjs` 等）がパスすること。
3. 以下のケースで意図通り動作すること（コードレビューまたはブラウザ確認）：
   - **「ふぶき」使用時**（DB登録済みのユキカブリ、またはオフラインのテストポケモン4 `T004`）：`data-fx-template="blizzard"` が描画され、氷色の吹雪エフェクトが440ms以内に完走して消える。
   - **その他の技使用時**（例：コバルオンの「アイアンヘッド」やグラードンの「だんがいのつるぎ」）：従来通りの汎用テンプレート（`sparkle` / `slash` 等）へ正常にフォールバックする。
