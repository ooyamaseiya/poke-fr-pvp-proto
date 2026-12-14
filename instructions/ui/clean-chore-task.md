# 実装指示書：バトルHUD疲労表示変更 ＆ SQLiteデータ書き出しスクリプト作成

この指示書は、`battle-app` におけるバトル画面の疲労マーク（`💦`）表示位置の変更と、SQLiteデータベースに登録されたポケモンデータを `src/data/pokemonMaster.js` へエクスポートするCLIツールの作成手順をまとめたものです。

コーディングの際はリポジトリの `AGENTS.md`（Historyコメント禁止・Whyのみ記述、旧仕様の残骸削除、検証コマンド実行）を厳守してください。

---

## タスク 1：バトルスクリーンの疲労マーク表示変更

### 目的

- フィールド上のポケモンスプライト（`.battle-sprite-wrap`）に重なっている疲労マーク（`💦`）を削除する。
- 敵（`side="enemy"`）のHUDカードにも、味方（`side="player"`）と同様に疲労マークを表示する。

### 対象ファイル

1. `battle-app/src/components/battle/BattleStage.jsx`
2. `battle-app/src/components/BattleScreen.css`

### 実装手順

#### 1. `battle-app/src/components/battle/BattleStage.jsx` の修正

- **`PokemonCard` コンポーネント**：
  - `.battle-sprite-wrap` 内の疲労バッジ描画ブロックを削除してください。

  ```jsx
  // 削除対象：
  {
    pokemon.fatigueTurns > 0 && !pokemon.isFainted && (
      <span
        className="battle-fatigue-badge"
        title={`疲労中（あと${pokemon.fatigueTurns}ターン）`}
      >
        💦{pokemon.fatigueTurns}
      </span>
    );
  }
  ```

  - ※ スプライト自体を少し暗くする `battle-sprite-fatigued` クラスはそのまま残して構いません。

- **`HudCard` コンポーネント**：
  - 現在、`isPlayerSide` の場合のみ `.hud-card-bottom` 内で `.hud-fatigue` を描画しています。
  - 敵側（`!isPlayerSide`）でも疲労マークが表示されるように変更してください。
  - 具体的な配置例（`.hud-card-top` の右端、または `.hud-card-bottom` の共通化）：
    - 敵HUDは縦に3枚並ぶコンパクトレイアウトのため、`.hud-card-top` 内の `.hud-name` の後ろに配置すると高さを圧迫せず収まります。
    - 味方HUDは従来通り `.hud-card-bottom` のHP表示の横に配置します。
  ```jsx
  // 敵側（.hud-card-top 内、hud-name の直後）に追加する例：
  {
    !isPlayerSide && pokemon.fatigueTurns > 0 && !pokemon.isFainted && (
      <span
        className="hud-fatigue"
        title={`疲労中（あと${pokemon.fatigueTurns}ターン）`}
      >
        💦{pokemon.fatigueTurns}
      </span>
    );
  }
  ```

#### 2. `battle-app/src/components/BattleScreen.css` の修正

- 不要になった `.battle-fatigue-badge` のスタイル定義を削除してください（`AGENTS.md` の「旧仕様の残骸を残さない」ルールに準拠）。
- 敵HUD（`.hud-enemy .hud-card-top`）に `.hud-fatigue` が入った際に名前が潰れすぎないよう、必要に応じて `.hud-fatigue` に `flex-shrink: 0;` を指定してください。

---

## タスク 2：SQLiteから `src/data/pokemonMaster.js` へ書き出すスクリプト作成

### 目的

- サーバー側の SQLite データベースに登録されているポケモンデータを読み込み、`battle-app/src/data/pokemonMaster.js` を上書き生成する Node.js スクリプトを作成する。

### 事前調査（実装前に必ず確認すること）

`repomix` に `battle-app/server/**` が含まれていないため、まず以下のファイルを読み取って **SQLiteのファイルパス** と **テーブル名・カラム定義** を確認してください。

- `battle-app/server/index.js` または `battle-app/server/` 配下の DB 初期化・クエリ処理ファイル

### 対象ファイル

1. `battle-app/scripts/export-pokemon-master.mjs`（新規作成）
2. `battle-app/package.json`（npm script の追加）

### 実装仕様

#### 1. スクリプトの要件（`battle-app/scripts/export-pokemon-master.mjs`）

- `battle-app` にはすでに `better-sqlite3` がインストールされているため、これを使用して SQLite を読み取ってください（ESM形式 `import Database from "better-sqlite3";`）。
- データベースファイルが存在しない場合や、登録ポケモンが0件の場合はエラーメッセージを出して異常終了（`process.exit(1)`）させてください（空配列で `pokemonMaster.js` を破壊しないため）。
- 既存の `battle-app/src/data/pokemonMaster.js` と同じフォーマット・エクスポート定数を維持して上書き出力してください。

#### 2. 出力フォーマット（`battle-app/src/data/pokemonMaster.js`）

既存の構造と後方互換性を保つため、以下の形式・定数を必ず出力してください。

```js
export const POKEMON_MASTER = [
  {
    id: "0383",
    name: "グラードン",
    type: "じめん", // DBに type1 / type2 がある場合は type: row.type1, type1: row.type1, type2: row.type2 のように互換性を維持すること
    maxHp: 180,
    atk: 110,
    def: 95,
    spd: 3,
    moveName: "だんがいのつるぎ",
    // DBに技詳細やギミックカラムがある場合は必要に応じて含める（moveType, moveCategory, movePower, isSpecial, gimmickType 等）
    sprites: {
      front: "/assets/0383_front.png",
      back: "/assets/0383_back.png",
    },
  },
  // ...
];
export const TEAM_SIZE = 6;
export const LEAD_COUNT = 3;
```

※ DB側で `sprites` がJSON文字列で保存されている場合や、`front_sprite` / `back_sprite` のように別カラムになっている場合は、実際のテーブルスキーマに合わせて `{ front, back }` オブジェクトへ正しく整形してください。
※ テストデータ（`T001`〜`T008` など）を残すオプション（例：`--include-test`）は不要で、SQLite内のデータをそのまま正として書き出して構いませんが、もしDBに何も入っていない初期状態でも動作するよう、念のためDBパスは引数または環境変数で上書きできるようにしておくと便利です（デフォルトはサーバーが参照しているSQLiteパス）。

#### 3. `battle-app/package.json` へのコマンド追加

`scripts` に以下を追加し、`npm run export:pokemon` で実行できるようにしてください。

```json
"export:pokemon": "node scripts/export-pokemon-master.mjs"
```

---

## 完了条件・検証手順

すべての実装が完了したら、`battle-app` ディレクトリで以下を実行し、エラーや回帰がないことを確認してください。

1. **ビルド確認**
   ```bash
   npm run build
   ```
2. **単体テスト実行**
   ```bash
   node test-fatigue.mjs
   node verify-effectiveness.mjs
   ```
3. **E2Eテスト実行**
   ```bash
   npm run test:e2e
   ```
4. **スクリプト動作確認**
   - SQLiteファイルが存在する環境で `npm run export:pokemon` を実行し、`src/data/pokemonMaster.js` が正しいJavaScript構文で出力されること、およびその状態で `npm run build` が通ることを確認してください（テスト用のダミーDBで試した場合は、元の `pokemonMaster.js` を `git checkout` 等で戻すのを忘れないでください）。

```

実装指示書を作成しました。画面右上のダウンロードボタンから Markdown ファイルとして保存し、Opencode に読み込ませて作業を進めてください。
```
