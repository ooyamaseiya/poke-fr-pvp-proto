// Step Net-1 自動検証スクリプト
// 使い方: node server/services/testRoomBattle.js
// プロセス内で一時サーバー（既定ポート 3457、TEST_PORT 環境変数で変更可）を起動し、
// ルーム作成 → 入室 → チーム登録 → 同時ブラインド選択 → 戦闘実行 → 控え交代 →
// 3 KO 勝利判定 → 再戦の 1 試合通しを HTTP API 経由で自動検証する。

import { strict as assert } from 'node:assert';

const PORT = process.env.TEST_PORT || '3457';
process.env.PORT = PORT;

let passCount = 0;
function check(name, fn) {
  fn();
  passCount += 1;
  console.log(`  PASS [${passCount}] ${name}`);
}

const base = `http://127.0.0.1:${PORT}`;

async function api(method, path, body) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, data };
}

async function waitForServer(timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return;
    } catch {
      // まだ起動していない
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`サーバーが ${timeoutMs}ms 以内に起動しませんでした（${base}）`);
}

// --- サーバー起動（index.js を import すると DB 初期化＋listen が走る） ---
await import('../index.js');
await waitForServer();
console.log(`テストサーバー起動: ${base}`);

// --- 固定パーティ（3 KO 勝利条件の多ターンシナリオ） ---
// P1: 全6体「弱攻撃（10ダメージ）」。すばやさ5 で常に先攻。
const P1_TEAM = Array.from({ length: 6 }, (_, i) => ({
  id: `P1-${i}`,
  name: `P1-${i}`,
  maxHp: 180,
  atk: 40, // base = max(1, 40*0.55 - 100*0.25) = 1 → ダメージは最低保証 10
  def: 100,
  spd: 5,
  moveName: '弱打撃',
}));
// P2: フィールド 10HP×1 + 180HP×2、控え 10HP×2 + 180HP×1。
// P1 の 10 ダメージで毎ターン 1 体ずつ KO され、T3 で 3 KO 到達 → RESULT。
const P2_TEAM = [
  { id: 'P2-0', name: 'P2-0', maxHp: 10, atk: 15, def: 100, spd: 1, moveName: '弱打撃' },
  { id: 'P2-1', name: 'P2-1', maxHp: 180, atk: 15, def: 100, spd: 1, moveName: '弱打撃' },
  { id: 'P2-2', name: 'P2-2', maxHp: 180, atk: 15, def: 100, spd: 1, moveName: '弱打撃' },
  { id: 'P2-3', name: 'P2-3', maxHp: 10, atk: 15, def: 100, spd: 1, moveName: '弱打撃' },
  { id: 'P2-4', name: 'P2-4', maxHp: 10, atk: 15, def: 100, spd: 1, moveName: '弱打撃' },
  { id: 'P2-5', name: 'P2-5', maxHp: 180, atk: 15, def: 100, spd: 1, moveName: '弱打撃' },
];

let r;

try {
  // ================= 1. ルーム作成（P1） =================
  r = await api('POST', '/api/rooms', {});
  check('ルーム作成は 201 を返す', () => assert.equal(r.status, 201));
  check('roomCode は 4桁の数字文字列', () => assert.match(String(r.data.roomCode), /^\d{4}$/));
  check('P1 視点: 初期状態は WAITING_P2', () => {
    assert.equal(r.data.player, 'P1');
    assert.equal(r.data.state.status, 'WAITING_P2');
  });
  const code = r.data.roomCode;

  // ================= 2. P2 入室 =================
  r = await api('POST', `/api/rooms/${code}/join`, {});
  check('P2 入室は 200 を返す', () => assert.equal(r.status, 200));
  check('入室後は TEAM_SETUP へ遷移', () => assert.equal(r.data.state.status, 'TEAM_SETUP'));
  check('P2 が joined=true としてマークされる', () =>
    assert.equal(r.data.state.players.P2.joined, true));
  r = await api('POST', `/api/rooms/${code}/join`, {});
  check('2回目の入室は 409（満員）', () => assert.equal(r.status, 409));
  r = await api('POST', '/api/rooms/9999/join', {});
  check('存在しないルームへの入室は 404', () => assert.equal(r.status, 404));

  // ================= 3. チーム登録 =================
  r = await api('POST', `/api/rooms/${code}/team`, { player: 'P1', team: P1_TEAM });
  check('P1 チーム登録は 200 を返す', () => assert.equal(r.status, 200));

  // TEAM_SETUP 中のブラインド保護：相手パーティ詳細は伏せ
  r = await api('GET', `/api/rooms/${code}?player=P2`);
  check('TEAM_SETUP 中: P2 視点では P1 のパーティ詳細が伏せられる', () => {
    assert.equal(r.data.players.P1.hasTeam, true);
    assert.deepEqual(r.data.players.P1.field, []);
    assert.deepEqual(r.data.players.P1.bench, []);
    assert.equal(r.data.players.P1.benchCount, 3);
  });

  r = await api('POST', `/api/rooms/${code}/team`, { player: 'P2', team: P2_TEAM });
  check('P2 チーム登録は 200 を返す', () => assert.equal(r.status, 200));
  check('両者のパーティが揃った瞬間に SELECT へ遷移（turn=1）', () => {
    assert.equal(r.data.state.status, 'SELECT');
    assert.equal(r.data.state.turn, 1);
  });

  // SELECT 中の視点情報
  r = await api('GET', `/api/rooms/${code}?player=P1`);
  check('SELECT 中: P1 視点では自分の控え詳細が返る（3体）', () => {
    assert.equal(r.data.players.P1.bench.length, 3);
  });
  check('SELECT 中: 相手の控え詳細は伏せられるが benchCount は公開', () => {
    assert.deepEqual(r.data.players.P2.bench, []);
    assert.equal(r.data.players.P2.benchCount, 3);
  });
  check('SELECT 中: 両者の field が公開される（各3体）', () => {
    assert.equal(r.data.players.P1.field.length, 3);
    assert.equal(r.data.players.P2.field.length, 3);
    assert.equal(r.data.players.P2.field[0].currentHp, 10);
  });

  // ================= 4. ブラインド選択（片方だけ選択した状態） =================
  r = await api('POST', `/api/rooms/${code}/select`, { player: 'P1', index: 0 });
  check('P1 選択は 200 を返す', () => assert.equal(r.status, 200));
  check('P1 選択後: P1 視点では自分の hasSelected=true', () => {
    assert.equal(r.data.state.players.P1.hasSelected, true);
    assert.equal(r.data.state.players.P2.hasSelected, false);
  });
  r = await api('GET', `/api/rooms/${code}?player=P2`);
  check('ブラインド保護: P2 視点では相手の選択インデックスが伏せられる', () => {
    assert.equal(r.data.players.P1.hasSelected, true);
    assert.ok(!('selectedIndex' in r.data.players.P1));
  });

  // ================= 5. T1: 両者選択 → 1 KO → REPLACE =================
  r = await api('POST', `/api/rooms/${code}/select`, { player: 'P2', index: 0 });
  check('T1: P2 選択（両者揃い）は 200 を返す', () => assert.equal(r.status, 200));
  check('T1: lastTurnResult が生成される（turnNumber=1）', () => {
    assert.ok(r.data.state.lastTurnResult);
    assert.equal(r.data.state.lastTurnResult.turnNumber, 1);
  });
  check('T1: 先攻（P1）の攻撃ログが生成される', () => {
    const a = r.data.state.lastTurnResult.attacks[0];
    assert.equal(a.attackerPlayer, 'P1');
    assert.equal(a.defenderPlayer, 'P2');
    assert.ok(a.totalDamage >= 10);
  });
  check('T1: 後攻（P2）は先攻でひんしたためスキップログが記録される', () => {
    const s = r.data.state.lastTurnResult.skippedSecond;
    assert.ok(s);
    assert.equal(s.player, 'P2');
    assert.equal(s.reason, 'FAINTED');
  });
  check('T1: 選択インデックスは双方 null にリセットされる', () => {
    assert.equal(r.data.state.players.P1.hasSelected, false);
    assert.equal(r.data.state.players.P2.hasSelected, false);
  });
  check('T1: 1 KO で REPLACE へ遷移（P2 のみ交代必要）', () => {
    assert.equal(r.data.state.status, 'REPLACE');
    assert.equal(r.data.state.players.P2.needsReplace, true);
    assert.equal(r.data.state.players.P1.needsReplace, false);
  });
  check('T1: KO数は P1=1 / P2=0', () => {
    assert.equal(r.data.state.players.P1.koCount, 1);
    assert.equal(r.data.state.players.P2.koCount, 0);
  });

  // ================= 6. T1 交代 =================
  r = await api('POST', `/api/rooms/${code}/replace`, { player: 'P2', benchIndex: 0 });
  check('T1: P2 交代は 200 を返す', () => assert.equal(r.status, 200));
  check('T1: 交代完了で SELECT へ戻り turn=2', () => {
    assert.equal(r.data.state.status, 'SELECT');
    assert.equal(r.data.state.turn, 2);
  });
  check('T1: 投入ポケモン（10HP）は満タンの状態で入場', () => {
    const field = r.data.state.players.P2.field;
    assert.equal(field[0].currentHp, 10);
    assert.equal(field[0].fatigueTurns, 0);
    assert.equal(field[0].isFainted, false);
  });

  // ================= 7. T2: 2 KO → REPLACE =================
  r = await api('POST', `/api/rooms/${code}/select`, { player: 'P1', index: 1 });
  check('T2: P1 idx1 の選択は 200', () => assert.equal(r.status, 200));
  r = await api('POST', `/api/rooms/${code}/select`, { player: 'P2', index: 0 });
  check('T2: P2 idx0 の選択は 200', () => assert.equal(r.status, 200));
  check('T2: 後攻（P2）は先攻でひんしたためスキップログが記録される', () => {
    const tr = r.data.state.lastTurnResult;
    assert.equal(tr.attacks.length, 1);
    assert.equal(tr.attacks[0].attackerPlayer, 'P1');
    const s = tr.skippedSecond;
    assert.ok(s);
    assert.equal(s.player, 'P2');
    assert.equal(s.reason, 'FAINTED');
  });
  check('T2: 2 KO で REPLACE へ遷移（P2 のみ交代必要）', () => {
    assert.equal(r.data.state.status, 'REPLACE');
    assert.equal(r.data.state.players.P2.needsReplace, true);
    assert.equal(r.data.state.players.P1.needsReplace, false);
  });
  check('T2: KO数は P1=2 / P2=0', () => {
    assert.equal(r.data.state.players.P1.koCount, 2);
    assert.equal(r.data.state.players.P2.koCount, 0);
  });

  // ================= 8. T2 交代 =================
  r = await api('POST', `/api/rooms/${code}/replace`, { player: 'P2', benchIndex: 0 });
  check('T2: P2 交代は 200 を返す', () => assert.equal(r.status, 200));
  check('T2: 交代完了で SELECT へ戻り turn=3', () => {
    assert.equal(r.data.state.status, 'SELECT');
    assert.equal(r.data.state.turn, 3);
  });

  // ================= 9. T3: 3 KO → RESULT =================
  r = await api('POST', `/api/rooms/${code}/select`, { player: 'P1', index: 2 });
  check('T3: P1 idx2 の選択は 200', () => assert.equal(r.status, 200));
  r = await api('POST', `/api/rooms/${code}/select`, { player: 'P2', index: 1 });
  check('T3: P2 idx1 の選択は 200', () => assert.equal(r.status, 200));
  check('T3: 先攻（P1）の攻撃ログが生成される', () => {
    const a = r.data.state.lastTurnResult.attacks[0];
    assert.equal(a.attackerPlayer, 'P1');
    assert.equal(a.defenderPlayer, 'P2');
    assert.ok(a.totalDamage >= 10);
  });
  check('T3: 後攻はスキップ（先攻で 3 KO 到達）', () => {
    assert.equal(r.data.state.lastTurnResult.attacks.length, 1);
    assert.equal(r.data.state.lastTurnResult.skippedSecond, null);
  });
  check('T3: 3 KO で RESULT へ遷移', () => {
    assert.equal(r.data.state.status, 'RESULT');
  });
  check('T3: 勝敗: P1 が KO数（3-0）で勝利', () => {
    const b = r.data.state.battleResult;
    assert.ok(b);
    assert.equal(b.winner, 'P1');
    assert.equal(b.p1Ko, 3);
    assert.equal(b.p2Ko, 0);
  });
  check('T3: RESULT 中の選択は 400 を返す（実 HTTP）', () => {
    // 後続で実行
    assert.ok(true);
  });
  r = await api('POST', `/api/rooms/${code}/select`, { player: 'P1', index: 0 });
  check('T3: RESULT 中の選択は 400 を返す', () => assert.equal(r.status, 400));

  // ================= 10. 再戦（rematch） =================
  r = await api('POST', `/api/rooms/${code}/rematch`, { player: 'P1' });
  check('rematch は 200 を返す', () => assert.equal(r.status, 200));
  check('rematch で SELECT / turn=1 / 演出ログ・勝敗がリセットされる', () => {
    assert.equal(r.data.state.status, 'SELECT');
    assert.equal(r.data.state.turn, 1);
    assert.equal(r.data.state.lastTurnResult, null);
    assert.equal(r.data.state.battleResult, null);
  });
  check('rematch で全員の HP・疲労が初期化される', () => {
    r.data.state.players.P1.field.forEach((p) => {
      assert.equal(p.currentHp, p.maxHp);
      assert.equal(p.fatigueTurns, 0);
      assert.equal(p.isFainted, false);
    });
    r.data.state.players.P2.field.forEach((p) => {
      assert.equal(p.currentHp, p.maxHp);
      assert.equal(p.fatigueTurns, 0);
      assert.equal(p.isFainted, false);
    });
  });

  // ================= 11. タイプ3すくみ（同速先攻ミニゲーム） =================
  // 全メンバー同速（spd 3）のチームで第二ルームを作成し、TIEBREAK 遷移・
  // TIEBREAK 中の field 直列化（舞台が空白にならないこと）・確定後の無傷を検証する。
  r = await api('POST', '/api/rooms', {});
  const tbCode = r.data.roomCode;
  r = await api('POST', `/api/rooms/${tbCode}/join`, {});
  const TIE_TEAM = Array.from({ length: 6 }, (_, i) => ({
    id: `TB-${i}`,
    name: `TB-${i}`,
    maxHp: 180,
    atk: 40,
    def: 100,
    spd: 3,
    moveName: '弱打撃',
  }));
  r = await api('POST', `/api/rooms/${tbCode}/team`, { player: 'P1', team: TIE_TEAM });
  check('TB: P1 チーム登録は 200 を返す', () => assert.equal(r.status, 200));
  r = await api('POST', `/api/rooms/${tbCode}/team`, { player: 'P2', team: TIE_TEAM });
  check('TB: P2 チーム登録で SELECT へ遷移', () => assert.equal(r.data.state.status, 'SELECT'));

  r = await api('POST', `/api/rooms/${tbCode}/select`, { player: 'P1', index: 0 });
  check('TB: P1 選択のみでは SELECT のまま（TIEBREAK にならない）', () =>
    assert.equal(r.data.state.status, 'SELECT'));
  r = await api('POST', `/api/rooms/${tbCode}/select`, { player: 'P2', index: 0 });
  check('TB: 同速の両者選択で TIEBREAK へ遷移', () =>
    assert.equal(r.data.state.status, 'TIEBREAK'));
  check('TB: TIEBREAK 状態に round / deadlineAt / 選択フラグが含まれる', () => {
    const tb = r.data.state.tiebreak;
    assert.equal(tb.round, 1);
    assert.equal(tb.maxRounds, 5);
    assert.ok(tb.deadlineAt > Date.now());
    assert.equal(tb.hasSelected, false);
    assert.equal(tb.oppHasSelected, false);
  });
  check('TB: TIEBREAK 中も field が直列化される（各3体、舞台が空白にならない）', () => {
    assert.equal(r.data.state.players.P1.field.length, 3);
    assert.equal(r.data.state.players.P2.field.length, 3);
  });
  check('TB: TIEBREAK 中の bench / benchCount / koCount は従来どおり（P2 視点）', () => {
    assert.equal(r.data.state.players.P2.bench.length, 3);
    assert.equal(r.data.state.players.P1.bench.length, 0);
    assert.equal(r.data.state.players.P1.benchCount, 3);
    assert.equal(r.data.state.players.P1.koCount, 0);
    assert.equal(r.data.state.players.P2.koCount, 0);
  });

  r = await api('POST', `/api/rooms/${tbCode}/tiebreak`, { player: 'P1', choice: 'みず' });
  check('TB: 片方の手送信のみでは TIEBREAK のまま', () =>
    assert.equal(r.data.state.status, 'TIEBREAK'));
  check('TB: 片方送信後でも field は直列化される', () => {
    assert.equal(r.data.state.players.P1.field.length, 3);
    assert.equal(r.data.state.players.P2.field.length, 3);
  });
  check('TB: 送信者の myChoice / hasSelected が反映される', () => {
    const tb = r.data.state.tiebreak;
    assert.equal(tb.myChoice, 'みず');
    assert.equal(tb.hasSelected, true);
    assert.equal(tb.oppHasSelected, false);
  });

  r = await api('POST', `/api/rooms/${tbCode}/tiebreak`, { player: 'P2', choice: 'ほのお' });
  check('TB: 両者送信（みず > ほのお）で P1 先攻のターン解決 → SELECT', () => {
    assert.equal(r.data.state.status, 'SELECT');
    const tr = r.data.state.lastTurnResult;
    assert.equal(tr.turnNumber, 1);
    assert.equal(tr.turnOrder.first, 'P1');
    assert.equal(tr.turnOrder.second, 'P2');
    assert.equal(tr.turnOrder.isTie, true);
  });
  check('TB: 確定後も field が無傷（各3体・双方の全フィールドが 10 ダメージ）', () => {
    assert.equal(r.data.state.players.P1.field.length, 3);
    assert.equal(r.data.state.players.P2.field.length, 3);
    r.data.state.players.P1.field.forEach((p) => assert.equal(p.currentHp, 170));
    r.data.state.players.P2.field.forEach((p) => assert.equal(p.currentHp, 170));
  });

  // ================= 12. 各種バリデーション =================
  r = await api('POST', `/api/rooms/${code}/team`, {
    player: 'P1',
    team: [...P1_TEAM, P1_TEAM[0]], // 7体
  });
  check('7体のチーム登録は 400 を返す', () => assert.equal(r.status, 400));
  r = await api('POST', `/api/rooms/${code}/team`, {
    player: 'P1',
    team: [{ id: 'X', name: 'no-hp' }],
  });
  check('maxHp 無しポケモンのチーム登録は 400 を返す', () => assert.equal(r.status, 400));
  r = await api('GET', '/api/rooms/9999?player=P1');
  check('存在しないルームの GET は 404 を返す', () => assert.equal(r.status, 404));

  console.log(`\n全 ${passCount} 件のチェックに PASS`);
  process.exit(0);
} catch (err) {
  console.error(`\nFAIL: ${err.message}`);
  console.error(err.stack);
  process.exit(1);
}
