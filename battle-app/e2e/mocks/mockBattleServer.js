// E2E モック バattle サーバー（battle-app/server 互換）
// ============================================================
// battle-app/server の仕様に準拠した軽量 HTTP モックサーバー。
// - Express + Node.js 標準モジュールのみ使用
// - ESM（package.json の "type": "module" に合わせる）
// - 決定論的：Math.random() 不使用（固定ルームコード 1001〜、固定ダメージ、
//   同速は常に P1 先攻）
// - 実サーバー（battle-app/server/**）への import 禁止

import express from "express";
import http from "node:http";
import {
  MOCK_POKEMONS,
  DEFAULT_RECOGNIZE_RESPONSE,
  MOCK_MOVES,
} from "./mockData.js";
import {
  hasValidGimmick,
  hasMegaForm,
  applyGimmickForm,
  getEffectiveAttacker,
  TIEBREAK_CHOICES,
  TIEBREAK_MAX_ROUNDS,
  TIEBREAK_TIMEOUT_MS,
  judgeTiebreak,
  pickRandomTiebreakChoice,
  cpuTiebreakChoiceForRound,
} from "../../src/utils/battleLogic.js";

// ---------------------------------------------------------------------------
// 定数
// ---------------------------------------------------------------------------
const DEFAULT_FIXED_DAMAGE = 50;

// ---------------------------------------------------------------------------
// ルーム管理（インメモリ）
// ---------------------------------------------------------------------------
const rooms = new Map();
let roomCodeCounter = 1001;

// モック設定（/__mock/config で変更可能）
let mockConfig = {
  fixedDamage: DEFAULT_FIXED_DAMAGE,
  recognizeResponse: null,
  movesResponse: null,
  forceErrors: {},
  delayMs: 0,
  // 同速先攻ミニゲーム（タイプ3すくみ）のテスト制御。
  // デフォルト false で従来通り「同速は P1 先攻」の決定論的挙動を維持し、
  // 既存 E2E を壊さない。true のときだけ TIEBREAK フェーズへ遷移する。
  enableTiebreak: false,
  // CPU（P2）の手を固定したい場合に指定（null なら乱数）。
  cpuTiebreakChoice: null,
};

// ---------------------------------------------------------------------------
// ヘルパー
// ---------------------------------------------------------------------------
const sleep = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

function generateRoomCode() {
  const code = String(roomCodeCounter);
  roomCodeCounter += 1;
  return code;
}

function isPlayer(player) {
  return player === "P1" || player === "P2";
}

function makePlayerState(joined) {
  return {
    joined,
    team: null,
    field: null,
    bench: null,
    initialTotal: null,
    selectedIndex: null,
    gimmickUses: 2,
    useGimmick: false,
    gimmickRank: "",
  };
}

function validateTeam(team) {
  if (!Array.isArray(team)) throw { status: 400, message: "team は配列である必要があります" };
  if (team.length < 1 || team.length > 6) throw { status: 400, message: "team は 1〜6 体の配列である必要があります" };
  for (const p of team) {
    if (typeof p !== "object" || p === null) throw { status: 400, message: "team の要素はポケモンオブジェクトである必要があります" };
    if (typeof p.name !== "string" || p.name.trim() === "") throw { status: 400, message: "各ポケモンに name（空文字不可）が必要です" };
    if (typeof p.maxHp !== "number" || !Number.isInteger(p.maxHp) || p.maxHp <= 0) throw { status: 400, message: "各ポケモンに正の整数の maxHp が必要です" };
  }
}

function initSideState(team) {
  const field = team.slice(0, 3).map((p) => ({
    ...p,
    atk: typeof p.atk === "number" ? p.atk : 100,
    def: typeof p.def === "number" ? p.def : 100,
    spd: typeof p.spd === "number" ? p.spd : 3,
    currentHp: p.maxHp,
    isFainted: false,
    fatigueTurns: 0,
    hasUsedGimmick: false,
    isMegaEvolved: false,
    isGimmickTransformed: false,
  }));
  const bench = team.slice(3, 6);
  return { field, bench, initialTotal: field.length + bench.length };
}

function countAlive(field, bench) {
  const fieldAlive = field.filter((p) => !p.isFainted).length;
  return fieldAlive + bench.length;
}

function calcTotalRemainingHp(field, bench) {
  const fieldHp = field.reduce((sum, p) => sum + (p.isFainted ? 0 : Math.max(0, p.currentHp)), 0);
  const benchHp = bench.reduce((sum, p) => sum + p.maxHp, 0);
  return fieldHp + benchHp;
}

/**
 * 固定ダメージの全体攻撃（乱数なし）。
 * 相手生存ポケモン全員に fixedDamage を与える。
 */
function applyFixedDamageAttack(attacker, defenderField) {
  const dmg = mockConfig.fixedDamage;
  let totalDamage = 0;
  const perTargetDamages = [];
  const newlyFaintedIndices = [];
  const nextField = defenderField.map((p, i) => {
    if (p.isFainted) {
      perTargetDamages.push(0);
      return p;
    }
    const nextHp = Math.max(0, p.currentHp - dmg);
    totalDamage += dmg;
    perTargetDamages.push(dmg);
    const fainted = nextHp <= 0;
    if (fainted) newlyFaintedIndices.push(i);
    return { ...p, currentHp: nextHp, isFainted: fainted };
  });
  return { nextField, perTargetDamages, totalDamage, newlyFaintedIndices };
}

/**
 * 疲労更新（攻撃したポケモンは fatigueTurns=1、それ以外は -1 下限0、詰み防止）。
 */
function updateFatigue(field, attackedSet) {
  const decremented = field.map((p, i) => {
    const wasAttacker = attackedSet.has(i);
    let fatigue = p.fatigueTurns;
    if (!wasAttacker && fatigue > 0) fatigue = Math.max(0, fatigue - 1);
    if (wasAttacker) fatigue = 1;
    return { ...p, fatigueTurns: fatigue };
  });
  // 詰み防止
  const survivors = decremented.filter((p) => !p.isFainted);
  if (survivors.length > 0 && survivors.every((p) => p.fatigueTurns > 0)) {
    const minFatigue = Math.min(...survivors.map((p) => p.fatigueTurns));
    return decremented.map((p) =>
      p.isFainted ? p : { ...p, fatigueTurns: Math.max(0, p.fatigueTurns - minFatigue) }
    );
  }
  return decremented;
}

/**
 * 勝敗判定（KO数 → 残りHP合計 → 引き分け）。
 */
function judgeBattleResult(p1Field, p1Bench, p2Field, p2Bench, p1InitialTotal, p2InitialTotal) {
  const p1Alive = countAlive(p1Field, p1Bench);
  const p2Alive = countAlive(p2Field, p2Bench);
  const p1Ko = Math.max(0, p2InitialTotal - p2Alive);
  const p2Ko = Math.max(0, p1InitialTotal - p1Alive);
  const p1RemainingHp = calcTotalRemainingHp(p1Field, p1Bench);
  const p2RemainingHp = calcTotalRemainingHp(p2Field, p2Bench);

  let winner;
  let reason;
  if (p1Ko > p2Ko) {
    winner = "P1";
    reason = p2Alive === 0 ? "あいてを ぜんめつさせて しょうり！" : "たおした かずで しょうり！";
  } else if (p2Ko > p1Ko) {
    winner = "P2";
    reason = p1Alive === 0 ? "あいてを ぜんめつさせて しょうり！" : "たおした かずで しょうり！";
  } else if (p1RemainingHp > p2RemainingHp) {
    winner = "P1";
    reason = "のこりHP ごうけいで はんていがち！";
  } else if (p2RemainingHp > p1RemainingHp) {
    winner = "P2";
    reason = "のこりHP ごうけいで はんていがち！";
  } else {
    winner = "DRAW";
    reason = "たおした かずも HPも おなじ！";
  }

  return { winner, reason, p1Ko, p2Ko, p1RemainingHp, p2RemainingHp };
}

/**
 * 攻撃イベント生成（フロントエンド演出用）。
 */
function makeAttackEvent(attackerPlayer, defenderPlayer, attackerIndex, defenderIndex, pokemon, res, didUseGimmick, gimmickRank = "", transformInfo = {}) {
  return {
    attackerPlayer,
    defenderPlayer,
    attackerIndex,
    defenderIndex,
    attackerName: pokemon.name,
    moveName: pokemon.moveName || "たいあたり",
    moveType: pokemon.moveType || "ノーマル",
    moveCategory: pokemon.moveCategory || "物理",
    isSpecial: !!didUseGimmick,
    gimmickType: pokemon.gimmickType || "",
    gimmickRank: didUseGimmick ? gimmickRank : "",
    effectiveness: 1,
    totalDamage: res.totalDamage,
    perTargetDamages: res.perTargetDamages,
    fieldAfterAttack: res.nextField,
    newlyFaintedIndices: res.newlyFaintedIndices,
    didMegaEvolve: Boolean(transformInfo.didMegaEvolve),
    didGimmickTransform: Boolean(transformInfo.didGimmickTransform),
    attackerFieldAfterTransform: transformInfo.attackerFieldAfterTransform ?? null,
  };
}

/**
 * ギミック発動時の変身（メガシンカ / ダイマックス / テラスタル）を適用し、
 * 演出用フラグとスプライト差し替え後のフィールドを返す。
 */
function resolveGimmickTransform(field, idx, didUseGimmick) {
  if (!didUseGimmick) {
    return {
      nextField: field,
      pokemon: field[idx],
      didMegaEvolve: false,
      didGimmickTransform: false,
      attackerFieldAfterTransform: null,
    };
  }
  const before = field[idx];
  const transformed = applyGimmickForm(before);
  const didMegaEvolve =
    hasMegaForm(before) &&
    !before.isMegaEvolved &&
    Boolean(transformed.isMegaEvolved);
  const didGimmickTransform =
    !before.isGimmickTransformed && Boolean(transformed.isGimmickTransformed);
  const updated = { ...transformed, hasUsedGimmick: true };
  const nextField = field.map((p, i) => (i === idx ? updated : p));
  return {
    nextField,
    pokemon: updated,
    didMegaEvolve,
    didGimmickTransform,
    attackerFieldAfterTransform:
      didMegaEvolve || didGimmickTransform
        ? nextField.map((p) => ({ ...p }))
        : null,
  };
}

/**
 * 1ターンの解決（決定論的：同速は常に P1 先攻、固定ダメージ）。
 */
function resolveTurn(room, p1Sel, p2Sel, p1UseGimmick = false, p2UseGimmick = false, p1GimmickRank = "", p2GimmickRank = "", forcedFirstPlayer = null) {
  // 呼び出し元（resolveCurrentTurn）はフラットなオブジェクト
  // { p1Field, p2Field, p1Bench, p2Bench, p1InitialTotal, p2InitialTotal, turn } を渡す。
  let p1Field = room.p1Field;
  let p2Field = room.p2Field;
  const p1Bench = room.p1Bench;
  const p2Bench = room.p2Bench;
  const p1InitialTotal = room.p1InitialTotal;
  const p2InitialTotal = room.p2InitialTotal;
  const turn = room.turn;

  // 1. すばやさ比較（同速は常に P1 先攻。ギミック発動時はメガ後 spd を参照）
  const p1ValidGimmick =
    Boolean(p1UseGimmick) &&
    hasValidGimmick(p1Field[p1Sel]) &&
    !p1Field[p1Sel].hasUsedGimmick;
  const p2ValidGimmick =
    Boolean(p2UseGimmick) &&
    hasValidGimmick(p2Field[p2Sel]) &&
    !p2Field[p2Sel].hasUsedGimmick;
  const p1Pokemon = getEffectiveAttacker(p1Field[p1Sel], p1ValidGimmick);
  const p2Pokemon = getEffectiveAttacker(p2Field[p2Sel], p2ValidGimmick);
  // forcedFirstPlayer：タイプ3すくみの勝者（または最終ランダム）を先攻に指定。
  // 指定があればすばやさ比較を無視してそのプレイヤーを先攻（isTie: true）。
  let turnOrder;
  if (forcedFirstPlayer) {
    turnOrder = {
      first: forcedFirstPlayer,
      second: forcedFirstPlayer === "P1" ? "P2" : "P1",
      isTie: true,
    };
  } else if (p1Pokemon.spd > p2Pokemon.spd) {
    turnOrder = { first: "P1", second: "P2", isTie: false };
  } else if (p2Pokemon.spd > p1Pokemon.spd) {
    turnOrder = { first: "P2", second: "P1", isTie: false };
  } else {
    turnOrder = { first: "P1", second: "P2", isTie: true };
  }

  const firstPlayer = turnOrder.first;
  const secondPlayer = turnOrder.second;
  const firstSel = firstPlayer === "P1" ? p1Sel : p2Sel;
  const secondSel = secondPlayer === "P1" ? p1Sel : p2Sel;

  const firstDidUseGimmick =
    firstPlayer === "P1" ? p1ValidGimmick : p2ValidGimmick;
  const secondDidUseGimmick =
    secondPlayer === "P1" ? p1ValidGimmick : p2ValidGimmick;

  const attacks = [];
  const p1Attacked = new Set();
  const p2Attacked = new Set();

  // 2. 先攻の攻撃（ギミック変身を攻撃前に適用）
  const firstTransform = resolveGimmickTransform(
    firstPlayer === "P1" ? p1Field : p2Field,
    firstSel,
    firstDidUseGimmick
  );
  if (firstPlayer === "P1") p1Field = firstTransform.nextField;
  else p2Field = firstTransform.nextField;
  if (firstPlayer === "P1") p1Attacked.add(p1Sel);
  else p2Attacked.add(p2Sel);
  const firstDefenderField = secondPlayer === "P1" ? p1Field : p2Field;
  const firstAttackRes = applyFixedDamageAttack(firstTransform.pokemon, firstDefenderField);
  attacks.push(
    makeAttackEvent(firstPlayer, secondPlayer, firstSel, secondSel, firstTransform.pokemon, firstAttackRes, firstDidUseGimmick, firstPlayer === "P1" ? p1GimmickRank : p2GimmickRank, firstTransform)
  );
  if (secondPlayer === "P1") p1Field = firstAttackRes.nextField;
  else p2Field = firstAttackRes.nextField;

  // 勝敗判定用：攻撃側の KO 数（相手 initialTotal - 相手生存数）と相手生存数を算出。
  // 終了条件は「3 体先に倒した側が勝利」。3 体未満の編成では KO=3 が到達不可なため、
  // 全滅（生存数 0）をフォールバック終了条件として併記する。
  const koInfo = (attackerPlayer) => {
    const defenderPlayer = attackerPlayer === "P1" ? "P2" : "P1";
    const defenderBench = defenderPlayer === "P1" ? p1Bench : p2Bench;
    const defenderInitial = defenderPlayer === "P1" ? p1InitialTotal : p2InitialTotal;
    const alive = countAlive(defenderPlayer === "P1" ? p1Field : p2Field, defenderBench);
    return { ko: Math.max(0, defenderInitial - alive), alive };
  };

  // 先攻攻撃の直後に勝敗を判定：先攻が 3 KO（または相手全滅）に達したら
  // 後攻の攻撃を実行せず即 RESULT（skippedSecond は null）。
  const firstKoInfo = koInfo(firstPlayer);
  const finishedAfterFirst = firstKoInfo.ko >= 3 || firstKoInfo.alive === 0;

  // 3. 後攻のひんしチェック＆後攻の攻撃（先攻攻撃で決着済みならスキップ）
  let skippedSecond = null;
  if (!finishedAfterFirst) {
    const secondRaw = secondPlayer === "P1" ? p1Field[p1Sel] : p2Field[p2Sel];
    if (secondRaw.isFainted || secondRaw.currentHp <= 0) {
      skippedSecond = {
        player: secondPlayer,
        pokemonName: secondRaw.name,
        reason: "FAINTED",
      };
    } else {
      const secondTransform = resolveGimmickTransform(
        secondPlayer === "P1" ? p1Field : p2Field,
        secondSel,
        secondDidUseGimmick
      );
      if (secondPlayer === "P1") p1Field = secondTransform.nextField;
      else p2Field = secondTransform.nextField;
      if (secondPlayer === "P1") p1Attacked.add(p1Sel);
      else p2Attacked.add(p2Sel);
      const secondDefenderField = firstPlayer === "P1" ? p1Field : p2Field;
      const secondAttackRes = applyFixedDamageAttack(secondTransform.pokemon, secondDefenderField);
      attacks.push(
        makeAttackEvent(secondPlayer, firstPlayer, secondSel, firstSel, secondTransform.pokemon, secondAttackRes, secondDidUseGimmick, secondPlayer === "P1" ? p1GimmickRank : p2GimmickRank, secondTransform)
      );
      if (firstPlayer === "P1") p1Field = secondAttackRes.nextField;
      else p2Field = secondAttackRes.nextField;
    }
  }

  // 4. 疲労更新
  p1Field = updateFatigue(p1Field, p1Attacked);
  p2Field = updateFatigue(p2Field, p2Attacked);

  // 5. 勝敗・交代フェーズ判定
  let nextStatus;
  let pendingReplaces;
  let battleResult = null;
  const secondKoInfo = finishedAfterFirst ? null : koInfo(secondPlayer);
  const finishedAfterSecond =
    finishedAfterFirst ||
    (secondKoInfo.ko >= 3 || secondKoInfo.alive === 0);
  if (finishedAfterSecond) {
    nextStatus = "RESULT";
    pendingReplaces = { P1: false, P2: false };
    battleResult = judgeBattleResult(p1Field, p1Bench, p2Field, p2Bench, p1InitialTotal, p2InitialTotal);
  } else {
    const p1NeedsReplace = p1Field.some((p) => p.isFainted) && p1Bench.length > 0;
    const p2NeedsReplace = p2Field.some((p) => p.isFainted) && p2Bench.length > 0;
    if (p1NeedsReplace || p2NeedsReplace) {
      nextStatus = "REPLACE";
      pendingReplaces = { P1: p1NeedsReplace, P2: p2NeedsReplace };
    } else {
      nextStatus = "SELECT";
      pendingReplaces = { P1: false, P2: false };
    }
  }

  const turnResult = {
    turnNumber: turn,
    turnOrder,
    attacks,
    skippedSecond,
    nextStatus,
    pendingReplaces,
    battleResult,
  };

  return {
    p1Field,
    p2Field,
    turnResult,
    nextTurn: nextStatus === "SELECT" ? turn + 1 : turn,
  };
}

/**
 * CPU 自動攻撃選択：先頭の生存・非疲労ポケモンを返す（決定論的）。
 */
function cpuChooseAttackIndex(room, playerKey) {
  const field = room[playerKey].field;
  if (!field || field.length === 0) return null;
  for (let i = 0; i < field.length; i++) {
    if (field[i] && !field[i].isFainted && (field[i].fatigueTurns ?? 0) === 0) return i;
  }
  // 全員疲労中：先頭の生存ポケモン
  const firstAlive = field.findIndex((p) => p && !p.isFainted);
  return firstAlive === -1 ? null : firstAlive;
}

/**
 * CPU 自動控え選択：控え先頭を返す（決定論的）。
 */
function cpuChooseBenchIndex(room, playerKey) {
  const bench = room[playerKey].bench;
  if (!Array.isArray(bench) || bench.length === 0) return null;
  return 0;
}

/**
 * CPU 自動応答：P1 選択直後に P2（CPU）の行動を自動解決。
 */
function runCpuAutoActions(room) {
  if (room.mode !== "cpu") return;

  // 1. 攻撃選択の自動応答
  if (
    room.status === "SELECT" &&
    room.P1.selectedIndex !== null &&
    room.P2.selectedIndex === null
  ) {
    const cpuIdx = cpuChooseAttackIndex(room, "P2");
    if (cpuIdx !== null) {
      room.P2.selectedIndex = cpuIdx;
      const cpuPoke = room.P2.field[cpuIdx];
      const cpuUseGimmick =
        Number(room.P2.gimmickUses) > 0 &&
        hasValidGimmick(cpuPoke) &&
        !cpuPoke?.hasUsedGimmick &&
        Math.random() < 0.3;
      room.P2.useGimmick = cpuUseGimmick;
      if (cpuUseGimmick) {
        const roll = Math.random();
        room.P2.gimmickRank = roll < 0.2 ? "PERFECT" : roll < 0.6 ? "GOOD" : "MISS";
      }
      resolveBothSelections(room);
    }
  }

  // 2. ひんし時の控え交代自動応答
  if (room.status === "REPLACE" && room.pendingReplaces.P2 === true) {
    let guard = 0;
    while (room.status === "REPLACE" && room.pendingReplaces.P2 && guard < 6) {
      const benchIdx = cpuChooseBenchIndex(room, "P2");
      if (benchIdx === null) {
        room.pendingReplaces.P2 = false;
        break;
      }
      performReplace(room, "P2", benchIdx);
      guard += 1;
    }
    if (!room.pendingReplaces.P1 && !room.pendingReplaces.P2) {
      room.turn += 1;
      room.status = "SELECT";
    }
    room.updatedAt = Date.now();
  }
}

function resolveCurrentTurn(room, forcedFirstPlayer = null) {
  const p1Sel = room.P1.selectedIndex;
  const p2Sel = room.P2.selectedIndex;
  const p1UseGimmick = Boolean(room.P1.useGimmick);
  const p2UseGimmick = Boolean(room.P2.useGimmick);
  const p1GimmickRank = room.P1.gimmickRank ?? "";
  const p2GimmickRank = room.P2.gimmickRank ?? "";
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
    p1GimmickRank,
    p2GimmickRank,
    forcedFirstPlayer
  );
  room.P1.field = res.p1Field;
  room.P2.field = res.p2Field;
  room.lastTurnResult = res.turnResult;
  room.P1.selectedIndex = null;
  room.P2.selectedIndex = null;
  room.P1.useGimmick = false;
  room.P2.useGimmick = false;
  room.P1.gimmickRank = "";
  room.P2.gimmickRank = "";
  room.pendingReplaces = res.turnResult.pendingReplaces;
  room.turn = res.nextTurn;
  if (p1UseGimmick && room.P1.field[p1Sel]?.hasUsedGimmick) {
    room.P1.gimmickUses = Math.max(0, (room.P1.gimmickUses ?? 2) - 1);
  }
  if (p2UseGimmick && room.P2.field[p2Sel]?.hasUsedGimmick) {
    room.P2.gimmickUses = Math.max(0, (room.P2.gimmickUses ?? 2) - 1);
  }
  if (res.turnResult.nextStatus === "RESULT") {
    room.status = "RESULT";
    room.battleResult = res.turnResult.battleResult;
  } else if (res.turnResult.nextStatus === "REPLACE") {
    room.status = "REPLACE";
  } else {
    room.status = "SELECT";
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
  room.status = "TIEBREAK";
  room.tiebreak = {
    round: 1,
    deadlineAt: Date.now() + TIEBREAK_TIMEOUT_MS,
    choices: { P1: null, P2: null },
    lastResult: null,
  };
}

// CPU（P2）の手：テストでは固定値を優先し、未指定なら固定サイクル
// （ほのの → みず → くさ）。乱数に頼らない再現可能な挙動。
function getCpuTiebreakChoice(round) {
  return mockConfig.cpuTiebreakChoice ?? cpuTiebreakChoiceForRound(round);
}

function applyCpuTiebreak(room) {
  if (room.mode === "cpu") {
    room.tiebreak.choices.P2 = getCpuTiebreakChoice(room.tiebreak.round);
  }
}

// 両者の手が揃った TIEBREAK を判定して進める。
// 勝者 / 最終ランダム：勝者を先攻でターン解決。あいこ：round<5 なら次ラウンドへ、
// round>=5（最大5回）ならランダムで先攻を決めてターン解決。
function resolveTiebreak(room) {
  const p1Choice = room.tiebreak.choices.P1;
  const p2Choice = room.tiebreak.choices.P2;
  const outcome = judgeTiebreak(p1Choice, p2Choice);
  if (outcome === "P1" || outcome === "P2") {
    room.tiebreak = null;
    resolveCurrentTurn(room, outcome);
    runCpuAutoActions(room);
    return;
  }
  // 引き分け
  if (room.tiebreak.round < TIEBREAK_MAX_ROUNDS) {
    room.tiebreak.lastResult = { p1Choice, p2Choice, outcome: "DRAW" };
    room.tiebreak.round += 1;
    room.tiebreak.choices = { P1: null, P2: null };
    room.tiebreak.deadlineAt = Date.now() + TIEBREAK_TIMEOUT_MS;
    applyCpuTiebreak(room);
    room.updatedAt = Date.now();
  } else {
    const winner = Math.random() < 0.5 ? "P1" : "P2";
    room.tiebreak = null;
    resolveCurrentTurn(room, winner);
    runCpuAutoActions(room);
  }
}

// 期限切れの TIEBREAK は未選択側にランダム補完して確定させる。
// ポーリング（GET）と /tiebreak 送信の両方で呼ぶ。
function autoAdvanceTiebreak(room) {
  if (room.status === "TIEBREAK" && Date.now() > room.tiebreak.deadlineAt) {
    const tb = room.tiebreak;
    for (const key of ["P1", "P2"]) {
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
    for (const key of ["P1", "P2"]) {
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
// /select（pvp）と runCpuAutoActions（cpu）の両方から呼ぶ。
function resolveBothSelections(room) {
  if (mockConfig.enableTiebreak && isSpeedTie(room)) {
    startTiebreak(room);
    applyCpuTiebreak(room);
    room.updatedAt = Date.now();
  } else {
    resolveCurrentTurn(room);
  }
}

function performReplace(room, player, benchIndex) {
  const side = room[player];
  const faintedIndex = side.field.findIndex((p) => p.isFainted);
  const benchPokemon = side.bench[benchIndex];
  const freshPokemon = {
    ...benchPokemon,
    atk: typeof benchPokemon.atk === "number" ? benchPokemon.atk : 100,
    def: typeof benchPokemon.def === "number" ? benchPokemon.def : 100,
    spd: typeof benchPokemon.spd === "number" ? benchPokemon.spd : 3,
    currentHp: benchPokemon.maxHp,
    isFainted: false,
    fatigueTurns: 0,
    hasUsedGimmick: false,
    isMegaEvolved: false,
    isGimmickTransformed: false,
  };
  side.field = side.field.map((p, i) => (i === faintedIndex ? freshPokemon : p));
  side.bench = side.bench.filter((_, i) => i !== benchIndex);
  room.pendingReplaces[player] = side.field.some((p) => p.isFainted) && side.bench.length > 0;
}

function resetToSelect(room) {
  room.status = "SELECT";
  room.turn = 1;
  room.pendingReplaces = { P1: false, P2: false };
  room.lastTurnResult = null;
  room.battleResult = null;
  room.tiebreak = null;
}

// ---------------------------------------------------------------------------
// serializeRoomForPlayer（ブラインド仕様）
// ---------------------------------------------------------------------------
function serializeRoomForPlayer(room, viewer) {
  // TIEBREAK は両者の選択確定後なので field は秘密ではなくなる（本番サーバーと同じ挙動）。
  const isBattlePhase =
    room.status === "SELECT" || room.status === "REPLACE" || room.status === "RESULT" ||
    room.status === "TIEBREAK";
  const opp = viewer === "P1" ? "P2" : "P1";

  const sideView = (key) => {
    const side = room[key];
    const opp = room[key === "P1" ? "P2" : "P1"];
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
    mode: room.mode || "pvp",
    aiLevel: room.aiLevel || "random",
    updatedAt: room.updatedAt,
    you: viewer,
    players: {
      P1: sideView("P1"),
      P2: sideView("P2"),
    },
    lastTurnResult: room.lastTurnResult,
    battleResult: room.battleResult,
    // 相手の手自体は隠す（myChoice / oppHasSelected のみ）。TIEBREAK 中の状態。
    // lastResult は視点相対化（あなた/あいての手として表示するため）。
    tiebreak:
      room.status === "TIEBREAK"
        ? {
            round: room.tiebreak.round,
            maxRounds: TIEBREAK_MAX_ROUNDS,
            deadlineAt: room.tiebreak.deadlineAt,
            myChoice: room.tiebreak.choices[viewer] ?? null,
            hasSelected: room.tiebreak.choices[viewer] !== null,
            oppHasSelected: room.tiebreak.choices[opp] !== null,
            lastResult: room.tiebreak.lastResult
              ? {
                  myChoice: room.tiebreak.lastResult[viewer === "P1" ? "p1Choice" : "p2Choice"],
                  oppChoice: room.tiebreak.lastResult[viewer === "P1" ? "p2Choice" : "p1Choice"],
                  outcome: room.tiebreak.lastResult.outcome,
                }
              : null,
          }
        : null,
  };
}

// ---------------------------------------------------------------------------
// CPU ティーム編成（決定論的：MOCK_POKEMONS の先頭6体）
// ---------------------------------------------------------------------------
function pickCpuTeam() {
  return MOCK_POKEMONS.slice(0, 6).map((p) => ({ ...p }));
}

// ---------------------------------------------------------------------------
// Express アプリ生成
// ---------------------------------------------------------------------------
export function createMockBattleServer() {
  const app = express();
  app.use(express.json());

  // forceErrors チェックヘルパー
  function checkForceError(method, path) {
    const key = `${method} ${path}`;
    const forced = mockConfig.forceErrors[key];
    if (forced) return forced;
    return null;
  }

  // --- ヘルスチェック・マスタ取得 ---
  app.get("/api/health", async (req, res) => {
    await sleep(mockConfig.delayMs);
    const forced = checkForceError("GET", "/api/health");
    if (forced) {
      res.status(forced.status).json(forced.body || { error: "mock forced error" });
      return;
    }
    res.status(200).json({
      status: "ok",
      dbCount: MOCK_POKEMONS.length,
      mode: "mock",
      mock: true,
    });
  });

  app.get("/api/pokemons", async (_req, res) => {
    await sleep(mockConfig.delayMs);
    const forced = checkForceError("GET", "/api/pokemons");
    if (forced) {
      res.status(forced.status).json(forced.body || { error: "mock forced error" });
      return;
    }
    res.status(200).json(MOCK_POKEMONS);
  });

  // --- 技マスタ（演出レシピ）取得 ---
  // src/utils/moveApi.js がバトル画面マウント時に GET /api/moves を取得するため、
  // デフォルトで MOCK_MOVES を 200 JSON で返す。
  // /__mock/config の movesResponse で差し替え可能、forceErrors で強制エラーも可能。
  app.get("/api/moves", async (_req, res) => {
    await sleep(mockConfig.delayMs);
    const forced = checkForceError("GET", "/api/moves");
    if (forced) {
      res.status(forced.status).json(forced.body || { error: "mock forced error" });
      return;
    }
    res.status(200).json(mockConfig.movesResponse ?? MOCK_MOVES);
  });

  // --- ピック認識 API ---
  app.post("/api/recognize-pick", async (req, res) => {
    await sleep(mockConfig.delayMs);
    const forced = checkForceError("POST", "/api/recognize-pick");
    if (forced) {
      res.status(forced.status).json(forced.body || { error: "mock forced error" });
      return;
    }
    const response = mockConfig.recognizeResponse || DEFAULT_RECOGNIZE_RESPONSE;
    res.status(200).json(response);
  });

  // --- ルーム対戦 API ---

  // POST /api/rooms
  app.post("/api/rooms", async (req, res) => {
    await sleep(mockConfig.delayMs);
    const forced = checkForceError("POST", "/api/rooms");
    if (forced) {
      res.status(forced.status).json(forced.body || { error: "mock forced error" });
      return;
    }
    try {
      const body = req.body || {};
      const { team, cpuTeam } = body;
      const mode = body.mode === "cpu" ? "cpu" : "pvp";
      const aiLevel = body.aiLevel === "normal" ? "normal" : "random";

      let resolvedCpuTeam = cpuTeam;
      if (mode === "cpu" && !resolvedCpuTeam) {
        resolvedCpuTeam = pickCpuTeam();
      }

      const room = {
        code: generateRoomCode(),
        status: "WAITING_P2",
        turn: 1,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        pendingReplaces: { P1: false, P2: false },
        lastTurnResult: null,
        battleResult: null,
        tiebreak: null,
        mode,
        aiLevel,
        P1: makePlayerState(true),
        P2: makePlayerState(false),
      };
      rooms.set(room.code, room);

      if (mode === "cpu") {
        room.P2.joined = true;
        if (cpuTeam || resolvedCpuTeam) {
          const side = initSideState(resolvedCpuTeam);
          room.P2.team = resolvedCpuTeam;
          room.P2.field = side.field;
          room.P2.bench = side.bench;
          room.P2.initialTotal = side.initialTotal;
        }
        if (team) {
          const side = initSideState(team);
          room.P1.team = team;
          room.P1.field = side.field;
          room.P1.bench = side.bench;
          room.P1.initialTotal = side.initialTotal;
          resetToSelect(room);
        } else {
          room.status = "TEAM_SETUP";
        }
      } else if (team) {
        const side = initSideState(team);
        room.P1.team = team;
        room.P1.field = side.field;
        room.P1.bench = side.bench;
        room.P1.initialTotal = side.initialTotal;
      }

      res.status(201).json({
        roomCode: room.code,
        player: "P1",
        state: serializeRoomForPlayer(room, "P1"),
      });
    } catch (err) {
      const status = err.status || 500;
      res.status(status).json({ error: err.message || "サーバー内部エラーが発生しました" });
    }
  });

  // POST /api/rooms/:code/join
  app.post("/api/rooms/:code/join", async (req, res) => {
    await sleep(mockConfig.delayMs);
    const forced = checkForceError("POST", `/api/rooms/${req.params.code}/join`);
    if (forced) {
      res.status(forced.status).json(forced.body || { error: "mock forced error" });
      return;
    }
    const room = rooms.get(req.params.code);
    if (!room) {
      res.status(404).json({ error: "ルームが見つかりません" });
      return;
    }
    if (room.P2.joined) {
      res.status(409).json({ error: "このルームは満員です" });
      return;
    }
    room.P2.joined = true;
    room.updatedAt = Date.now();
    if (room.P1.team && room.P2.team) {
      resetToSelect(room);
    } else {
      room.status = "TEAM_SETUP";
    }
    res.status(200).json({
      roomCode: room.code,
      player: "P2",
      state: serializeRoomForPlayer(room, "P2"),
    });
  });

  // GET /api/rooms/:code
  app.get("/api/rooms/:code", async (req, res) => {
    await sleep(mockConfig.delayMs);
    const room = rooms.get(req.params.code);
    if (!room) {
      res.status(404).json({ error: "ルームが見つかりません" });
      return;
    }
    // 期限切れの TIEBREAK はポーリング時にサーバー側で確定させる
    autoAdvanceTiebreak(room);
    const player = req.query.player;
    const viewer = isPlayer(player) ? player : "SPECTATOR";
    res.status(200).json(serializeRoomForPlayer(room, viewer));
  });

  // POST /api/rooms/:code/team
  app.post("/api/rooms/:code/team", async (req, res) => {
    await sleep(mockConfig.delayMs);
    try {
      const body = req.body || {};
      if (!isPlayer(body.player)) throw { status: 400, message: "player は P1 または P2 である必要があります" };
      const room = rooms.get(req.params.code);
      if (!room) throw { status: 404, message: "ルームが見つかりません" };
      if (room.mode === "cpu" && body.player === "P2") {
        throw { status: 400, message: "CPUモードのルームでは P2（CPU）のパーティ登録はできません" };
      }
      validateTeam(body.team);
      const side = initSideState(body.team);
      room[body.player].team = body.team;
      room[body.player].field = side.field;
      room[body.player].bench = side.bench;
      room[body.player].initialTotal = side.initialTotal;
      room.updatedAt = Date.now();
      if (room.P1.team && room.P2.team) {
        resetToSelect(room);
      }
      res.status(200).json({
        roomCode: room.code,
        player: body.player,
        state: serializeRoomForPlayer(room, body.player),
      });
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message || "サーバー内部エラー" });
    }
  });

  // POST /api/rooms/:code/select
  app.post("/api/rooms/:code/select", async (req, res) => {
    await sleep(mockConfig.delayMs);
    try {
      const body = req.body || {};
      if (!isPlayer(body.player)) throw { status: 400, message: "player は P1 または P2 である必要があります" };
      const room = rooms.get(req.params.code);
      if (!room) throw { status: 404, message: "ルームが見つかりません" };
      if (room.mode === "cpu" && body.player === "P2") {
        throw { status: 400, message: "CPUモードのルームでは P2（CPU）の操作はできません" };
      }
      if (room.status !== "SELECT") {
        throw { status: 400, message: "現在 SELECT フェーズでないため選択できません" };
      }
      const side = room[body.player];
      const idx = Number(body.index);
      if (!Number.isInteger(idx) || idx < 0 || idx >= side.field.length) {
        throw { status: 400, message: "index が不正です" };
      }
      const pokemon = side.field[idx];
      if (pokemon.isFainted || pokemon.currentHp <= 0) {
        throw { status: 400, message: "戦闘不能のポケモンは選択できません" };
      }
      if (pokemon.fatigueTurns > 0) {
        throw { status: 400, message: "疲労中のポケモンは選択できません" };
      }

      // ギミック有効性チェック
      const validUseGimmick =
        body.useGimmick === true &&
        Number(side.gimmickUses) > 0 &&
        hasValidGimmick(pokemon) &&
        !pokemon.hasUsedGimmick;

      side.selectedIndex = idx;
      side.useGimmick = validUseGimmick;
      const rank = ["PERFECT", "GOOD", "MISS"].includes(body.gimmickRank) ? body.gimmickRank : "";
      side.gimmickRank = validUseGimmick ? rank : "";
      room.updatedAt = Date.now();

      // CPU モード：P1 の選択保存直後、P2（CPU）の行動を自動解決
      runCpuAutoActions(room);

      // まだ片方だけ選択：ターンは実行しない
      if (room.P1.selectedIndex === null || room.P2.selectedIndex === null) {
        res.status(200).json({
          roomCode: room.code,
          player: body.player,
          state: serializeRoomForPlayer(room, body.player),
        });
        return;
      }

      // 両者選択揃い：同速なら TIEBREAK、それ以外で resolveTurn を実行
      resolveBothSelections(room);
      res.status(200).json({
        roomCode: room.code,
        player: body.player,
        state: serializeRoomForPlayer(room, body.player),
      });
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message || "サーバー内部エラー" });
    }
  });

  // POST /api/rooms/:code/tiebreak — タイプ3すくみ（同速先攻）の手送信
  // リクエストボディ：{ player: 'P1'|'P2', choice: 'ほのお'|'みず'|'くさ' }
  app.post("/api/rooms/:code/tiebreak", async (req, res) => {
    await sleep(mockConfig.delayMs);
    try {
      const body = req.body || {};
      if (!isPlayer(body.player)) throw { status: 400, message: "player は P1 または P2 である必要があります" };
      const room = rooms.get(req.params.code);
      if (!room) throw { status: 404, message: "ルームが見つかりません" };
      if (room.mode === "cpu" && body.player === "P2") {
        throw { status: 400, message: "CPUモードのルームでは P2（CPU）の操作はできません" };
      }
      if (room.status !== "TIEBREAK") {
        throw { status: 400, message: "現在 TIEBREAK フェーズでないため選択できません" };
      }
      if (!TIEBREAK_CHOICES.includes(body.choice)) {
        throw { status: 400, message: "choice が不正です" };
      }
      submitTiebreakChoice(room, body.player, body.choice);
      res.status(200).json({
        roomCode: room.code,
        player: body.player,
        state: serializeRoomForPlayer(room, body.player),
      });
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message || "サーバー内部エラー" });
    }
  });

  // POST /api/rooms/:code/replace
  app.post("/api/rooms/:code/replace", async (req, res) => {
    await sleep(mockConfig.delayMs);
    try {
      const body = req.body || {};
      if (!isPlayer(body.player)) throw { status: 400, message: "player は P1 または P2 である必要があります" };
      const room = rooms.get(req.params.code);
      if (!room) throw { status: 404, message: "ルームが見つかりません" };
      if (room.mode === "cpu" && body.player === "P2") {
        throw { status: 400, message: "CPUモードのルームでは P2（CPU）の操作はできません" };
      }
      if (room.status !== "REPLACE") {
        throw { status: 400, message: "現在 REPLACE フェーズでないため交代できません" };
      }
      if (!room.pendingReplaces[body.player]) {
        throw { status: 400, message: "このプレイヤーには交代の必要がありません" };
      }
      const side = room[body.player];
      const idx = Number(body.benchIndex);
      if (!Number.isInteger(idx) || idx < 0 || idx >= side.bench.length) {
        throw { status: 400, message: "benchIndex が不正です" };
      }
      const faintedIndex = side.field.findIndex((p) => p.isFainted);
      if (faintedIndex === -1) {
        throw { status: 400, message: "戦闘不能スロットがありません" };
      }

      performReplace(room, body.player, idx);
      room.updatedAt = Date.now();

      // CPU モード：P2 側が残っていれば確実に消化し、次ターンへ進める
      runCpuAutoActions(room);

      // 両者の交代がすべて完了 → 次のターンへ
      if (room.status === "REPLACE" && !room.pendingReplaces.P1 && !room.pendingReplaces.P2) {
        room.turn += 1;
        room.status = "SELECT";
      }
      res.status(200).json({
        roomCode: room.code,
        player: body.player,
        state: serializeRoomForPlayer(room, body.player),
      });
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message || "サーバー内部エラー" });
    }
  });

  // POST /api/rooms/:code/rematch
  app.post("/api/rooms/:code/rematch", async (req, res) => {
    await sleep(mockConfig.delayMs);
    try {
      const body = req.body || {};
      if (!isPlayer(body.player)) throw { status: 400, message: "player は P1 または P2 である必要があります" };
      const room = rooms.get(req.params.code);
      if (!room) throw { status: 404, message: "ルームが見つかりません" };
      if (room.status !== "RESULT") {
        throw { status: 400, message: "再戦は試合終了（RESULT）後のみ利用できます" };
      }
      for (const key of ["P1", "P2"]) {
        const p = room[key];
        if (!p.team) throw { status: 400, message: "登録されたパーティがないため再戦できません" };
        const side = initSideState(p.team);
        p.field = side.field;
        p.bench = side.bench;
        p.initialTotal = side.initialTotal;
        p.selectedIndex = null;
        p.gimmickUses = 2;
        p.useGimmick = false;
        p.gimmickRank = "";
      }
      room.turn = 1;
      room.pendingReplaces = { P1: false, P2: false };
      room.lastTurnResult = null;
      room.battleResult = null;
      room.tiebreak = null;
      room.status = "SELECT";
      room.updatedAt = Date.now();
      res.status(200).json({
        roomCode: room.code,
        player: body.player,
        state: serializeRoomForPlayer(room, body.player),
      });
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message || "サーバー内部エラー" });
    }
  });

  // --- 管理画面 API（軽量スタブ）---
  app.get("/api/admin/pokemons", async (_req, res) => {
    await sleep(mockConfig.delayMs);
    res.status(200).json(MOCK_POKEMONS);
  });

  app.post("/api/admin/pokemons", async (req, res) => {
    await sleep(mockConfig.delayMs);
    const body = req.body || {};
    if (typeof body.name !== "string" || body.name.trim() === "") {
      res.status(400).json({ error: "name は必須です（空文字不可）" });
      return;
    }
    if (typeof body.maxHp !== "number" || !Number.isInteger(body.maxHp) || body.maxHp <= 0) {
      res.status(400).json({ error: "maxHp は正の整数である必要があります" });
      return;
    }
    res.status(200).json(body);
  });

  app.delete("/api/admin/pokemons/:id", async (req, res) => {
    await sleep(mockConfig.delayMs);
    res.status(200).json({ deleted: true, id: req.params.id });
  });

  // --- テスト制御用エンドポイント ---
  app.post("/__mock/config", (req, res) => {
    const body = req.body || {};
    if (body.fixedDamage !== undefined) mockConfig.fixedDamage = body.fixedDamage;
    if (body.recognizeResponse !== undefined) mockConfig.recognizeResponse = body.recognizeResponse;
    if (body.movesResponse !== undefined) mockConfig.movesResponse = body.movesResponse;
    if (body.forceErrors !== undefined) mockConfig.forceErrors = body.forceErrors;
    if (body.delayMs !== undefined) mockConfig.delayMs = body.delayMs;
    if (body.enableTiebreak !== undefined) mockConfig.enableTiebreak = body.enableTiebreak;
    if (body.cpuTiebreakChoice !== undefined) mockConfig.cpuTiebreakChoice = body.cpuTiebreakChoice;
    res.status(200).json({ ok: true });
  });

  app.post("/__mock/reset", (_req, res) => {
    rooms.clear();
    roomCodeCounter = 1001;
    mockConfig = {
      fixedDamage: DEFAULT_FIXED_DAMAGE,
      recognizeResponse: null,
      movesResponse: null,
      forceErrors: {},
      delayMs: 0,
      enableTiebreak: false,
      cpuTiebreakChoice: null,
    };
    res.status(200).json({ ok: true });
  });

  return app;
}

/**
 * モック battle サーバーを起動する。
 * @param {{ port?: number, host?: string }} [opts]
 * @returns {Promise<{ server: http.Server, port: number, url: string, close: () => Promise<void> }>}
 */
export async function startMockBattleServer({
  port = Number(process.env.MOCK_SERVER_PORT || 13001),
  host = "127.0.0.1",
} = {}) {
  const app = createMockBattleServer();
  const server = http.createServer(app);

  await new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(port, host, resolve);
  });

  const url = `http://${host}:${port}`;
  return {
    server,
    port,
    url,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

// CLI 直接実行時
if (import.meta.url === `file://${process.argv[1]}`) {
  startMockBattleServer().then(({ url }) => {
    console.log(`[mock-battle] listening on ${url}`);
    const shutdown = () => process.exit(0);
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  });
}
