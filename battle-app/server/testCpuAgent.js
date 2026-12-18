// CPU 思考モジュールの単体テスト（Step Bot-1）
// 実行方法：node server/testCpuAgent.js
// ESM（package.json の "type": "module" に合わせる）。
// Node.js 標準の node:assert を使用（新規パッケージなし）。

import assert from 'node:assert/strict';
import {
  chooseAttackIndex,
  chooseBenchIndex,
  pickCpuTeam,
} from './cpuAgent.js';

// ---------------------------------------------------------------------------
// テストランナー（集計・報告）
// ---------------------------------------------------------------------------
let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err.message}`);
  }
}

// ---------------------------------------------------------------------------
// ポケモン生成ヘルパー
// ---------------------------------------------------------------------------
function makePokemon(name, { maxHp = 100, atk = 100, def = 100, spd = 3, currentHp, isFainted = false, fatigueTurns = 0 } = {}) {
  return {
    name,
    maxHp,
    atk,
    def,
    spd,
    currentHp: currentHp ?? maxHp,
    isFainted,
    fatigueTurns,
  };
}

// ---------------------------------------------------------------------------
// chooseAttackIndex
// ---------------------------------------------------------------------------
console.log('\nchooseAttackIndex');

// 1. random：ひんし 1体・疲労中 1体・元気 1体 → 疲労中も候補のため 0/2 を返す
test('random: 疲労中も候補（ひんしのみ除外）', () => {
  const room = {
    P2: {
      field: [
        makePokemon('A', { fatigueTurns: 2 }), // 疲労中（候補）
        makePokemon('B', { isFainted: true }), // ひんし（候補外）
        makePokemon('C'),                      // 元気（候補）
      ],
    },
  };
  const idx = chooseAttackIndex(room, 'P2', 'random');
  assert.ok(idx === 0 || idx === 2, `idx=${idx}`);
});

// 2. random：3体すべてひんし → null
test('random: 3体すべてひんしで null', () => {
  const room = {
    P2: {
      field: [
        makePokemon('A', { isFainted: true }),
        makePokemon('B', { isFainted: true }),
        makePokemon('C', { isFainted: true }),
      ],
    },
  };
  const idx = chooseAttackIndex(room, 'P2', 'random');
  assert.equal(idx, null);
});

// 補足：field が空 → null
test('random: field が空で null', () => {
  const room = { P2: { field: [] } };
  assert.equal(chooseAttackIndex(room, 'P2', 'random'), null);
});

// 補足：シリアライズ済み構造（players.P2.field）でも安全に取得できる
test('random: シリアライズ済み構造（players.P2）でも動作', () => {
  const room = {
    players: {
      P2: {
        field: [
          makePokemon('A', { isFainted: true }), // 候補外
          makePokemon('B'),                      // 唯一の候補
        ],
      },
    },
  };
  const idx = chooseAttackIndex(room, 'P2', 'random');
  assert.equal(idx, 1);
});

// 3. normal：元気な候補から atk・spd が最も高いポケモンを選ぶ
test('normal: atk・spd 最大の元気な候補を選ぶ', () => {
  const room = {
    P2: {
      field: [
        makePokemon('A', { atk: 100, spd: 3 }), // 156
        makePokemon('B', { atk: 200, spd: 5 }), // 280（最高）
        makePokemon('C', { atk: 150, spd: 4 }), // 218
      ],
    },
  };
  const idx = chooseAttackIndex(room, 'P2', 'normal');
  assert.equal(idx, 1);
});

// 補足：normal でもひんしは候補から除外される（疲労中は候補）
test('normal: ひんしのみ候補から除外（疲労中は候補）', () => {
  const room = {
    P2: {
      field: [
        makePokemon('A', { atk: 500, spd: 10, fatigueTurns: 2 }), // 疲労中 → 候補（スコア減衰: 515）
        makePokemon('B', { atk: 500, spd: 10, isFainted: true }), // ひんし → 除外
        makePokemon('C', { atk: 100, spd: 3 }),                  // 元気（スコア: 156）
      ],
    },
  };
  const idx = chooseAttackIndex(room, 'P2', 'normal');
  assert.equal(idx, 0);
});

// 補足：normal では疲労がスコアを下げ、同等の元気個体が優先される
test('normal: 疲労でスコア減衰し同等の元気個体を選ぶ', () => {
  const room = {
    P2: {
      field: [
        makePokemon('A', { atk: 120, spd: 3, fatigueTurns: 2 }), // 146
        makePokemon('B', { atk: 120, spd: 3 }),                  // 176（最高）
        makePokemon('C', { atk: 100, spd: 3 }),                  // 156
      ],
    },
  };
  const idx = chooseAttackIndex(room, 'P2', 'normal');
  assert.equal(idx, 1);
});

// 補足：未知の level は random にフォールバック（有効なインデックスを返す）
test('未知の level は random にフォールバック', () => {
  const room = { P2: { field: [makePokemon('A'), makePokemon('B')] } };
  const idx = chooseAttackIndex(room, 'P2', 'unknown');
  assert.ok(idx === 0 || idx === 1, `idx=${idx}`);
});

// 補足：純粋性 — room を mutate しない
test('純粋性: chooseAttackIndex は room を mutate しない', () => {
  const room = { P2: { field: [makePokemon('A'), makePokemon('B')] } };
  const before = JSON.stringify(room);
  chooseAttackIndex(room, 'P2', 'random');
  chooseAttackIndex(room, 'P2', 'normal');
  assert.equal(JSON.stringify(room), before);
});

// ---------------------------------------------------------------------------
// chooseBenchIndex
// ---------------------------------------------------------------------------
console.log('\nchooseBenchIndex');

// 1. random：3体の控えで有効なインデックス（0〜2）を返す
test('random: 3体の控えで有効なインデックス（0〜2）を返す', () => {
  const room = {
    P2: { bench: [makePokemon('A'), makePokemon('B'), makePokemon('C')] },
  };
  const idx = chooseBenchIndex(room, 'P2', 'random');
  assert.ok(idx >= 0 && idx <= 2, `idx=${idx}`);
});

// 2. normal：(maxHp + atk) が最大の控えを選ぶ
test('normal: maxHp+atk 最大の控えを選ぶ', () => {
  const room = {
    P2: {
      bench: [
        makePokemon('A', { maxHp: 100, atk: 100 }), // 200
        makePokemon('B', { maxHp: 300, atk: 250 }), // 550（最高）
        makePokemon('C', { maxHp: 200, atk: 150 }), // 350
      ],
    },
  };
  const idx = chooseBenchIndex(room, 'P2', 'normal');
  assert.equal(idx, 1);
});

// 3. 控えが空 → null（random / normal 両方）
test('控えが空で null（random / normal）', () => {
  const room = { P2: { bench: [] } };
  assert.equal(chooseBenchIndex(room, 'P2', 'random'), null);
  assert.equal(chooseBenchIndex(room, 'P2', 'normal'), null);
});

// 補足：bench 未定義（未取得）→ null
test('bench 未定義で null', () => {
  const room = { P2: {} };
  assert.equal(chooseBenchIndex(room, 'P2', 'random'), null);
});

// 補足：シリアライズ済み構造（players.P2.bench）でも動作
test('シリアライズ済み構造（players.P2）でも動作', () => {
  const room = {
    players: {
      P2: {
        bench: [
          makePokemon('A', { maxHp: 100, atk: 100 }),
          makePokemon('B', { maxHp: 900, atk: 900 }), // 最高
        ],
      },
    },
  };
  assert.equal(chooseBenchIndex(room, 'P2', 'normal'), 1);
});

// 補足：純粋性 — room を mutate しない
test('純粋性: chooseBenchIndex は room を mutate しない', () => {
  const room = { P2: { bench: [makePokemon('A'), makePokemon('B')] } };
  const before = JSON.stringify(room);
  chooseBenchIndex(room, 'P2', 'random');
  chooseBenchIndex(room, 'P2', 'normal');
  assert.equal(JSON.stringify(room), before);
});

// ---------------------------------------------------------------------------
// pickCpuTeam
// ---------------------------------------------------------------------------
console.log('\npickCpuTeam');

// 1. プールが 10体のとき、重複なしで 6体。元配列が変更されないことを確認。
test('pool 10体で重複なし 6体を返し、元配列を mutate しない', () => {
  const pool = Array.from({ length: 10 }, (_, i) => makePokemon(`P${i}`, { atk: 100 + i }));
  const original = JSON.stringify(pool);
  const namesBefore = pool.map((p) => p.name);

  const team = pickCpuTeam(pool, 6);
  assert.equal(team.length, 6);
  // 重複なし
  assert.equal(new Set(team.map((p) => p.name)).size, 6);
  // 元配列は不変（内容・順序・長さがすべて同一）
  assert.equal(JSON.stringify(pool), original);
  assert.deepEqual(pool.map((p) => p.name), namesBefore);
  // シャローコピー（同一参照でない）
  assert.ok(team.every((p) => !pool.includes(p)));
});

// 2. プールが 2体のとき、重複許可で 6体を返す。
test('pool 2体で重複許可 6体を返す', () => {
  const pool = [makePokemon('A'), makePokemon('B')];
  const team = pickCpuTeam(pool, 6);
  assert.equal(team.length, 6);
  // 各要素は pool のいずれかのポケモン
  assert.ok(team.every((p) => p.name === 'A' || p.name === 'B'));
});

// 補足：空・非配列 → 空配列 []
test('空プール・非配列で空配列を返す', () => {
  assert.deepEqual(pickCpuTeam([]), []);
  assert.deepEqual(pickCpuTeam(null), []);
  assert.deepEqual(pickCpuTeam(undefined), []);
  assert.deepEqual(pickCpuTeam('not-an-array'), []);
});

// 補足：count を尊重して返す
test('count を尊重して返す', () => {
  const pool = Array.from({ length: 8 }, (_, i) => makePokemon(`P${i}`));
  assert.equal(pickCpuTeam(pool, 4).length, 4);
});

// 補足：返却要素はシャローコピー（元データへの参照共有を防ぐ）
test('返却要素はシャローコピー（元データと参照を共有しない）', () => {
  const pool = [makePokemon('A'), makePokemon('B'), makePokemon('C')];
  const team = pickCpuTeam(pool, 3);
  const originalFirst = pool.find((p) => p.name === team[0].name);
  team[0].name = 'CHANGED';
  assert.notEqual(originalFirst.name, 'CHANGED'); // 元データは不変
});

// ---------------------------------------------------------------------------
// 集計・結果報告
// ---------------------------------------------------------------------------
console.log(`\n結果：${passed} 件 PASS / ${failed} 件 FAIL`);
if (failed > 0) {
  process.exit(1);
}
