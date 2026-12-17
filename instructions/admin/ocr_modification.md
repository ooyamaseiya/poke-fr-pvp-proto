# 実装指示書：管理者コンソール OCR パーサー（`pickOcrParser.js`）の消し込み型マッピング改善

## 1. 目的と背景

`battle-app/server/services/pickOcrParser.js` の `suggestFromTexts(texts)` において、OCR 自体は正しく読み取れているにもかかわらず、以下の不具合により管理画面（`/admin`）のフォーム入力欄へ誤った値が反映されている。

### 実際の不具合例（サーナイト `2-1-009`）

- **`SP.ATK` / `SP.DEF` が `142` / `131` ではなく `76` / `76` になる**
  - 原因：ラベル近傍探索のペナルティが `dy >= 0 ? dy : dy * 4` となっており、`dy < 0`（ラベルより**上**にある上段の数値）のとき距離が**負の値**になり、`dist < bestDist` で必ず選ばれてしまう。
- **`moveName` / `moveNameEn` にランク誤読（`ス-Ił-トレジ`）が入り、`specialMoveName` に `すばやさ` が入り、`Dazzling Gleam` が `specialMoveNameEn` に押し出される**
  - 原因：
    1. `ス-Ił-トレジ`（`スーパートレジャー` の低スコア誤読）が `rankTier` にもノイズ除外にも引っかからない。
    2. 固定ラベル `すばやさ` が除外されていない。
    3. `enCandidates` が `e.lang === 'en' && /[A-Za-z]/.test(e.text)` のみで判定されており、カタカナ混じりの誤読 `ス-Ił-トレジ` が英語候補に混入する。
    4. `routes/admin.js` のレスポンスで `nameEn` が返却されておらず、`admin.js` の「英語名」欄が空になる。
- **`gimmickType` が `テラスタル` 等に自動推定されない**
  - 原因：`specialMoveName`（例：`テラバースト`）や `specialMoveNameEn`（例：`Tera Blast`）からの連動推定がない。

---

## 2. 変更対象ファイル

以下の 2 ファイルを修正し、単体テスト 1 ファイルを追加する。

1. `battle-app/server/services/pickOcrParser.js`（メイン改修）
2. `battle-app/server/routes/admin.js`（`/analyze-pick` のレスポンスに `nameEn` と `gimmickType` を追加）
3. `battle-app/server/services/testPickOcrParser.js`（新規：今回のサーナイト実例を使った単体テスト）

※ フロントエンド（`public/admin.html`, `public/admin.js`）、`ocr_server/app.py`、DB スキーマ、バトルロジックは **変更しない**。

---

## 3. 詳細仕様

### 3.1 `battle-app/server/services/pickOcrParser.js` の改修

#### (1) 定数とヘルパーの整理

- コピーライト・定型ノイズ判定用正規表現を拡張する（日本語・英語両方から除外）：
  ```js
  const NOISE_RE =
    /©|pokemon|pokémon|nintendo|creatures|game ?freak|t-arts|marv|made ?in ?china|developed by/i;
  const FIXED_LABEL_RE = /^(すばやさ|speed)$/i;
  const EN_LABEL_RE = /^(hp|atk|def|sp\.?\s*atk|sp\.?\s*def)$/i;
  ```
- `STAT_LABELS` は長いラベル（`SP.ATK`, `SP.DEF`）を先に評価する：
  ```js
  const STAT_LABELS = [
    { key: "spAtk", re: /\bsp\.?\s*atk\b/i },
    { key: "spDef", re: /\bsp\.?\s*def\b/i },
    { key: "maxHp", re: /\bhp\b/i },
    { key: "atk", re: /(?<!sp\.?\s*)(?<!sp)\batk\b/i },
    { key: "def", re: /(?<!sp\.?\s*)(?<!sp)\bdef\b/i },
  ];
  ```
- 英語テキスト判定関数を追加（カタカナ・ひらがな・漢字を含む誤読を英語候補から確実に弾く）：
  ```js
  function isPureEnglishText(text) {
    const s = String(text || "").trim();
    if (s.length < 2) return false;
    if (/[\u3040-\u30ff\u4e00-\u9fff\u0142]/.test(s)) return false; // かな・漢字・誤読記号 ł を除外
    return /^[A-Za-z][A-Za-z0-9 .'\-]*$/.test(s);
  }
  ```
- ランク区分（`rankTier`）のあいまい判定関数を追加：
  - 既存 `db/pokemonMatcher.js` の `levenshteinDistance` または `calcTextSimilarity` を再利用してよい（外部パッケージは追加しない）。
  - `ス-Ił-トレジ` のような低スコア誤読も吸収するため、候補 `['スーパートレジャー', 'トレジャー']` と比較し、正規表現一致または類似度 `>= 0.40`（`スーパートレジャー` を優先）なら該当のランク名を返す。

#### (2) 重複統合（`dedupeEntries`）

`ocr_server` が `[jp]` と `[en]` で同一文字列・同一スコアの行を重複返却するため、最初に重複を 1 件にまとめる。

- 正規化キー（`text.trim().toLowerCase()` と `box` 中心座標がほぼ同じ、または `box` 空ならテキスト完全一致）で重複を統合する。
- 同じテキストが `jp` と `en` の両方にある場合は、`score` が高い方を残し、同点なら純英語／数値は `en`、それ以外は `jp` を残す。

#### (3) 消し込み型パイプライン（`suggestFromTexts` の処理順）

確定したもの・ノイズ・ラベルを `used = new Set()` へ追加し、後続ステップへ流れないようにする。

1. **重複統合**：`dedupeEntries(entries)` を実行。
2. **定型ノイズ・固定ラベルを除外**：
   - `NOISE_RE.test(e.text)` または `FIXED_LABEL_RE.test(e.text.trim())` に一致する行を `used` に入れる。
   - `すばやさ` は `speedLabelY`（あれば）を記録しておく。
3. **`pickCode` を抽出・除外**：
   - ハイフン誤読（`ー`, `−`, `–`, `—`）を `-` に正規化したうえで `/\b\d+-\d+-\d{2,3}\b/` に一致する行から `pickCode` を取得し、`used` に入れる。
4. **ステータス 5 能力を抽出・除外（重要バグ修正）**：
   - `STAT_LABELS` の各項目（`spAtk`, `spDef`, `maxHp`, `atk`, `def` の順）でラベル行 `labelEntries` を特定し、`used` に入れる。
   - まずラベルと同一行に数値があるか確認する。
   - なければ数値候補（2〜3桁、`10 <= n <= 500`）の `box` から探索する：
     - **`ny > ly`（必ずラベルより下）** のみ対象にする。
     - 距離式は **`const dist = Math.abs(nc.cx - lc.cx) + (nc.cy - lc.cy) * 0.5;`** とする（**負の距離を作らない**こと）。
     - すでに別ステータスに採用済みの数値エントリは `used` に入れて再利用しない（`76` が複数回拾われるのを防ぐ）。
   - `box` 座標が空（テストや一部モックデータ）の場合のフォールバック：
     - 全要素に `box` がない場合のみ、`HP / ATK / DEF` と `SP.ATK / SP.DEF` の出現順に従って未消費の 2〜3 桁数値を順番に割り当てる（例：今回のデータなら `139, 76, 76, 142, 131`）。
5. **メタ情報（`rankTier`, `specialTag`, `category`）を抽出・除外**：
   - `rankTier`：あいまい一致で `スーパートレジャー` / `トレジャー` を判定し、該当行を `used` に入れる。
   - `specialTag`：`/でんせつ|まぼろし/` に一致する行から抽出し、`used` に入れる。
   - `category`：`/[ぁ-んァ-ヶー]+ポケモン$/` に一致する行から抽出し、`used` に入れる。
6. **残った行から「英語名・技名」を分離して割り当て**：
   - `used` に含まれておらず、`score >= 0.70`（`score === 0` の手動テストデータ等を考慮するなら `score === 0 || score >= 0.70`）の行だけを対象にする。
   - **英語候補 `enCandidates`**：`isPureEnglishText(e.text)` が `true` の行を `cy` 昇順（`box` がない場合は元の出現順）で並べる。
     - `nameEn = enCandidates[0]?.text.trim() ?? ''`
     - `moveNameEn = enCandidates[1]?.text.trim() ?? ''`
     - `specialMoveNameEn = enCandidates[2]?.text.trim() ?? ''`
   - **日本語候補 `jpCandidates`**：`!isPureEnglishText(e.text)` かつ `/[\u3040-\u30ff\u4e00-\u9fff]/` を含み、`e.text.trim().length >= 2` の行を `cy` 昇順（`box` がない場合は元の出現順）で並べる。
     - `name = jpCandidates[0]?.text.trim() ?? ''`
     - `moveName = jpCandidates[1]?.text.trim() ?? ''`
     - `specialMoveName = jpCandidates[2]?.text.trim() ?? ''`
7. **`gimmickType` の自動推定**：
   - `specialMoveName` が `テラバースト` または `specialMoveNameEn` が `Tera Blast`（大文字小文字無視）なら `gimmickType = 'テラスタル'` を返す。
   - それ以外は `''`（または未設定）を返す。

#### (4) 返却オブジェクト

既存の全フィールドに加え、`gimmickType` を追加して返す：

```js
return {
  pickCode,
  maxHp: stats.maxHp,
  atk: stats.atk,
  def: stats.def,
  spAtk: stats.spAtk,
  spDef: stats.spDef,
  name,
  nameEn,
  moveName,
  moveNameEn,
  specialMoveName,
  specialMoveNameEn,
  rankTier,
  specialTag,
  category,
  gimmickType,
};
```

---

### 3.2 `battle-app/server/routes/admin.js` の改修

`/api/admin/analyze-pick` の `res.status(200).json({ suggested: { ... } })` に、不足している以下の 2 フィールドを追加する。

```js
nameEn: suggested.nameEn,
gimmickType: suggested.gimmickType || 'なし',
```

---

### 3.3 `battle-app/server/services/testPickOcrParser.js` の新規作成

`node:assert/strict` を使い、今回のサーナイト実例（`box` なしパターン・`box` ありパターンの両方）で以下を検証する。

1. `pickCode === '2-1-009'`
2. `name === 'サーナイト'`
3. `nameEn === 'Gardevoir'`
4. `rankTier === 'スーパートレジャー'`（`ス-Ił-トレジ` を吸収して除外）
5. `category === 'ほうようポケモン'`
6. `maxHp === 139`, `atk === 76`, `def === 76`, `spAtk === 142`, `spDef === 131`
7. `moveName === 'マジカルシャイン'`, `moveNameEn === 'Dazzling Gleam'`
8. `specialMoveName === 'テラバースト'`, `specialMoveNameEn === 'Tera Blast'`
9. `gimmickType === 'テラスタル'`
10. `すばやさ` や `ス-Ił-トレジ` が `name` / `moveName` / `moveNameEn` / `specialMoveName` / `specialMoveNameEn` のいずれにも混入しないこと。

---

## 4. 検証手順

完了前に以下を実行し、すべて PASS することを確認する。

```bash
cd battle-app
node server/services/testPickOcrParser.js
node server/db/testOcrSearch.js
node server/db/testDb.js
npm run build
```

## 5. 完了条件

- 上記のテストコマンドとビルドがエラーなく完了すること。
- 管理画面 `/admin` でサーナイトのピック画像を解析した際、`nameEn` / `rankTier` / `spAtk` / `spDef` / `moveName` / `moveNameEn` / `specialMoveName` / `specialMoveNameEn` / `gimmickType` がすべて正しく入力欄へ反映されること。
