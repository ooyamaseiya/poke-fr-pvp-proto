// ルーム管理 API クライアント（Step Net-2）
// Step Net-1 の Express API（/api/rooms）と HTTP ポーリング方式で通信する。
// ブラウザ標準の fetch のみ使用（新規ライブラリなし）。

// 認識 API（pickApi.js）と同じパターン：環境変数でベースURLを上書き可
const API_BASE = import.meta.env.VITE_ROOMS_API_URL || "/api/rooms";

/**
 * 共通の fetch 送信。レスポンスが !res.ok のとき、
 * サーバーの error メッセージを含む Error を投げる。
 */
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

/**
 * P1 がルームを新規作成する。
 * 従来の呼び出し方と新しいオプションオブジェクトの両方を受け取る（後方互換）：
 *   createRoom()                              -> {}
 *   createRoom(teamArray)                     -> { team: teamArray }
 *   createRoom({ mode: 'cpu', aiLevel, team }) -> { mode: 'cpu', aiLevel, team }
 * @param {Array<object>|object} [options]
 *   - 配列：作成と同時に登録するパーティ（従来の呼び出し方）
 *   - オブジェクト：{ mode?: 'pvp'|'cpu', aiLevel?: 'random'|'normal', team? }（Step Bot-3：CPUモード）
 * @returns {Promise<{roomCode: string, player: string, state: object}>}
 */
export async function createRoom(options = {}) {
  const payload = Array.isArray(options)
    ? { team: options }
    : options && typeof options === "object"
      ? options
      : {};
  return postJson("/", payload);
}

/**
 * P2 が4桁の合言葉でルームに入室する。
 * @param {string} roomCode
 * @returns {Promise<{roomCode: string, player: string, state: object}>}
 */
export function joinRoom(roomCode) {
  return postJson(`/${encodeURIComponent(roomCode)}/join`, {});
}

/**
 * ポーリング用のルーム状態を、指定プレイヤー視点で取得する。
 * @param {string} roomCode
 * @param {string} player - 'P1' | 'P2'
 * @returns {Promise<object>} state（serializeRoomForPlayer の出力）
 */
export function fetchRoomState(roomCode, player) {
  return request(
    `/${encodeURIComponent(roomCode)}?player=${encodeURIComponent(player)}`
  );
}

/**
 * 自分のパーティ（1〜6体）を登録する。
 * @returns {Promise<object>} state
 */
export function submitRoomTeam(roomCode, player, team) {
  return postJson(`/${encodeURIComponent(roomCode)}/team`, { player, team });
}

/**
 * 攻撃ポケモンの選択確定（Step Net-3 用）。
 * @returns {Promise<object>} state
 */
export function submitSelect(roomCode, player, index) {
  return postJson(`/${encodeURIComponent(roomCode)}/select`, {
    player,
    index,
  });
}

/**
 * ひんし時の控え交代（Step Net-3 用）。
 * @returns {Promise<object>} state
 */
export function submitReplace(roomCode, player, benchIndex) {
  return postJson(`/${encodeURIComponent(roomCode)}/replace`, {
    player,
    benchIndex,
  });
}

/**
 * 試合終了後の再戦リクエスト（Step Net-4 用）。
 * @returns {Promise<object>} state
 */
export function requestRematch(roomCode, player) {
  return postJson(`/${encodeURIComponent(roomCode)}/rematch`, { player });
}
