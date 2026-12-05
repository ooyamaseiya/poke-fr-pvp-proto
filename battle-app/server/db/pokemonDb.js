// ポケモンDB（SQLite）の初期化・マイグレーション・CRUD モジュール
// 検索・類似度計算ロジックは pokemonMatcher.js へ分離し、既存互換のため re-export する。

import Database from 'better-sqlite3';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { INITIAL_POKEMONS } from './seedData.js';
import {
  calcTextSimilarity,
  extractNumberCandidates,
  levenshteinDistance,
  matchPokemonByNameAndHp,
  matchPokemonFromOcrTexts,
  normalizeForMatch,
  normalizeKatakana,
} from './pokemonMatcher.js';

export {
  calcTextSimilarity,
  extractNumberCandidates,
  levenshteinDistance,
  normalizeForMatch,
  normalizeKatakana,
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_FILE = path.join(__dirname, 'pokemon.sqlite');

const MIGRATION_COLUMNS = [
  ['pick_code', "TEXT DEFAULT ''"],
  ['name_en', "TEXT DEFAULT ''"],
  ['atk', 'INTEGER DEFAULT NULL'],
  ['def', 'INTEGER DEFAULT NULL'],
  ['sp_atk', 'INTEGER DEFAULT NULL'],
  ['sp_def', 'INTEGER DEFAULT NULL'],
  ['type1', "TEXT DEFAULT ''"],
  ['type2', "TEXT DEFAULT ''"],
  ['move_name_en', "TEXT DEFAULT ''"],
  ['move_type', "TEXT DEFAULT ''"],
  ['move_category', "TEXT DEFAULT ''"],
  ['move_power', 'INTEGER DEFAULT NULL'],
  ['gimmick_type', "TEXT DEFAULT ''"],
  ['special_move_name', "TEXT DEFAULT ''"],
  ['special_move_name_en', "TEXT DEFAULT ''"],
  ['grade', 'INTEGER DEFAULT NULL'],
  ['rank_tier', "TEXT DEFAULT ''"],
  ['special_tag', "TEXT DEFAULT ''"],
  ['category', "TEXT DEFAULT ''"],
];

function getDb() {
  if (!global.__pokemonDb) {
    global.__pokemonDb = new Database(DB_FILE);
  }
  return global.__pokemonDb;
}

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

  const existingColumns = db
    .prepare('PRAGMA table_info(pokemons)')
    .all()
    .map((c) => c.name);
  for (const [column, definition] of MIGRATION_COLUMNS) {
    if (!existingColumns.includes(column)) {
      db.exec(`ALTER TABLE pokemons ADD COLUMN ${column} ${definition}`);
    }
  }

  const { count } = db.prepare('SELECT COUNT(*) AS count FROM pokemons').get();
  if (count === 0) {
    const insert = db.prepare(`
      INSERT INTO pokemons (id, name, max_hp, spd, move_name, sprite_front, sprite_back)
      VALUES (@id, @name, @maxHp, @spd, @moveName, @spriteFront, @spriteBack);
    `);
    const seedAll = db.transaction((rows) => {
      for (const row of rows) insert.run(row);
    });
    seedAll(INITIAL_POKEMONS);
  }
  return db;
}

function toFrontend(row) {
  return {
    id: row.id,
    pickCode: row.pick_code || '',
    name: row.name,
    nameEn: row.name_en || '',
    maxHp: row.max_hp,
    atk: row.atk ?? null,
    def: row.def ?? null,
    spAtk: row.sp_atk ?? null,
    spDef: row.sp_def ?? null,
    spd: row.spd,
    type1: row.type1 || '',
    type2: row.type2 || '',
    moveName: row.move_name || '',
    moveNameEn: row.move_name_en || '',
    moveType: row.move_type || '',
    moveCategory: row.move_category || '',
    movePower: row.move_power ?? null,
    gimmickType: row.gimmick_type || '',
    specialMoveName: row.special_move_name || '',
    specialMoveNameEn: row.special_move_name_en || '',
    grade: row.grade ?? null,
    rankTier: row.rank_tier || '',
    specialTag: row.special_tag || '',
    category: row.category || '',
    sprites: {
      front: row.sprite_front || '',
      back: row.sprite_back || '',
    },
  };
}

export function getAllPokemons() {
  const rows = getDb().prepare('SELECT * FROM pokemons').all();
  return rows.map(toFrontend);
}

export function getPokemonCount() {
  return getDb().prepare('SELECT COUNT(*) AS count FROM pokemons').get().count;
}

export function upsertPokemon(data) {
  const db = getDb();
  const id =
    data.id != null && String(data.id).trim() !== ''
      ? String(data.id)
      : `pick_${Date.now()}`;
  const toIntOrNull = (v) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : null;
  const toStringSafe = (v) => (typeof v === 'string' ? v : '');

  const params = {
    id,
    name: data.name != null ? data.name : '',
    maxHp: data.maxHp,
    spd: data.spd != null ? data.spd : 3,
    moveName: data.moveName != null ? data.moveName : '',
    spriteFront: data.spriteFront != null ? data.spriteFront : null,
    spriteBack: data.spriteBack != null ? data.spriteBack : null,
    pickCode: toStringSafe(data.pickCode),
    nameEn: toStringSafe(data.nameEn),
    atk: toIntOrNull(data.atk),
    def: toIntOrNull(data.def),
    spAtk: toIntOrNull(data.spAtk),
    spDef: toIntOrNull(data.spDef),
    type1: toStringSafe(data.type1),
    type2: toStringSafe(data.type2),
    moveNameEn: toStringSafe(data.moveNameEn),
    moveType: toStringSafe(data.moveType),
    moveCategory: toStringSafe(data.moveCategory),
    movePower: toIntOrNull(data.movePower),
    gimmickType: toStringSafe(data.gimmickType),
    specialMoveName: toStringSafe(data.specialMoveName),
    specialMoveNameEn: toStringSafe(data.specialMoveNameEn),
    grade: toIntOrNull(data.grade),
    rankTier: toStringSafe(data.rankTier),
    specialTag: toStringSafe(data.specialTag),
    category: toStringSafe(data.category),
  };

  db.prepare(`
    INSERT INTO pokemons (
      id, name, max_hp, spd, move_name, sprite_front, sprite_back,
      pick_code, name_en, atk, def, sp_atk, sp_def,
      type1, type2, move_name_en, move_type, move_category, move_power,
      gimmick_type, special_move_name, special_move_name_en,
      grade, rank_tier, special_tag, category
    )
    VALUES (
      @id, @name, @maxHp, @spd, @moveName, @spriteFront, @spriteBack,
      @pickCode, @nameEn, @atk, @def, @spAtk, @spDef,
      @type1, @type2, @moveNameEn, @moveType, @moveCategory, @movePower,
      @gimmickType, @specialMoveName, @specialMoveNameEn,
      @grade, @rankTier, @specialTag, @category
    )
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      max_hp = excluded.max_hp,
      spd = excluded.spd,
      move_name = excluded.move_name,
      sprite_front = excluded.sprite_front,
      sprite_back = excluded.sprite_back,
      pick_code = excluded.pick_code,
      name_en = excluded.name_en,
      atk = excluded.atk,
      def = excluded.def,
      sp_atk = excluded.sp_atk,
      sp_def = excluded.sp_def,
      type1 = excluded.type1,
      type2 = excluded.type2,
      move_name_en = excluded.move_name_en,
      move_type = excluded.move_type,
      move_category = excluded.move_category,
      move_power = excluded.move_power,
      gimmick_type = excluded.gimmick_type,
      special_move_name = excluded.special_move_name,
      special_move_name_en = excluded.special_move_name_en,
      grade = excluded.grade,
      rank_tier = excluded.rank_tier,
      special_tag = excluded.special_tag,
      category = excluded.category;
  `).run(params);

  const row = db.prepare('SELECT * FROM pokemons WHERE id = ?').get(id);
  return toFrontend(row);
}

export function deletePokemon(id) {
  const result = getDb().prepare('DELETE FROM pokemons WHERE id = ?').run(id);
  return result.changes > 0;
}

export function estimatePokemonFromDb({ rawName, hp }) {
  return matchPokemonByNameAndHp(getAllPokemons(), { rawName, hp });
}

export function estimatePokemonFromOcrTexts(texts, options = {}) {
  return matchPokemonFromOcrTexts(getAllPokemons(), texts, options);
}
