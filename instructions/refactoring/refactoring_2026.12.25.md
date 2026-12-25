# フェーズ1：調査・リファクタリング計画（`battle-app/`）

コードを一通り精読しました。以下、承認待ちの計画です。**この段階では何も編集していません。**

---

## 1. 改善候補一覧（優先度順）

### P1 — `resolveTurn` の先攻/後攻ブロック重複を関数抽出
- **対象:** `server/services/battleEngine.js` の `resolveTurn`（約210行）
- **該当視点:** SRP / DRY
- **現状の課題と変更内容:** 「先攻の攻撃」と「後攻の攻撃」がほぼ同一の処理（ギミック変身適用 → `applyAoeAttack` → `makeAttackEvent` → ギミック消費）を先攻・後攻で約40行ずつ二重写ししています。先攻/後攻の共通引数（playerキー・sel・useGimmick・field参照）を束ねて `resolveAttackerAction(...)` を抽出し、`resolveTurn` は「ターン順決定 → 先攻実行 → 後攻実行（ひんしスキップ判定込み）→ 疲労更新 → フェーズ判定」の骨格だけにします。`skippedSecond` の生成も後攻側でのみ発生する分岐として残します。
- **仕様を変えない根拠 / リスク:** `server/services/testRoomBattle.js`・`testCpuRoomBattle.js` が HTTP API 経由で 1 試合通し（選択→攻撃→交代→勝敗→再戦）を検証しており、状態遷移・`lastTurnResult` の形状までアサートされています。`verify-unit.mjs` は純粋関数側を補強。乱数（急所・同速）の呼び出し回数を増やさないよう、`Math.random()` の発生箇所・順序を保持します。
- **推定差分規模:** 中

### P2 — 場ポケモン初期化ロジックの共通化（`initSideState` ↔ `performReplace`）
- **対象:** `server/services/battleEngine.js` の `initSideState`、`server/services/roomManager.js` の `performReplace`
- **該当視点:** DRY
- **現状の課題と変更内容:** `performReplace` は `initSideState` と同じ「atk/def/spd の既定値補完・`currentHp = maxHp`・`isFainted: false`・`fatigueTurns: 0`・`hasUsedGimmick: false`」を再実装しています。`battleEngine.js` 側（または共有ヘルパー）に `initFieldPokemon(pokemon, { switchInGuard })` を置き、両者から呼びます。**差異注意:** `initSideState` は `hasSwitchInGuard: false`、`performReplace` は `true`（交代出し保護）、かつ `initSideState` のみ `isMegaEvolved: false` を付与するため、フラグをパラメータ化して挙動を完全同一にします。
- **仕様を変えない根拠 / リスク:** P1 と同じく 1 試合通しテストが控え交代をアサート。差分は極めて小さく、純粋な関数抽出のみ。
- **推定差分規模:** 小

### P3 — `roomManager.js` の操作バリデーション・CPUギミック抽選の整理
- **対象:** `server/services/roomManager.js` の `selectPokemon` / `replacePokemon` / `rematch` / `runCpuAutoActions`
- **該当視点:** DRY / 結合度
- **現状の課題と変更内容:** 3つの操作ハンドラーが同一の前処理（`getRoom` → 404 → `isPlayer` → 400 → CPUモードのP2ガード → フェーズチェック）をコピーしています。`assertOperableRoom(room, player, status)` 相当のヘルパーに集約します。また `runCpuAutoActions` 内の CPU ギミック抽選（PERFECT 20% / GOOD 40% / MISS 40%、倍率 1.25/1.1/1.0）は既存の `GIMMICK_CHARGE_MULTS`・`GIMMICK_RANKS`・`normalizeGimmickRank` と併せて `rollCpuGimmick()` として関数化します。
- **仕様を変えない根拠 / リスク:** 400/404 のメッセージ文言・発生条件はそのまま維持。testRoomBattle / testCpuRoomBattle がカバー。乱数の呼び出し順序（抽選1回分）も保持。
- **推定差分規模:** 小〜中

### P4 — `EntryScreen.jsx` の重複関数 `randomSelect` / `randomSix` の統合
- **対象:** `src/components/EntryScreen.jsx`
- **該当視点:** DRY
- **現状の課題と変更内容:** 2つの関数が同一実装（`MASTER` をシャッフルし先頭 `min(TEAM_SIZE, length)` 体を `setTeam`）です。1つ（`randomSelect`）を残してもう1つを削除し、両ボタンが同一ハンドラーを参照させます。
- **仕様を変えない根拠 / リスク:** 挙動は同一で、`e2e/online-battle.spec.js` の「おまかせ6たい」テストがカバー。差分は数行。
- **推定差分規模:** 小

### P5 — `OnlineBattleScreen.jsx` のフェーズ→音声/スプラッシュ判定を純粋関数抽出
- **対象:** `src/components/OnlineBattleScreen.jsx` の2つの大型 `useEffect`（約120行）
- **該当視点:** SRP / 副作用分離
- **現状の課題と変更内容:** `voiceKey` 計算（SELECT/REPLACE/RESULT の分岐 + 発火キー）と `splash` 計算（`{key,title,subtitle,variant}` 生成）を、新規 `src/utils/battlePhaseVoice.js`（既存 utils の命名規則に準拠）へ純粋関数 `computePhaseVoice(...)` / `computePhaseSplash(...)` として抽出。コンポーネント側は ref による重複発火抑制のみの薄ラップになります。純粋関数は `verify-unit.mjs` と同じ Vite SSR ローダーで単体検証できます。
- **仕様を変えない根拠 / リスク:** 発火キー・依存配列・`lastSpokenKeyRef` / `lastSplashKeyRef` のセマンティクスをそのまま保持（ポーリング再発火抑制の意図は既存コメントに書かれている制約）。E2E（attack execution、CPU 1試合完走）が外周をカバー。
- **推定差分規模:** 中

### P6 — `OnlineBattleScreen.jsx` の送信ハンドラーを `useRoomActions` フック化
- **対象:** `src/components/OnlineBattleScreen.jsx` の `handleConfirm` / `handleTimingComplete` / `handleOnlineReplace` / `handleOnlineRematch` / `checkNewTurnResult`
- **該当視点:** SRP / 結合度
- **現状の課題と変更内容:** 4ハンドラーは同一の「`isSubmitting` ガード → API 送信 → `latestStateRef` / `setRoomState` 更新 → `checkNewTurnResult` / `syncFieldsFromState` → finally で `isSubmitting` 解除」を共有しています。新規 `src/hooks/useRoomActions.js`（既存 `hooks/useBattleAudio.js` のパターンに追従）へ抽出し、コンポーネントは表示・アニメ再生のみを残します。`handleOnlineRematch` のみ持つ「再戦リセット処理」（`sequenceIdRef` 増分・各種 ref 初期化）はフック内の専用関数として残します。
- **仕様を変えない根拠 / リスク:** API 呼び出し・エラーメッセージ・状態更新順序は不変。E2E の PVP/CPU 試合完走がカバー。**P5 と同一コンポーネントを触るため、P5 → P6 の順で1回ずつ検証**します。
- **推定差分規模:** 中

### P7 — ギミックミニゲーム4コンポーネントの共通結果処理フック
- **対象:** `src/components/battle/GimmickTimingModal.jsx` / `MegaShootModal.jsx` / `DmaxGaugeModal.jsx` / `TeraPatternModal.jsx`
- **該当視点:** DRY
- **現状の課題と変更内容:** 4コンポーネントが同一の「`judgedRef` ガード → 結果 SFX 選択（PERFECT→`playCutInSfx` / GOOD→`playUiSfx("confirm")` / MISS→`playUiSfx("cancel")`) → `RESULT_SHOW_MS=550` 後の `onCompleteRef.current(r)` 発火」をコピーしています。`src/hooks/useGimmickResult.js` として `finish(r)` / `result` / `phase` / 内部タイマー管理を共通化。i18n のバッジ文言（モジュールごとに異なる key）は各コンポーネントに残します。
- **仕様を変えない根拠 / リスク:** 判定のタイミング（`performance.now()` ベース）・タイマー値は不変。E2E の CPU 対戦（ギミック発動経路）が外周カバー。4箇所の同時変更になるため、**E2E を必ず実行**します。
- **推定差分規模:** 中

### P8 — `AttackEffectOverlay.jsx` の FX パーツ群を分離
- **対象:** `src/components/AttackEffectOverlay.jsx`（1020行）
- **該当視点:** 副作用分離（AGENTS.md「巨大な静的パーツの分離」）
- **現状の課題と変更内容:** 17種類の FX パーツコンポーネント（`AuraRiseFX`〜`ClawTripleFX`、`TargetFrame`）とジオメトリヘルパー（`Dot` / `ScaleGroup` / `frameDots` / `stairPoints` / `beamDots` / `energyDots` / `snap` / `INK` / `DOT`）を、新規 `src/components/fx8/fxParts.jsx`（パーツ本体）と `src/components/fx8/fxGeometry.js`（純粋ジオメトリ）へ分離。残本体は `TYPE_THEME_MAP` / テンプレート解決 / `renderLayerPart` のディスパッチ / `AttackEffectOverlay` 本体のみになります。
- **仕様を変えない根拠 / リスク:** 純粋な JSX・コードの移動のみで DOM 出力・CSS クラス・アニメーションタイミングは不変。単体テストはないが、E2E（攻撃演出の TURN 2/6 到達）と `node verify-step1-online-cpu.mjs`（FX レイヤー・被弾リアクション）がカバー。差分が大きい（~1000行の移動）ため**最後の段階**に置きます。
- **推定差分規模:** 大

### P9 — `server/routes/admin.js` の `analyze-pick` ハンドラーのレスポンス整形抽出（任意・低優先）
- **対象:** `server/routes/admin.js` の `POST /analyze-pick`
- **該当視点:** 副作用分離
- **現状の課題と変更内容:** 約75行のハンドラーが OCR fetch・`suggestFromTexts`・メタ補完・レスポンス整形を混在しています。レスポンス整形のみを純粋関数 `buildAnalyzePickResponse(suggested, moveMeta, pokemonMeta, images)` として抽出。
- **仕様を変えない根拠 / リスク:** `suggestFromTexts` 本体は `testPickOcrParser.js` で網羅。ハンドラー自体のテストはないため、差分の価値は低め。実装する場合 `npm run build` と admin 系 E2E（`mock-api.spec.js`）で検証。
- **推定差分規模:** 小

---

## 2. 見送るべき箇所と理由

| 箇所 | 理由 |
|---|---|
| **`src/utils/battleLogic.js` と `server/services/battleEngine.js` の共通化（DAMAGE 式・TYPE_CHART・疲労・勝敗判定）** | 意図的な重複です（コメントに「Single Source of Truth」と明記）。クライアントは Vite バンドル、サーバーは素の Node ESM でビルドコンテキストが異なり、共有化は Vite アリアス／SSR ローダーの再設計を伴い、クライアントバンドルと「サーバーが Vite に依存しない」制約を壊すリスク。既存パターン（重複+同一仕様コメント）に追従すべきと判断。 |
| **`e2e/mocks/mockBattleServer.js`（1002行）** | テスト基盤であり、実サーバーのミラー実装です。リファクタ対象外。 |
| **`server/public/moves.js`（1319行）・`admin.js`（822行）** | 管理者コンソールの静的ページ。コア振る舞いへの影響が小さく差分が大きい。今回の目的（責務分離）との相性が悪い。 |
| **`server/db/pokemonDb.js` の `upsertPokemon`** | SQL 文と params オブジェクトは単一ステートメントとして保持する必要があり、関数分割の利益が小さい。 |
| **`src/components/CameraScanModal.jsx` のデバッグパネル分離** | デバッグ専用 UI の分離で価値が低く、E2E 依存のカメラまわりは回帰リスクに見合わない。 |
| **`src/utils/battleSfx.js` / `battleBgm.js` / `battleTts.js`** | 既に責務が単一（Audio 生成・再生・ミュート）で、分割の利益が小さい。 |

---

## 3. 実装の推奨順序

1. **P4**（`EntryScreen` 重複関数）— 最小・最安なウォームアップ
2. **P2**（場ポケモン初期化の共通化）— サーバー側、小
3. **P1**（`resolveTurn` 関数抽出）— サーバー側、中
4. **P3**（`roomManager` バリデーション・CPU 抽選）— サーバー側、小〜中
   → ここで `node server/services/testRoomBattle.js`・`testCpuRoomBattle.js` を実行
5. **P5**（フェーズ→音声/スプラッシュの純粋関数化）— フロント、中
6. **P6**（`useRoomActions` フック化）— フロント、中（P5 と同一ファイルのため連続）
   → ここで `npm run test:e2e` を実行
7. **P7**（`useGimmickResult`）— フロント、中 → `npm run test:e2e`
8. **P8**（FX パーツ分離）— フロント、大 → `npm run test:e2e` + `node verify-step1-online-cpu.mjs`
9. **P9**（任意）

---

## 4. フェーズ2で実行予定の検証コマンド

```bash
# 本番ビルド（クライアント差分を検証）
npm run build

# 純粋関数の単体テスト（Vite SSR で実コードを import）
node verify-unit.mjs
node test-fatigue.mjs
node verify-effectiveness.mjs

# サーバーロジックの単体テスト
node server/testCpuAgent.js
node server/db/testDb.js
node server/db/testOcrSearch.js
node server/services/testCpuRoomBattle.js
node server/services/testPickOcrParser.js
node server/services/testRoomBattle.js

# モックサーバーを使った E2E テスト（フロント差分を検証）
npm run test:e2e

# 手動機能不能検証（FX レイヤー・被弾リアクション。P8 のみ必須）
node verify-step1-online-cpu.mjs
```

各 ID の実装後に該当テストを随時実行し、全実施後に上記を一通り回して回帰がないことを確認します。

---

**上記のうち、承認する ID（または修正指示）をお知らせください。**
