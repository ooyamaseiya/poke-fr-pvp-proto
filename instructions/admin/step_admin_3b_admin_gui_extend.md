# 指示書：Step Admin-3b 管理者コンソール（`/admin`）GUI の拡張

あなたはフロントエンドエンジニアです。
Step Admin-3a で拡張したバックエンド API・DB スキーマに対応するため、`server/public/admin.html` をアップデートし、**全性能項目の入力・編集、PokeAPI 自動補完ボタン、`public/picks/` 前後画像の自動検出＆アップロード機能**を備えた管理者コンソールへ拡張してください。

## 0. 最重要ルール（スコープ厳守・既存機能保護）

すでに動作確認済みのバックエンド・DB・ゲーム画面・OCR サーバーを壊さないため、以下を厳守してください。

- **編集対象ファイル：** `server/public/admin.html` のみ（CSS・JS が別ファイルに分離されている場合のみ、`server/public/` 配下の該当ファイルも編集可）。
- **編集禁止ファイル：** `src/` 配下、`server/index.js`、`server/db/` 配下、`server/services/` 配下、`ocr_server/` 配下、`vite.config.js`、`package.json` は**一切編集しないでください**。
- **単一ファイル・依存なし：** 外部 CDN ライブラリは追加せず、素の HTML / CSS / JavaScript（`fetch` API）で完結させてください。
- **既存操作の維持：** 新規登録・既存編集（一覧からフォームへ読み込み）・削除・検索・OCR 自動取得・フォームリセットの各機能はすべて維持してください。

---

## 1. フォーム構成（左カラム）の拡張仕様

入力項目が増えるため、見やすく入力しやすいよう **5 つのセクション（カードまたは `<fieldset>`）** に整理してください。

### セクション ①：正立画像からスペック自動取得（既存機能の拡張）

- 正立画像ファイル選択 ＋「スペックを自動取得」ボタン（`POST /api/admin/analyze-pick`）。
- レスポンスの `suggested` に含まれる **全拡張フィールド**（`pickCode`, `name`, `nameEn`, `maxHp`, `atk`, `def`, `spAtk`, `spDef`, `spd`, `type1`, `type2`, `moveName`, `moveNameEn`, `moveType`, `moveCategory`, `movePower`, `specialMoveName`, `specialMoveNameEn`, `rankTier`, `specialTag`, `category`, `spriteFront`, `spriteBack`）をフォームへ自動反映する。
- OCR の生テキスト一覧（`[jp]` / `[en]` タグ・スコア付き）も引き続き確認できるように表示する。

### セクション ②：基本・識別情報

| ラベル                  | 入力種別       | 備考                                                               |
| :---------------------- | :------------- | :----------------------------------------------------------------- |
| ID                      | `text`         | 空欄時は新規 ID 自動生成（編集時は読み取り専用または既存 ID 保持） |
| ピック番号 (`pickCode`) | `text`         | 例：`3-2-018`（前後画像の自動検出キーとして使用）                  |
| ポケモン名 (`name`)     | `text`（必須） | 例：`コバルオン`                                                   |
| 英語名 (`nameEn`)       | `text`         | 例：`Cobalion`（PokeAPI 補完に使用）                               |
| グレード (`grade`)      | `select`       | 空 / `1`〜`5`（★〜★★★★★）                                          |
| ランク区分 (`rankTier`) | `select`       | 空 / `スーパートレジャー` / `トレジャー` / `通常`                  |
| 特殊タグ (`specialTag`) | `text`         | 例：`でんせつ` / `まぼろし`（`<datalist>` 候補があると便利）       |
| 分類 (`category`)       | `text`         | 例：`てっしんポケモン`                                             |

### セクション ③：ステータス（5能力＋すばやさ）

横並び（2〜3列グリッド）でコンパクトに配置してください。

- `HP (maxHp)`：`number`（必須、例：`165`）
- `ATK (atk)`：`number`（任意、例：`104`）
- `DEF (def)`：`number`（任意、例：`146`）
- `SP.ATK (spAtk)`：`number`（任意、例：`104`）
- `SP.DEF (spDef)`：`number`（任意、例：`84`）
- `すばやさ (spd)`：`select` または `number`（`1`〜`5`、デフォルト `3`）

### セクション ④：タイプ・技・ギミック（＋PokeAPI 自動補完ボタン）

- **「英語名からタイプ・技を自動補完」ボタンを配置：**
  - クリック時に現在の `nameEn` と `moveNameEn` を `POST /api/admin/lookup-meta` へ送信する。
  - 返却された `pokemonMeta`（`type1`, `type2`）と `moveMeta`（`moveType`, `moveCategory`, `movePower`）をフォームへ反映し、結果メッセージ（例：「タイプ・技スペックを補完しました」「該当データが見つかりませんでした」）を表示する。
- **入力項目：**
  - `タイプ1 (type1)` / `タイプ2 (type2)`：`select`（空 ＋ 18タイプ：`ノーマル`, `ほのお`, `みず`, `でんき`, `くさ`, `こおり`, `かくとう`, `どく`, `じめん`, `ひこう`, `エスパー`, `むし`, `いわ`, `ゴースト`, `ドラゴン`, `あく`, `はがね`, `フェアリー`）
  - `通常技名 (moveName)`：`text`（例：`アイアンヘッド`）
  - `通常技英語名 (moveNameEn)`：`text`（例：`Iron Head`）
  - `技タイプ (moveType)`：`select`（空 ＋ 18タイプ）
  - `技分類 (moveCategory)`：`select`（空 / `物理` / `特殊` / `変化`）
  - `技威力 (movePower)`：`number`（例：`80`）
  - `ギミック種別 (gimmickType)`：`select`（`なし` / `Zワザ` / `テラスタル` / `ダイマックス` / `メガシンカ`）
  - `特殊技名 (specialMoveName)`：`text`（例：`ちょうぜつらせんれんげき`）
  - `特殊技英語名 (specialMoveNameEn)`：`text`（例：`Corkscrew Crash`）

### セクション ⑤：前後画像（`public/picks/` 自動検出＆アップロード）

- **自動検出ボタン：**
  - 「ピック番号から画像を自動検出」ボタンを配置（また、`pickCode` 入力欄の `blur` 時にも任意で自動実行すると快適）。
  - `GET /api/admin/pick-images/${encodeURIComponent(pickCode)}` を呼び出し、`front` / `back` が見つかったらそれぞれの URL 入力欄とプレビュー画像へ反映する。
- **前姿 (`front`)・後ろ姿 (`back`) の 2 カラム UI：**
  - それぞれに以下を配置する：
    1. **サムネイルプレビュー**（`96x96` 程度、未設定時は「未設定」プレースホルダー表示。キャッシュ対策としてアップロード直後は `?t=${Date.now()}` をプレビュー `src` に付与すると即時反映される）
    2. **画像アップロード入力**（`<input type="file" accept="image/*">` ＋「アップロード」ボタン、またはファイル選択と同時に自動アップロード）
       - `pickCode` が空の場合は「先にピック番号を入力してください」と案内する。
       - `FormData` に `image` を詰めて `POST /api/admin/pick-images/${encodeURIComponent(pickCode)}/${side}` へ送信し、返却された `url` を URL 入力欄とプレビューへ反映する。
    3. **画像 URL 入力欄**（`spriteFront` / `spriteBack`：自動検出・アップロード結果が入り、手動入力・クリアも可能）

---

## 2. 保存処理（`POST /api/admin/pokemons`）の更新

- 「DB に登録 / 更新」ボタン押下時、上記全フィールドを JSON で `POST /api/admin/pokemons` へ送信する。
- 数値項目（`atk`, `def`, `spAtk`, `spDef`, `movePower`, `grade`）は空欄のとき `null`、入力があるとき `Number(...)` として送信する。
- 保存成功後、一覧を再読み込みしてトーストまたはステータスメッセージで成功を通知する。

---

## 3. 登録済みポケモン一覧（右カラム）の拡張仕様

- **リアルタイム絞り込み検索：**
  - `name`, `nameEn`, `pickCode`, `id`, `type1`, `type2`, `moveName` のいずれかに部分一致するレコードを絞り込めるようにする。
- **各行（またはカード）の表示内容：**
  - 前姿サムネイル（`sprites.front` があれば小さく表示、なければ簡易枠）
  - **ピック番号**（あればバッジ表示）＋ **ポケモン名**（`nameEn` があれば併記）＋ **グレード（★）**
  - **タイプバッジ**（`type1` / `type2`）
  - **ステータス要約**（例：`HP 165 / ATK 104 / DEF 146 / SA 104 / SD 84 / SPD 4`、未設定項目は `-`）
  - **技名**（`moveName`、あれば `moveType` / `moveCategory` / `movePower`）
  - 「編集」「削除」ボタン（編集クリック時は全拡張フィールドと前後画像プレビューを左フォームへ復元し、フォーム上部へスムーズスクロールする）

---

## 4. 実行・確認手順

1. `server/public/admin.html` を上記仕様で更新する。
2. 編集禁止ファイル（`src/`、`server/index.js`、`server/db/`、`server/services/`、`ocr_server/` 等）が一切変更されていないことを確認する。
3. `npm run server` を起動し、`http://localhost:3001/admin` が HTTP `200 OK` で正常に配信され、HTML/JS に明らかな構文エラーがないことを確認した上でサーバーを終了し、完了報告を行うこと。
