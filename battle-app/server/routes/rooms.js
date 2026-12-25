// ルーム管理 API ルーター（Step Net-1）
// ベースパス：/api/rooms
// ESM（package.json の "type": "module" に合わせる）。

import { Router } from 'express';
import {
  createRoom,
  joinRoom,
  getRoom,
  registerTeam,
  selectPokemon,
  replacePokemon,
  submitTiebreak,
  rematch,
  serializeRoomForPlayer,
  RoomError,
} from '../services/roomManager.js';
import { getAllPokemons } from '../db/pokemonDb.js';
import { pickCpuTeam } from '../cpuAgent.js';

const router = Router();

function isPlayer(player) {
  return player === 'P1' || player === 'P2';
}

function sendError(res, err) {
  const status = err instanceof RoomError ? err.status : 500;
  const message =
    err instanceof RoomError ? err.message : 'サーバー内部エラーが発生しました';
  if (err instanceof RoomError === false) {
    console.error('[rooms error]', err);
  }
  res.status(status).json({ error: message });
}

// POST /api/rooms — P1 がルーム新規作成
// リクエストボディ（任意）：
//   { team?: Pokemon[], mode?: 'pvp'|'cpu', aiLevel?: 'random'|'normal',
//     cpuTeam?: Pokemon[] }
// mode === 'cpu' かつ cpuTeam 未指定の場合、SQLite の登録済みポケモンから
// pickCpuTeam で 6 体パーティを自動編成する。DB が空（0 件）の場合は
// クラッシュ防止用の軽量フォールバック配列を使用する。
router.post('/', (req, res) => {
  try {
    const body = req.body || {};
    const { team, cpuTeam } = body;
    const mode = body.mode === 'cpu' ? 'cpu' : 'pvp';
    const aiLevel = body.aiLevel === 'normal' ? 'normal' : 'random';

    let resolvedCpuTeam = cpuTeam;
    if (mode === 'cpu' && !resolvedCpuTeam) {
      const allPokemons = getAllPokemons();
      if (allPokemons.length > 0) {
        resolvedCpuTeam = pickCpuTeam(allPokemons, 6);
      } else {
        // DB が空（0 件）の場合の軽量フォールバック配列（クラッシュ防止）
        resolvedCpuTeam = Array.from({ length: 6 }, (_, i) => ({
          id: `cpu-fallback-${i}`,
          name: `CPUフォールバック${i}`,
          maxHp: 150,
          atk: 100,
          def: 100,
          spd: 3,
          moveName: 'たいあたり',
          moveType: 'ノーマル',
          moveCategory: '物理',
          sprites: { front: '', back: '' },
        }));
      }
    }

    const room = createRoom({ team, mode, aiLevel, cpuTeam: resolvedCpuTeam });
    res.status(201).json({
      roomCode: room.code,
      player: 'P1',
      state: serializeRoomForPlayer(room, 'P1'),
    });
  } catch (err) {
    sendError(res, err);
  }
});

// POST /api/rooms/:code/join — P2 が合言葉で入室
router.post('/:code/join', (req, res) => {
  try {
    const room = joinRoom(req.params.code);
    res.status(200).json({
      roomCode: room.code,
      player: 'P2',
      state: serializeRoomForPlayer(room, 'P2'),
    });
  } catch (err) {
    sendError(res, err);
  }
});

// GET /api/rooms/:code — ポーリング用状態取得
// クエリパラメータ：?player=P1 / ?player=P2（未指定時は SPECTATOR 扱い）
router.get('/:code', (req, res) => {
  try {
    const room = getRoom(req.params.code);
    if (!room) {
      res.status(404).json({ error: 'ルームが見つかりません' });
      return;
    }
    const player = req.query.player;
    const viewer = isPlayer(player) ? player : 'SPECTATOR';
    res.status(200).json(serializeRoomForPlayer(room, viewer));
  } catch (err) {
    sendError(res, err);
  }
});

// POST /api/rooms/:code/team — パーティ登録
// リクエストボディ：{ player: 'P1'|'P2', team: Pokemon[] }（1〜6体）
router.post('/:code/team', (req, res) => {
  try {
    const body = req.body || {};
    if (!isPlayer(body.player)) {
      throw new RoomError(400, 'player は P1 または P2 である必要があります');
    }
    const room = registerTeam(req.params.code, body.player, body.team);
    res.status(200).json({
      roomCode: room.code,
      player: body.player,
      state: serializeRoomForPlayer(room, body.player),
    });
  } catch (err) {
    sendError(res, err);
  }
});

// POST /api/rooms/:code/select — 攻撃ポケモンの選択確定
// リクエストボディ：{ player: 'P1'|'P2', index: number, useGimmick?: boolean,
//   gimmickChargeMult?: number, gimmickRank?: string }
router.post('/:code/select', (req, res) => {
  try {
    const body = req.body || {};
    if (!isPlayer(body.player)) {
      throw new RoomError(400, 'player は P1 または P2 である必要があります');
    }
    const room = selectPokemon(
      req.params.code,
      body.player,
      body.index,
      body.useGimmick === true,
      body.gimmickChargeMult,
      body.gimmickRank,
    );
    res.status(200).json({
      roomCode: room.code,
      player: body.player,
      state: serializeRoomForPlayer(room, body.player),
    });
  } catch (err) {
    sendError(res, err);
  }
});

// POST /api/rooms/:code/tiebreak — タイプ3すくみ（同速先攻）の手送信
// リクエストボディ：{ player: 'P1'|'P2', choice: 'ほのお'|'みず'|'くさ' }
router.post('/:code/tiebreak', (req, res) => {
  try {
    const body = req.body || {};
    if (!isPlayer(body.player)) {
      throw new RoomError(400, 'player は P1 または P2 である必要があります');
    }
    const room = submitTiebreak(req.params.code, body.player, body.choice);
    res.status(200).json({
      roomCode: room.code,
      player: body.player,
      state: serializeRoomForPlayer(room, body.player),
    });
  } catch (err) {
    sendError(res, err);
  }
});

// POST /api/rooms/:code/replace — ひんし時の控え交代
// リクエストボディ：{ player: 'P1'|'P2', benchIndex: number }
router.post('/:code/replace', (req, res) => {
  try {
    const body = req.body || {};
    if (!isPlayer(body.player)) {
      throw new RoomError(400, 'player は P1 または P2 である必要があります');
    }
    const room = replacePokemon(req.params.code, body.player, body.benchIndex);
    res.status(200).json({
      roomCode: room.code,
      player: body.player,
      state: serializeRoomForPlayer(room, body.player),
    });
  } catch (err) {
    sendError(res, err);
  }
});

// POST /api/rooms/:code/rematch — 同じルームで再戦
// リクエストボディ：{ player: 'P1'|'P2' }
router.post('/:code/rematch', (req, res) => {
  try {
    const body = req.body || {};
    if (!isPlayer(body.player)) {
      throw new RoomError(400, 'player は P1 または P2 である必要があります');
    }
    const room = rematch(req.params.code, body.player);
    res.status(200).json({
      roomCode: room.code,
      player: body.player,
      state: serializeRoomForPlayer(room, body.player),
    });
  } catch (err) {
    sendError(res, err);
  }
});

export default router;
