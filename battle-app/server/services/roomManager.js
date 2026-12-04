// ルーム管理モジュール（Step Net-1）
// インメモリルームストア・フェーズ遷移・プレイヤー視点サニタイズ・TTL掃除。
// ESM（package.json の "type": "module" に合わせる）。
// Node.js 標準の crypto を使用（新規パッケージなし）。

import { randomInt } from 'node:crypto';
import {
  initSideState,
  countAlive,
  resolveTurn,
  MAX_TURNS,
} from './battleEngine.js';

// ルームのTTL：30分間操作がない古いルームは自動削除
const ROOM_TTL_MS = 30 * 60 * 1000;

// インメモリルームストア
const rooms = new Map();

/** API 层から送出するビジネスエラー（HTTP ステータス付き） */
export class RoomError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function isPlayer(player) {
  return player === 'P1' || player === 'P2';
}

/** 4桁の数字文字列（既存ルームと重複しないよう生成） */
function generateRoomCode() {
  let code;
  do {
    code = String(randomInt(1000, 10000));
  } while (rooms.has(code));
  return code;
}

/** 30分以上操作がないルームを削除する */
export function cleanupStaleRooms() {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (now - room.updatedAt > ROOM_TTL_MS) {
      rooms.delete(code);
    }
  }
}

// 定期タイマー（unref でプロセス終了をブロックしない）
const reaperTimer = setInterval(cleanupStaleRooms, 60 * 1000);
reaperTimer.unref();

// ---------------------------------------------------------------------------
// 内部ヘルパー
// ---------------------------------------------------------------------------

function makePlayerState(joined) {
  return {
    joined,
    team: null,
    field: null,
    bench: null,
    initialTotal: null,
    selectedIndex: null,
  };
}

function validateTeam(team) {
  if (!Array.isArray(team)) {
    throw new RoomError(400, 'team は配列である必要があります');
  }
  if (team.length < 1 || team.length > 6) {
    throw new RoomError(400, 'team は 1〜6 体の配列である必要があります');
  }
  for (const p of team) {
    if (typeof p !== 'object' || p === null) {
      throw new RoomError(400, 'team の要素はポケモンオブジェクトである必要があります');
    }
    if (typeof p.name !== 'string' || p.name.trim() === '') {
      throw new RoomError(400, '各ポケモンに name（空文字不可）が必要です');
    }
    if (typeof p.maxHp !== 'number' || !Number.isInteger(p.maxHp) || p.maxHp <= 0) {
      throw new RoomError(400, '各ポケモンに正の整数の maxHp が必要です');
    }
  }
}

/** 両者のパーティが揃った（または再戦時）SELECT 初期状態を適用する */
function resetToSelect(room) {
  room.status = 'SELECT';
  room.turn = 1;
  room.pendingReplaces = { P1: false, P2: false };
  room.lastTurnResult = null;
  room.battleResult = null;
}

// ---------------------------------------------------------------------------
// ① ルームデータ構造（インメモリ Map）
// ---------------------------------------------------------------------------

/**
 * P1 がルーム新規作成する。
 * @param {Array<object>} [initialTeam] - 作成と同時に渡すパーティ（任意）
 */
export function createRoom(initialTeam) {
  if (initialTeam !== undefined && initialTeam !== null) {
    validateTeam(initialTeam);
  }
  const room = {
    code: generateRoomCode(),
    status: 'WAITING_P2',
    turn: 1,
    maxTurns: MAX_TURNS,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    pendingReplaces: { P1: false, P2: false },
    lastTurnResult: null,
    battleResult: null,
    P1: makePlayerState(true),
    P2: makePlayerState(false),
  };
  rooms.set(room.code, room);
  if (initialTeam) {
    registerTeamInternal(room, 'P1', initialTeam);
  }
  return room;
}

/**
 * ルームを取得する。存在しない場合は null。
 * リクエスト時のTTL掃除をここで実行する。
 */
export function getRoom(code) {
  cleanupStaleRooms();
  const room = rooms.get(code);
  return room || null;
}

/** P2 が合言葉で入室する */
export function joinRoom(code) {
  const room = getRoom(code);
  if (!room) throw new RoomError(404, 'ルームが見つかりません');
  if (room.P2.joined) throw new RoomError(409, 'このルームは満員です');
  room.P2.joined = true;
  room.updatedAt = Date.now();
  // 両者のパーティが既に揃っていた場合は即バトル開始
  if (room.P1.team && room.P2.team) {
    resetToSelect(room);
  } else {
    room.status = 'TEAM_SETUP';
  }
  return room;
}

/**
 * パーティ登録（1〜6体）。initSideState で初期化して保存。
 * P1・P2 両者のパーティが揃った瞬間、status を 'SELECT'、turn = 1 に遷移。
 */
export function registerTeam(code, player, team) {
  const room = getRoom(code);
  if (!room) throw new RoomError(404, 'ルームが見つかりません');
  if (!isPlayer(player)) throw new RoomError(400, 'player は P1 または P2 である必要があります');
  validateTeam(team);
  registerTeamInternal(room, player, team);
  room.updatedAt = Date.now();
  if (room.P1.team && room.P2.team) {
    resetToSelect(room);
  }
  return room;
}

function registerTeamInternal(room, player, team) {
  const side = initSideState(team);
  const p = room[player];
  p.team = team;
  p.field = side.field;
  p.bench = side.bench;
  p.initialTotal = side.initialTotal;
}

// ---------------------------------------------------------------------------
// ② ブラインド選択・控え情報のサニタイズ
// ---------------------------------------------------------------------------

/**
 * ポーリング用の状態を、指定プレイヤー視点でサニタイズして返す。
 * viewer は 'P1' / 'P2'（未指定時は 'SPECTATOR' 扱い）。
 *
 * カンニング防止：
 * - SELECT 中：相手の selectedIndex は隠す（hasSelected のみ返す）
 * - TEAM_SETUP 中：相手のパーティ詳細は伏せる（hasTeam のみ返す）
 * - 控えの詳細は本人視点のみ返す（相手は benchCount のみ）
 */
export function serializeRoomForPlayer(room, viewer) {
  const isBattlePhase =
    room.status === 'SELECT' ||
    room.status === 'REPLACE' ||
    room.status === 'RESULT';

  const sideView = (key) => {
    const side = room[key];
    const opp = room[key === 'P1' ? 'P2' : 'P1'];
    return {
      joined: side.joined,
      hasTeam: !!side.team,
      hasSelected: side.selectedIndex !== null,
      needsReplace: room.pendingReplaces[key],
      koCount:
        isBattlePhase && side.initialTotal
          ? Math.max(0, opp.initialTotal - countAlive(opp.field, opp.bench))
          : 0,
      benchCount: side.bench ? side.bench.length : 0,
      field: isBattlePhase && side.field ? side.field : [],
      bench: viewer === key && side.bench ? side.bench : [],
    };
  };

  return {
    roomCode: room.code,
    status: room.status,
    turn: room.turn,
    maxTurns: room.maxTurns,
    updatedAt: room.updatedAt,
    you: viewer,
    players: {
      P1: sideView('P1'),
      P2: sideView('P2'),
    },
    lastTurnResult: room.lastTurnResult,
    battleResult: room.battleResult,
  };
}

// ---------------------------------------------------------------------------
// ③ 操作ハンドラー
// ---------------------------------------------------------------------------

/**
 * 攻撃ポケモンの選択確定。
 * P1・P2 両者の selectedIndex が揃った瞬間、resolveTurn を実行して
 * room.lastTurnResult（turnNumber 付き）を保存し、双方の selectedIndex を
 * null に戻して次の status（'SELECT' / 'REPLACE' / 'RESULT'）へ遷移する。
 */
export function selectPokemon(code, player, index) {
  const room = getRoom(code);
  if (!room) throw new RoomError(404, 'ルームが見つかりません');
  if (!isPlayer(player)) throw new RoomError(400, 'player は P1 または P2 である必要があります');
  if (room.status !== 'SELECT') {
    throw new RoomError(400, '現在 SELECT フェーズでないため選択できません');
  }
  const side = room[player];
  const idx = Number(index);
  if (!Number.isInteger(idx) || idx < 0 || idx >= side.field.length) {
    throw new RoomError(400, 'index が不正です');
  }
  const pokemon = side.field[idx];
  if (pokemon.isFainted || pokemon.currentHp <= 0) {
    throw new RoomError(400, '戦闘不能のポケモンは選択できません');
  }
  if (pokemon.fatigueTurns > 0) {
    throw new RoomError(400, '疲労中のポケモンは選択できません');
  }

  side.selectedIndex = idx;
  room.updatedAt = Date.now();

  // まだ片方だけ選択：ターンは実行しない
  if (room.P1.selectedIndex === null || room.P2.selectedIndex === null) {
    return room;
  }

  // 両者選択揃い：resolveTurn を実行
  const p1Sel = room.P1.selectedIndex;
  const p2Sel = room.P2.selectedIndex;
  const res = resolveTurn(
    {
      p1Field: room.P1.field,
      p2Field: room.P2.field,
      p1Bench: room.P1.bench,
      p2Bench: room.P2.bench,
      p1InitialTotal: room.P1.initialTotal,
      p2InitialTotal: room.P2.initialTotal,
      turn: room.turn,
    },
    p1Sel,
    p2Sel,
  );
  room.P1.field = res.p1Field;
  room.P2.field = res.p2Field;
  room.lastTurnResult = res.turnResult;
  room.P1.selectedIndex = null;
  room.P2.selectedIndex = null;
  room.pendingReplaces = res.turnResult.pendingReplaces;
  room.turn = res.nextTurn;
  if (res.turnResult.nextStatus === 'RESULT') {
    room.status = 'RESULT';
    room.battleResult = res.turnResult.battleResult;
  } else if (res.turnResult.nextStatus === 'REPLACE') {
    room.status = 'REPLACE';
  } else {
    room.status = 'SELECT';
  }
  room.updatedAt = Date.now();
  return room;
}

/**
 * ひんし時の控え交代。
 * 最初の戦闘不能スロットに控えを投入し、控えリストから削除。
 * 複数体同時ダウン対応：まだ戦闘不能スロットがあり控えが残っていれば
 * pendingReplaces[player] = true を維持。
 * 両者の交代がすべて完了したら turn += 1 して status = 'SELECT'。
 */
export function replacePokemon(code, player, benchIndex) {
  const room = getRoom(code);
  if (!room) throw new RoomError(404, 'ルームが見つかりません');
  if (!isPlayer(player)) throw new RoomError(400, 'player は P1 または P2 である必要があります');
  if (room.status !== 'REPLACE') {
    throw new RoomError(400, '現在 REPLACE フェーズでないため交代できません');
  }
  if (!room.pendingReplaces[player]) {
    throw new RoomError(400, 'このプレイヤーには交代の必要がありません');
  }
  const side = room[player];
  const idx = Number(benchIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx >= side.bench.length) {
    throw new RoomError(400, 'benchIndex が不正です');
  }
  const faintedIndex = side.field.findIndex((p) => p.isFainted);
  if (faintedIndex === -1) {
    throw new RoomError(400, '戦闘不能スロットがありません');
  }

  const benchPokemon = side.bench[idx];
  const freshPokemon = {
    ...benchPokemon,
    atk: typeof benchPokemon.atk === 'number' ? benchPokemon.atk : 100,
    def: typeof benchPokemon.def === 'number' ? benchPokemon.def : 100,
    spd: typeof benchPokemon.spd === 'number' ? benchPokemon.spd : 3,
    currentHp: benchPokemon.maxHp,
    isFainted: false,
    fatigueTurns: 0,
  };
  side.field = side.field.map((p, i) => (i === faintedIndex ? freshPokemon : p));
  side.bench = side.bench.filter((_, i) => i !== idx);

  // 複数体同時ダウンの継続判定
  room.pendingReplaces[player] =
    side.field.some((p) => p.isFainted) && side.bench.length > 0;
  room.updatedAt = Date.now();

  // 両者の交代がすべて完了 → 次のターンへ
  if (!room.pendingReplaces.P1 && !room.pendingReplaces.P2) {
    room.turn += 1;
    room.status = 'SELECT';
  }
  return room;
}

/**
 * 同じルームで再戦。
 * 登録済みパーティを使って initSideState で両者の HP・疲労・ターン数（1）・
 * lastTurnResult・battleResult を初期化し、status = 'SELECT' に戻す。
 */
export function rematch(code, player) {
  const room = getRoom(code);
  if (!room) throw new RoomError(404, 'ルームが見つかりません');
  if (!isPlayer(player)) throw new RoomError(400, 'player は P1 または P2 である必要があります');
  if (room.status !== 'RESULT') {
    throw new RoomError(400, '再戦は試合終了（RESULT）後のみ利用できます');
  }
  for (const key of ['P1', 'P2']) {
    const p = room[key];
    if (!p.team) throw new RoomError(400, '登録されたパーティがないため再戦できません');
    const side = initSideState(p.team);
    p.field = side.field;
    p.bench = side.bench;
    p.initialTotal = side.initialTotal;
    p.selectedIndex = null;
  }
  room.turn = 1;
  room.pendingReplaces = { P1: false, P2: false };
  room.lastTurnResult = null;
  room.battleResult = null;
  room.status = 'SELECT';
  room.updatedAt = Date.now();
  return room;
}
