// ポケモンDB（SQLite）の初期化・マイグレーション・CRUD モジュール
// 検索・類似度計算ロジックは pokemonMatcher.js へ分離し、既存互換のため re-export する。

import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { INITIAL_MOVES, INITIAL_POKEMONS } from './seedData.js';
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
// dev / テスト / コンテナ初回起動で data/ 不在時に new Database() が失敗しないよう先に確保
const DB_FILE = path.join(__dirname, 'data', 'pokemon.sqlite');
fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });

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
  ['mega_name', "TEXT DEFAULT ''"],
  ['mega_type1', "TEXT DEFAULT ''"],
  ['mega_type2', "TEXT DEFAULT ''"],
  ['mega_atk', 'INTEGER DEFAULT NULL'],
  ['mega_def', 'INTEGER DEFAULT NULL'],
  ['mega_spd', 'INTEGER DEFAULT NULL'],
  ['mega_sprite_front', "TEXT DEFAULT ''"],
  ['mega_sprite_back', "TEXT DEFAULT ''"],
  ['gimmick_sprite_front', "TEXT DEFAULT ''"],
  ['gimmick_sprite_back', "TEXT DEFAULT ''"],
  ['is_floating', 'INTEGER NOT NULL DEFAULT 0'],
];

// 技ごとの演出調整パラメータ（サイズ倍率・間隔・画面揺れ）のマイグレーション対象。
// 既存 moves テーブル（fx_duration_ms のみ存在）への安全なカラム追加用。
const MOVES_MIGRATION_COLUMNS = [
  ['fx_duration_ms', 'INTEGER DEFAULT 450'],
  ['fx_interval_ms', 'INTEGER DEFAULT 350'],
  ['fx_scale', 'REAL DEFAULT 0.7'],
  ['fx_shake', "TEXT DEFAULT 'normal'"],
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

  initMovesTable();
  return db;
}

// 技登録コンソール用 moves テーブルの作成＋空テーブル時の初期シード
function initMovesTable() {
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS moves (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      name_en TEXT DEFAULT '',
      move_type TEXT DEFAULT 'ノーマル',
      move_category TEXT DEFAULT '特殊',
      move_power INTEGER DEFAULT NULL,
      fx_color_type TEXT DEFAULT '',
      fx_layers TEXT DEFAULT '[]',
      fx_duration_ms INTEGER DEFAULT 450,
      fx_interval_ms INTEGER DEFAULT 350,
      fx_scale REAL DEFAULT 0.7,
      fx_shake TEXT DEFAULT 'normal',
      sfx_attack_id TEXT DEFAULT '',
      sfx_hit_id TEXT DEFAULT ''
    );
  `);

  // 既存 DB（旧スキーマ）への安全なカラム追加：PRAGMA 存在チェック + ALTER TABLE
  const existingMoveColumns = db
    .prepare('PRAGMA table_info(moves)')
    .all()
    .map((c) => c.name);
  for (const [column, definition] of MOVES_MIGRATION_COLUMNS) {
    if (!existingMoveColumns.includes(column)) {
      db.exec(`ALTER TABLE moves ADD COLUMN ${column} ${definition}`);
    }
  }

  const { count } = db.prepare('SELECT COUNT(*) AS count FROM moves').get();
  if (count === 0) {
    const insert = db.prepare(`
      INSERT INTO moves (
        id, name, name_en, move_type, move_category, move_power,
        fx_color_type, fx_layers, fx_duration_ms, sfx_attack_id, sfx_hit_id
      )
      VALUES (
        @id, @name, @nameEn, @moveType, @moveCategory, @movePower,
        @fxColorType, @fxLayers, @fxDurationMs, @sfxAttackId, @sfxHitId
      );
    `);
    const seedAll = db.transaction((rows) => {
      for (const row of rows) {
        insert.run({
          id: row.id,
          name: row.name,
          nameEn: row.nameEn ?? '',
          moveType: row.moveType ?? 'ノーマル',
          moveCategory: row.moveCategory ?? '特殊',
          movePower: row.movePower ?? null,
          fxColorType: row.fxColorType ?? '',
          fxLayers: JSON.stringify(row.fxLayers ?? []),
          fxDurationMs: row.fxDurationMs ?? 450,
          sfxAttackId: row.sfxAttackId ?? '',
          sfxHitId: row.sfxHitId ?? '',
        });
      }
    });
    seedAll(INITIAL_MOVES);
  }
}

function toFrontend(row) {
  const megaName = row.mega_name || '';
  const megaType1 = row.mega_type1 || '';
  const megaType2 = row.mega_type2 || '';
  const megaAtk = row.mega_atk ?? null;
  const megaDef = row.mega_def ?? null;
  const megaSpd = row.mega_spd ?? null;
  const megaFront = row.mega_sprite_front || '';
  const megaBack = row.mega_sprite_back || '';
  const hasAnyMega =
    megaName || megaType1 || megaType2 || megaAtk != null || megaDef != null ||
    megaSpd != null || megaFront || megaBack;
  const gimmickFront = row.gimmick_sprite_front || '';
  const gimmickBack = row.gimmick_sprite_back || '';
  const hasAnyGimmick = gimmickFront || gimmickBack;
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
    isFloating: row.is_floating === 1,
    sprites: {
      front: row.sprite_front || '',
      back: row.sprite_back || '',
    },
    // ギミックスプライト（Zワザ・なしは null）
    gimmickSprites: hasAnyGimmick
      ? { front: gimmickFront, back: gimmickBack }
      : null,
    megaForm: hasAnyMega
      ? {
          name: megaName || undefined,
          type1: megaType1 || undefined,
          type2: megaType2 || undefined,
          atk: megaAtk,
          def: megaDef,
          spd: megaSpd,
          sprites: {
            front: megaFront,
            back: megaBack,
          },
        }
      : null,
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
    megaSpriteFront: toStringSafe(data.megaSpriteFront),
    megaSpriteBack: toStringSafe(data.megaSpriteBack),
    gimmickSpriteFront: toStringSafe(data.gimmickSpriteFront),
    gimmickSpriteBack: toStringSafe(data.gimmickSpriteBack),
    isFloating: data.isFloating ? 1 : 0,
  };

  db.prepare(`
    INSERT INTO pokemons (
      id, name, max_hp, spd, move_name, sprite_front, sprite_back,
      pick_code, name_en, atk, def, sp_atk, sp_def,
      type1, type2, move_name_en, move_type, move_category, move_power,
      gimmick_type, special_move_name, special_move_name_en,
      grade, rank_tier, special_tag, category,
      mega_sprite_front, mega_sprite_back, gimmick_sprite_front, gimmick_sprite_back,
      is_floating
    )
    VALUES (
      @id, @name, @maxHp, @spd, @moveName, @spriteFront, @spriteBack,
      @pickCode, @nameEn, @atk, @def, @spAtk, @spDef,
      @type1, @type2, @moveNameEn, @moveType, @moveCategory, @movePower,
      @gimmickType, @specialMoveName, @specialMoveNameEn,
      @grade, @rankTier, @specialTag, @category,
      @megaSpriteFront, @megaSpriteBack, @gimmickSpriteFront, @gimmickSpriteBack,
      @isFloating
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
      category = excluded.category,
      mega_sprite_front = excluded.mega_sprite_front,
      mega_sprite_back = excluded.mega_sprite_back,
      gimmick_sprite_front = excluded.gimmick_sprite_front,
      gimmick_sprite_back = excluded.gimmick_sprite_back,
       is_floating = excluded.is_floating;
  `).run(params);

  const row = db.prepare('SELECT * FROM pokemons WHERE id = ?').get(id);
  return toFrontend(row);
}

export function deletePokemon(id) {
  const result = getDb().prepare('DELETE FROM pokemons WHERE id = ?').run(id);
  return result.changes > 0;
}

// pickCode でポケモンを検索（通常スプライト差し替え時のギミック再生成が対象行を引く用）
export function findPokemonsByPickCode(pickCode) {
  if (typeof pickCode !== 'string' || pickCode.trim() === '') return [];
  return getDb()
    .prepare('SELECT id, gimmick_type FROM pokemons WHERE pick_code = ?')
    .all(pickCode)
    .map((row) => ({ id: row.id, gimmick_type: row.gimmick_type || '' }));
}

// ギミック/メガスプライト列のみの targeted UPDATE:
// 全フィールドの upsertPokemon は未送信フィールドを上書きするため、
// pick-images 経路からは列限定で更新する
export function updateGimmickSprites(
  id,
  { gimmickFront, gimmickBack, megaFront, megaBack },
) {
  getDb()
    .prepare(`
      UPDATE pokemons
      SET gimmick_sprite_front = @gimmickFront,
          gimmick_sprite_back = @gimmickBack,
          mega_sprite_front = @megaFront,
          mega_sprite_back = @megaBack
      WHERE id = @id
    `).run({
      id,
      gimmickFront: gimmickFront ?? '',
      gimmickBack: gimmickBack ?? '',
      megaFront: megaFront ?? '',
      megaBack: megaBack ?? '',
    });
}

// ---- 技登録コンソール（moves テーブル）CRUD ----

function toMoveFrontend(row) {
  let layers = [];
  try {
    const parsed = JSON.parse(row.fx_layers || '[]');
    if (Array.isArray(parsed)) {
      layers = parsed
        .filter((v) => typeof v === 'string' && v.trim() !== '')
        .slice(0, 3);
    }
  } catch {
    layers = [];
  }
  return {
    id: row.id,
    name: row.name,
    nameEn: row.name_en || '',
    moveType: row.move_type || '',
    moveCategory: row.move_category || '',
    movePower: row.move_power ?? null,
    fxColorType: row.fx_color_type || '',
    fxLayers: layers,
    fxDurationMs:
      typeof row.fx_duration_ms === 'number' && row.fx_duration_ms > 0
        ? row.fx_duration_ms
        : 450,
    fxIntervalMs:
      typeof row.fx_interval_ms === 'number' && row.fx_interval_ms >= 0
        ? row.fx_interval_ms
        : 350,
    fxScale:
      typeof row.fx_scale === 'number' && row.fx_scale > 0
        ? row.fx_scale
        : 0.7,
    fxShake: ['none', 'normal', 'strong'].includes(row.fx_shake)
      ? row.fx_shake
      : 'normal',
    sfxAttackId: row.sfx_attack_id || '',
    sfxHitId: row.sfx_hit_id || '',
  };
}

export function getAllMoves() {
  const rows = getDb().prepare('SELECT * FROM moves ORDER BY name').all();
  return rows.map(toMoveFrontend);
}

export function upsertMove(data) {
  const db = getDb();
  const id =
    data.id != null && String(data.id).trim() !== ''
      ? String(data.id).trim()
      : `move_${Date.now()}`;
  const toStringSafe = (v) => (typeof v === 'string' ? v.trim() : '');
  const toIntOrNull = (v) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : null;

  let layers = [];
  if (Array.isArray(data.fxLayers)) {
    layers = data.fxLayers
      .filter((v) => typeof v === 'string' && v.trim() !== '')
      .slice(0, 3);
  } else if (typeof data.fxLayers === 'string') {
    try {
      const parsed = JSON.parse(data.fxLayers);
      if (Array.isArray(parsed)) {
        layers = parsed
          .filter((v) => typeof v === 'string' && v.trim() !== '')
          .slice(0, 3);
      }
    } catch {
      layers = [];
    }
  }

  const params = {
    id,
    name: data.name != null ? String(data.name) : '',
    nameEn: toStringSafe(data.nameEn),
    moveType: toStringSafe(data.moveType) || 'ノーマル',
    moveCategory: toStringSafe(data.moveCategory) || '特殊',
    movePower: toIntOrNull(data.movePower),
    fxColorType: toStringSafe(data.fxColorType),
    fxLayers: JSON.stringify(layers),
    fxDurationMs: toIntOrNull(data.fxDurationMs) ?? 450,
    fxIntervalMs:
      typeof data.fxIntervalMs === 'number' &&
      Number.isFinite(data.fxIntervalMs) &&
      data.fxIntervalMs >= 0
        ? Math.trunc(data.fxIntervalMs)
        : 350,
    fxScale:
      typeof data.fxScale === 'number' &&
      Number.isFinite(data.fxScale) &&
      data.fxScale > 0
        ? data.fxScale
        : 0.7,
    fxShake: ['none', 'normal', 'strong'].includes(data.fxShake)
      ? data.fxShake
      : 'normal',
    sfxAttackId: toStringSafe(data.sfxAttackId),
    sfxHitId: toStringSafe(data.sfxHitId),
  };

  db.prepare(`
    INSERT INTO moves (
      id, name, name_en, move_type, move_category, move_power,
      fx_color_type, fx_layers, fx_duration_ms, fx_interval_ms, fx_scale, fx_shake,
      sfx_attack_id, sfx_hit_id
    )
    VALUES (
      @id, @name, @nameEn, @moveType, @moveCategory, @movePower,
      @fxColorType, @fxLayers, @fxDurationMs, @fxIntervalMs, @fxScale, @fxShake,
      @sfxAttackId, @sfxHitId
    )
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      name_en = excluded.name_en,
      move_type = excluded.move_type,
      move_category = excluded.move_category,
      move_power = excluded.move_power,
      fx_color_type = excluded.fx_color_type,
      fx_layers = excluded.fx_layers,
      fx_duration_ms = excluded.fx_duration_ms,
      fx_interval_ms = excluded.fx_interval_ms,
      fx_scale = excluded.fx_scale,
      fx_shake = excluded.fx_shake,
      sfx_attack_id = excluded.sfx_attack_id,
      sfx_hit_id = excluded.sfx_hit_id;
  `).run(params);

  const row = db.prepare('SELECT * FROM moves WHERE id = ?').get(id);
  return toMoveFrontend(row);
}

export function deleteMove(id) {
  const result = getDb().prepare('DELETE FROM moves WHERE id = ?').run(id);
  return result.changes > 0;
}

export function estimatePokemonFromDb({ rawName, hp }) {
  return matchPokemonByNameAndHp(getAllPokemons(), { rawName, hp });
}

export function estimatePokemonFromOcrTexts(texts, options = {}) {
  return matchPokemonFromOcrTexts(getAllPokemons(), texts, options);
}
