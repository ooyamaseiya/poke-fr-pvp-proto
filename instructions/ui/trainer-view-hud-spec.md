# バトル画面UI改修指示書：HUD（ステータス表示）の配置変更

## 1. 目的

2D斜め対峙トレーナー視点への変更によって生まれた縦方向のスペースの余裕と、左上（空エリア）の余白を活かし、ステータス表示（HUD）の視認性と操作性を改善する。

- **対象端末**：スマホ・タブレットの縦画面のみ対応（従来の縦画面レイアウト基準を維持）。
- **味方ステータス**：ポケモンに重ねてオーバーレイ表示するのをやめ、バトルステージの下（メッセージウィンドウの上）に**専用エリア**を設けて独立表示する。
- **相手ステータス**：画面上部に横3列で並べるのをやめ、画面左上の空エリアに**縦並び（3段）**で配置する。

---

## 2. 変更対象ファイルとスコープ

### 変更対象

1. `src/components/battle/BattleStage.jsx`
2. `src/components/BattleScreen.css`

### 変更しない範囲（制約）

- `BattleScreen.jsx` / `OnlineBattleScreen.jsx` のロジック・props インターフェース（`topField`, `bottomField`, `animState`, `getTopCardProps`, `getBottomCardProps`）は変更しない。
- `AttackEffectOverlay.jsx` のエフェクト座標や、ポケモンの立ち位置（`.enemy-0〜2`, `.player-0〜2`）・台座・背景の構図は変更しない。
- 既存の金銀風デザイン（`DotGothic16`、太い黒枠、`hp-fill` の `transition` 等）を維持する。

---

## 3. 変更後の画面構成（縦方向の flex 構造）

`.battle-screen`（`display: flex; flex-direction: column;`）直下の並びを以下の4段構成にする。

1. **ヘッダーバー**（`.battle-header`：`flex: 0 0 auto;`）※既存のまま
2. **バトルステージ**（`.battle-field`：`flex: 1; min-height: 0;`）
   - 空・地面・台座・敵ポケモン3体・味方ポケモン3体・エフェクト層
   - **相手HUD（縦並び）**のみ、このステージ内の左上にオーバーレイ配置する
3. **味方ステータス専用エリア**（`.battle-player-hud-area`：`flex: 0 0 auto;`）**【新規独立エリア】**
   - バトルステージの外（直下）に配置し、味方ポケモンの後ろ姿に一切被らないようにする
4. **メッセージウィンドウ**（`.battle-message`：`flex: 0 0 auto;`）※既存のまま

※ `BattleScreen.jsx` / `OnlineBattleScreen.jsx` を変更せずにこの構造を実現するため、`BattleStage.jsx` の返り値を React Fragment（`<> ... </>`）とし、`<section className="battle-field">` の直下に `<div className="battle-player-hud-area">` を並べて出力すること。

---

## 4. 詳細デザイン仕様

### ① 相手ポケモンのステータス（`.hud-enemy`：左上・縦並び）

敵ポケモン3体は右側（`left: 42%〜82%`, `top: 69%〜71%`）に配置されているため、空いている**画面左上**に縦3段で配置する。

- **配置位置**：`.battle-field` 内に `position: absolute; top: 8px; left: 8px; z-index: 40;`
- **レイアウト**：
  - `display: flex; flex-direction: column; gap: 4px;`
  - 横幅：`width: 48%; max-width: 190px;`（右側の敵ポケモンと被らない幅に収める）
  - `pointer-events: none;`（背後のタップ操作を妨げない）
- **各カード（`.hud-enemy .hp-card`）の表示内容**：
  - 縦に3つ並ぶため高さをコンパクトに抑える（`padding: 3px 6px;`）。
  - 1段目：タイプアイコン（`TypeBadge`）＋ ポケモン名（`.hp-name`）を横並び（`display: flex; align-items: center; gap: 4px;`）
  - 2段目：HPバー（`.hp-bar` / `.hp-fill`）
  - 戦闘不能（`pokemon.isFainted`）時は半透明・グレー系にして一目で倒れたことが分かるようにする。
  - 仮選択中・選択中（P2選択フェーズや `SPEED_RESULT` 時）は枠線ハイライト（`var(--p2)` 等）を連動表示する。

### ② 自分たちのポケモンのステータス（`.battle-player-hud-area`：下部の専用エリア）

バトルステージの直下に、白〜薄グレー背景と黒枠で区切った専用エリアを設ける。

- **エリア全体（`.battle-player-hud-area`）**：
  - `flex: 0 0 auto;`
  - `background: var(--bg);`
  - `border-top: 3px solid var(--ink);`
  - `padding: 6px 8px;`
- **3体並び（`.hud-player`）**：
  - `display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px;`
  - ※ オーバーレイではないため `position: absolute` や `pointer-events: none` は付けない。
- **各カード（`.hud-player .hp-card`）の表示内容**：
  - タイプアイコン（`TypeBadge`）、ポケモン名、HPバー、`currentHp / maxHp` の数値、疲労中であれば `💦{fatigueTurns}` の表示。
  - 戦闘不能時は半透明・グレースケール表示。
  - 仮選択中・選択中は枠線ハイライト（`var(--p1)` 等）を連動表示する。
- **タップ操作の連動（操作性向上）**：
  - ステージ上のポケモンを直接タップできる既存仕様はそのまま維持する。
  - さらに、この専用エリア内の各ステータスカードも `selectable` な状態のときはタップ（`onClick`）で同じポケモンを選択できるようにする（`cursor: pointer` およびタップ時の軽い押し込み表現を付与）。

---

## 5. 受け入れ条件・動作確認チェックリスト

- [ ] 味方ポケモンの後ろ姿にHPバーが被っておらず、ステージ直下の専用エリアに味方3体のステータスが横3列で表示されていること。
- [ ] 相手3体のステータスが画面左上に縦3段で表示され、敵ポケモンの立ち絵や中央のエフェクトと干渉していないこと。
- [ ] ステージ上のポケモン直接タップ・味方ステータスカードのタップのどちらからでも、攻撃ポケモンの選択・確認・バトル進行が正常に行えること。
- [ ] 戦闘不能・疲労状態・HP減少アニメーション・仮選択/選択中ハイライトが、ステージ側とHUD側の両方で正しく反映されること。
- [ ] オフライン対戦（`BattleScreen`）とオンライン対戦（`OnlineBattleScreen`）の両方でレイアウト崩れがないこと。
- [ ] 既存の自動テスト（`verify-flow.mjs` / `verify-fatigue.mjs` / `verify-p2-replace.mjs` 等）が通ること。
