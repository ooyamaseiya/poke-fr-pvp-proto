// ポケモンDB（SQLite）の初期化・シード投入・名前とHPによる絞り込み推定ロジック
// ESM（package.json の "type": "module" に合わせる）。

import Database from 'better-sqlite3';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { INITIAL_POKEMONS } from './seedData.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_FILE = path.join(__dirname, 'pokemon.sqlite');

/**
 * DBインスタンスを単例で取得・作成する。
 */
function getDb() {
  if (!global.__pokemonDb) {
    global.__pokemonDb = new Database(DB_FILE);
  }
  return global.__pokemonDb;
}

/**
 * テーブル作成（存在しない場合のみ）と、空のときのみシード一括投入。
 */
export function initDb() {
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS pokemons (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      max_hp INTEGER NOT NULL,
      spd INTEGER NOT NULL,
      move_name TEXT NOT NULL,
      sprite_front TEXT,
      sprite_back TEXT
    );
  `);
  const { count } = db.prepare('SELECT COUNT(*) AS count FROM pokemons').get();
  if (count === 0) {
    const insert = db.prepare(`
      INSERT INTO pokemons (id, name, max_hp, spd, move_name, sprite_front, sprite_back)
      VALUES (@id, @name, @maxHp, @spd, @moveName, @spriteFront, @spriteBack);
    `);
    const seedAll = db.transaction((rows) => {
      for (const row of rows) {
        insert.run(row);
      }
    });
    seedAll(INITIAL_POKEMONS);
  }
  return db;
}

/**
 * DB行をフロントエンド互換形式に変換する。
 */
function toFrontend(row) {
  return {
    id: row.id,
    name: row.name,
    maxHp: row.max_hp,
    spd: row.spd,
    moveName: row.move_name,
    sprites: {
      front: row.sprite_front,
      back: row.sprite_back,
    },
  };
}

/**
 * 全レコードをフロントエンド互換形式の配列で返す。
 */
export function getAllPokemons() {
  const rows = getDb().prepare('SELECT * FROM pokemons').all();
  return rows.map(toFrontend);
}

/**
 * 登録件数を数値で返す。
 */
export function getPokemonCount() {
  return getDb().prepare('SELECT COUNT(*) AS count FROM pokemons').get().count;
}

/**
 * 文字列正規化：null/undefinedは空文字、空白・記号・改行を除去し、
 * ひらがな（\u3041-\u3096）を全角カタカナへ変換する。
 */
export function normalizeKatakana(str) {
  if (str === null || str === undefined) return '';
  let s = String(str).replace(/[\s\p{P}\p{S}]/gu, '');
  s = s.replace(/[\u3041-\u3096]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60),
  );
  return s;
}

/**
 * レーベンシュタイン距離（編集距離）。外部ライブラリに依存しないDP実装。
 */
export function levenshteinDistance(a, b) {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  const m = a.length;
  const n = b.length;
  const prev = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    let prevDiag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = prev[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, prevDiag + cost);
      prevDiag = tmp;
    }
  }
  return prev[n];
}

/**
 * 新規登録・上書き更新（upsert）。
 *
 * 引数 data: { id, name, maxHp, spd, moveName, spriteFront, spriteBack }
 * id が空・未指定の場合はユニークID（pick_<timestamp>）を自動生成する。
 * 保存したレコードをフロントエンド互換形式で返す。
 */
export function upsertPokemon(data) {
  const db = getDb();
  const id =
    data.id != null && String(data.id).trim() !== ''
      ? String(data.id)
      : `pick_${Date.now()}`;
  const name = data.name != null ? data.name : '';
  const maxHp = data.maxHp;
  const spd = data.spd != null ? data.spd : 3;
  const moveName = data.moveName != null ? data.moveName : '';
  const spriteFront = data.spriteFront != null ? data.spriteFront : null;
  const spriteBack = data.spriteBack != null ? data.spriteBack : null;

  db.prepare(`
    INSERT INTO pokemons (id, name, max_hp, spd, move_name, sprite_front, sprite_back)
    VALUES (@id, @name, @maxHp, @spd, @moveName, @spriteFront, @spriteBack)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      max_hp = excluded.max_hp,
      spd = excluded.spd,
      move_name = excluded.move_name,
      sprite_front = excluded.sprite_front,
      sprite_back = excluded.sprite_back;
  `).run({ id, name, maxHp, spd, moveName, spriteFront, spriteBack });

  const row = db.prepare('SELECT * FROM pokemons WHERE id = ?').get(id);
  return toFrontend(row);
}

/**
 * id による削除。削除件数 > 0 なら true、それ以外 false を返す。
 */
export function deletePokemon(id) {
  const result = getDb().prepare('DELETE FROM pokemons WHERE id = ?').run(id);
  return result.changes > 0;
}

export function estimatePokemonFromDb({ rawName, hp }) {
  const rows = getDb().prepare('SELECT * FROM pokemons').all();
  const normInput = normalizeKatakana(rawName);

  let best = null;
  for (const row of rows) {
    const dbName = normalizeKatakana(row.name);

    // 名前スコア（最大 0.7）
    let nameScore = 0;
    if (normInput !== '') {
      if (dbName === normInput) {
        nameScore = 0.7;
      } else if (dbName.includes(normInput) || normInput.includes(dbName)) {
        nameScore = 0.5;
      } else {
        const similarity =
          1 -
          levenshteinDistance(normInput, dbName) /
            Math.max(normInput.length, dbName.length);
        nameScore = Math.max(0, similarity) * 0.6;
      }
    }

    // HPスコア（最大 0.3）
    let hpScore = 0;
    if (typeof hp === 'number' && !Number.isNaN(hp)) {
      if (row.max_hp === hp) {
        hpScore = 0.3;
      } else if (Math.abs(row.max_hp - hp) <= 10) {
        hpScore = 0.1;
      }
    }

    const confidence = Number(Math.min(1, nameScore + hpScore).toFixed(3));
    if (best === null || confidence > best.confidence) {
      best = { pokemon: toFrontend(row), confidence };
    }
  }

  if (best && best.confidence >= 0.45) return best;
  return null;
}
