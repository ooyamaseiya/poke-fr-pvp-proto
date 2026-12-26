// ルーム管理モジュール（Step Net-1）
// インメモリルームストア・フェーズ遷移・プレイヤー視点サニタイズ・TTL掃除。
// ESM（package.json の "type": "module" に合わせる）。
// Node.js 標準の crypto を使用（新規パッケージなし）。

import { randomInt } from 'node:crypto';
import {
  initSideState,
  initFieldPokemon,
  countAlive,
  resolveTurn,
  getEffectiveAttacker,
  MAX_TURNS,
} from './battleEngine.js';
import { chooseAttackIndex, chooseBenchIndex } from '../cpuAgent.js';
import {
  TIEBREAK_CHOICES,
  TIEBREAK_MAX_ROUNDS,
  TIEBREAK_TIMEOUT_MS,
  judgeTiebreak,
  pickRandomTiebreakChoice,
  cpuTiebreakChoiceForRound,
} from '../../src/utils/battleLogic.js';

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
    gimmickUses: 2,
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
  // 重複禁止：同一ポケモン（同ID/同名）は1体まで。フロントの EntryScreen と同一ルール。
  for (let i = 0; i < team.length; i++) {
    for (let j = i + 1; j < team.length; j++) {
      const a = team[i];
      const b = team[j];
      const isDuplicate =
        a.id && b.id ? String(a.id) === String(b.id) : a.name === b.name;
      if (isDuplicate) {
        throw new RoomError(400, 'team に同じポケモンが含まれています（重複不可）');
      }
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
  room.tiebreak = null;
}

// ---------------------------------------------------------------------------
// ① ルームデータ構造（インメモリ Map）
// ---------------------------------------------------------------------------

/**
 * P1 がルーム新規作成する。
 * @param {Array<object>|object} [arg]
 *   - 旧形式：作成と同時に渡すパーティ（配列）。createRoom(team) 互換。
 *   - 新形式：{ team, mode = 'pvp', aiLevel = 'random', cpuTeam = null }
 *
 * CPU モード（mode === 'cpu'）：
 * - P2（CPU）は作成時点で joined = true になり、cpuTeam（6 体配列）で
 *   initSideState により即座に初期化される。
 * - P1 の team も同時に渡されていれば status = 'SELECT', turn = 1 で
 *   即バトル開始。P1 の team が未渡しなら status = 'TEAM_SETUP'
 *   （P1 がパーティ登録した瞬間に自動で SELECT へ遷移）。
 *
 * pvp モード（mode 未指定 or 'pvp'）：従来と同一の 2 人対戦ルームとして動作。
 */
export function createRoom(arg) {
  // 後方互換：旧形式 createRoom(team)（配列）もそのまま受け付ける
  const opts = Array.isArray(arg) ? { team: arg } : arg || {};
  const { team, cpuTeam } = opts;
  const mode = opts.mode === 'cpu' ? 'cpu' : 'pvp';
  const aiLevel =
    typeof opts.aiLevel === 'string' && opts.aiLevel !== ''
      ? opts.aiLevel
      : 'random';
  if (team !== undefined && team !== null) {
    validateTeam(team);
  }
  if (cpuTeam !== undefined && cpuTeam !== null) {
    validateTeam(cpuTeam);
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
    mode,
    aiLevel,
    P1: makePlayerState(true),
    P2: makePlayerState(false),
  };
  rooms.set(room.code, room);
  if (mode === 'cpu') {
    // CPU モード：P2（CPU）はルーム作成時点で即入室し、CPU パーティを初期化
    room.P2.joined = true;
    if (cpuTeam) {
      registerTeamInternal(room, 'P2', cpuTeam);
    }
    if (team) {
      // P1 のパーティも作成時点で揃っている → 即バトル開始
      registerTeamInternal(room, 'P1', team);
      resetToSelect(room);
    } else {
      // P1 がパーティ登録した瞬間に自動で SELECT へ遷移する
      room.status = 'TEAM_SETUP';
    }
  } else if (team) {
    registerTeamInternal(room, 'P1', team);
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
  if (!room) return null;
  // 期限切れの TIEBREAK はポーリング（GET）時にサーバー側で確定させる
  autoAdvanceTiebreak(room);
  return room;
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
  // CPU モード：P2（CPU）のパーティはサーバー管理のため手動登録不可
  if (room.mode === 'cpu' && player === 'P2') {
    throw new RoomError(400, 'CPUモードのルームでは P2（CPU）のパーティ登録はできません');
  }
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
 * - TIEBREAK 中：field は公開（両者の選択が確定済みで秘密ではなくなったため。
 *   隠すとクライアントの舞台が空白化し、演出中断時にポケモンが消えたままになる）
 */
export function serializeRoomForPlayer(room, viewer) {
  // TIEBREAK は両者が選択を確定した後のフェーズなので field はもはや秘密ではなく、
  // 隠すとクライアントの舞台がすくみ中に空白化し、演出中断時にポケモンが消えたままになる。
  const isBattlePhase =
    room.status === 'SELECT' ||
    room.status === 'REPLACE' ||
    room.status === 'RESULT' ||
    room.status === 'TIEBREAK';
  const opp = viewer === 'P1' ? 'P2' : 'P1';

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
      gimmickUses: side.gimmickUses ?? 2,
      field: isBattlePhase && side.field ? side.field : [],
      bench: viewer === key && side.bench ? side.bench : [],
    };
  };

  return {
    roomCode: room.code,
    status: room.status,
    turn: room.turn,
    maxTurns: room.maxTurns,
    mode: room.mode || 'pvp',
    aiLevel: room.aiLevel || 'random',
    updatedAt: room.updatedAt,
    you: viewer,
    players: {
      P1: sideView('P1'),
      P2: sideView('P2'),
    },
    lastTurnResult: room.lastTurnResult,
    battleResult: room.battleResult,
    // 相手の手自体は隠す（myChoice / oppHasSelected のみ）。TIEBREAK 中の状態。
    // lastResult は視点相対化（あなた/あいての手として表示するため）。
    tiebreak:
      room.status === 'TIEBREAK'
        ? {
            round: room.tiebreak.round,
            maxRounds: TIEBREAK_MAX_ROUNDS,
            deadlineAt: room.tiebreak.deadlineAt,
            myChoice: room.tiebreak.choices[viewer] ?? null,
            hasSelected: room.tiebreak.choices[viewer] !== null,
            oppHasSelected: room.tiebreak.choices[opp] !== null,
            lastResult: room.tiebreak.lastResult
              ? {
                  myChoice: room.tiebreak.lastResult[viewer === 'P1' ? 'p1Choice' : 'p2Choice'],
                  oppChoice: room.tiebreak.lastResult[viewer === 'P1' ? 'p2Choice' : 'p1Choice'],
                  outcome: room.tiebreak.lastResult.outcome,
                }
              : null,
          }
        : null,
  };
}

// ---------------------------------------------------------------------------
// ③ 操作ハンドラー
// ---------------------------------------------------------------------------

/**
 * 双方の現在の selectedIndex をもとに resolveTurn を実行し、
 * room.lastTurnResult（turnNumber 付き）・次フェーズ（'SELECT' / 'REPLACE' /
 * 'RESULT'）・turn を更新する。selectedIndex は null にリセットされる。
 * selectPokemon と runCpuAutoActions の両方から呼ぶ。
 */
function resolveCurrentTurn(room, forcedFirstPlayer = null) {
  const p1Sel = room.P1.selectedIndex;
  const p2Sel = room.P2.selectedIndex;
  const p1UseGimmick = Boolean(room.P1.useGimmick);
  const p2UseGimmick = Boolean(room.P2.useGimmick);
  const p1GimmickChargeMult = room.P1.gimmickChargeMult ?? 1;
  const p2GimmickChargeMult = room.P2.gimmickChargeMult ?? 1;
  const p1GimmickRank = room.P1.gimmickRank ?? '';
  const p2GimmickRank = room.P2.gimmickRank ?? '';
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
    p1UseGimmick,
    p2UseGimmick,
    p1GimmickChargeMult,
    p2GimmickChargeMult,
    p1GimmickRank,
    p2GimmickRank,
    forcedFirstPlayer,
  );
  room.P1.field = res.p1Field;
  room.P2.field = res.p2Field;
  room.lastTurnResult = res.turnResult;
  room.P1.selectedIndex = null;
  room.P2.selectedIndex = null;
  room.P1.useGimmick = false;
  room.P2.useGimmick = false;
  room.P1.gimmickChargeMult = 1;
  room.P2.gimmickChargeMult = 1;
  room.P1.gimmickRank = '';
  room.P2.gimmickRank = '';
  room.pendingReplaces = res.turnResult.pendingReplaces;
  room.turn = res.nextTurn;
  // ギミック使用数の減算（実際に発動した側のみに適用）
  if (p1UseGimmick && room.P1.field[p1Sel]?.hasUsedGimmick) {
    room.P1.gimmickUses = Math.max(0, (room.P1.gimmickUses ?? 2) - 1);
  }
  if (p2UseGimmick && room.P2.field[p2Sel]?.hasUsedGimmick) {
    room.P2.gimmickUses = Math.max(0, (room.P2.gimmickUses ?? 2) - 1);
  }
  if (res.turnResult.nextStatus === 'RESULT') {
    room.status = 'RESULT';
    room.battleResult = res.turnResult.battleResult;
  } else if (res.turnResult.nextStatus === 'REPLACE') {
    room.status = 'REPLACE';
  } else {
    room.status = 'SELECT';
  }
  room.updatedAt = Date.now();
}

// ---------------------------------------------------------------------------
// タイプ3すくみ（同速先攻ミニゲーム）
// ---------------------------------------------------------------------------

// 両者の選択が揃ったときの「同速」判定：メガ後 spd を用いる（getEffectiveAttacker）。
function isSpeedTie(room) {
  const p1Sel = room.P1.selectedIndex;
  const p2Sel = room.P2.selectedIndex;
  const p1 = getEffectiveAttacker(room.P1.field[p1Sel], Boolean(room.P1.useGimmick));
  const p2 = getEffectiveAttacker(room.P2.field[p2Sel], Boolean(room.P2.useGimmick));
  return p1.spd === p2.spd;
}

function startTiebreak(room) {
  room.status = 'TIEBREAK';
  room.tiebreak = {
    round: 1,
    deadlineAt: Date.now() + TIEBREAK_TIMEOUT_MS,
    choices: { P1: null, P2: null },
    lastResult: null,
  };
}

// 両者の手が揃った TIEBREAK を判定して進める。
// 勝者 / 最終ランダム：勝者を先攻でターン解決。あいこ：round<5 なら次ラウンドへ、
// round>=5（最大5回）ならランダムで先攻を決めてターン解決。
function resolveTiebreak(room) {
  const p1Choice = room.tiebreak.choices.P1;
  const p2Choice = room.tiebreak.choices.P2;
  const outcome = judgeTiebreak(p1Choice, p2Choice);
  if (outcome === 'P1' || outcome === 'P2') {
    room.tiebreak = null;
    resolveCurrentTurn(room, outcome);
    runCpuAutoActions(room);
    return;
  }
  // 引き分け
  if (room.tiebreak.round < TIEBREAK_MAX_ROUNDS) {
    room.tiebreak.lastResult = { p1Choice, p2Choice, outcome: 'DRAW' };
    room.tiebreak.round += 1;
    room.tiebreak.choices = { P1: null, P2: null };
    room.tiebreak.deadlineAt = Date.now() + TIEBREAK_TIMEOUT_MS;
    if (room.mode === 'cpu') {
      room.tiebreak.choices.P2 = cpuTiebreakChoiceForRound(room.tiebreak.round);
    }
    room.updatedAt = Date.now();
  } else {
    const winner = Math.random() < 0.5 ? 'P1' : 'P2';
    room.tiebreak = null;
    resolveCurrentTurn(room, winner);
    runCpuAutoActions(room);
  }
}

// 期限切れの TIEBREAK は未選択側にランダム補完して確定させる。
// ポーリング（getRoom）と /tiebreak 送信の両方で呼ぶ。
function autoAdvanceTiebreak(room) {
  if (room.status === 'TIEBREAK' && Date.now() > room.tiebreak.deadlineAt) {
    const tb = room.tiebreak;
    for (const key of ['P1', 'P2']) {
      if (tb.choices[key] === null) tb.choices[key] = pickRandomTiebreakChoice();
    }
    room.updatedAt = Date.now();
    resolveTiebreak(room);
  }
}

// /tiebreak 送信：期限切れなら「未選択の相手側」のみを乱数補完して確定させる。
// 送信者自身の手は常に尊重する（仕様：未選択だったプレイヤーのみ自動選択）。
function submitTiebreakChoice(room, player, choice) {
  const tb = room.tiebreak;
  if (Date.now() > tb.deadlineAt) {
    for (const key of ['P1', 'P2']) {
      if (key !== player && tb.choices[key] === null) {
        tb.choices[key] = pickRandomTiebreakChoice();
      }
    }
  }
  if (tb.choices[player] === null) {
    tb.choices[player] = choice;
  }
  room.updatedAt = Date.now();
  if (tb.choices.P1 !== null && tb.choices.P2 !== null) {
    resolveTiebreak(room);
  }
}

// 両者選択揃い：同速なら TIEBREAK、それ以外なら従来通りターン解決。
// selectPokemon（pvp）と runCpuAutoActions（cpu）の両方から呼ぶ。
function resolveBothSelections(room) {
  if (isSpeedTie(room)) {
    startTiebreak(room);
    if (room.mode === 'cpu') {
      room.tiebreak.choices.P2 = cpuTiebreakChoiceForRound(room.tiebreak.round);
    }
    room.updatedAt = Date.now();
  } else {
    resolveCurrentTurn(room);
  }
}

// 目押し追加倍率は 1.0 / 1.1 / 1.25 のみ許可（不正値は 1.0 に丸める）
const GIMMICK_CHARGE_MULTS = [1, 1.1, 1.25];
const GIMMICK_RANKS = ['PERFECT', 'GOOD', 'MISS'];

function normalizeGimmickCharge(mult) {
  const n = Number(mult);
  if (!Number.isFinite(n)) return 1;
  return GIMMICK_CHARGE_MULTS.find((m) => Math.abs(n - m) < 1e-9) ?? 1;
}

function normalizeGimmickRank(rank) {
  return GIMMICK_RANKS.includes(rank) ? rank : '';
}

/**
 * 操作ハンドラー共通の前段バリデーション：
 * 室存在 (404) → プレイヤー妥当性 (400) → CPUモード P2 ガード (400) →
 * フェーズチェック (400、メッセージは呼び出し側で指定)。
 */
function assertOperableRoom(room, player, status, statusMessage) {
  if (!room) throw new RoomError(404, 'ルームが見つかりません');
  if (!isPlayer(player)) throw new RoomError(400, 'player は P1 または P2 である必要があります');
  // CPU モード：P2（CPU）はサーバーが自動操作するためクライアント操作不可
  if (room.mode === 'cpu' && player === 'P2') {
    throw new RoomError(400, 'CPUモードのルームでは P2（CPU）の操作はできません');
  }
  if (room.status !== status) {
    throw new RoomError(400, statusMessage);
  }
}

/**
 * CPU ギミック抽選：残り使用数あり + gimmickType 持有 で約30%の確率で発動。
 * 発動時は MISS(40%) / GOOD(40%) / PERFECT(20%) を抽選して
 * 追加倍率・判定ランクを決定する（乱数呼び出しは2回・元実装と同一順）。
 */
function rollCpuGimmick(cpuPoke, gimmickUses) {
  const useGimmick =
    Number(gimmickUses) > 0 &&
    Boolean(cpuPoke?.gimmickType) &&
    !cpuPoke?.hasUsedGimmick &&
    Math.random() < 0.3;
  if (!useGimmick) return { useGimmick: false };
  const roll = Math.random();
  const rank = roll < 0.2 ? 'PERFECT' : roll < 0.6 ? 'GOOD' : 'MISS';
  const chargeMult =
    rank === 'PERFECT' ? GIMMICK_CHARGE_MULTS[2] : rank === 'GOOD' ? GIMMICK_CHARGE_MULTS[1] : GIMMICK_CHARGE_MULTS[0];
  return { useGimmick: true, gimmickRank: rank, gimmickChargeMult: chargeMult };
}

export function selectPokemon(code, player, index, useGimmick = false, gimmickChargeMult = 1, gimmickRank = '') {
  const room = getRoom(code);
  assertOperableRoom(room, player, 'SELECT', '現在 SELECT フェーズでないため選択できません');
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

  // ギミック有効性チェック：不正な useGimmick は false にフォールバック
  const validUseGimmick =
    useGimmick === true &&
    Number(side.gimmickUses) > 0 &&
    Boolean(pokemon.gimmickType) &&
    !pokemon.hasUsedGimmick;

  side.selectedIndex = idx;
  side.useGimmick = validUseGimmick;
  side.gimmickChargeMult = validUseGimmick ? normalizeGimmickCharge(gimmickChargeMult) : 1;
  side.gimmickRank = validUseGimmick ? normalizeGimmickRank(gimmickRank) : '';
  room.updatedAt = Date.now();

  // CPU モード：P1 の選択保存直後、サーバー内で P2（CPU）の行動を自動解決
  // （自動選択 → ターン計算 → 必要なら P2 の自動交代 まで完了する）
  runCpuAutoActions(room);

  // まだ片方だけ選択：ターンは実行しない
  if (room.P1.selectedIndex === null || room.P2.selectedIndex === null) {
    return room;
  }

  // 両者選択揃い：同速なら TIEBREAK、それ以外で resolveTurn を実行
  resolveBothSelections(room);
  return room;
}

/**
 * 交代処理の実行：最初の戦闘不能スロットに控えを投入し、控えリストから削除。
 * 複数体同時ダウン対応：まだ戦闘不能スロットがあり控えが残っていれば
 * pendingReplaces[player] = true を維持。
 */
function performReplace(room, player, benchIndex) {
  const side = room[player];
  const faintedIndex = side.field.findIndex((p) => p.isFainted);
  const benchPokemon = side.bench[benchIndex];
  const freshPokemon = initFieldPokemon(benchPokemon, { switchInGuard: true });
  side.field = side.field.map((p, i) => (i === faintedIndex ? freshPokemon : p));
  side.bench = side.bench.filter((_, i) => i !== benchIndex);
  room.pendingReplaces[player] =
    side.field.some((p) => p.isFainted) && side.bench.length > 0;
}

/**
 * CPU 自動応答フック：P1 のアクション直後にサーバー内で P2（CPU）の行動を
 * 自動解決する。
 *
 * 1. SELECT：P1 が選択済み・P2 未選択 のとき、chooseAttackIndex で P2 の
 *    攻撃を選択し、既存のターン解決処理（resolveTurn）を実行して
 *    lastTurnResult・次フェーズを更新する。
 * 2. REPLACE：P2 に交代の必要があるとき、chooseBenchIndex を安全ガード付き
 *    ループで繰り返し（複数体同時ダウン対応）交代を完了する。
 *    両者の交代がすべて完了（!pendingReplaces.P1 && !pendingReplaces.P2）
 *    したら turn += 1, status = 'SELECT' へ遷移させる。
 *    ※P1 も同時にひんしになっている場合は、P2 の交代だけ先に完了させ、
 *    pendingReplaces.P1 === true のまま status = 'REPLACE' で
 *    P1 の交代選択を待つ。
 *
 * pvp モードはガードで何もしない（後方互換）。
 */
export function runCpuAutoActions(room) {
  // ガード条件
  if (room.mode !== 'cpu') return;

  // 1. 攻撃選択の自動応答
  if (
    room.status === 'SELECT' &&
    room.P1.selectedIndex !== null &&
    room.P2.selectedIndex === null
  ) {
    const cpuIdx = chooseAttackIndex(room, 'P2', room.aiLevel);
    if (cpuIdx !== null) {
      room.P2.selectedIndex = cpuIdx;
      const cpuGimmick = rollCpuGimmick(room.P2.field[cpuIdx], room.P2.gimmickUses);
      room.P2.useGimmick = cpuGimmick.useGimmick;
      if (cpuGimmick.useGimmick) {
        room.P2.gimmickChargeMult = cpuGimmick.gimmickChargeMult;
        room.P2.gimmickRank = cpuGimmick.gimmickRank;
      }
      resolveBothSelections(room);
    }
  }

  // 2. ひんし時の控え交代自動応答（複数体同時ダウン対応）
  if (room.status === 'REPLACE' && room.pendingReplaces.P2 === true) {
    let guard = 0;
    while (
      room.status === 'REPLACE' &&
      room.pendingReplaces.P2 &&
      guard < 6
    ) {
      const benchIdx = chooseBenchIndex(room, 'P2', room.aiLevel);
      if (benchIdx === null) {
        room.pendingReplaces.P2 = false;
        break;
      }
      performReplace(room, 'P2', benchIdx);
      guard += 1;
    }
    // 両者の交代がすべて完了 → 次のターンへ
    // （P1 もひんし中の場合は pendingReplaces.P1 === true のまま REPLACE）
    if (!room.pendingReplaces.P1 && !room.pendingReplaces.P2) {
      room.turn += 1;
      room.status = 'SELECT';
    }
    room.updatedAt = Date.now();
  }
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
  assertOperableRoom(room, player, 'REPLACE', '現在 REPLACE フェーズでないため交代できません');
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

  performReplace(room, player, idx);
  room.updatedAt = Date.now();

  // CPU モード：P2（CPU）側が残っていれば確実に消化し、次ターンへ進める
  runCpuAutoActions(room);

  // 両者の交代がすべて完了 → 次のターンへ
  // （CPU モードで runCpuAutoActions が既に進行した場合は status は
  //  もう REPLACE ではないためここでは二重進行しない）
  if (room.status === 'REPLACE' && !room.pendingReplaces.P1 && !room.pendingReplaces.P2) {
    room.turn += 1;
    room.status = 'SELECT';
  }
  return room;
}

/**
 * タイプ3すくみ（同速先攻）の手送信。
 * 期限切れなら未選択側を乱数補完し、両者の手が揃ったら判定して
 * ターン解決（または次ラウンド）へ進める。
 */
export function submitTiebreak(code, player, choice) {
  const room = getRoom(code);
  if (!room) throw new RoomError(404, 'ルームが見つかりません');
  if (!isPlayer(player)) throw new RoomError(400, 'player は P1 または P2 である必要があります');
  // CPU モード：P2（CPU）はサーバーが自動操作するためクライアント操作不可
  if (room.mode === 'cpu' && player === 'P2') {
    throw new RoomError(400, 'CPUモードのルームでは P2（CPU）の操作はできません');
  }
  if (room.status !== 'TIEBREAK') {
    throw new RoomError(400, '現在 TIEBREAK フェーズでないため選択できません');
  }
  if (!TIEBREAK_CHOICES.includes(choice)) {
    throw new RoomError(400, 'choice が不正です');
  }
  submitTiebreakChoice(room, player, choice);
  return room;
}

/**
 * 同じルームで再戦。
 * 登録済みパーティを使って initSideState で両者の HP・疲労・ターン数（1）・
 * lastTurnResult・battleResult を初期化し、status = 'SELECT' に戻す。
 */
export function rematch(code, player) {
  const room = getRoom(code);
  assertOperableRoom(room, player, 'RESULT', '再戦は試合終了（RESULT）後のみ利用できます');
  for (const key of ['P1', 'P2']) {
    const p = room[key];
    if (!p.team) throw new RoomError(400, '登録されたパーティがないため再戦できません');
    const side = initSideState(p.team);
    p.field = side.field;
    p.bench = side.bench;
    p.initialTotal = side.initialTotal;
    p.selectedIndex = null;
    p.gimmickUses = 2;
    p.useGimmick = false;
    p.gimmickChargeMult = 1;
    p.gimmickRank = '';
  }
  room.turn = 1;
  room.pendingReplaces = { P1: false, P2: false };
  room.lastTurnResult = null;
  room.battleResult = null;
  room.tiebreak = null;
  room.status = 'SELECT';
  room.updatedAt = Date.now();
  return room;
}
