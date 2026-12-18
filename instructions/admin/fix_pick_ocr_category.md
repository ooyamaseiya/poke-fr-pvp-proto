# 実装指示書：`pickOcrParser.js` の分類（`category`）判定の緩和と技名への混入防止

## 1. 目的と背景

`battle-app/server/services/pickOcrParser.js` の OCR 結果マッピングにおいて、「xxxポケモン」（例：漢字を含む分類や末尾に記号・余計な文字が付いた分類）が `category` として認識・除外されず、後続の `moveName`（通常技名）へ流れ込んでしまう問題が発生している。

「ポケモン」を含むテキストを `category`（分類）として確実に抽出・除外し、通常技名や特殊技名に混入しないようにする。

---

## 2. 変更対象ファイル

1. `battle-app/server/services/pickOcrParser.js`
2. `battle-app/server/services/testPickOcrParser.js`（テストケースの追加）

※ フロントエンド（`public/admin.html`, `public/admin.js`）、`ocr_server/app.py`、`routes/admin.js`、DB スキーマは **変更しない**。

---

## 3. 詳細仕様

### 3.1 `battle-app/server/services/pickOcrParser.js` の修正

ステップ 5「メタ情報（`rankTier`, `specialTag`, `category`）を抽出・除外」の `category` 判定ロジックを以下のように変更する。

#### 変更前（例）

```js
const catEntry = entries.find(
  (e) => !used.has(e) && /[ぁ-んァ-ヶー]+ポケモン$/.test(e.text.trim()),
);
```

#### 変更後

1. 正規表現を「ひらがな・カタカナ・漢字・末尾完全一致」に縛らず、**「`ポケモン` を含む」**（かつ既に `NOISE_RE` でコピーライト等は除外済みである前提）に緩和する。
2. 該当行が複数ある場合は、最初に見つかった行（または `ポケモン` で終わる行を優先）を採用する。
3. 採用した行を **`used.add(catEntry)`** して、後続の `jpCandidates`（`name`, `moveName`, `specialMoveName`）へ絶対に流れないようにする。
4. もし `category` が確定済みであっても、他にも `ポケモン` を含む未消費の行が残っていれば（例：二重検出など）、念のため `used` に追加して技名候補から除外する。

```js
// 例：実装イメージ
const categoryCandidates = entries.filter(
  (e) => !used.has(e) && /ポケモン/.test(e.text),
);
const catEntry =
  categoryCandidates.find((e) => /ポケモン\s*$/.test(e.text)) ||
  categoryCandidates[0] ||
  null;

const category = catEntry ? catEntry.text.trim() : "";
for (const e of categoryCandidates) {
  used.add(e);
}
```

※ コピーライト（`©2024 Pokémon.` 等）は前段の `NOISE_RE` で除外済みだが、念のためカタカナの `ポケモン` のみ対象とする（英語の `Pokemon` / `Pokémon` は `NOISE_RE` で処理される）。

---

### 3.2 `battle-app/server/services/testPickOcrParser.js` の追記

以下のパターンを追加して検証する。

1. **漢字混じりの分類**（例：`{ text: '雷光ポケモン', score: 0.95, lang: 'jp' }`）が `category` に入り、`moveName` に混入しないこと。
2. **末尾に余計な記号・空白が付いた分類**（例：`{ text: 'ほうようポケモン・', score: 0.92, lang: 'jp' }`）が `category` に入り、`moveName` に混入しないこと。
3. **既存のサーナイト実例（`2-1-009`）のテストが引き続きすべて PASS すること。**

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
- 管理画面 `/admin` で「xxxポケモン」が `category` 欄に入り、`moveName` 欄には正しい通常技名が入ること。
