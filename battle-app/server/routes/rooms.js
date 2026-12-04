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
  rematch,
  serializeRoomForPlayer,
  RoomError,
} from '../services/roomManager.js';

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
// リクエストボディ（任意）：{ team?: Pokemon[] }
router.post('/', (req, res) => {
  try {
    const body = req.body || {};
    const room = createRoom(body.team);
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
// リクエストボディ：{ player: 'P1'|'P2', index: number }
router.post('/:code/select', (req, res) => {
  try {
    const body = req.body || {};
    if (!isPlayer(body.player)) {
      throw new RoomError(400, 'player は P1 または P2 である必要があります');
    }
    const room = selectPokemon(req.params.code, body.player, body.index);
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
