// CPU モード自動検証スクリプト（Step Bot-2）
// 使い方: node server/services/testCpuRoomBattle.js
// プロセス内で一時サーバー（既定ポート 3458、TEST_PORT 環境変数で変更可）を起動し、
// mode=cpu のルーム作成 → P1 チーム登録 → P1 の select/replace のみで 1 試合完走
// （CPU 自動応答：ターン計算・ひんし交代込み）→ 勝敗判定 → 再戦 の
// 通しを HTTP API 経由で自動検証する。

import { strict as assert } from 'node:assert';

const PORT = process.env.TEST_PORT || '3458';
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

// --- 固定パーティ（統計を固定して決定的なシミュレーションにする） ---
// P1: 全6体「弱攻撃（10ダメージ）」。すばやさ5 で常に先攻。
const P1_TEAM = Array.from({ length: 6 }, (_, i) => ({
  id: `CPU-P1-${i}`,
  name: `CPU-P1-${i}`,
  maxHp: 180,
  atk: 40, // base = max(1, 40*0.55 - 100*0.25) = 1 → ダメージは最低保証 10
  def: 100,
  spd: 5,
  moveName: '弱打撃',
}));
// CPU (P2): フィールド3体は maxHp 10（P1 の 10 ダメージで必ずKO）、
//            控え3体は maxHp 180（弱攻撃に耐えて生存し続ける）。
const CPU_TEAM = [
  { id: 'CPU-0', name: 'CPU-0', maxHp: 10, atk: 15, def: 100, spd: 1, moveName: '弱打撃' },
  { id: 'CPU-1', name: 'CPU-1', maxHp: 10, atk: 15, def: 100, spd: 1, moveName: '弱打撃' },
  { id: 'CPU-2', name: 'CPU-2', maxHp: 10, atk: 15, def: 100, spd: 1, moveName: '弱打撃' },
  { id: 'CPU-3', name: 'CPU-3', maxHp: 180, atk: 15, def: 100, spd: 1, moveName: '弱打撃' },
  { id: 'CPU-4', name: 'CPU-4', maxHp: 180, atk: 15, def: 100, spd: 1, moveName: '弱打撃' },
  { id: 'CPU-5', name: 'CPU-5', maxHp: 180, atk: 15, def: 100, spd: 1, moveName: '弱打撃' },
];

let r;

try {
  // ================= 1. CPU ルーム作成＆即開始 =================
  r = await api('POST', '/api/rooms', { mode: 'cpu', aiLevel: 'normal', cpuTeam: CPU_TEAM });
  check('CPU ルーム作成は 201 を返す', () => assert.equal(r.status, 201));
  check('roomCode は 4桁の数字文字列', () => assert.match(String(r.data.roomCode), /^\d{4}$/));
  check('state に mode=cpu / aiLevel=normal が含まれる', () => {
    assert.equal(r.data.state.mode, 'cpu');
    assert.equal(r.data.state.aiLevel, 'normal');
  });
  check('作成時点で P2.joined=true かつ P2.hasTeam=true', () => {
    assert.equal(r.data.state.players.P2.joined, true);
    assert.equal(r.data.state.players.P2.hasTeam, true);
  });
  check('P1 の team 未渡しなので status は TEAM_SETUP', () =>
    assert.equal(r.data.state.status, 'TEAM_SETUP'));
  const code = r.data.roomCode;

  // CPU ルームでは P2 側への手動操作は拒否される
  r = await api('POST', `/api/rooms/${code}/join`, {});
  check('CPU ルームへの P2 入室は 409（満員）', () => assert.equal(r.status, 409));
  r = await api('POST', `/api/rooms/${code}/team`, { player: 'P2', team: CPU_TEAM });
  check('CPU モードでの P2 パーティ登録は 400', () => assert.equal(r.status, 400));

  // P1 チーム登録 → 即 SELECT
  r = await api('POST', `/api/rooms/${code}/team`, { player: 'P1', team: P1_TEAM });
  check('P1 チーム登録は 200 を返す', () => assert.equal(r.status, 200));
  check('P1 がチーム登録した瞬間に status=SELECT、turn=1', () => {
    assert.equal(r.data.state.status, 'SELECT');
    assert.equal(r.data.state.turn, 1);
  });
  check('SELECT 中: 両者の field が公開される（各3体）', () => {
    assert.equal(r.data.state.players.P1.field.length, 3);
    assert.equal(r.data.state.players.P2.field.length, 3);
  });

  // ================= 2. P1 のみの操作でターン進行 =================
  r = await api('POST', `/api/rooms/${code}/select`, { player: 'P1', index: 0 });
  check('P1 の select 1 回で 200 を返す', () => assert.equal(r.status, 200));
  check('lastTurnResult が生成される（turnNumber=1）', () => {
    assert.ok(r.data.state.lastTurnResult);
    assert.equal(r.data.state.lastTurnResult.turnNumber, 1);
  });
  check('先攻（P1）の攻撃ログが入っている', () => {
    const a = r.data.state.lastTurnResult.attacks[0];
    assert.equal(a.attackerPlayer, 'P1');
    assert.equal(a.defenderPlayer, 'P2');
    assert.ok(a.totalDamage >= 10);
  });
  check('後攻（CPU）は先攻でひんしたためスキップログが記録される', () => {
    const s = r.data.state.lastTurnResult.skippedSecond;
    assert.ok(s);
    assert.equal(s.player, 'P2');
    assert.equal(s.reason, 'FAINTED');
  });
  check('CPU 自動交代が完走し SELECT へ戻り turn=2', () => {
    assert.equal(r.data.state.status, 'SELECT');
    assert.equal(r.data.state.turn, 2);
  });
  check('CPU の控えは空になり、投入ポケモンは満タンの状態で入場', () => {
    assert.equal(r.data.state.players.P2.benchCount, 0);
    r.data.state.players.P2.field.forEach((p) => {
      assert.equal(p.currentHp, p.maxHp);
      assert.equal(p.isFainted, false);
      assert.equal(p.fatigueTurns, 0);
    });
  });
  check('P1 のフィールドは無傷（CPU は後攻スキップで攻撃していない）', () => {
    r.data.state.players.P1.field.forEach((p) => assert.equal(p.currentHp, 180));
  });

  // ================= 3. 1 試合完走（P1 の操作のみ、ひんし交代含む） =================
  // SELECT なら元気な先頭（疲労・ひんしなし）の先頭ポケモンを、
  // REPLACE なら控えの先頭を P1 が選択するだけ。
  // CPU（P2）のひんし交代はサーバーの自動応答フックが処理する。
  let ops = 0;
  while (r.data.state.status !== 'RESULT' && ops < 40) {
    const st = r.data.state;
    if (st.status === 'SELECT') {
      const idx = st.players.P1.field.findIndex(
        (p) => !p.isFainted && p.fatigueTurns === 0,
      );
      check(`操作 #${ops + 1}: P1 に選択可能なポケモンがいる（idx=${idx}）`, () =>
        assert.ok(idx >= 0));
      r = await api('POST', `/api/rooms/${code}/select`, { player: 'P1', index: idx });
    } else if (st.status === 'REPLACE') {
      r = await api('POST', `/api/rooms/${code}/replace`, {
        player: 'P1',
        benchIndex: 0,
      });
    } else {
      break;
    }
    check(`操作 #${ops + 1} は 200 を返す`, () => assert.equal(r.status, 200));
    ops += 1;
  }
  check('P1 の操作のみで RESULT（勝敗確定）に到達（詰まらず）', () =>
    assert.equal(r.data.state.status, 'RESULT'));
  check('勝敗: P1 が KO数（3-0）で勝利', () => {
    const b = r.data.state.battleResult;
    assert.ok(b);
    assert.equal(b.winner, 'P1');
    assert.equal(b.p1Ko, 3);
    assert.equal(b.p2Ko, 0);
  });

  // ================= 4. 再戦（rematch） =================
  r = await api('POST', `/api/rooms/${code}/rematch`, { player: 'P1' });
  check('rematch は 200 を返す', () => assert.equal(r.status, 200));
  check('rematch で SELECT / turn=1 / lastTurnResult=null / battleResult=null', () => {
    assert.equal(r.data.state.status, 'SELECT');
    assert.equal(r.data.state.turn, 1);
    assert.equal(r.data.state.lastTurnResult, null);
    assert.equal(r.data.state.battleResult, null);
  });
  check('rematch で全員の HP・疲労が初期化される（CPU 側は cpuTeam から再生）', () => {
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

  // 再戦後、再び P1 の select だけで 1 ターン目が解決できる
  r = await api('POST', `/api/rooms/${code}/select`, { player: 'P1', index: 0 });
  check('再戦後、P1 の select だけで 1 ターン目が解決される', () => {
    assert.equal(r.status, 200);
    assert.ok(r.data.state.lastTurnResult);
    assert.equal(r.data.state.lastTurnResult.turnNumber, 1);
    assert.equal(r.data.state.status, 'SELECT');
    assert.equal(r.data.state.turn, 2);
  });

  console.log(`\n全 ${passCount} 件のチェックに PASS`);
  process.exit(0);
} catch (err) {
  console.error(`\nFAIL: ${err.message}`);
  console.error(err.stack);
  process.exit(1);
}
