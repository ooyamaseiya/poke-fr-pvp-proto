const API_BASE = import.meta.env.VITE_ROOMS_API_URL || "/api/rooms";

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

  return res.json();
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

export function requestRematch(roomCode, player) {
  return postJson(`/${encodeURIComponent(roomCode)}/rematch`, { player });
}
