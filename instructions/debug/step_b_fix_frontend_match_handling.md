# 指示書：認識成功（API応答あり）なのにフロントエンドで「みつかりませんでした」になる不具合の調査・修正

あなたは React フロントエンドエンジニアです。
現在、バックエンドの `POST /api/recognize-pick` が正常にポケモンを特定し、API レスポンス JSON に該当ポケモン（例：管理者コンソールから新規登録した「ユキカブリ」、`id: "pick_1796195889737"`, `confidence: 0.511`）のデータを含めて返しているにもかかわらず、フロントエンド画面で「ポケモンが みつかりませんでした。もういちど ためしてね！」と表示されてチームに登録されない不具合が発生しています。

以下の手順でフロントエンド側の原因を特定し、最小限の差分で修正してください。

## 0. 最重要ルール（スコープ厳守）

すでに正常動作しているバックエンド・OCR サーバー・管理画面・バトル画面を壊さないため、以下を厳守してください。

- **編集対象ファイル（原因箇所のみ）：**
  1. `src/EntryScreen.jsx`（または `src/components/EntryScreen.jsx`）
  2. `src/utils/pickApi.js`（レスポンスの整形・判定に問題がある場合のみ）
  3. ※ポケモン一覧やチーム登録の State を管理している親コンポーネント（例：`src/App.jsx`）に原因がある場合のみ、最小限の差分で修正可。
- **編集禁止ファイル：** `server/` 配下、`ocr_server/` 配下、`BattleScreen.jsx`、`CameraScanModal.jsx`、`src/utils/pickDetector.js`、`vite.config.js`、`package.json` は**一切編集しないでください**。

---

## 1. 原因調査チェックリスト（修正前に必ず確認すること）

フロントエンドの `POST /api/recognize-pick` 呼び出し〜結果反映までのコードを追い、以下の 3 点のうちどれが原因かを特定してください。

1. **フロントエンド側の固定マスター配列からの再検索（最有力）**
   - `EntryScreen.jsx` 等が、API レスポンスの `result.pokemon` をそのままチームへ追加せず、フロントエンド側にハードコードされた静的配列（例：`POKEMON_LIST` や `pokemons`）から `result.pokemonId` / `result.name` で `.find()` していないか？
   - 管理者コンソール（`/admin`）で SQLite DB に新規登録されたポケモン（例：`id: "pick_1796195889737"`）は静的配列に存在しないため、`.find()` が `undefined` になり「みつかりませんでした」扱いになる。
2. **フロントエンド側の二重の `confidence` 閾値チェック**
   - バックエンドの DB 検索（`estimatePokemonFromOcrTexts`）はすでに `threshold = 0.45` で判定済み（不一致時は `pokemonId: null, pokemon: null` を返す設計）である。
   - それにもかかわらず、フロントエンド側で `if (result.confidence < 0.6)` や `0.7` のような厳しい閾値チェックが残っており、`0.511` が弾かれていないか？
3. **レスポンス JSON キー名の不一致**
   - バックエンドが返す形式：
     ```json
     {
       "pokemonId": "pick_1796195889737",
       "name": "ユキカブリ",
       "confidence": 0.511,
       "pokemon": {
         "id": "pick_1796195889737",
         "name": "ユキカブリ",
         "maxHp": 100,
         "spd": 3,
         "moveName": "...",
         "sprites": { "front": "...", "back": "..." }
       },
       "matchedDetails": { ... },
       "orientation": { ... },
       "extractedTexts": [ ... ],
       "isMock": false
     }
     ```
   - `pickApi.js` や `EntryScreen.jsx` が別のキー名（例：`result.id`、`result.matched`、`result.data` など）を参照していないか？

---

## 2. 修正仕様

特定した原因に対し、以下の仕様を満たすようにフロントエンドを修正してください。

### ① 管理者コンソール登録ポケモン（DB 由来）の確実な受け入れ

- API レスポンスから登録対象のポケモンオブジェクトを決定する際、以下の優先順位で解決すること：
  1. フロントエンド側の既存一覧（`pokemons` 等）に `pokemonId`（または `name`）が一致する要素があればそれを使う（または `result.pokemon` の最新値で補完する）。
  2. 既存一覧に見つからない場合でも、**`result.pokemon` オブジェクト（または `result.pokemonId` と `result.name`）が存在すれば、それをそのままチーム登録用のポケモンオブジェクトとして採用する**。
- バトル画面でクラッシュしないよう、DB 由来のポケモンオブジェクトに不足しやすいフィールドがあれば安全なデフォルト値を補完すること：
  - `id`: `result.pokemon.id ?? result.pokemonId`
  - `name`: `result.pokemon.name ?? result.name`
  - `maxHp`: `Number(result.pokemon.maxHp) || 100`
  - `spd`: `Number(result.pokemon.spd) || 3`
  - `moveName`: `result.pokemon.moveName || 'たいあたり'`
  - `sprites`: `result.pokemon.sprites || { front: '', back: '' }`
  - （※既存のポケモンオブジェクトが必須としている他フィールドがあれば、既存データ形式に合わせて安全に補完すること）

### ② 不要な二重閾値チェックの削除・整合

- バックエンドが `pokemonId`（および `pokemon`）を非 `null` で返している場合は「認識成功」として扱うこと。
- フロントエンド側にバックエンド（`0.45`）より厳しい独自の `confidence` 閾値チェックが残っている場合は削除（またはバックエンド判定を正とする形に統一）すること。

### ③ デバッグしやすいコンソールログの追加（任意・軽量）

- `recognizePick` のレスポンス受け取り直後に `console.debug('[EntryScreen] recognize-pick result:', result);` を 1 行入れておくと今後の確認が容易になる。

---

## 3. 実行・確認手順

1. 原因を特定し、対象ファイルを最小限の差分で修正する。
2. 編集禁止ファイル（`server/`、`ocr_server/`、`CameraScanModal.jsx` 等）が変更されていないことを確認する。
3. `npm run build` を実行し、ビルドエラー・構文エラーがないことを確認する。
4. 完了報告にて、以下を簡潔に報告すること：
   - **特定した原因**（原因 1〜3 のどれだったか、該当ファイル・行）
   - **修正内容**（DB 新規登録ポケモンがそのままチーム枠へ登録できるようになったこと）
