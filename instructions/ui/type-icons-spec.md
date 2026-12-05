# 実装指示書: `@tabler/icons-react` によるポケモン・技タイプアイコンの表示

## 1. 目的

バトル画面（オフライン `BattleScreen.jsx` およびオンライン `OnlineBattleScreen.jsx`）において、以下の2箇所に18タイプ対応のアイコンバッジを表示し、ひと目でタイプ相性や属性を把握できるようにする。

1. **フィールド上の各ポケモンカード**（ポケモンのタイプ：`type1` / `type2`）
2. **行動確認ウィンドウ**（技のタイプ：`moveType`）

## 2. 事前確認（コード変更前に必ず実行すること）

1. `battle-app/package.json` を確認する。
2. `battle-app/src/components/BattleScreen.jsx`、`OnlineBattleScreen.jsx`、`BattleScreen.css` を読み、`.battle-status` と `.battle-confirm-type` の構造を確認する。

## 3. 実装ステップ

### Step 1: パッケージのインストール

`battle-app` ディレクトリで `@tabler/icons-react` をインストールする。

```bash
cd battle-app && npm install @tabler/icons-react
```

### Step 2: 共通コンポーネント `TypeBadge` の新規作成

以下の2ファイルを新規作成する。

- `battle-app/src/components/TypeBadge.jsx`
- `battle-app/src/components/TypeBadge.css`

#### 仕様 (`TypeBadge.jsx`)

- **Props**:
  - `type`: string（日本語のタイプ名。例: `"ほのお"`, `"はがね"`）
  - `showLabel`: boolean（デフォルト `false`。`true` のときはアイコンの横にタイプ名テキストも表示する）
  - `size`: `'sm' | 'md'`（デフォルト `'sm'`。`'sm'` はアイコン12px、`'md'` はアイコン14px）
- **フォールバック**:
  - `type` が未指定・空文字・未知の文字列の場合は `null` を返す（ポケモンに `type2` がない場合は何も描画しない）。
- **18タイプ定義マップ（アイコン・背景色・文字色）**:
  `@tabler/icons-react` から以下のアイコンをインポートしてマッピングする（`stroke={2.5}` でドット絵・太枠UIに馴染ませる）。

| タイプ名     | Tabler アイコン | 背景色 (`bg`) | 文字/アイコン色 (`fg`) |
| :----------- | :-------------- | :------------ | :--------------------- |
| `ノーマル`   | `IconCircleDot` | `#A8A77A`     | `#FFFFFF`              |
| `ほのお`     | `IconFlame`     | `#F97316`     | `#FFFFFF`              |
| `みず`       | `IconDroplet`   | `#3B82F6`     | `#FFFFFF`              |
| `でんき`     | `IconBolt`      | `#EAB308`     | `#181818`              |
| `くさ`       | `IconLeaf`      | `#22C55E`     | `#FFFFFF`              |
| `こおり`     | `IconSnowflake` | `#38BDF8`     | `#181818`              |
| `かくとう`   | `IconSwords`    | `#C03038`     | `#FFFFFF`              |
| `どく`       | `IconSkull`     | `#9333EA`     | `#FFFFFF`              |
| `じめん`     | `IconMountain`  | `#CA8A04`     | `#FFFFFF`              |
| `ひこう`     | `IconFeather`   | `#60A5FA`     | `#FFFFFF`              |
| `エスパー`   | `IconEye`       | `#EC4899`     | `#FFFFFF`              |
| `むし`       | `IconBug`       | `#84CC16`     | `#181818`              |
| `いわ`       | `IconHexagon`   | `#A16207`     | `#FFFFFF`              |
| `ゴースト`   | `IconGhost`     | `#6366F1`     | `#FFFFFF`              |
| `ドラゴン`   | `IconCrown`     | `#4F46E5`     | `#FFFFFF`              |
| `あく`       | `IconMoon`      | `#475569`     | `#FFFFFF`              |
| `はがね`     | `IconShield`    | `#64748B`     | `#FFFFFF`              |
| `フェアリー` | `IconSparkles`  | `#F472B6`     | `#FFFFFF`              |

- **アクセシビリティ**:
  - 外枠の `<span>` に `title={type}` と `aria-label={type}` を付与する。

#### 仕様 (`TypeBadge.css`)

- 既存の金銀風太枠デザイン（`border: 1.5px solid var(--ink)`）に合わせる。
- `.type-badge`:
  ```css
  .type-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 2px;
    border: 1.5px solid var(--ink);
    font-weight: bold;
    line-height: 1;
    white-space: nowrap;
    flex-shrink: 0;
  }
  ```
- `.type-badge-icon-only`（`showLabel={false}` 時）: 正方形の小さなバッジ（`width: 18px; height: 18px; padding: 0;`）。
- `.type-badge-with-label`（`showLabel={true}` 時）: `padding: 1px 5px; font-size: 10px;`。

### Step 3: ポケモンカードへのタイプアイコン表示

`BattleScreen.jsx` および `OnlineBattleScreen.jsx` の両方で、**奥（相手）と手前（自分）のすべてのポケモンカード**にある `.battle-status` 内にポケモンのタイプアイコンを表示する。

- データの取得方法（DBデータとテスト用 `pokemonMaster.js` の両対応）：
  ```jsx
  const type1 = p.type1 || p.type || "";
  const type2 = p.type2 || "";
  ```
- 表示位置：
  - `.battle-status` 内の `.battle-name` の直上に `.battle-types` コンテナを配置する。
  - 3体横並びの狭いカード幅（max-width 420px の3分割）を圧迫しないよう、`showLabel={false}`（アイコンのみ・`size="sm"`）で最大2個並べる。
  - `type1` も `type2` も空文字の場合は `.battle-types` を描画しない。

### Step 4: 行動確認ウィンドウへの技タイプアイコン表示

`BattleScreen.jsx` および `OnlineBattleScreen.jsx` の両方で、仮選択中（`.battle-confirm-meta` 内）に表示している技タイプ表示を更新する。

- 変更前（例）:
  ```jsx
  <span className="battle-confirm-type">
    [{pendingPokemon.moveType || "ノーマル"}]
  </span>
  ```
- 変更後:
  ```jsx
  <TypeBadge
    type={pendingPokemon.moveType || "ノーマル"}
    showLabel={true}
    size="sm"
  />
  ```

### Step 5: スタイル調整 (`BattleScreen.css`)

- `.battle-types`（カード内のタイプアイコン並び）を追加：
  ```css
  .battle-types {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 2px;
  }
  ```
- 3体のカードが縦に伸びすぎてフィールドからはみ出さないよう、余白は最小限（`gap: 2px`）に抑えること。

## 4. 制約事項・禁止事項

- `battle-app/dist/` 配下のファイルは直接編集しないこと。
- 既存のバトル計算・アニメーション・SE・TTS・BGM・通信処理のロジックは変更しないこと。
- もしビルド時に `@tabler/icons-react` のアイコン名が見つからないエラーが出た場合は、該当アイコンのみ存在する近い名前のアイコンに差し替えてビルドを通すこと。

## 5. 完了条件・検証手順

1. `cd battle-app && npm run build` がエラーなく成功すること。
2. `BattleScreen.jsx` と `OnlineBattleScreen.jsx` の両方に `TypeBadge` が組み込まれていること。
3. `git diff` を確認し、不要な変更がないこと。
