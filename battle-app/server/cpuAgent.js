// CPU 思考モジュール（Step Bot-1）
// CPU の行動決定（攻撃ポケモン選択・ひんし時の控え選択・CPUパーティ自動編成）を
// 担う純粋関数モジュール。1端末のオンライン対戦テスト（デバッグモード）および
// 将来の AI 対戦モードの土台として利用する。
// ESM（package.json の "type": "module" に合わせる）。
// Node.js 標準機能のみを使用（新規パッケージなし）。
//
// 純粋性：引数で受け取った room / 配列を破壊的に変更（mutate）しない。

import { FATIGUE_ATK_MULTIPLIER } from './services/battleEngine.js';

// ---------------------------------------------------------------------------
// 内部ヘルパー
// ---------------------------------------------------------------------------

/**
 * room（内部ルーム構造またはシリアライズ済み構造）から、指定プレイヤーの
 * サイドオブジェクト（field / bench を持つ）を安全に取得する。
 * 取得できない場合は null を返す。
 *
 * - 内部構造:      room[playerKey]              （roomManager.js の内部ルーム）
 * - シリアライズ:  room.players[playerKey]      （serializeRoomForPlayer の出力）
 */
function getPlayerSide(room, playerKey) {
  if (!room || typeof room !== 'object') return null;
  const side = room[playerKey] ?? room.players?.[playerKey];
  return side && typeof side === 'object' ? side : null;
}

/**
 * 生存・疲労の判定に使う field / bench を、安全に配列として取得する。
 * 存在しない・配列でない場合は空配列を返す。
 */
function getSideArray(room, playerKey, key) {
  const side = getPlayerSide(room, playerKey);
  const arr = side?.[key];
  return Array.isArray(arr) ? arr : [];
}

/**
 * 0 <= n < size の乱数整数を返す。size <= 0 の場合は null。
 * Node 標準の Math.random を使用（新規パッケージなし）。
 */
function randomIndex(size) {
  if (size <= 0) return null;
  return Math.floor(Math.random() * size);
}

// ---------------------------------------------------------------------------
// ① 攻撃ポケモンの選択
// ---------------------------------------------------------------------------

/**
 * 攻撃させるポケモンのフィールドインデックス（0〜2）を返す。
 *
 * @param {object} room
 *   内部ルーム構造（room[playerKey].field）または
 *   シリアライズ済み構造（room.players[playerKey].field）のいずれでもよい。
 * @param {'P1'|'P2'} [playerKey='P2'] - 行動を決めるプレイヤー。
 * @param {'random'|'normal'} [level='random']
 *   未知の level は 'random' にフォールバックする。
 * @returns {number|null}
 *   選択可能なフィールドインデックス。全員ひんし（または field が空）なら null。
 */
export function chooseAttackIndex(room, playerKey = 'P2', level = 'random') {
  const field = getSideArray(room, playerKey, 'field');
  if (field.length === 0) return null;

  // 選択可能候補：生存ポケモンのインデックス（疲労中も選択可能）
  const candidates = [];
  field.forEach((p, i) => {
    if (p && !p.isFainted) {
      candidates.push(i);
    }
  });

  // 候補がない場合：安全フォールバック（生存している先頭）。
  // 全員ひんし（または空）なら null。
  let pool = candidates;
  if (pool.length === 0) {
    const firstAlive = field.findIndex((p) => p && !p.isFainted);
    if (firstAlive === -1) return null;
    pool = [firstAlive];
  }

  // 未知の level は random にフォールバック
  const effLevel = level === 'normal' ? 'normal' : 'random';

  if (effLevel === 'random') {
    return pool[randomIndex(pool.length)];
  }

  // normal：簡易スコアで最良の候補を選ぶ（同点はランダム）。
  // スコア例：(atk*1.0) + (spd*12) + (currentHp / max(1, maxHp)) * 20。
  // 相手フィールド（生存ポケモン）は将来の AI 対戦で拡張するために
  // 取得可能であり、現在の基本ヒューリスティックでは上記の個体スコアを
  // 用いる（BattleScreen のダメージ計算と同等の寄与を持つ）。
  // 疲労中は火力が下がるため、atk 部分に fatigueAtkMultiplier を掛ける
  const score = (p) => {
    const atk =
      (p.atk ?? 100) * ((p.fatigueTurns ?? 0) > 0 ? FATIGUE_ATK_MULTIPLIER : 1);
    const spd = p.spd ?? 3;
    const currentHp = p.currentHp ?? p.maxHp ?? 0;
    const maxHp = Math.max(1, p.maxHp ?? 1);
    return atk * 1.0 + spd * 12 + (currentHp / maxHp) * 20;
  };

  let best = -Infinity;
  const bestList = [];
  for (const i of pool) {
    const s = score(field[i]);
    if (s > best) {
      best = s;
      bestList.length = 0;
      bestList.push(i);
    } else if (s === best) {
      bestList.push(i);
    }
  }
  return bestList[randomIndex(bestList.length)];
}

// ---------------------------------------------------------------------------
// ② ひんし時の控え選択
// ---------------------------------------------------------------------------

/**
 * 控え（bench）から次に場へ出すポケモンのインデックスを返す。
 *
 * @param {object} room - 内部またはシリアライズ済み構造。
 * @param {'P1'|'P2'} [playerKey='P2']
 * @param {'random'|'normal'} [level='random'] - 未知の level は 'random'。
 * @returns {number|null} - 控えが空（または bench 未取得）なら null。
 */
export function chooseBenchIndex(room, playerKey = 'P2', level = 'random') {
  const bench = getSideArray(room, playerKey, 'bench');
  if (!Array.isArray(bench) || bench.length === 0) return null;

  // 未知の level は random にフォールバック
  const effLevel = level === 'normal' ? 'normal' : 'random';

  if (effLevel === 'random') {
    return randomIndex(bench.length);
  }

  // normal：(maxHp + atk) が最大の控え（同点は先頭）
  let best = -Infinity;
  let bestIndex = 0;
  bench.forEach((p, i) => {
    const s = (p?.maxHp ?? 100) + (p?.atk ?? 100);
    if (s > best) {
      best = s;
      bestIndex = i;
    }
  });
  return bestIndex;
}

// ---------------------------------------------------------------------------
// ③ CPU パーティの自動編成
// ---------------------------------------------------------------------------

/**
 * SQLite のポケモン一覧（またはマスタ配列）から、CPU 用のパーティ配列
 * （デフォルト 6 体）を返す。
 *
 * 純粋性：元配列を mutate しない。返却する各要素はシャローコピー（{ ...p }）。
 *
 * @param {Array<object>} pool - ポケモン一覧。
 * @param {number} [count=6] - 編成したい体数。
 * @returns {Array<object>}
 *   - pool が空・配列でない：空配列 []。
 *   - pool.length >= count：重複なしで先頭 count 体（シャッフル済み）。
 *   - pool.length < count：重複許可で必ず count 体を揃える。
 */
export function pickCpuTeam(pool, count = 6) {
  if (!Array.isArray(pool) || pool.length === 0) return [];
  const n = Number.isInteger(count) && count > 0 ? count : 6;

  if (pool.length >= n) {
    // 重複なし：コピーを Fisher-Yates でシャッフルし、先頭 n 体を採用。
    const copy = pool.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy.slice(0, n).map((p) => ({ ...p }));
  }

  // 不足：プールから重複許可でランダムに n 体を揃える。
  const result = [];
  for (let i = 0; i < n; i++) {
    const p = pool[Math.floor(Math.random() * pool.length)];
    result.push({ ...p });
  }
  return result;
}

export default { chooseAttackIndex, chooseBenchIndex, pickCpuTeam };
