# フロントエンドを SQLite（`/api/pokemons`）駆動にする実装プラン

## 1. 目的

- **現状**: フロントエンドは SQLite を直接読まず、DB から生成した**静的スナップショット** `src/data/pokemonMaster.js`（`POKEMON_MASTER` 配列）を import している。管理 UI で DB に追加してもフロントには反映されない。
- **目的**: フロントが**実行時に `GET /api/pokemons`（＝ SQLite 実データ）を読み**、DB 変更をセッション内で反映させる。SQLite を実行時データの単一情報源として使う（SQLite 管理ノウハウの蓄積）。

## 2. 現状の整理（調査まとめ）

### 2.1 データフロー（現状）

```
[管理 UI] ──POST /api/admin/pokemons──▶ [server] ──▶ SQLite (data/pokemon.sqlite)
                                                     │
                        ┌───────────────────────────┘
                        ▼（ビルド時に export-pokemon-master.mjs が生成）
              [src/data/pokemonMaster.js]  ← 静的 import
                        │
                        ▼
              [EntryScreen.jsx]  ポケモン選択グリッド・おまかせ選出
```

- `GET /api/pokemons` は**既に存在**（`server/index.js` が `getAllPokemons()` で SQLite 実データを返す）。
- **E2E モックサーバー**（`e2e/mocks/mockBattleServer.js`）も既に `GET /api/pokemons` を提供（`MOCK_POKEMONS` を返す）。
- フロントの `/api/pokemons` を叩く**経路（withBase・proxy）は `moveApi.js` が既に確立済み**。

### 2.2 `pokemonMaster.js` の consumer 一覧

| consumer | 用途 | 変更影響 |
|---|---|---|
| `src/components/EntryScreen.jsx` | `POKEMON_MASTER`（グリッド・選出）+ `TEAM_SIZE`/`LEAD_COUNT` | **変更対象**（配列を API 化） |
| `src/components/OnlineLobbyScreen.jsx` | `LEAD_COUNT` のみ | 軽微（定数 import の移動先変更） |
| `e2e/mocks/mockData.js` | `POKEMON_MASTER` → `MOCK_POKEMONS`/`MOCK_MOVES`（テスト固定データ） | **維持**（E2E の決定論的データ源） |
| `scripts/simulate-battles.mjs` | `POKEMON_MASTER`/`TEAM_SIZE`/`LEAD_COUNT`（CLI 対戦シミュレーション） | **維持** |
| `scripts/export-pokemon-master.mjs` | 上記ファイルの生成元 | **維持**（役割が「E2E・シミュ用スナップショット生成」へ変化） |

### 2.3 バトル画面は既に DB 由来

- `OnlineBattleScreen.jsx` は `initialRoomState`（＝サーバーの room 状態、SQLite 由来）からポケモンを取得する。**静的マスタを参照しない**。
- ∴ 変更対象は **`EntryScreen`（チーム登録画面）のみ**。ロビー（`OnlineLobbyScreen`）も `LEAD_COUNT` 定数以外ではマスタ配列を使わない。

### 2.4 模倣すべき既存パターン

- `src/utils/moveApi.js`：`/api/moves` を**1 回だけ fetch → モジュールキャッシュ**（`inFlight` 重複防止、失敗時は `[]`）。
- `OnlineBattleScreen.jsx` の `useEffect(() => { loadMoveMaster(); }, [])` が呼び出し方の型。

## 3. 目標アーキテクチャ

```
[管理 UI] ──▶ [server] ──▶ SQLite
                       │
                       ▼  GET /api/pokemons （実行時）
[EntryScreen.jsx] ◀── pokemonApi.js（/api/pokemons を 1 回 fetch → キャッシュ）
```

- フロントは `POKEMON_MASTER` 静的配列を import **しない**。
- `pokemonApi.js`（`moveApi.js` と同型）で `GET /api/pokemons` を 1 回取得し、セッション内でキャッシュ。
- 静的 `pokemonMaster.js` は **E2E・シミュレーションの固定データ源**として残す（フロントからは切り離す）。

## 4. 変更詳細（ファイル別）

### 4.1 新規 `battle-app/src/utils/pokemonApi.js`

`moveApi.js` と同じ構造。

```js
// ポケモンマスタ取得・キャッシュ：/api/pokemons を 1 回だけ取得してキャッシュ。
// オフライン・DB 未登録は空配列を返し、呼び出し側（EntryScreen）は UI 側でフォールバック
import { withBase } from "./basePath.js";

let cache = null;
let inFlight = null;

export async function loadPokemonMaster() {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const res = await fetch(withBase("/api/pokemons"));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      cache = Array.isArray(data) ? data : [];
    } catch (e) {
      cache = [];
    } finally {
      inFlight = null;
    }
    return cache;
  })();
  return inFlight;
}

export function getPokemonMaster() {
  return Array.isArray(cache) ? cache : [];
}
```

### 4.2 `battle-app/src/components/EntryScreen.jsx`（主変更）

1. **import 変更**
   - `POKEMON_MASTER` の import を**削除**。
   - `import { TEAM_SIZE, LEAD_COUNT } from "../data/pokemonMaster.js";`（定数のみ）を維持（※ 4.4 の定数方針に準じる）。
   - `import { loadPokemonMaster } from "../utils/pokemonApi.js";` を追加。

2. **モジュールレベルの `const MASTER = POKEMON_MASTER.map(...)` を削除**、コンポーネント内の state へ置換：
   ```js
   const [master, setMaster] = useState([]);
   const [isMasterLoading, setMasterLoading] = useState(true);
   ```

3. **読み込み effect**（`moveApi` 呼び出しの型に合わせる）：
   ```js
   useEffect(() => {
     let cancelled = false;
     loadPokemonMaster().then((rows) => {
       if (cancelled) return;
       // マスタ・API 由来の sprites はルート相対パスなので、表示用 URL へ一括解決
       setMaster(
         rows.map((p) => ({
           ...p,
           sprites: {
             front: resolvePickUrl(p.sprites?.front ?? ""),
             back: resolvePickUrl(p.sprites?.back ?? ""),
           },
         })),
       );
       setMasterLoading(false);
     });
     return () => {
       cancelled = true;
     };
   }, []);
   ```

4. **`randomSelect`**：`MASTER` → `master`（state）。
   ```js
   const randomSelect = () => {
     const shuffled = [...master].sort(() => Math.random() - 0.5);
     setTeam(shuffled.slice(0, Math.min(TEAM_SIZE, shuffled.length)));
   };
   ```

5. **`handleCameraCapture`**：`MASTER.find(...)` → `master.find(...)`。
   - 注：`handleCameraCapture` はコンポーネント内の非メモ化関数なので `master` state を閉包できる。
   - マスタに無いポケモン用のフォールバック（`result.pokemon` を直接採用）は**現状通り維持**。
   - ∴ 管理 UI で直前に登録したポケモンは `/api/pokemons` に含まれるため `master.find(...)` で命中する（目的の挙動）。

6. **グリッドの読み込み中・空状態の描画**：
   ```jsx
   <div className="pokemon-grid">
     {isMasterLoading ? (
       <p className="pokemon-grid-loading">{t("entry.loading")}</p>
     ) : master.length === 0 ? (
       <p className="pokemon-grid-empty">{t("entry.empty")}</p>
     ) : (
       master.map((p) => (
         <button
           key={p.id}
           className="pokemon-card"
           onClick={() => addPokemon(p)}
           disabled={isComplete || isAlreadyInTeam(team, p)}
           aria-label={t("entry.cardAddAria", { name: p.name })}
         >
           <img className="pixel-img pokemon-img" src={p.sprites.front} alt={p.name} />
           <span className="pokemon-name">{p.name}</span>
           <span className="pokemon-meta">
             HP {p.maxHp}{" "}
             <span className="speed-arrows" aria-label={t("entry.speedAria", { spd: p.spd })}>
               {"▲".repeat(p.spd)}
             </span>
           </span>
         </button>
       ))
     )}
   </div>
   ```
   - ロディング中は「おまかせ選出」ボタンを `disabled` にすると安全（空配列から `slice` しても無害だが UX 的に無効化）。

### 4.3 `battle-app/src/components/OnlineLobbyScreen.jsx`

- `import { LEAD_COUNT } from "../data/pokemonMaster.js";` → 4.4 の定数方針に合わせて import 先を変更（値自体は不変）。

### 4.4 定数 `TEAM_SIZE` / `LEAD_COUNT` の扱い（要判断）

- `pokemonMaster.js` は**生成ファイル**（`export-pokemon-master.mjs` が `TEAM_SIZE=6`/`LEAD_COUNT=3` を出力）。
- **第一推薦（最小変更）**: 定数は `pokemonMaster.js` に残し、フロントは「配列を API で取得し、定数だけ生成ファイルから import」する。新規ファイルを増やさない。
- **代替（整理強化）**: `src/data/constants.js` に `TEAM_SIZE`/`LEAD_COUNT` を集約し、`export-pokemon-master.mjs` は配列のみ出力、E2E・シミュレーションも `constants.js` を import する（定数の単一情報源化）。変更量は増えるが「生成ファイルに定数を載せない」方が責務が整理される。
- 方針を 1 つに決め、`EntryScreen` / `OnlineLobbyScreen` / `mockData.js` / `simulate-battles.mjs` を一斉に揃える。

### 4.5 E2E・シミュレーション（維持 + 軽微）

- `e2e/mocks/mockData.js`：**変更不要**。`POKEMON_MASTER`（静的スナップショット）を固定データとして使い続ける（E2E は決定論的に）。
- `scripts/simulate-battles.mjs`：**変更不要**（CLI 用のスナップショット読取）。
- `mockBattleServer.js`：`GET /api/pokemons` は既に `MOCK_POKEMONS` を返すので**動作不要**。
  - （任意）「動的データ反映」を E2E で証明したい場合：`mockConfig.pokemonsResponse`（`movesResponse` と同型）を追加し、静的マスタに**存在しない**ポケモンを含むカスタム列を差し込んでグリッド反映を検証する spec を追加する。

### 4.6 `scripts/export-pokemon-master.mjs` の役割変化（コード変更は不要）

- 従来「フロントのデータ源」→ 今後「**E2E・シミュ用のスナップショット生成**」。
- スクリプト本体は DB 読取のままなので**変更不要**。ファイル先頭コメントの用途記述を「E2E・シミュレーション用」と整合させる（任意）。

## 5. フォールバック・エッジケース

| 场景 | 挙動 |
|---|---|
| `GET /api/pokemons` 失敗（オフライン・5xx） | `pokemonApi` が `[]` を返す → グリッドは `entry.empty` 表示。`randomSelect` は空で無害。 |
| DB が空（シード未適用） | 同上。`INITIAL_POKEMONS` はサーバー起動時に自動シードされるため通常は空にならない。 |
| 読み込み中 | `isMasterLoading` でロギング表示。ボタンは無効。 |
| セッション内で管理 UI が後から登録 | モジュールキャッシュは**セッション内 1 回**なので、リロードまで反映されない（`moveApi` と同様の既知制約）。ライブ反映が必要なら再 fetch 戦略を別途検討。 |
| カメラ認識でマスタ未登録ポケモン | 既存フォールバック（`result.pokemon` 直接採用）を維持。新規登録ポケモンは API に含まれるため通常は `master.find` 命中。 |

## 6. E2E・テストへの影響

- **順序依存**: `online-battle.spec.js`（「先頭はラプラス」）や `online-tiebreak.spec.js`（「idx0 と idx2 を選ぶ」）はカード順＝`POKEMON_MASTER` 順を前提にしている。モックの返す列は `MOCK_POKEMONS = POKEMON_MASTER`（同一順）なので**順序は不変**。
- **待機**: グリッドが非同期で出現するようになるため、カード操作前に `.pokemon-card` の表示待ち（Playwright の auto-wait で大半は吸収される。安定性重視なら明示 `expect(...).toBeVisible()` を追加）。
- **新 spec（任意）**: 4.5 の `pokemonsResponse` を用い、静的マスタに無いポケモンがグリッドに出ることを検証し「DB 駆動化」を E2E で証明。

## 7. SQLite データライフサイクル（ノウハウ蓄積）

- **単一情報源**: 実行時は SQLite（`data/pokemon.sqlite`）。フロントは `GET /api/pokemons` 経由のみ。
- **シード**: `server/db/pokemonDb.js` の `initDb()` が空 DB を `INITIAL_POKEMONS`/`INITIAL_MOVES` で自動シード（コンテナ初回起動含む）。
- **マイグレーション**: `initDb()` 内の `PRAGMA table_info` + `ALTER TABLE` による安全カラム追加。
- **CRUD**: 管理 API（`/api/admin/pokemons`）が SQLite を直接更新。
- **スナップショット**: E2E・シミュのみ `export-pokemon-master.mjs` で静的ファイル化（`npm run export:pokemon`）。
- ∴ 「DB を触る」運用（追加・修正・削除）がすべて SQLite 側に行き、フロントは常に最新を読む。

## 8. 検証手順

1. `npm run build`（ビルド成功）
2. `node server/db/testDb.js` / `node server/db/testOcrSearch.js`（サーバー側不変）
3. `npm run test:e2e`（モック経由。グリッド反映・順序・待機を確認）
4. **本番手動**: `docker compose up -d` → 管理 UI で新規登録 → 同一セッションでフロントのエントリー画面に新ポケモンが出ることを確認（リロード不要）。
5. `npm run simulate`（`simulate-battles.mjs` が静的スナップショットで動くことを確認）

## 9. リスク・ロールバック

- **リスク**: 非同期化による UI の読み込み遅延・順序依存テストの不安定・セッション内キャッシュの stale。
- **緩和**: `moveApi` と同一パターンに揃えることで挙動を予測可能に。E2E 待ちを明示化。
- **ロールバック**: `EntryScreen.jsx` を静的 import へ戻し `pokemonApi.js` を削除するだけで復帰可能（サーバー・E2E は変更不要）。

## 10. 実装チェックリスト

- [ ] `src/utils/pokemonApi.js` を新設（`moveApi.js` 同型）
- [ ] `EntryScreen.jsx`：`POKEMON_MASTER` import 削除、state 化、`useEffect` 読み込み、ロギング/空状態描画、`randomSelect`/`handleCameraCapture` を `master` 化
- [ ] `OnlineLobbyScreen.jsx`：`LEAD_COUNT` import 先を 4.4 方針に合わせ
- [ ] 4.4 の定数方針を確定し、`mockData.js`/`simulate-battles.mjs` を整合
- [ ] i18n キー `entry.loading` / `entry.empty` を追加
- [ ] E2E のカード待機を明示（必要なら新 spec：動的反映検証）
- [ ] `export-pokemon-master.mjs` の用途コメントを整合（任意）
- [ ] 検証（build / 単体 / E2E / 本番手動 / simulate）を全実行
