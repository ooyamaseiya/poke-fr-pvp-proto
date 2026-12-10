# 実装指示書：Step 3「技登録コンソール ＆ 3レイヤーエフェクト・SEレシピ基盤」

## 1. 目的

技のステータスと演出レシピ（最大3レイヤーのエフェクト組み合わせ・配色・再生時間・Web Audio SEプリセット）を SQLite DB で一元管理できる「技登録コンソール（`/admin/moves`）」を構築し、バトル画面の演出および既存のポケモン登録コンソールと連携させる。

## 2. データ設計（SQLite `moves` テーブル）

`server/db/pokemonDb.js` に `moves` テーブルを追加する。

| カラム名         | 型・制約                  | 説明                                                                          |
| :--------------- | :------------------------ | :---------------------------------------------------------------------------- |
| `id`             | `TEXT PRIMARY KEY`        | 技ID（空欄時は `move_${Date.now()}` で自動生成）                              |
| `name`           | `TEXT NOT NULL UNIQUE`    | 技名（日本語、例: `ふぶき`）                                                  |
| `name_en`        | `TEXT DEFAULT ''`         | 技英語名（PokeAPI補完用、例: `Blizzard`）                                     |
| `move_type`      | `TEXT DEFAULT 'ノーマル'` | 技タイプ（18タイプ）                                                          |
| `move_category`  | `TEXT DEFAULT '特殊'`     | 技分類（`物理` / `特殊` / `変化`）                                            |
| `move_power`     | `INTEGER DEFAULT NULL`    | 威力                                                                          |
| `fx_color_type`  | `TEXT DEFAULT ''`         | エフェクト配色タイプ（空文字なら `move_type` を使用）                         |
| `fx_layers`      | `TEXT DEFAULT '[]'`       | エフェクトレイヤーIDのJSON配列（最大3要素: `[発生層, 軌道・全体層, 着弾層]`） |
| `fx_duration_ms` | `INTEGER DEFAULT 450`     | エフェクト再生時間（ms、300〜1200）                                           |
| `sfx_attack_id`  | `TEXT DEFAULT ''`         | 攻撃発動時のSEプリセットID                                                    |
| `sfx_hit_id`     | `TEXT DEFAULT ''`         | 被弾時のSEプリセットID                                                        |

※初回起動時に `moves` テーブルが空の場合、既存シード技（`ふぶき`、`だんがいのつるぎ`、`アイアンヘッド`、`れいとうビーム` 等）を初期登録する。

## 3. 変更・新規作成ファイル

### バックエンド（DB・API・管理画面）

1. `server/db/pokemonDb.js`
   - `initDb()` に `moves` テーブル作成および初期シード処理を追加。
   - `getAllMoves()`, `upsertMove(data)`, `deleteMove(id)` を実装・エクスポート。
   - フロントエンド返却形式（`toMoveFrontend`）では `fxLayers` を `JSON.parse` した文字列配列 `string[]` として返すこと。
2. `server/routes/admin.js`
   - `GET /api/admin/moves`（一覧取得）
   - `POST /api/admin/moves`（新規登録・更新。`name` 必須バリデーション）
   - `DELETE /api/admin/moves/:id`（削除）
   - ※既存の `POST /api/admin/lookup-meta`（`moveNameEn` からの PokeAPI 補完）を技コンソールからも利用する。
3. `server/index.js`
   - `GET /api/moves`（バトル画面が参照する公開技マスタ一覧API）を追加。
   - `GET /admin/moves` で `server/public/moves.html` を配信。
4. `server/public/moves.html` & `server/public/moves.js`（新規作成）
   - 既存の `admin.css` のレトロ金銀風スタイルを共通利用する。
   - **入力フォーム項目**：
     - 技名（必須）、英語名 ＋「英語名からタイプ・威力を自動補完」ボタン（`POST /api/admin/lookup-meta` を呼び出し）
     - 技タイプ、技分類（物理/特殊/変化）、威力
     - エフェクト配色タイプ（未指定なら技タイプと同じ）
     - **レイヤー1（発生・チャージ）** / **レイヤー2（軌道・全体）** / **レイヤー3（着弾・ヒット）** の各プルダウン選択（`なし` + 各層対応パーツ）
     - 再生時間（ms、デフォルト `450`）
     - 攻撃SEプリセット / 被弾SEプリセット のプルダウン選択
   - **リアルタイムプレビュー機能**：
     - フォーム内にミニバトルステージ風の SVG プレビュー枠と **「▶ テスト再生（エフェクト＋SE）」ボタン** を設置。DB保存前でも、選択中のレイヤー・配色・Web Audio API SE をその場で確認できるようにする。
   - 登録済み技一覧（検索絞り込み・編集・削除ボタン付き）。
   - 上部ヘッダーに「ポケモン管理コンソールへ戻る（`/admin`）」リンクを設置。
5. `server/public/admin.html` & `server/public/admin.js`
   - ヘッダーに「技登録コンソールへ（`/admin/moves`）」リンクを追加。
   - 「④ タイプ・技・ギミック」セクションに「登録済み技から入力補助」プルダウンを追加し、選択すると `moveName` / `moveNameEn` / `moveType` / `moveCategory` / `movePower` をフォームに自動セットできるようにする（従来の手入力もそのまま維持）。

### フロントエンド（エフェクト・SE・バトル連動）

6. `src/utils/battleSfx.js`
   - Web Audio API によるプリセットSE辞書を追加する：
     - 攻撃SE（`sfxAttackId`）：`default`（分類自動）、`slash_sharp`（鋭い斬撃）、`beam_laser`（高音スイープ）、`blizzard_wind`（ホワイトノイズ吹雪）、`fire_roar`（低域ノイズ＋下降波）、`thunder_zap`（高速矩形波アルペジオ）、`aura_chime`（上昇和音）
     - 被弾SE（`sfxHitId`）：`default`（相性自動）、`impact_heavy`（重打撃）、`ice_shatter`（高音ノイズ＋結晶音）、`explosion_boom`（低音爆発ノイズ）
   - `playAttackSfx(moveCategory, sfxAttackId)` / `playHitSfx(effectiveness, sfxHitId)` に拡張し、プリセットIDが指定されていればそちらを優先再生、未指定なら従来ロジックにフォールバックする。
7. `src/components/AttackEffectOverlay.jsx` & `src/components/AttackEffectOverlay.css`
   - レイヤーIDごとに描画できるパーツマップを整備する（既存の `slash`, `beam`, `burst`, `sparkle`, `aura`, `blizzard` をパーツIDとして再構成・共通化）：
     - 発生系：`aura_rise`（足元オーラ上昇）、`charge_orb`（光球収束）
     - 軌道・全体系：`beam_ray`（ビーム）、`wind_storm`（吹雪・疾風ストリーク）、`ground_wave`（地走り衝撃波）
     - 着弾系：`slash_cross`（交差斬撃）、`burst_ring`（衝撃波リング）、`sparkle_star`（十字星）、`ice_crystals`（氷晶散乱）、`bolt_strike`（稲妻）
   - `animState.fxLayers`（空でない配列）が渡された場合は、指定されたパーツIDを順番に重ねて `<g>` 描画する。
   - `animState.fxColorType` が指定されていれば、配色テーマ解決時に `moveType` より優先する。
   - `animState.fxLayers` が未指定または空の場合は、従来の `MOVE_EFFECT_MAP` → `moveType × moveCategory` の自動判定へ完全フォールバックする。
8. `src/utils/battleAnimation.js` & `src/utils/battleLogic.js`
   - `INITIAL_ANIM_STATE` に `fxColorType: ""`, `fxLayers: []`, `fxDurationMs: 450`, `sfxAttackId: ""`, `sfxHitId: ""` を追加。
   - `playAttackSequence` の `effect` フェーズ待機時間を `waitStep(baseAnim.fxDurationMs || 450)` とし、`playAttackSfx(baseAnim.moveCategory, baseAnim.sfxAttackId)` と `playHitSfx(baseAnim.effectiveness, baseAnim.sfxHitId)` を呼び出す。
9. `src/utils/moveApi.js`（新規作成） & `src/components/BattleScreen.jsx` & `src/components/OnlineBattleScreen.jsx`
   - `moveApi.js` で `GET /api/moves` を取得・キャッシュし、技名（`moveName`）から演出レシピを引ける関数 `getMoveRecipe(moveName)` を提供する（API未接続・未登録技の場合は `null` を返しエラーにしない）。
   - `BattleScreen.jsx` および `OnlineBattleScreen.jsx` の `baseAnim` 生成時に `getMoveRecipe(attacker.moveName)` を参照し、一致するレシピがあれば `fxColorType` / `fxLayers` / `fxDurationMs` / `sfxAttackId` / `sfxHitId` を `baseAnim` にマージする。

## 4. 制約・後方互換性

- `server/services/battleEngine.js` のターン計算・通信ペイロード構造は変更しないこと（フロント側で `/api/moves` のレシピを解決することで、P1/P2 双方の画面で同一エフェクト・SEが再生される）。
- 技マスタ未登録の技やオフライン単体起動（サーバー未起動時）でも例外を出さず、従来の自動エフェクト・SEで正常にバトルが進行すること。

## 5. 完了条件

1. `npm run build` および既存テスト（`node verify-unit.mjs`、`node server/services/testRoomBattle.js`）がすべてパスすること。
2. `/admin/moves` にアクセスして、技の新規登録・編集・削除・PokeAPI補完・ミニプレビューでのエフェクト＆SEテスト再生が動作すること。
3. `/admin`（ポケモン管理コンソール）から登録済み技を選択してポケモンを登録できること。
4. 技コンソールで設定したレイヤー組み合わせ・配色・SEが、実際のバトル画面で再生されること。
