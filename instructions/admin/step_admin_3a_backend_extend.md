# 指示書：Step Admin-3a ポケモン性能拡張（DBスキーマ・PokeAPI自動補完・前後画像管理・OCR抽出強化）

あなたは Node.js（Express / SQLite）バックエンドエンジニアです。
フレンダピックの性能（5ステータス・タイプ・技詳細・ギミック・ピック番号・レアリティ・前後画像）を適切に定義・管理できるよう、バックエンド API と DB スキーマを拡張してください。

## 0. 最重要ルール（スコープ厳守・既存データ＆機能保護）

すでに正常動作しているゲーム画面・カメラ認識・管理画面・既存登録データを壊さないため、以下を厳守してください。

- **編集禁止ファイル：** `src/` 配下、`ocr_server/` 配下、`server/public/admin.html`（管理画面 UI は次の Step Admin-3b で拡張します）、`server/services/onnxExtractor.js`、`vite.config.js`、`package.json` は**一切編集しないでください**。
- **既存 SQLite データの保護：** すでに登録されているポケモンレコード（例：ユキカブリ等）を絶対に消さないこと。テーブル再作成（`DROP TABLE`）は禁止し、**存在しないカラムだけを `ALTER TABLE ... ADD COLUMN` で安全に追加**してください。
- **既存 API の後方互換維持：** `GET /api/admin/pokemons` や `POST /api/admin/pokemons`、`POST /api/recognize-pick` が返す既存フィールド（`id`, `name`, `maxHp`, `spd`, `moveName`, `sprites: { front, back }`）の形式はそのまま維持し、新フィールドを追加する形にしてください。
- **新規パッケージのインストール禁止：** Node.js 標準の `fetch`, `fs`, `path` および既存の `express`, `multer`, SQLite ドライバのみを使用してください。
- **モジュール形式の統一：** 既存の `server/` 配下の形式（ESM または CJS）に必ず揃えてください。

## 1. 作成・更新対象ファイル一覧（3ファイルのみ）

1. 【新規】`server/services/pokeMetaLookup.js`（PokeAPI＋ローカルキャッシュによるタイプ・技分類・威力の自動補完）
2. 【更新】`server/db/pokemonDb.js`（新カラムの安全なマイグレーションと CRUD 拡張）
3. 【更新】`server/index.js`（`/picks` 静的配信、前後画像自動検出・アップロード API、メタ補完 API、`/api/admin/analyze-pick` 強化）

---

## 2. `server/db/pokemonDb.js` の更新（スキーマ安全拡張＆CRUD対応）

### ① 安全なカラム追加マイグレーション（`initDb()` 内）

既存の `CREATE TABLE IF NOT EXISTS pokemons (...)` の直後に、`PRAGMA table_info(pokemons)` で現在のカラム名一覧を取得し、以下のカラムのうち**存在しないものだけ**を `ALTER TABLE pokemons ADD COLUMN ...` で追加してください。

| カラム名               | 型・デフォルト         | 用途・例                                                            |
| :--------------------- | :--------------------- | :------------------------------------------------------------------ |
| `pick_code`            | `TEXT DEFAULT ''`      | ピック番号（例：`3-2-018`）                                         |
| `name_en`              | `TEXT DEFAULT ''`      | ポケモン英語名（例：`Cobalion`）                                    |
| `atk`                  | `INTEGER DEFAULT NULL` | こうげき（例：`104`）                                               |
| `def`                  | `INTEGER DEFAULT NULL` | ぼうぎょ（例：`146`）                                               |
| `sp_atk`               | `INTEGER DEFAULT NULL` | とくこう（例：`104`）                                               |
| `sp_def`               | `INTEGER DEFAULT NULL` | とくぼう（例：`84`）                                                |
| `type1`                | `TEXT DEFAULT ''`      | タイプ1（例：`はがね`）                                             |
| `type2`                | `TEXT DEFAULT ''`      | タイプ2（例：`かくとう`）                                           |
| `move_name_en`         | `TEXT DEFAULT ''`      | 通常技英語名（例：`Iron Head`）                                     |
| `move_type`            | `TEXT DEFAULT ''`      | 技タイプ（例：`はがね`）                                            |
| `move_category`        | `TEXT DEFAULT ''`      | 技分類（`物理` / `特殊` / `変化` / `''`）                           |
| `move_power`           | `INTEGER DEFAULT NULL` | 技威力（例：`80`）                                                  |
| `gimmick_type`         | `TEXT DEFAULT ''`      | ギミック種別（`なし` / `Zワザ` / `テラスタル` / `ダイマックス` 等） |
| `special_move_name`    | `TEXT DEFAULT ''`      | 特殊技日本語名（例：`ちょうぜつらせんれんげき`）                    |
| `special_move_name_en` | `TEXT DEFAULT ''`      | 特殊技英語名（例：`Corkscrew Crash`）                               |
| `grade`                | `INTEGER DEFAULT NULL` | グレード ★の数（1〜5）                                              |
| `rank_tier`            | `TEXT DEFAULT ''`      | ランク区分（`スーパートレジャー` / `トレジャー` / `通常` 等）       |
| `special_tag`          | `TEXT DEFAULT ''`      | 特殊タグ（`でんせつ` / `まぼろし` 等）                              |
| `category`             | `TEXT DEFAULT ''`      | 分類（例：`てっしんポケモン`）                                      |

※既存カラム：`id`, `name`, `max_hp`, `spd`, `move_name`, `sprite_front`, `sprite_back` はそのまま維持します。

### ② 行→オブジェクト変換と `upsertPokemon(data)` の拡張

- DB 行を返す変換ヘルパーで、既存フォーマットを維持しつつ上記 19 項目をキャメルケースで含めて返すこと：
  ```javascript
  {
    id: row.id,
    pickCode: row.pick_code || '',
    name: row.name,
    nameEn: row.name_en || '',
    maxHp: row.max_hp,
    atk: row.atk ?? null,
    def: row.def ?? null,
    spAtk: row.sp_atk ?? null,
    spDef: row.sp_def ?? null,
    spd: row.spd,
    type1: row.type1 || '',
    type2: row.type2 || '',
    moveName: row.move_name || '',
    moveNameEn: row.move_name_en || '',
    moveType: row.move_type || '',
    moveCategory: row.move_category || '',
    movePower: row.move_power ?? null,
    gimmickType: row.gimmick_type || '',
    specialMoveName: row.special_move_name || '',
    specialMoveNameEn: row.special_move_name_en || '',
    grade: row.grade ?? null,
    rankTier: row.rank_tier || '',
    specialTag: row.special_tag || '',
    category: row.category || '',
    sprites: {
      front: row.sprite_front || '',
      back: row.sprite_back || '',
    },
  }
  ```
- `upsertPokemon(data)` もこれら全フィールドを保存できるように更新すること（未指定の数値項目は `null`、文字列項目は `''` として安全に扱う）。

---

## 3. `server/services/pokeMetaLookup.js` の新規作成（PokeAPI＋ローカルキャッシュ）

英語名から「タイプ1/タイプ2」や「技タイプ・分類（物理/特殊）・威力」を自動補完する軽量サービスを作成してください。

### ① ローカルキャッシュ

- キャッシュファイルパス：`server/db/poke_meta_cache.json`
- JSON 構造：`{ "pokemons": {}, "moves": {} }`
- 読み込み失敗・ファイル未作成時は空のオブジェクトから開始し、PokeAPI から取得成功したときだけ JSON へ書き戻す。

### ② 英語→日本語変換マップ

- **18タイプマップ：**
  `normal: 'ノーマル'`, `fire: 'ほのお'`, `water: 'みず'`, `electric: 'でんき'`, `grass: 'くさ'`, `ice: 'こおり'`, `fighting: 'かくとう'`, `poison: 'どく'`, `ground: 'じめん'`, `flying: 'ひこう'`, `psychic: 'エスパー'`, `bug: 'むし'`, `rock: 'いわ'`, `ghost: 'ゴースト'`, `dragon: 'ドラゴン'`, `dark: 'あく'`, `steel: 'はがね'`, `fairy: 'フェアリー'`
- **技分類マップ：**
  `physical: '物理'`, `special: '特殊'`, `status: '変化'`

### ③ エクスポート関数（2つ）

1. `lookupPokemonMeta(nameEn)`
   - `nameEn` をスラッグ化（小文字化、前後空白除去、連続スペース・記号を `-` に置換、例：`Cobalion` → `cobalion`）。空なら `null`。
   - キャッシュにあれば即返す。
   - なければ `https://pokeapi.co/api/v2/pokemon/${encodeURIComponent(slug)}` を `AbortSignal.timeout(5000)` 付きで `fetch` する。
   - 成功時、`data.types`（`slot` 昇順）から `type1` / `type2`（日本語変換済み、2つ目がなければ `''`）を抽出し、キャッシュに保存して `{ type1, type2 }` を返す。
   - 404・オフライン・タイムアウト時は例外を投げず `null` を返す。
2. `lookupMoveMeta(moveNameEn)`
   - `moveNameEn` をスラッグ化（例：`Iron Head` → `iron-head`）。空なら `null`。
   - キャッシュにあれば即返す。
   - なければ `https://pokeapi.co/api/v2/move/${encodeURIComponent(slug)}` を `AbortSignal.timeout(5000)` 付きで `fetch` する。
   - 成功時、`{ moveType, moveCategory, movePower: typeof data.power === 'number' ? data.power : null }` をキャッシュに保存して返す。
   - 失敗時は例外を投げず `null` を返す。

---

## 4. `server/index.js` の更新

### ① `public/picks/` ディレクトリの準備と静的配信

- プロジェクトルート配下の `public/picks` を `PICKS_DIR` として定義し、存在しなければ `fs.mkdirSync(PICKS_DIR, { recursive: true })` で自動作成する。
- `app.use('/picks', express.static(PICKS_DIR));` を追加する。
- **ピック番号のバリデーションヘルパー：** パストラバーサル防止のため、ファイル名に使用する `pickCode` は `/^[A-Za-z0-9_-]{1,40}$/` に一致するもののみ許可すること。
- **既存画像検出ヘルパー `findPickImages(pickCode)`：**
  - `PICKS_DIR` 内で `${pickCode}_front.(png|jpg|jpeg|webp)` と `${pickCode}_back.(png|jpg|jpeg|webp)` を探し、見つかったら `"/picks/<filename>"`、なければ `null` を返す（`{ front, back }`）。

### ② 前後画像管理 API（2つ追加）

1. **`GET /api/admin/pick-images/:pickCode`**
   - `pickCode` が不正なら `400`。
   - `findPickImages(pickCode)` を実行し、`{ pickCode, front, back }` を `200 OK` で返す。
2. **`POST /api/admin/pick-images/:pickCode/:side`**
   - `side` は `'front'` または `'back'` のみ許可（それ以外は `400`）。`pickCode` が不正なら `400`。
   - `upload.single('image')` で画像を受け取る（画像なしは `400`）。
   - MIME タイプ（`image/png` → `.png`, `image/webp` → `.webp`, それ以外は `.jpg`）から拡張子を決定する。
   - 同じ `pickCode`・同じ `side` で別拡張子の既存ファイルがあれば削除した上で、`path.join(PICKS_DIR, `${pickCode}_${side}${ext}`)` へ `req.file.buffer` を書き込む。
   - `200 OK` で `{ pickCode, side, url: `/picks/${pickCode}_${side}${ext}` }` を返す。

### ③ メタ情報手動補完 API（1つ追加）

- **`POST /api/admin/lookup-meta`**
  - リクエストボディ（JSON）：`{ nameEn?, moveNameEn? }`
  - `lookupPokemonMeta(nameEn)` と `lookupMoveMeta(moveNameEn)` を並列実行（`Promise.all`）し、`{ pokemonMeta, moveMeta }` を `200 OK` で返す。

### ④ `POST /api/admin/pokemons` の拡張

- リクエストボディから既存の項目に加えて全拡張フィールドを受け取り、`upsertPokemon(...)` へ渡す。
- `spriteFront` / `spriteBack` が空で `pickCode` が指定されている場合は、`findPickImages(pickCode)` の結果で自動補完して保存してもよい。

### ⑤ `POST /api/admin/analyze-pick` の抽出強化

`ocr_server` の `POST /ocr-upright` から返った `texts`（`lang: 'jp' | 'en'`、`box` 座標付き）から、以下の情報を可能な範囲で初期推定して `suggested` に詰めて返す：

1. **`pickCode`：** テキスト全体から `/\b\d+-\d+-\d{2,3}\b/`（例：`3-2-018`）に一致する文字列を抽出。
2. **5ステータス（`maxHp`, `atk`, `def`, `spAtk`, `spDef`）：**
   - `HP`, `ATK`, `DEF`, `SP.ATK`（または `SPATK`）, `SP.DEF`（または `SPDEF`）のラベル文字列を基準に、同じテキスト内の数値または `box` 中心座標が最も近い（特に右下・直下・右隣の）2〜3桁数値（`10 <= n <= 500`）を割り当てる。
   - ※座標ベースで取れなかった場合でも、`maxHp` だけは既存の 2〜3 桁数値フォールバックを残す。
3. **日本語テキスト候補（`lang === 'jp'` または未指定）：**
   - `rankTier`：`スーパートレジャー` または `トレジャー` を含むテキストから判定。
   - `specialTag`：`でんせつ` または `まぼろし` を含むテキストから判定。
   - `category`：`〜ポケモン`（例：`/[ぁ-んァ-ヶー]+ポケモン/`）に一致するテキスト。
   - `name`：上記ノイズ・ラベルを除いた全角カタカナ 2 文字以上の最有力テキスト。
   - `moveName` / `specialMoveName`：`name`・`category`・`rankTier`・`specialTag` 以外の日本語テキストを Y 座標（上から下）順に並べ、1つ目を `moveName`、2つ目があれば `specialMoveName` の候補とする。
4. **英語テキスト候補（`lang === 'en'`）：**
   - 著作権表記（`Pokemon`, `Nintendo`, `Creatures`, `GAME FREAK`, `T-ARTS`, `MARV`, `MADE IN CHINA`）やラベル（`HP`, `ATK`, `DEF`, `SP.ATK`, `SP.DEF`）、数字・型番のみのテキストを除外。
   - 残った英字テキストを Y 座標（上から下）順に並べ、1つ目を `nameEn`、2つ目を `moveNameEn`、3つ目があれば `specialMoveNameEn` の候補とする。
5. **自動補完の連結：**
   - 抽出できた `nameEn` / `moveNameEn` を使って `lookupPokemonMeta` / `lookupMoveMeta` を呼び出し、`type1`, `type2`, `moveType`, `moveCategory`, `movePower` を `suggested` にセットする。
   - 抽出できた `pickCode` を使って `findPickImages(pickCode)` を呼び出し、`spriteFront`, `spriteBack` を `suggested` にセットする。

---

## 5. 実行・確認手順

1. `server/services/pokeMetaLookup.js` を作成し、`server/db/pokemonDb.js` と `server/index.js` を更新する。
2. 編集禁止ファイル（`src/`、`ocr_server/`、`server/public/admin.html` 等）が変更されていないことを確認する。
3. `npm run server` で Express サーバーを起動し、以下を確認した上でサーバーを終了し完了報告を行うこと：
   - 既存の SQLite DB がエラーなくマイグレーションされ、`GET /api/admin/pokemons` で既存レコードが消えずに新フィールド付きで返ること。
   - `POST /api/admin/lookup-meta` に `{"nameEn": "Cobalion", "moveNameEn": "Iron Head"}` を渡してタイプ・技分類・威力が返ること（またはオフライン環境でもクラッシュせず `null` が返ること）。
   - `GET /api/admin/pick-images/3-2-018` が `200 OK` で `{ pickCode: "3-2-018", front: ..., back: ... }` を返すこと。
   - `node server/db/testOcrSearch.js` が引き続き全件 PASS すること。
