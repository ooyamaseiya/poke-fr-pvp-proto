# 指示書: バトル中のフェーズ切り替わりスプラッシュ画面の実装

## 1. 目的と概要

バトル進行中、現在のフェーズ（誰のターンか、交代フェーズか、結果発表か等）が切り替わるタイミングで、画面中央に**フェードイン・フェードアウトするスプラッシュ画面（オーバーレイ）**を表示します。
これにより、プレイヤーが現在の状況（「自分のターンが始まった」「相手の手番になった」「交代ポケモンを選ぶ場面だ」等）を直感的に把握できるようにします。

---

## 2. スプラッシュ画面の仕様

### 2.1 表示タイミングと表示内容

以下のフェーズ切り替わり時にスプラッシュを表示します（同一ターン・同一フェーズ内でのポケモン選択やり直しやポーリング再描画では再表示しない）。

#### A. オフライン対戦（`BattleScreen.jsx`）

| トリガーとなるフェーズ遷移 | メインテキスト（日本語 / 英語）            | サブテキスト（任意）           | アクセントカラー種別   |
| :------------------------- | :----------------------------------------- | :----------------------------- | :--------------------- |
| `PHASE_SELECT_P1` 開始時   | `P1の ターン！` / `P1's TURN!`             | `TURN {turn}/{maxTurns}`       | `p1`（青 `#2860D8`）   |
| `PHASE_SELECT_P2` 開始時   | `P2の ターン！` / `P2's TURN!`             | `TURN {turn}/{maxTurns}`       | `p2`（赤 `#D82828`）   |
| `PHASE_REPLACE_P1` 開始時  | `P1の こうたい！` / `P1 REPLACE!`          | `つぎの ポケモンを えらぼう！` | `p1`（青）             |
| `PHASE_REPLACE_P2` 開始時  | `P2の こうたい！` / `P2 REPLACE!`          | `つぎの ポケモンを えらぼう！` | `p2`（赤）             |
| `PHASE_RESULT` 開始時      | `バトル しゅうりょう！` / `BATTLE FINISH!` | （なし）                       | `gold`（金 `#FFD700`） |

> ※ オフライン対戦では `PHASE_HANDOVER_TO_P2` / `PHASE_HANDOVER_REPLACE_P2`（スマホ手渡し全画面モーダル）を挟むため、手渡し完了ボタン（「P2 じゅんび OK！」等）を押して `PHASE_SELECT_P2` / `PHASE_REPLACE_P2` に入った瞬間にスプラッシュを表示します。

#### B. オンライン・CPU 対戦（`OnlineBattleScreen.jsx`）

※ アニメーション再生中（`isAnimating === true`）は表示せず、アニメーション終了後に遷移したフェーズに対して表示します。

| トリガーとなる状態遷移                                               | メインテキスト（日本語 / 英語）                      | サブテキスト（任意）           | アクセントカラー種別             |
| :------------------------------------------------------------------- | :--------------------------------------------------- | :----------------------------- | :------------------------------- |
| `status === "SELECT"` かつ `!hasSelected`（自分の選択開始）          | `{turn} ターン目！` / `TURN {turn}!`（最終ターンは `さいしゅう ターン！` / `FINAL TURN!`） | `TURN {turn}/{maxTurns}`       | `myPlayer`（P1なら青、P2なら赤） |
| `status === "SELECT"` かつ `hasSelected`（自分が選択完了し相手待ち） | `あいての せんたくまち…` / `WAITING FOR OPPONENT...` | （なし）                       | `neutral`（ダークグレー）        |
| `status === "REPLACE"` かつ `mySide.needsReplace`（自分の交代）      | `こうたい タイム！` / `CHOOSE REPLACEMENT!`          | `つぎの ポケモンを えらぼう！` | `myPlayer`                       |
| `status === "REPLACE"` かつ `waitingOppReplace`（相手の交代待ち）    | `あいての こうたいまち…` / `OPPONENT REPLACING...`   | （なし）                       | `neutral`                        |
| `status === "RESULT"`（バトル終了）                                  | `バトル しゅうりょう！` / `BATTLE FINISH!`           | （なし）                       | `gold`                           |

---

### 2.2 アニメーション・操作性（UX / E2E テスト両立の重要要件）

1. **フェードイン・フェードアウトの演出時間**:
   - 合計表示時間: **`950ms`**（例: `0%〜18%` フェードイン＆軽くズームイン → `18%〜78%` 表示維持 → `78%〜100%` フェードアウト）。
   - `prefers-reduced-motion: reduce` 環境ではズームや移動を無効化し、シンプルなフェードのみにする。
2. **操作をブロックしない（非ブロッキング設計）**:
   - スプラッシュオーバーレイには **`pointer-events: none;`** を設定してください。
   - これにより、プレイヤー（および既存の Playwright E2E テスト）がスプラッシュのフェードアウト完了を待たずに即座にポケモンカードをタップしても操作が阻害されず、既存の E2E テストがタイムアウトやクリック遮蔽で失敗するのを防ぎます。
3. **E2E テストからの検証容易性**:
   - ルート要素に `className="phase-splash"` と `data-splash-key={splash.key}` を付与してください。
   - 表示終了後（`950ms` 経過後）はステートを `null` に戻し、DOM からアンマウントしてください（画面上に透明な要素が残り続けないようにする）。

---

## 3. 変更・新規作成ファイル一覧

1. **新規作成**: `battle-app/src/components/battle/PhaseSplashOverlay.jsx`
2. **新規作成**: `battle-app/src/components/battle/PhaseSplashOverlay.css`
3. **修正**: `battle-app/src/i18n/locales/ja.json`
4. **修正**: `battle-app/src/i18n/locales/en.json`
5. **修正**: `battle-app/src/components/BattleScreen.jsx`
6. **修正**: `battle-app/src/components/OnlineBattleScreen.jsx`

---

## 4. 詳細な実装手順

### Step 1: ロケールファイルにスプラッシュ用テキストを追加する

`battle-app/src/i18n/locales/ja.json` と `battle-app/src/i18n/locales/en.json` に `"splash"` セクションを追加してください。

#### `battle-app/src/i18n/locales/ja.json`

```json
  "splash": {
    "turnSub": "TURN {turn}/{maxTurns}",
    "turnPlayer": "{player}の ターン！",
    "turnNumber": "{turn} ターン目！",
    "finalTurn": "さいしゅう ターン！",
    "waitOpponent": "あいての せんたくまち…",
    "replacePlayer": "{player}の こうたい！",
    "replaceYour": "こうたい タイム！",
    "replaceSub": "つぎの ポケモンを えらぼう！",
    "waitOppReplace": "あいての こうたいまち…",
    "battleFinish": "バトル しゅうりょう！"
  },
```

#### `battle-app/src/i18n/locales/en.json`

```json
  "splash": {
    "turnSub": "TURN {turn}/{maxTurns}",
    "turnPlayer": "{player}'s TURN!",
    "turnNumber": "TURN {turn}!",
    "finalTurn": "FINAL TURN!",
    "waitOpponent": "WAITING FOR OPPONENT...",
    "replacePlayer": "{player} REPLACE!",
    "replaceYour": "CHOOSE REPLACEMENT!",
    "replaceSub": "Pick your next Pokemon!",
    "waitOppReplace": "OPPONENT REPLACING...",
    "battleFinish": "BATTLE FINISH!"
  },
```

---

### Step 2: `PhaseSplashOverlay.jsx` と `PhaseSplashOverlay.css` を新規作成する

#### `battle-app/src/components/battle/PhaseSplashOverlay.jsx`

- Props: `splash`（`{ key, title, subtitle, variant }` または `null`）。`!splash` の場合は `null` を返す。
- `key={splash.key}` をルート要素に指定し、別のスプラッシュへ連続遷移した際も CSS アニメーションが確実に最初から再発火するようにする。
- `variant`（`"p1"` | `"p2"` | `"gold"` | `"neutral"`）に応じてクラス名（`phase-splash-p1` 等）を付与する。
- 属性 `aria-hidden="true"` および `data-splash-key={splash.key}` を付与する。

#### `battle-app/src/components/battle/PhaseSplashOverlay.css`

- 既存の `SpecialCutInOverlay.css` や `BattleScreen.css` のレトロゲーム風ピクセルボーダーデザイン（`border: 4px solid var(--ink)`、`box-shadow`、太字フォント）と統一感のあるデザインにする。
- 配置: `.battle-screen` 内を覆う `position: absolute; inset: 0; z-index: 45; pointer-events: none; display: flex; align-items: center; justify-content: center;`。
  - ※ `BenchSelectModal`（`z-index: 100`）や `ResultModal`（`z-index: 120`）よりも低い `z-index`（例: `45`）にし、モーダル表示時にモーダル操作の邪魔にならないようにする。
- 背景幕（`.phase-splash-backdrop`）と中央バナー（`.phase-splash-banner`）に `@keyframes` を設定し、`950ms` でフェードイン（`opacity: 0 -> 1`）し、保持したあとフェードアウト（`opacity: 1 -> 0`）して `forwards` で終了する。
- バリアント別スタイル：
  - `p1`: 青系アクセント（`#2860D8`）
  - `p2`: 赤系アクセント（`#D82828`）
  - `gold`: ゴールド系アクセント（`#FFD700`）
  - `neutral`: ダークスレート系アクセント（`#334155`）

---

### Step 3: `BattleScreen.jsx` にスプラッシュ制御を組み込む

`battle-app/src/components/BattleScreen.jsx` に以下のロジックを追加してください。

1. **ステートと Ref の追加**:
   - `const [splash, setSplash] = useState(null);`
   - `const lastSplashKeyRef = useRef("");`
2. **フェーズ変化を監視する `useEffect`**:
   - 依存配列は `[turnPhase, turn, battleResult, t]` とする（`pendingIndex` には依存させないことで、ポケモン選択やキャンセル時にスプラッシュが誤爆するのを防ぐ）。
   - フェーズごとの `key` と表示内容を組み立てる：
     - `PHASE_SELECT_P1`: `key = "p1-select:" + turn`、`title = t("splash.turnPlayer", { player: "P1" })`、`subtitle = t("splash.turnSub", { turn, maxTurns: MAX_TURNS })`、`variant = "p1"`
     - `PHASE_SELECT_P2`: `key = "p2-select:" + turn`、`title = t("splash.turnPlayer", { player: "P2" })`、`subtitle = t("splash.turnSub", { turn, maxTurns: MAX_TURNS })`、`variant = "p2"`
     - `PHASE_REPLACE_P1`: `key = "p1-replace:" + turn`、`title = t("splash.replacePlayer", { player: "P1" })`、`subtitle = t("splash.replaceSub")`、`variant = "p1"`
     - `PHASE_REPLACE_P2`: `key = "p2-replace:" + turn`、`title = t("splash.replacePlayer", { player: "P2" })`、`subtitle = t("splash.replaceSub")`、`variant = "p2"`
     - `PHASE_RESULT`（`battleResult` あり）: `key = "result:" + battleResult.winner`、`title = t("splash.battleFinish")`、`subtitle = ""`、`variant = "gold"`
   - `key` が空でなく、かつ `key !== lastSplashKeyRef.current` の場合のみ：
     - `lastSplashKeyRef.current = key;`
     - `setSplash({ key, title, subtitle, variant });`
3. **自動消去タイマー（`useEffect`）**:
   - `splash` が非 `null` になったら `window.setTimeout(() => setSplash(null), 950)` をセットし、クリーンアップ関数で `clearTimeout` する。
4. **`resetAll` 時のリセット**:
   - 「HPリセット」や「おなじ チームで もういちど（再戦）」を押した際に 1ターン目のスプラッシュが再度出るよう、`resetAll()` 内で `lastSplashKeyRef.current = ""` と `setSplash(null)` を実行する。
5. **JSX への配置**:
   - `.battle-screen` 内の `<BattleStage ... />` の直後あたりに `<PhaseSplashOverlay splash={splash} />` を配置する。

---

### Step 4: `OnlineBattleScreen.jsx` にスプラッシュ制御を組み込む

`battle-app/src/components/OnlineBattleScreen.jsx` にも同様に組み込んでください。

1. **ステートと Ref の追加**:
   - `const [splash, setSplash] = useState(null);`
   - `const lastSplashKeyRef = useRef("");`
   - `const myVariant = myPlayer === "P1" ? "p1" : "p2";`
2. **フェーズ変化を監視する `useEffect`**:
   - `!isAnimating` のときのみ判定する（攻撃アニメーション再生中はスプラッシュを出さない）。
   - 依存配列は `[isAnimating, status, hasSelected, showMyReplaceModal, waitingOppReplace, battleResultData?.winner, turn, maxTurns, myVariant, t]` とし、1秒ポーリングで配列参照が変わる `displayMyField` などには依存させない。
   - フェーズごとの `key` と表示内容：
     - `status === "SELECT" && !hasSelected`:
       `key = "select:my:" + turn`、`title = turn >= maxTurns ? t("splash.finalTurn") : t("splash.turnNumber", { turn })`、`subtitle = t("splash.turnSub", { turn, maxTurns })`、`variant = myVariant`
     - `status === "SELECT" && hasSelected`:
       `key = "select:wait:" + turn`、`title = t("splash.waitOpponent")`、`subtitle = ""`、`variant = "neutral"`
     - `showMyReplaceModal`:
       `key = "replace:my:" + turn`、`title = t("splash.replaceYour")`、`subtitle = t("splash.replaceSub")`、`variant = myVariant`
     - `waitingOppReplace`:
       `key = "replace:wait:" + turn`、`title = t("splash.waitOppReplace")`、`subtitle = ""`、`variant = "neutral"`
     - `status === "RESULT" && battleResultData`:
       `key = "result:" + battleResultData.winner`、`title = t("splash.battleFinish")`、`subtitle = ""`、`variant = "gold"`
   - `key && key !== lastSplashKeyRef.current` のときのみ `lastSplashKeyRef.current = key` を更新して `setSplash(...)` を呼ぶ。
3. **自動消去タイマーと再戦時のリセット**:
   - `splash` セット後 `950ms` で `setSplash(null)` にするタイマーを設置する。
   - `handleOnlineRematch` および相手側の再戦検知（`oppRematched`）時に `lastSplashKeyRef.current = ""` と `setSplash(null)` を実行する。
4. **JSX への配置**:
   - `.battle-screen` 内に `<PhaseSplashOverlay splash={splash} />` を配置する。

---

## 5. コーディング規約（リポジトリ共通ルール）

`AGENTS.md` に従い、以下を厳守してください。

- **コメント規約**: 実装ステップ番号（`Step X` 等）や「新規追加」などの変更履歴コメントは書かないでください。アニメーション時間や `pointer-events: none` の意図など、制約・理由（Why）のみを簡潔に記述してください。
- **既存 CSS との整合**: `.battle-screen` の `position: relative; overflow: hidden;` 内に収まるよう配置してください。

---

## 6. 検証手順

修正後、`battle-app/` ディレクトリで以下を実行し、ビルド・単体テスト・E2E テストがすべてパスすることを確認してください。

```bash
cd battle-app

# 1. 本番ビルド確認
npm run build

# 2. 単体テスト回帰確認
node test-fatigue.mjs
node verify-effectiveness.mjs
node verify-unit.mjs

# 3. E2E テスト実行（スプラッシュが既存操作をブロックしないことの確認）
npm run test:e2e
```

### 挙動確認チェックリスト

- バトル開始直後に「P1の ターン！」（オンラインなら「1 ターン目！」、最終ターンは「さいしゅう ターン！」）がフェードインし、約1秒後にフェードアウトして消えること。
- スプラッシュ表示中でも、待たずにポケモンカードをクリックして選択できること（`pointer-events: none` が効いていること）。
- ポケモンを選択したあと「もどる／選び直し」をしてもスプラッシュが重複再生されないこと。
- オンライン対戦で 1秒ポーリングが走ってもスプラッシュが再発火しないこと。
- ひんし発生後の交代フェーズや、ターン終了時の「バトル しゅうりょう！」でも対応するスプラッシュが 1回だけ表示されること。
