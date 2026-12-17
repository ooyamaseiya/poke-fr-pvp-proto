# メガシンカ（永続変化）実装指示書

対象リポジトリ: `poke-fr-pvp-proto`（`battle-app` および画像生成スクリプト）
想定実行環境: devcontainer / Opencode（Qwen3.8 27B）

---

## 0. 仕様・ルール境界（厳守）

1. **永続変化の範囲**
   - メガシンカ発動時、個体オブジェクトの `name` / `type` / `type1` / `type2` / `atk` / `def` / `spd` / `sprites` を `megaForm` の値で上書きし、`isMegaEvolved: true`・`hasUsedGimmick: true` にする。
   - **`maxHp` は変更しない**（勝敗判定 `calcTotalRemainingHp` と `hpBarColor` の比率計算を壊さないため）。
   - `megaForm` 内の個別項目が未設定（`null` / 空文字）の場合は、通常値をそのまま維持する（フォールバック）。
2. **`gimmickAtkBonus`（+20）との二重適用防止**
   - `megaForm` を持つポケモン（`hasMegaForm(attacker) === true`）は、`options.useGimmick === true` でも `BALANCE_CONFIG.gimmickAtkBonus`（+20）を**加算しない**。代わりに `megaForm.atk` を使用する。
   - `megaForm` を持たないポケモン（Zワザ・テラスタル、および既存ユニットテストのダミーデータ）は従来どおり +20 を維持する。
3. **行動順判定（`spd` 変化のタイミング）**
   - **発動ターンからメガ後 `spd` を使用する。**
   - 選択確定後、`determineTurnOrder(p1, p2)` を呼ぶ**前**に `getEffectiveAttacker(pokemon, useGimmick)` でメガ後 `spd` を参照する。
4. **後攻ダメージ計算・状態同期**
   - 先攻がメガシンカする場合、**先攻のダメージ計算に入る前**に `applyMegaEvolution` で攻撃側フィールドを更新する。これにより、後攻の攻撃は自動的に変身後の `def` / `type1` / `type2` に対して計算される。
   - オンライン対戦の `turnResult.attacks[i]` には `didMegaEvolve` と `attackerFieldAfterTransform` を含め、フロントは `playAttackSequence` の `onTransform` コールバックで**攻撃側**フィールドを更新する。
5. **コーディング規約（`AGENTS.md` 準拠）**
   - 変更履歴・ステップ番号（`Step X` 等）や自明な What コメントは書かず、理由（Why）・制約のみを 1〜2 行で記述する。
   - 既存ファイルを編集する前に該当箇所を読み、不要になった古いコードは残さない。

---

## 1. フェーズ構成（この順番で 1 フェーズずつ完了させる）

- **Phase 1**: データ層拡張（SQLite / `export-pokemon-master.mjs` / `pokemonMaster.js`）
- **Phase 2**: コアロジック実装 & 単体テスト（`battleLogic.js` / `verify-unit.mjs`）
- **Phase 3**: シミュレータ追従 & バランス確認（`simulate-battles.mjs`）
- **Phase 4**: アニメーション & オフライン画面接続（`battleAnimation.js` / `BattleStage.jsx` / `BattleConfirmBox.jsx` / `BattleScreen.jsx` / CSS）
- **Phase 5**: サーバー & オンライン対戦画面接続（`server/**` / `OnlineBattleScreen.jsx`）
- **Phase 6**: 画像生成パイプライン・1体 PoC 検証 → 残り2体投入 & 回帰テスト

---

## Phase 1: データ層拡張

### 対象ファイル

- `battle-app/server/db/pokemon.sqlite`（実ファイルを確認）
- `battle-app/scripts/export-pokemon-master.mjs`
- `battle-app/src/data/pokemonMaster.js`（**手編集禁止**、`npm run export:pokemon` で再生成）

### 作業内容

1. `pokemons` テーブルに以下のカラムを追加する（既に存在する場合はスキップ）。
   ```sql
   ALTER TABLE pokemons ADD COLUMN mega_name TEXT DEFAULT '';
   ALTER TABLE pokemons ADD COLUMN mega_type1 TEXT DEFAULT '';
   ALTER TABLE pokemons ADD COLUMN mega_type2 TEXT DEFAULT '';
   ALTER TABLE pokemons ADD COLUMN mega_atk INTEGER DEFAULT NULL;
   ALTER TABLE pokemons ADD COLUMN mega_def INTEGER DEFAULT NULL;
   ALTER TABLE pokemons ADD COLUMN mega_spd INTEGER DEFAULT NULL;
   ALTER TABLE pokemons ADD COLUMN mega_sprite_front TEXT DEFAULT '';
   ALTER TABLE pokemons ADD COLUMN mega_sprite_back TEXT DEFAULT '';
   ```
2. まず PoC 用に **カイリュー（`2-4-005`）1体** に仮の数値を登録する（バンギラス・エンブオーは Phase 6 で本調整後に登録）。
   - `mega_name`: `'メガカイリュー'`
   - `mega_sprite_front`: `'/picks/2-4-005_mega_front.png'`
   - `mega_sprite_back`: `'/picks/2-4-005_mega_back.png'`
   - `mega_atk` / `mega_def` / `mega_spd` / `mega_type1` / `mega_type2`: 暫定値（後で Phase 3 のシミュレーションで調整）
3. `battle-app/scripts/export-pokemon-master.mjs` を更新する。
   - `mega_name` / `mega_type1` / `mega_type2` / `mega_atk` / `mega_def` / `mega_spd` / `mega_sprite_front` / `mega_sprite_back` のいずれかが有効な値を持つ場合のみ `megaForm` オブジェクトを出力し、それ以外は `megaForm: null` を出力する。
   - 出力形式:
     ```js
     megaForm: {
       name: "メガカイリュー",
       type1: "ドラゴン",
       type2: "ひこう",
       atk: 190,
       def: 125,
       spd: 4,
       sprites: {
         front: "/picks/2-4-005_mega_front.png",
         back: "/picks/2-4-005_mega_back.png",
       },
     }
     ```
   - 既存の `sprites` / `type` / `type1` / `type2` フィールドはそのまま維持する。
4. `npm run export:pokemon` を実行し、`battle-app/src/data/pokemonMaster.js` に正しく出力されることを確認する。

---

## Phase 2: コアロジック実装 & 単体テスト

### 対象ファイル

- `battle-app/src/utils/battleLogic.js`
- `battle-app/verify-unit.mjs`

### 作業内容（`battle-app/src/utils/battleLogic.js`）

1. `INITIAL_ANIM_STATE` に `didMegaEvolve: false` を追加する。
2. `makeField(team)` が返す各ポケモンオブジェクトに `isMegaEvolved: false` を追加する。
3. 以下の 3 つの純粋関数を export する。

   ```js
   export function hasMegaForm(pokemon) {
     return (
       pokemon?.gimmickType === "メガシンカ" &&
       Boolean(pokemon?.megaForm && typeof pokemon.megaForm === "object")
     );
   }

   export function applyMegaEvolution(pokemon) {
     if (!hasMegaForm(pokemon) || pokemon.isMegaEvolved) return pokemon;
     const mf = pokemon.megaForm;
     const nextType1 =
       mf.type1 || pokemon.type1 || pokemon.type || DEFAULT_TYPE;
     const nextType2 =
       mf.type2 !== undefined && mf.type2 !== null && mf.type2 !== ""
         ? mf.type2
         : pokemon.type2 || "";
     return {
       ...pokemon,
       name: mf.name || pokemon.name,
       type: nextType1,
       type1: nextType1,
       type2: nextType2,
       atk: mf.atk ?? pokemon.atk,
       def: mf.def ?? pokemon.def,
       spd: mf.spd ?? pokemon.spd,
       sprites: {
         front: mf.sprites?.front || pokemon.sprites?.front || "",
         back: mf.sprites?.back || pokemon.sprites?.back || "",
       },
       isMegaEvolved: true,
     };
   }

   // 行動順判定・相性予測で、発動ターンからメガ後ステータスを参照するためのヘルパー
   export function getEffectiveAttacker(pokemon, useGimmick) {
     if (useGimmick && hasMegaForm(pokemon) && !pokemon?.isMegaEvolved) {
       return applyMegaEvolution(pokemon);
     }
     return pokemon;
   }
   ```

4. `calculateBaseDamage` の `gimmickBonus` を以下のように修正する（二重適用防止）。
   ```js
   const gimmickBonus =
     options.useGimmick && hasValidGimmick(attacker) && !hasMegaForm(attacker)
       ? BALANCE_CONFIG.gimmickAtkBonus
       : 0;
   ```
   ※ `evaluateAttackTarget` は内部で `calculateBaseDamage` を呼ぶため、`getEffectiveAttacker` を渡せば予測ダメージも自動で正確になる。

### 単体テスト追加（`battle-app/verify-unit.mjs`）

以下のテストケースを追加し、`node verify-unit.mjs` が全件 PASS することを確認する。

1. `hasMegaForm`: `gimmickType === "メガシンカ"` かつ `megaForm` ありで `true`、それ以外で `false`。
2. `applyMegaEvolution`: `name` / `type` / `type1` / `type2` / `atk` / `def` / `spd` / `sprites` が更新され、`isMegaEvolved === true` になる。`maxHp` と元オブジェクトは不変。
3. `applyMegaEvolution`: `megaForm.sprites.front` が空文字のとき、通常 `sprites.front` が維持される。
4. `calculateDamage`: `megaForm` を持つポケモンが `useGimmick: true` で攻撃したとき、`gimmickAtkBonus`（+20）が二重加算されない。
5. `determineTurnOrder` + `getEffectiveAttacker`: 通常時 `spd: 2`・メガ後 `spd: 4` のポケモンがギミック発動時、通常時 `spd: 3` の相手に先攻できる。

---

## Phase 3: シミュレータ追従 & バランス確認

### 対象ファイル

- `battle-app/scripts/simulate-battles.mjs`

### 作業内容

1. `../src/utils/battleLogic.js` から `applyMegaEvolution`・`getEffectiveAttacker` を import する。
2. `replenish` で補充する個体オブジェクトに `isMegaEvolved: false` を追加する。
3. `determineTurnOrder` 呼び出し時に `getEffectiveAttacker` を渡す。
   ```js
   const turnOrder = determineTurnOrder(
     getEffectiveAttacker(p1Field[p1Sel], p1UseGimmick),
     getEffectiveAttacker(p2Field[p2Sel], p2UseGimmick),
   );
   ```
4. 先攻・後攻それぞれで、**`computeDamageResult` を呼ぶ前に** メガシンカを適用し、攻撃側フィールドへ即反映する。
   ```js
   if (firstUseGimmick) {
     const atkField = firstPlayer === "P1" ? p1Field : p2Field;
     atkField[firstSel] = {
       ...applyMegaEvolution(atkField[firstSel]),
       hasUsedGimmick: true,
     };
   }
   ```
5. `npm run simulate` を実行し、メガシンカ対象ポケモン（カイリュー・バンギラス・エンブオー）の勝率が大きく偏りすぎないよう `mega_atk` / `mega_def` / `mega_spd` の値を検討する。

---

## Phase 4: アニメーション & オフライン画面接続

### 対象ファイル

- `battle-app/src/utils/battleAnimation.js`
- `battle-app/src/components/BattleScreen.jsx`
- `battle-app/src/components/BattleScreen.css`
- `battle-app/src/components/battle/BattleStage.jsx`
- `battle-app/src/components/battle/BattleConfirmBox.jsx`

### 作業内容

1. **`battle-app/src/utils/battleAnimation.js`**
   - `playAttackSequence` の引数に `onTransform`（任意コールバック）を追加する。
   - `cutin` の直後、`windup` の前に `mega_evolve` フェーズを追加する。
     ```js
     if (baseAnim.didMegaEvolve) {
       setAnimState({ ...baseAnim, phase: "mega_evolve" });
       onTransform?.();
       if (!(await waitStep(450))) return false;
     }
     ```
2. **`battle-app/src/components/battle/BattleStage.jsx`**
   - `getEffectiveAttacker` を import し、`HudCard` へ渡す `evaluation` 計算で `evaluateAttackTarget(getEffectiveAttacker(pendingPokemon, useGimmick), target, ...)` を使用する（プレイヤー側・相手側どちらも同様）。
   - `useGimmick` の値が `BattleConfirmBox` で選択したギミック状態と連動していることを確認する。
3. **`battle-app/src/components/battle/BattleConfirmBox.jsx`**
   - ギミック選択中かつ `hasMegaForm(pokemon)` のとき、`atk`・`spd`・タイプの変化がわかる表示（例: `160→190`）を出す。
4. **`battle-app/src/components/BattleScreen.jsx`**
   - マウント時の `useEffect` で、両チーム（先発・控え）の `megaForm?.sprites?.front` / `back` を `new Image()` でプリロードする。
   - `selectP2` 内の `determineTurnOrder` 呼び出しに `getEffectiveAttacker` を渡す。
   - `executeSingleAttack` で、メガシンカ時はダメージ計算の前に `const evolvedAttacker = applyMegaEvolution(attacker)` を作って計算へ渡し、`baseAnim.didMegaEvolve` をセットする。
   - `playAttackSequence` の `onTransform` で、攻撃側フィールド（`p1Field` または `p2Field`）の該当インデックスを `evolvedAttacker` に差し替える。
   - `<BattleStage>` に `useGimmick={useGimmick}` が渡されていることを確認する。
5. **`battle-app/src/components/BattleScreen.css`**
   - `[data-anim-role="attacker"][data-anim-phase="mega_evolve"] .battle-sprite-wrap` に変身フラッシュ／拡大アニメーションを追加する。
   - `@media (prefers-reduced-motion: reduce)` では過度な点滅や拡大を抑える。

---

## Phase 5: サーバー & オンライン対戦画面接続

### 対象ファイル

- `battle-app/server/**`（実ファイルを確認して特定）
- `battle-app/src/components/OnlineBattleScreen.jsx`
- `battle-app/e2e/mocks/startMocks.js`（モックに直書きポケモン定義がある場合のみ）

### 作業内容

1. **サーバー側バトルエンジン**
   - Phase 2 と同じ `hasMegaForm` / `applyMegaEvolution` / `getEffectiveAttacker` のロジックを適用し、`makeField` 等で `isMegaEvolved: false` を初期化する。
   - ターン解決時、`determineTurnOrder` の前に `getEffectiveAttacker` を使う。
   - 先攻・後攻それぞれで、ダメージ計算前に `applyMegaEvolution` を適用してフィールドを更新する。
   - `turnResult.attacks[i]` に以下を追加する。
     - `didMegaEvolve`: boolean
     - `attackerFieldAfterTransform`: 変身直後の攻撃側フィールド配列（`didMegaEvolve === true` 時）
   - 再戦（rematch）時に `isMegaEvolved` が `false` に戻ることを確認する。
2. **`battle-app/src/components/OnlineBattleScreen.jsx`**
   - マウント時に自チーム・相手チームの `megaForm?.sprites?.front` / `back` を `new Image()` でプリロードする。
   - `playTurnResultSequence` 内の `baseAnim` に `didMegaEvolve: !!atk.didMegaEvolve` を追加する。
   - `playAttackSequence` に `onTransform` を渡し、**攻撃側**フィールドを `atk.attackerFieldAfterTransform` で即時更新する。
     ```js
     onTransform: () => {
       if (!atk.attackerFieldAfterTransform) return;
       if (attackerSide === "player") {
         setDisplayMyField(atk.attackerFieldAfterTransform);
       } else {
         setDisplayOppField(atk.attackerFieldAfterTransform);
       }
     },
     ```
   - `<BattleStage>` の呼び出しに `useGimmick={selectedMoveKind === "gimmick"}` を渡す。

---

## Phase 6: 画像生成・残りポケモン投入・回帰テスト

1. **メガ画像生成スクリプト**
   - `build_sprites.py` の既存関数（`crop_ui` / `remove_background` / `trim_and_square` / `dotify` / `verify`）を再利用し、ファイル名ベース（`mega_front` / `mega_back`）で `{pick_code}_mega_front.png` と `{pick_code}_mega_back.png` を `battle-app/public/picks/` に出力する。
   - `prepare_picks.py` の `mtime` 順判定には依存させない。
2. **DB 登録 & エクスポート**
   - カイリュー（`2-4-005`）・バンギラス（`2-4-006`）・エンブオー（`2-5-007`）のメガ画像を配置し、SQLite を更新して `npm run export:pokemon` を実行する。
3. **検証コマンド（完了前にすべて実行）**
   ```bash
   cd battle-app
   npm run build
   node verify-unit.mjs
   node test-fatigue.mjs
   node verify-effectiveness.mjs
   npm run simulate
   npm run test:e2e
   ```
4. **手動確認チェックリスト**
   - [ ] オフライン対戦で、P1 側（背面）と P2 側（正面＋上部 HUD ミニアイコン・名前・タイプ・▲速度）が `mega_evolve` タイミングで差し替わる。
   - [ ] 次ターン以降も変身後の見た目・能力・タイプが維持される。
   - [ ] 発動ターンからメガ後 `spd` によって先攻/後攻が切り替わる。
   - [ ] オンライン対戦（2 タブまたは CPU 対戦）で、双方の画面で同じタイミングで差し替わる。
   - [ ] 再戦（rematch）および HP リセット時に通常姿・通常ステータスへ戻る。
   - [ ] `mega_sprite_front` / `back` が未設定でも通常画像にフォールバックし、表示が崩れない。
