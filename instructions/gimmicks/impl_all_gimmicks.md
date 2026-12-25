# ギミック別スプライト自動生成・バトル差し替え・ミニゲーム拡張 実装指示書

## 1. 背景と要件

現在、以下の仕組みでギミックが実装されている：

- **画像差し替え**: メガシンカ向けの画像（例: `battle-app/public/picks/2-5-007_mega_front.png`）のみがルートディレクトリの `build_mega_sprites.py` によって手動で試験生成され、メガシンカ選択時のみ画像が差し替わる。
- **ミニゲーム**: `GimmickTimingModal`（Zパワー チューニング）が全ギミック共通で呼ばれている。

本要件では、これを拡張して以下を実現する：

1. **スプライト自動生成とバトル差し替え**:
   - ポケモン登録時に、選択された `gimmick_type` に応じて画像を自動生成し、バトル中にその画像へ差し替える。
   - **対象**: `メガシンカ` / `ダイマックス` / `テラスタル` の3種類。
   - **対象外**: `Zワザ` は本編同様に技の単発強化（一時的な高火力攻撃）でありポケモン自身の姿は変わらないため、画像生成・スプライト差し替えは行わず、通常スプライトのままカットインと技エフェクトで演出する。
2. **ギミック別ミニゲームの差し替え基盤**:
   - `メガシンカ` / `ダイマックス` / `テラスタル` / `Zワザ` ごとに個別のミニゲームを割り当てられる構造にする。
   - **現時点の実装**: 4種類すべてに既存の `GimmickTimingModal`（Zワザと同じミニゲーム）を割り当てておき、今後コンポーネント単位で差し替えられるようにする。

> **注記**: `.repomixignore` により `server/` 配下とルート直下の `build_mega_sprites.py` は現在の解析対象外となっているため、サーバー側・Python側の実装時は該当ファイルの既存構造を確認しながら進めること。

---

## 2. 全体設計

### 2.1 画像ファイル命名規則

`battle-app/public/picks/` 配下に以下の命名規則で保存する。

| `gimmick_type` | front 画像                 | back 画像                 | 画像生成・差し替え             |
| :------------- | :------------------------- | :------------------------ | :----------------------------- |
| `メガシンカ`   | `{pick_id}_mega_front.png` | `{pick_id}_mega_back.png` | あり                           |
| `ダイマックス` | `{pick_id}_dmax_front.png` | `{pick_id}_dmax_back.png` | あり                           |
| `テラスタル`   | `{pick_id}_tera_front.png` | `{pick_id}_tera_back.png` | あり                           |
| `Zワザ`        | なし                       | なし                      | **なし**（通常スプライト維持） |
| `なし`         | なし                       | なし                      | なし                           |

### 2.2 DB・マスターデータのフィールド設計

SQLite の `pokemons` テーブルに汎用カラムを追加する（既存の `mega_sprite_front` / `mega_sprite_back` は互換のため残す）。

- **SQLite 追加カラム**:
  - `gimmick_sprite_front TEXT`
  - `gimmick_sprite_back TEXT`
- **JS側データ構造（`pokemonMaster.js` および API レスポンス）**:
  ```js
  {
    // ...既存フィールド
    gimmickType: "テラスタル", // "メガシンカ" | "ダイマックス" | "テラスタル" | "Zワザ" | "なし"
    sprites: {
      front: "/picks/3-2-017_front.png",
      back: "/picks/3-2-017_back.png",
    },
    gimmickSprites: {
      front: "/picks/3-2-017_tera_front.png",
      back: "/picks/3-2-017_tera_back.png",
    }, // Zワザ・なし の場合は null
    megaForm: { /* メガシンカ時のみ既存通り保持 */ }
  }
  ```

### 2.3 ギミック別ミニゲームのディスパッチ設計

`OnlineBattleScreen.jsx` が `GimmickTimingModal` を直接参照するのではなく、ルーター（ラッパー）コンポーネント `GimmickMiniGameModal.jsx` を経由して `gimmickType` ごとにコンポーネントを切り替える。

- **現時点のマッピング**:
  ```js
  const GIMMICK_MINIGAME_MAP = {
    メガシンカ: GimmickTimingModal,
    ダイマックス: GimmickTimingModal,
    テラスタル: GimmickTimingModal,
    Zワザ: GimmickTimingModal,
  };
  ```
- **共通 Props インターフェース**（今後個別ミニゲームを作る際もこれを遵守する）:
  - `isOpen: boolean`
  - `gimmickType: string`（タイトル表示や演出の分岐に使用可能）
  - `onComplete: ({ rank, label, multiplier }) => void`

---

## 3. 実装ステップ

### Step 1: スプライト生成スクリプトの汎用化（Python側）

**対象**: ルートディレクトリの `build_mega_sprites.py`（または新規 `build_gimmick_sprites.py`）

1. コマンドライン引数を受け取れるように改修する。
   - `--pick-id`（例: `2-5-007`）
   - `--gimmick-type`（`mega` / `dmax` / `tera` または日本語名 `メガシンカ` / `ダイマックス` / `テラスタル`）
   - `--input-front` / `--input-back`（未指定時は `battle-app/public/picks/{pick_id}_{front|back}.png`）
   - `--output-dir`（未指定時は `battle-app/public/picks/`）
2. `gimmick_type` に応じた画像エフェクト処理を分岐実装する。
   - `メガシンカ`: 既存の処理を維持（発光・オーラ・輪郭強調など）。
   - `ダイマックス`: 赤黒い雲/オーラ・サイズ感の強調・彩度/コントラスト調整など。
   - `テラスタル`: 結晶/宝石風のハイライト・オーバーレイ・きらめきエフェクトなど。
   - `Zワザ` / `なし` が渡された場合は何も生成せず正常終了（終了コード `0`）する。
3. 出力ファイル名を `{pick_id}_{suffix}_front.png` および `{pick_id}_{suffix}_back.png` とする。
4. 正常終了時に生成したファイルパスを標準出力（JSON推奨）で返し、エラー時は非0の終了コードで終了させる。

### Step 2: サーバー側（SQLite・ポケモン登録API・ルーム制御）の改修

**対象**: `server/` 配下の DB スキーマ定義・マイグレーション・ポケモン登録/更新API・ルーム制御

1. **DBスキーマ更新**:
   - `pokemons` テーブルに `gimmick_sprite_front TEXT`、`gimmick_sprite_back TEXT` カラムを追加する。
2. **登録・更新APIへの自動生成フック組み込み**:
   - ポケモン登録（POST）または更新（PUT/PATCH）時に `gimmick_type` を判定する。
   - `gimmick_type` が `メガシンカ` / `ダイマックス` / `テラスタル` の場合、Node.js の `child_process.execFile`（シェルインジェクション防止のため `exec` ではなく `execFile` を使用）で Step 1 の Python スクリプトを呼び出す。
   - `Zワザ` / `なし` の場合はスクリプトを実行せず、`gimmick_sprite_front` / `gimmick_sprite_back` を `null`（または空文字）にする。
   - 生成成功後、DB の `gimmick_sprite_front` / `gimmick_sprite_back` に `/picks/{pick_id}_{suffix}_{front|back}.png` を保存する。
   - **メガシンカ互換**: `gimmick_type === "メガシンカ"` の場合は既存の `mega_sprite_front` / `mega_sprite_back` にも同じパスを保存しておく。
   - **エラーハンドリング**: スクリプト実行が失敗しても登録処理全体がクラッシュしないようにログ出力し、`gimmick_sprite_*` は空文字または `null` で保存して警告を返す。
3. **既存バトルサーバーの変身ロジック更新**:
   - ターン解決時（ギミック使用時）に、`メガシンカ` / `ダイマックス` / `テラスタル` かつ `gimmickSprites` が存在する場合に `didGimmickTransform: true`（メガシンカ時は既存 `didMegaEvolve: true` も維持）を立て、攻撃者フィールドのスプライトを `gimmickSprites` に差し替える処理を追加する。
   - `Zワザ` の場合は `didGimmickTransform: false` のままとする。

### Step 3: マスターエクスポートスクリプトの更新

**対象**: `battle-app/scripts/export-pokemon-master.mjs`

1. `entries` 生成箇所で、`gimmick_sprite_front` / `gimmick_sprite_back` を読み込む。
2. 値が空の場合で `mega_sprite_front` / `mega_sprite_back` があればフォールバックとして参照する。
3. いずれかが存在すれば `gimmickSprites: { front, back }` を、存在しなければ `gimmickSprites: null` を `pokemonMaster.js` に出力する。
4. 修正後、`npm run export:pokemon` を実行して `src/data/pokemonMaster.js` を再生成する。

### Step 4: ギミック別ミニゲーム・ラッパーの新規作成

**対象**: `battle-app/src/components/battle/GimmickMiniGameModal.jsx`（新規作成）

1. `gimmickType` に応じてミニゲームコンポーネントを切り替えるラッパーを作成する。

   ```jsx
   import GimmickTimingModal from "./GimmickTimingModal.jsx";

   const GIMMICK_MINIGAME_MAP = {
     メガシンカ: GimmickTimingModal,
     ダイマックス: GimmickTimingModal,
     テラスタル: GimmickTimingModal,
     Zワザ: GimmickTimingModal,
   };

   export default function GimmickMiniGameModal({
     isOpen,
     gimmickType,
     onComplete,
   }) {
     if (!isOpen) return null;
     const MiniGameComponent =
       GIMMICK_MINIGAME_MAP[gimmickType] || GimmickTimingModal;
     return (
       <MiniGameComponent
         isOpen={isOpen}
         gimmickType={gimmickType}
         onComplete={onComplete}
       />
     );
   }
   ```

2. 今後、メガシンカ用・ダイマックス用・テラスタル用のミニゲームを個別実装する際は、それぞれ独立したコンポーネントを作成し、`GIMMICK_MINIGAME_MAP` の該当エントリを差し替えるだけで対応できる。

### Step 5: フロントエンドのパス正規化・プリロード・ミニゲーム連携

**対象**: `battle-app/src/utils/roomApi.js`, `battle-app/src/components/OnlineBattleScreen.jsx`

1. **`src/utils/roomApi.js`**:
   - `normalizeState(state)` 内で、`p.megaForm?.sprites` と同様に `p.gimmickSprites` にも `withBase()` を適用する。
   ```js
   if (p?.gimmickSprites) {
     p.gimmickSprites = {
       front: withBase(p.gimmickSprites.front),
       back: withBase(p.gimmickSprites.back),
     };
   }
   ```
2. **`src/components/OnlineBattleScreen.jsx`**:
   - プリロード処理（`loadedMegaUrlsRef` の `useEffect`）を拡張し、`p.megaForm?.sprites` に加えて `p.gimmickSprites?.front` / `p.gimmickSprites?.back` も事前読み込みする。
   - `playTurnResultSequence` 内で `didGimmickTransform: !!atk.didGimmickTransform` を `baseAnim` に渡す。
   - `GimmickTimingModal` の代わりに Step 4 の `GimmickMiniGameModal` をレンダリングし、`gimmickType={timingTarget !== null ? displayMyField[timingTarget]?.gimmickType : ""}` を渡す。

### Step 6: バトルロジック・アニメーションの汎用化

**対象**: `battle-app/src/utils/battleLogic.js`, `battle-app/src/utils/battleAnimation.js`

1. **`src/utils/battleLogic.js`**:
   - `applyGimmickForm(pokemon)` ヘルパー関数を追加する。
     - `gimmickType === "メガシンカ"` の場合は既存の `applyMegaEvolution(pokemon)` を呼び出す。
     - `gimmickType === "ダイマックス"` または `"テラスタル"` の場合、`pokemon.gimmickSprites` が存在すれば `sprites` を差し替え、`isGimmickTransformed: true` を付与した新オブジェクトを返す（`maxHp` 等の元オブジェクトは破壊しない）。
     - `Zワザ` または `gimmickSprites` が無い場合は、元の `pokemon` オブジェクトをそのまま返す。
   - `INITIAL_ANIM_STATE` に `didGimmickTransform: false` を追加する。
2. **`src/utils/battleAnimation.js`**:
   - `playAttackSequence` の変身フェーズ判定を以下のように拡張する。

   ```js
   if (baseAnim.didMegaEvolve || baseAnim.didGimmickTransform) {
     setAnimState({ ...baseAnim, phase: "mega_evolve" });
     onTransform?.();
     if (!(await waitStep(450))) return false;
   }
   ```

   - ※ 将来的にギミックごとに CSS アニメーションを変えたい場合は、`phase` を `"gimmick_transform"` とし、`data-gimmick-type={animState.gimmickType}` 属性でスタイルを分岐させる。

### Step 7: テスト・動作確認

1. **Pythonスクリプト単体確認**:
   - コマンドラインから `mega` / `dmax` / `tera` を指定して画像が正しく生成されることを確認する。
   - `Zワザ` を指定した場合に画像が生成されず正常終了することを確認する。
2. **ユニットテスト更新・実行**:
   - `battle-app/verify-unit.mjs` に `applyGimmickForm`（メガシンカ / ダイマックス / テラスタル時の画像差し替え、Zワザ時の無変化、画像未設定時のフォールバック、idempotent性）のテストケースを追加し、全件 PASS することを確認する。
3. **E2E / 手動確認**:
   - ポケモン登録画面から `メガシンカ` / `ダイマックス` / `テラスタル` を選択して登録し、`battle-app/public/picks/` 配下に対応する PNG が自動生成されることを確認する。
   - `Zワザ` を選択して登録し、不要な PNG が生成されないことを確認する。
   - バトル画面で各ギミックを発動し、`GimmickMiniGameModal` 経由でミニゲームが表示されること、およびメガシンカ・ダイマックス・テラスタル時はカットイン後にスプライトが切り替わること（Zワザ時は通常スプライトのまま技が発動すること）を確認する。

---

## 4. 変更対象ファイル一覧

| レイヤー   | ファイルパス                                                | 変更内容                                                                                             |
| :--------- | :---------------------------------------------------------- | :--------------------------------------------------------------------------------------------------- |
| Python     | `build_mega_sprites.py`（ルート）                           | 引数対応・ダイマックス/テラスタル用エフェクト追加・Zワザ除外                                         |
| Server     | `server/` 内 DB・登録API・ルーム制御                        | カラム追加、登録時のスクリプト実行、バトル時の変身フラグ返却                                         |
| Script     | `battle-app/scripts/export-pokemon-master.mjs`              | `gimmickSprites` のエクスポート対応                                                                  |
| UI（新規） | `battle-app/src/components/battle/GimmickMiniGameModal.jsx` | ギミック別ミニゲームのディスパッチ・ラッパー                                                         |
| Utils      | `battle-app/src/utils/roomApi.js`                           | `gimmickSprites` への `withBase` 適用                                                                |
| Utils      | `battle-app/src/utils/battleLogic.js`                       | `applyGimmickForm` 追加、`INITIAL_ANIM_STATE` 拡張                                                   |
| Utils      | `battle-app/src/utils/battleAnimation.js`                   | `didGimmickTransform` での `onTransform` 発火                                                        |
| UI         | `battle-app/src/components/OnlineBattleScreen.jsx`          | `gimmickSprites` のプリロード、`didGimmickTransform` の受け渡し、`GimmickMiniGameModal` への置き換え |
| Test       | `battle-app/verify-unit.mjs`                                | `applyGimmickForm` の単体テスト追加                                                                  |
