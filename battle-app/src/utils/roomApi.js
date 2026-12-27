import { withBase, resolvePickUrl } from "./basePath.js";

const API_BASE = withBase(
  import.meta.env.VITE_ROOMS_API_URL || "/api/rooms"
);

// ルーム状態の sprites はサーバーが返すルート相対パス（/picks/... 等）なので、
// 描画前に表示用 URL（外部 RustFS かローカル /picks/）へ解決しておく
function normalizePokemonSprites(p) {
  if (!p) return;
  if (p.sprites) {
    p.sprites = {
      front: resolvePickUrl(p.sprites.front),
      back: resolvePickUrl(p.sprites.back),
    };
  }
  if (p.megaForm?.sprites) {
    p.megaForm.sprites = {
      front: resolvePickUrl(p.megaForm.sprites.front),
      back: resolvePickUrl(p.megaForm.sprites.back),
    };
  }
  if (p?.gimmickSprites) {
    p.gimmickSprites = {
      front: resolvePickUrl(p.gimmickSprites.front),
      back: resolvePickUrl(p.gimmickSprites.back),
    };
  }
}

function normalizeRoomState(target) {
  if (!target) return;
  const players = target?.players;
  if (players) {
    for (const side of Object.values(players)) {
      for (const list of [side.field, side.bench]) {
        for (const p of list ?? []) {
          normalizePokemonSprites(p);
        }
      }
    }
  }
  // 攻撃演出が参照する lastTurnResult のスナップショット（fieldAfterAttack /
  // attackerFieldAfterTransform）は players とは別ノードなので同様に解決する。
  // 相手（CPU）は DB 由来の相対パスのため、ここを逃すと演出中の sprite が
  // /picks/...（BASE_URL 欠落）で 404 → 「？」になる
  for (const atk of target?.lastTurnResult?.attacks ?? []) {
    for (const p of [
      ...(atk.fieldAfterAttack ?? []),
      ...(atk.attackerFieldAfterTransform ?? []),
    ]) {
      normalizePokemonSprites(p);
    }
  }
}

// ルーム状態の sprites はサーバーが返すルート相対パス（/picks/... 等）なので、
// 描画前に BASE_URL 配下へ解決しておく。
// POST（submitSelect 等）は { roomCode, player, state } のラッパー、
// GET（ポーリング）は state 本体を返すため、内側の state を正規化しないと
// 未解決の相対パスが残り、攻撃演出中の sprite が 404（「？」）になる
function normalizeState(state) {
  normalizeRoomState(state?.state ?? state);
  return state;
}

async function request(path, options = {}) {
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, options);
  } catch (err) {
    throw new Error("つうしんエラー：サーバーに つながらせませんでした");
  }

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (data && typeof data.error === "string" && data.error) {
        message = data.error;
      }
    } catch (_e) {
      // JSON 以外の場合はステータスコードのみのメッセージでよい
    }
    throw new Error(message);
  }

  return normalizeState(await res.json());
}

function postJson(path, body) {
  return request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

// P1 がルームを新規作成：従来呼び出し（team配列）と options オブジェクト
// （{ mode: 'pvp'|'cpu', aiLevel: 'random'|'normal', team }）の両方を受け取る
export async function createRoom(options = {}) {
  const payload = Array.isArray(options)
    ? { team: options }
    : options && typeof options === "object"
      ? options
      : {};
  return postJson("/", payload);
}

export function joinRoom(roomCode) {
  return postJson(`/${encodeURIComponent(roomCode)}/join`, {});
}

export function fetchRoomState(roomCode, player) {
  return request(
    `/${encodeURIComponent(roomCode)}?player=${encodeURIComponent(player)}`
  );
}

export function submitRoomTeam(roomCode, player, team) {
  return postJson(`/${encodeURIComponent(roomCode)}/team`, { player, team });
}

// 第4引数は boolean（旧呼び出し互換）または
// { useGimmick, gimmickChargeMult, gimmickRank } オブジェクト
export function submitSelect(roomCode, player, index, options = {}) {
  const opts =
    typeof options === "boolean" ? { useGimmick: options } : options;
  const { useGimmick = false, gimmickChargeMult, gimmickRank } = opts;
  return postJson(`/${encodeURIComponent(roomCode)}/select`, {
    player,
    index,
    useGimmick,
    ...(gimmickChargeMult !== undefined ? { gimmickChargeMult } : {}),
    ...(gimmickRank !== undefined ? { gimmickRank } : {}),
  });
}

export function submitReplace(roomCode, player, benchIndex) {
  return postJson(`/${encodeURIComponent(roomCode)}/replace`, {
    player,
    benchIndex,
  });
}

// タイプ3すくみ（同速先攻）の手送信
export function submitTiebreak(roomCode, player, choice) {
  return postJson(`/${encodeURIComponent(roomCode)}/tiebreak`, {
    player,
    choice,
  });
}

export function requestRematch(roomCode, player) {
  return postJson(`/${encodeURIComponent(roomCode)}/rematch`, { player });
}
