# 実装プラン：同速（すくみ）先攻ミニゲーム後の「ダメージ → 技エフェクト」順の逆転修正

## 背景・症状

ギミック技とすばやさが同じ場合、先攻チャレンジ（タイプ3すくみ）ミニゲームの
後に、**ダメージが入った後にわざのエフェクトが入る**という順番の逆転が発生する。

## 根本原因（調査結果）

演出自体（`src/utils/battleAnimation.js` の `playAttackSequence`）の順は
`announce → cutin → mega_evolve → windup → effect → hit → hp_drop` で正しい。

問題は `src/components/OnlineBattleScreen.jsx` の `pollOnce`（L250-289）内の
呼び出し順序：

```js
if (!isAnimatingRef.current) {
  syncFieldsFromState(state);   // ← まず「ダメージ後」の HP・姿を先行反映
}
...
checkNewTurnResult(state);      // ← 後に演出を開始
```

新しい `lastTurnResult` を**ポーリング（GET）で初めて受けたとき**、
`syncFieldsFromState` が先に走り、HPバーが演出開始前に落ちた状態からアニメが
始まる。結果、表示順が「ダメージ → 技エフェクト」に逆転する。

### なぜ同速（すくみ）時に顕著か

- **通常ターン（CPU戦）**：ターンは P1 の自身の `POST /select` 内で解決され、
  レスポンス経由で届く。`handleConfirm` / `handleTimingComplete`
  （`src/hooks/useRoomActions.js`）は `checkNewTurnResult` → `syncFieldsFromState`
  の順で、`playTurnResultSequence` が同期的に `isAnimatingRef.current = true`
 を立てるため同期はスキップされ、正しい順で見える。
- **すくみターン**：ターン解決は**別のリクエスト（`POST /tiebreak`）**で行われる。
  1 秒間隔の GET ポーリングがその POST と競合すると、ポーリング側が先に
  解決済み状態を見て `pollOnce` で HP を先行反映 → 逆転。
  さらに P1 が 10 秒以内に押さなかった場合、サーバー側の
  `autoAdvanceTiebreak`（`server/services/roomManager.js`）が期限切れで
  自動解決するため、**ターン結果が純粋にポーリング経由でしか届かない**ケースも
  生じ、この経路では必ず逆転が見える。

## 変更内容

### 1. `src/components/OnlineBattleScreen.jsx` の `pollOnce` 内の順序を統一

`checkNewTurnResult(state)` を `syncFieldsFromState(state)` より**前に**
呼ぶ（提出ハンドラー `useRoomActions.js` と同一の順序にする）。

**変更前（L250-289 の該当箇所）:**

```js
const pollOnce = async () => {
  try {
    const state = await fetchRoomState(roomCode, myPlayer);
    if (cancelled) return;
    latestStateRef.current = state;
    setRoomState(state);
    if (!isAnimatingRef.current) {
      syncFieldsFromState(state);      // ← 先行反映（原因）
    }
    const oppRematched = ...;
    if (oppRematched) { ... }
    checkNewTurnResult(state);         // ← 演出開始（後に）
  } catch (err) { ... }
};
```

**変更後:**

```js
const pollOnce = async () => {
  try {
    const state = await fetchRoomState(roomCode, myPlayer);
    if (cancelled) return;
    latestStateRef.current = state;
    setRoomState(state);
    checkNewTurnResult(state);         // ← 先に演出開始（isAnimatingRef を同期的に true に）
    if (!isAnimatingRef.current) {
      syncFieldsFromState(state);      // ← 演出中でなければ同期のみ
    }
    const oppRematched = ...;
    if (oppRematched) { ... }
  } catch (err) { ... }
};
```

> 注：`oppRematched` ブロックは `checkNewTurnResult` が演出を開始した場合
> （`isAnimatingRef.current === true`）に到達しないことを前提にしている。
> `checkNewTurnResult` の直後に `syncFieldsFromState` を置いても、
> `oppRematched` の判定は `state.status === "SELECT"` 等の条件に依存するため
> 順序移動に影響されない。実装時にこの依存関係を確認すること。

### 2. 補足（任意・競合残りに対する防御）

ポーリングと提出が同時に届く競合自体は残るが、上記の順序統一で
「演出開始より前に状態が先行反映される」経路はなくなる。

追加の防御として、`playTurnResultSequence` の `finally`（L229-235）で
`syncFieldsFromState(latestStateRef.current || latestRoomState)` が
既に後処理として走っているため、変更は最小限で済む。

## 影響範囲

- 変更対象ファイル：`src/components/OnlineBattleScreen.jsx`（`pollOnce` のみ）
- 挙動変化：ポーリングでターン結果を初めて受けた場合、HP 先行反映がなくなり、
  演出開始後に `finally` 経由で正しく同期される。
- 提出ハンドラー（`useRoomActions.js`）は無変更（既に正しい順序）。
- サーバー側（`roomManager.js` / `battleEngine.js`）は無変更。

## 検証

1. `npm run build`（ビルド）
2. `npm run test:e2e`（モックサーバー E2E。同速すくみ経路を含む
   `e2e/online-tiebreak.spec.js` が走る）
3. 手動確認（vite dev）：
   - 同速のポケモン同士で CPU 戦 → すくみミニゲーム → 先攻攻撃
   - 技エフェクトが先に再生され、その後に HP が落ちることを確認
   - 通常ターン（非すくみ）でも順が維持されていることを確認
   - P1 が 10 秒押さず `autoAdvanceTiebreak` で自動解決されるケースでも順を確認

## 注意事項（コメント規約）

- 変更箇所には「Why（なぜその順序にするか）」を 1〜2 行で記す。
  例：`// ポーリングでターン結果を初めて受けたとき、HP の先行反映が演出より先に
  // 走り技エフェクトが逆転するため、演出開始（isAnimatingRef を同期的に true）を
  // 同期より先に呼ぶ`
- 変更履歴・実装フェーズ番号（History）は書かない。
- 自明な What 説明は書かない。
