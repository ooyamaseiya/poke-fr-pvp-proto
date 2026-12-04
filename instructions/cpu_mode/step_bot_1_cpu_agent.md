# 指示書：Step Bot-1 CPU思考モジュール（`server/cpuAgent.js`）の切り出し

あなたは Node.js バックエンドエンジニアです。
1端末でのオンライン対戦テスト（デバッグモード）および将来の AI 対戦モードの土台として、**CPU の行動決定（攻撃ポケモン選択・ひんし時の控え選択・CPUパーティ自動編成）を担う純粋関数モジュール `server/cpuAgent.js`** を実装してください。

## 0. 最重要ルール（スコープ厳守・既存機能保護）

すでに正常動作しているルーム管理 API・バトル計算エンジン・SQLite DB・フロントエンドを壊さないため、以下を厳守してください。

- **作成対象ファイル（2ファイルのみ）：**
  1. 【新規】`server/cpuAgent.js`（CPU 思考モジュール本体）
  2. 【新規】`server/testCpuAgent.js`（動作検証用の単体テストスクリプト）
- **編集禁止ファイル：** `server/index.js`、`server/services/roomManager.js`、`server/services/battleEngine.js`、`server/routes/rooms.js`、`server/db/` 配下、`src/` 配下、`ocr_server/` 配下、`package.json` は**一切編集しないでください**（ルーム管理への組み込みは次の Step Bot-2 で行います）。
- **新規パッケージのインストール禁止：** Node.js 標準機能のみを使用してください。
- **モジュール形式の統一：** 既存の `server/` 配下の形式（ESM または CJS）に必ず揃えてください。
- **副作用なし（純粋性）：** 引数で受け取った `room` や配列を破壊的に変更（mutate）しないこと。

---

## 1. `server/cpuAgent.js` の実装仕様

### ① 攻撃ポケモンの選択（`chooseAttackIndex(room, playerKey = 'P2', level = 'random')`）

ルーム状態（または `{ field, oppField }` を含むオブジェクト）を受け取り、攻撃させるポケモンのフィールドインデックス（`0`〜`2`）を返します。

- **入力の柔軟性：**
  - `room[playerKey]?.field`（`roomManager.js` の内部ルーム構造）または `room.players?.[playerKey]?.field`（シリアライズ済み構造）のどちらが渡されても安全にフィールド配列を取得できるようにする。
- **選択可能候補の抽出：**
  - `!p.isFainted && (p.fatigueTurns ?? 0) === 0` を満たすポケモンのインデックス配列 `candidates` を作る。
  - `candidates.length === 0` の場合：安全フォールバックとして `!p.isFainted` な先頭インデックスを返す。全員ひんし（または配列が空）なら `null` を返す。
- **レベル別の思考ロジック：**
  1. **`level === 'random'`（デフォルト・デバッグ用）：**
     - `candidates` からランダムに 1 つ選んで返す。
  2. **`level === 'normal'`（将来の AI 対戦用の基本ヒューリスティック）：**
     - 相手フィールドの生存ポケモン（取得できる場合）に対する簡易スコアを計算し、最もスコアが高い候補を選ぶ（同点時はランダム）。
     - スコア例：`(p.atk ?? 100) * 1.0 + (p.spd ?? 3) * 12 + (p.currentHp / Math.max(1, p.maxHp)) * 20`
  - 未知の `level` が渡された場合は `'random'` にフォールバックする。

### ② ひんし時の控え選択（`chooseBenchIndex(room, playerKey = 'P2', level = 'random')`）

控え配列（`bench`）から次に場へ出すポケモンのインデックスを返します。

- **入力の取得：** `room[playerKey]?.bench` または `room.players?.[playerKey]?.bench` から控え配列を取得する。
- 控えが空（`!Array.isArray(bench) || bench.length === 0`）なら `null` を返す。
- **レベル別の思考ロジック：**
  1. **`level === 'random'`（デフォルト）：**
     - `0` 〜 `bench.length - 1` からランダムに 1 つ選ぶ。
  2. **`level === 'normal'`：**
     - 控えの中で `(p.maxHp ?? 100) + (p.atk ?? 100)` が最も高いポケモンのインデックスを返す。

### ③ CPU パーティの自動編成（`pickCpuTeam(pool, count = 6)`）

SQLite のポケモン一覧（またはマスタ配列）を受け取り、CPU 用のパーティ配列（デフォルト 6 体）を返します。

- `pool` が空・配列でない場合は空配列 `[]` を返す。
- `pool.length >= count` の場合：元の配列を壊さずにシャッフル（Fisher-Yates 等）し、重複なしで先頭 `count` 体を返す。
- `pool.length < count` の場合：プール内のポケモンをランダムに選んで（重複許可で）必ず `count` 体揃えて返す。
- 返却する各ポケモンオブジェクトはシャローコピー（`{ ...p }`）とし、元データへの意図しない参照共有を防ぐこと。

---

## 2. `server/testCpuAgent.js` の作成（単体テスト）

`node server/testCpuAgent.js` を実行して、以下の全ケースを `assert` で検証するテストスクリプトを作成してください。

1. **`chooseAttackIndex`（`random`）：**
   - 1体がひんし、1体が疲労中（`fatigueTurns: 2`）、1体のみ元気な状態で、必ず元気な1体のインデックスを返すこと。
   - 3体すべてひんしのとき `null` を返すこと。
2. **`chooseAttackIndex`（`normal`）：**
   - 元気な候補の中から、`atk`・`spd` が最も高いポケモンを選ぶこと。
3. **`chooseBenchIndex`（`random` / `normal`）：**
   - 控えが 3 体あるとき有効なインデックス（`0〜2`）を返し、`normal` では最もステータス合計が高い控えを選ぶこと。
   - 控えが空のとき `null` を返すこと。
4. **`pickCpuTeam`：**
   - プールが 10 体のとき、重複なしで 6 体返ること（元配列が変更されていないことも確認）。
   - プールが 2 体しかないとき、重複許可で 6 体返ること。

---

## 3. 実行・確認手順

1. `server/cpuAgent.js` と `server/testCpuAgent.js` を作成する。
2. 編集禁止ファイル（`server/index.js`、`roomManager.js`、`battleEngine.js`、`src/` 等）が一切変更されていないことを確認する。
3. `node server/testCpuAgent.js` を実行し、全テストケースが PASS することを確認する。
4. 完了報告にて、エクスポートした関数一覧とテスト結果を簡潔に報告すること。
