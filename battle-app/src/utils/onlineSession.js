// オンラインバトルのレジューム用「識別情報」（自分がどのルームの P1/P2 か）の保存。
// 対戦状態（HP・ターン等）はサーバーを正とするため、ここは識別情報のみ保存する。
// localStorage はプライベートブラウジング等で利用できないことがあるため、
// battleSfx.js と同様に全アクセスを try/catch で囲み例外を吞んでクラッシュさせない。

const STORAGE_KEY = "pokemon_battle_online_sessions";
const SESSION_TTL_MS = 6 * 60 * 60 * 1000;

// roomCode は常に trim 済みの文字列でキーを統一（数値入力の混在を防ぐ）
function normalizeCode(roomCode) {
  return String(roomCode).trim();
}

function readAll() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : {};
  } catch (e) {
    return {};
  }
}

function writeAll(all) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch (e) {
  }
}

// 期限切れエントリは無効扱いし、読み込み時にそのままクリーンアップする
function pruneExpired(all, now = Date.now()) {
  let changed = false;
  for (const [code, entry] of Object.entries(all)) {
    if (
      typeof entry?.savedAt !== "number" ||
      now - entry.savedAt > SESSION_TTL_MS
    ) {
      delete all[code];
      changed = true;
    }
  }
  return changed;
}

function validSession(code, entry) {
  if (!entry || typeof entry !== "object") return null;
  if (entry.player !== "P1" && entry.player !== "P2") return null;
  if (
    typeof entry.savedAt !== "number" ||
    Date.now() - entry.savedAt > SESSION_TTL_MS
  ) {
    return null;
  }
  return { roomCode: code, player: entry.player, savedAt: entry.savedAt };
}

export function saveOnlineSession(roomCode, player) {
  const code = normalizeCode(roomCode);
  if (!code || (player !== "P1" && player !== "P2")) return;
  const all = readAll();
  if (pruneExpired(all)) writeAll(all);
  all[code] = { player, savedAt: Date.now() };
  writeAll(all);
}

export function loadOnlineSession(roomCode) {
  const code = normalizeCode(roomCode);
  if (!code) return null;
  const all = readAll();
  const session = validSession(code, all[code]);
  if (!session && pruneExpired(all)) writeAll(all);
  return session;
}

export function loadLatestOnlineSession() {
  const all = readAll();
  if (pruneExpired(all)) writeAll(all);
  let latest = null;
  for (const [code, entry] of Object.entries(all)) {
    const session = validSession(code, entry);
    if (session && (!latest || session.savedAt > latest.savedAt)) {
      latest = session;
    }
  }
  return latest;
}

export function clearOnlineSession(roomCode) {
  const code = normalizeCode(roomCode);
  if (!code) return;
  const all = readAll();
  if (Object.prototype.hasOwnProperty.call(all, code)) {
    delete all[code];
    writeAll(all);
  }
}
