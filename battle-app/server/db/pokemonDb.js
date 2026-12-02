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

  // 安全なカラム追加マイグレーション：存在しないカラムだけを
  // ALTER TABLE ... ADD COLUMN で追加する（DROP TABLE はしない）。
  const NEW_COLUMNS = [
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
  const existingColumns = db
    .prepare('PRAGMA table_info(pokemons)')
    .all()
    .map((c) => c.name);
  for (const [column, definition] of NEW_COLUMNS) {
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
 * 既存フォーマット（id, name, maxHp, spd, moveName, sprites: { front, back }）を
 * 維持しつつ、拡張フィールドをキャメルケースで含める。
 */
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
 * ＋拡張: { pickCode, nameEn, atk, def, spAtk, spDef, type1, type2,
 *          moveNameEn, moveType, moveCategory, movePower, gimmickType,
 *          specialMoveName, specialMoveNameEn, grade, rankTier,
 *          specialTag, category }
 * id が空・未指定の場合はユニークID（pick_<timestamp>）を自動生成する。
 * 未指定の数値項目は null、文字列項目は '' として安全に扱う。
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

  // 数値項目：有効な整数のみ採用、それ以外は null
  const toIntOrNull = (v) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : null;
  // 文字列項目：文字列のみ採用、それ以外は ''
  const toStringSafe = (v) => (typeof v === 'string' ? v : '');

  const pickCode = toStringSafe(data.pickCode);
  const nameEn = toStringSafe(data.nameEn);
  const atk = toIntOrNull(data.atk);
  const def = toIntOrNull(data.def);
  const spAtk = toIntOrNull(data.spAtk);
  const spDef = toIntOrNull(data.spDef);
  const type1 = toStringSafe(data.type1);
  const type2 = toStringSafe(data.type2);
  const moveNameEn = toStringSafe(data.moveNameEn);
  const moveType = toStringSafe(data.moveType);
  const moveCategory = toStringSafe(data.moveCategory);
  const movePower = toIntOrNull(data.movePower);
  const gimmickType = toStringSafe(data.gimmickType);
  const specialMoveName = toStringSafe(data.specialMoveName);
  const specialMoveNameEn = toStringSafe(data.specialMoveNameEn);
  const grade = toIntOrNull(data.grade);
  const rankTier = toStringSafe(data.rankTier);
  const specialTag = toStringSafe(data.specialTag);
  const category = toStringSafe(data.category);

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
  `).run({
    id,
    name,
    maxHp,
    spd,
    moveName,
    spriteFront,
    spriteBack,
    pickCode,
    nameEn,
    atk,
    def,
    spAtk,
    spDef,
    type1,
    type2,
    moveNameEn,
    moveType,
    moveCategory,
    movePower,
    gimmickType,
    specialMoveName,
    specialMoveNameEn,
    grade,
    rankTier,
    specialTag,
    category,
  });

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

/**
 * OCR 複合ファジー検索用正規化ヘルパー。
 * null/undefined は ''、NFKC 正規化、空白・記号（・・ー以外）を除去、
 * ひらがなを全角カタカナへ統一、小書き文字を大文字へ寄せる
 * （例：ァィゥェォッャュョ → アイウエオツヤユヨ）ことで
 * 「トゲチツク」と「トゲチック」のような 1 文字の誤読を吸収する。
 */
export function normalizeForMatch(str) {
  if (str === null || str === undefined) return '';
  let s = String(str).normalize('NFKC');
  // 空白・記号・改行を除去（・ と ー のみ保持）
  s = s.replace(/[\s\p{P}\p{S}]/gu, (ch) =>
    ch === '・' || ch === 'ー' ? ch : '',
  );
  // ひらがな（\u3041-\u3096）を全角カタカナへ（\u30A2-\u30F6。オフセット +0x60）
  s = s.replace(/[\u3041-\u3096]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) + 0x60),
  );
  // 小書きカタカナを通常カタカナへ寄せる（濁点・促音の揺れ吸収）
  const smallKanaMap = {
    '\u30A1': '\u30A2',
    '\u30A3': '\u30A4',
    '\u30A5': '\u30A6',
    '\u30A7': '\u30A8',
    '\u30A9': '\u30AA',
    '\u30C3': '\u30C4',
    '\u30C5': '\u30C6',
    '\u30E3': '\u30E4',
    '\u30E5': '\u30E6',
    '\u30E7': '\u30E8',
    '\u30EE': '\u30EF',
    '\u30FA': '\u30B9',
    '\u30FD': '\u30C4',
    '\u30FE': '\u30C4',
    '\u30FF': '\u30EF',
  };
  s = s.replace(/[\u30A1-\u30F6]/g, (ch) => smallKanaMap[ch] ?? ch);
  return s;
}

/**
 * OCR テキスト群から数値候補（2〜3桁、20 <= num <= 500）を重複除去して抽出する。
 * 文字列配列 / { text, score?, box?, lang? } オブジェクト配列の混在に対応する。
 *
 * ハイブリッド対応：lang === 'en' の要素が 1 件以上含まれる場合は、
 * まず en 要素のみから抽出した優先候補を採る（日本語モデルの数字誤読ノイズを
 * 排除するため）。en 要素から 0 件しか見つからなかった場合のみ、全要素から
 * 抽出するフォールバックを行う。lang 未指定の旧形式データは従来通り全要素から抽出。
 */
export function extractNumberCandidates(texts) {
  if (!Array.isArray(texts)) return [];

  const collect = (items) => {
    const found = new Set();
    for (const item of items) {
      const raw =
        typeof item === 'string'
          ? item
          : item && typeof item.text === 'string'
            ? item.text
            : '';
      const matches = raw.match(/\d{2,3}/g) || [];
      for (const m of matches) {
        const num = Number(m);
        if (num >= 20 && num <= 500) found.add(num);
      }
    }
    return found;
  };

  // ハイブリッド：lang === 'en' 要素からの優先候補（enNumbers）
  const enItems = texts.filter(
    (item) => item !== null && typeof item === 'object' && item.lang === 'en',
  );
  if (enItems.length > 0) {
    const enNumbers = collect(enItems);
    if (enNumbers.size > 0) return [...enNumbers];
  }

  // フォールバック：lang 未指定の旧形式 / en 要素なし / en 要素に数値なし
  return [...collect(texts)];
}

/**
 * 2文字列の類似度（0.0〜1.0）。normalizeForMatch で正規化してから比較する。
 * 片方が空（または OCR 側が 1 文字のみ）の場合は 0。
 * 完全一致: 1.0 / 部分一致: 0.75 + 0.25 * 長さ比 / その他: レーベンシュタイン距離ベース。
 */
export function calcTextSimilarity(ocrText, targetText) {
  const a = normalizeForMatch(ocrText);
  const b = normalizeForMatch(targetText);
  if (a === '' || b === '' || a.length === 1) return 0;
  if (a === b) return 1.0;
  if (a.includes(b) || b.includes(a)) {
    const ratio = Math.min(a.length, b.length) / Math.max(a.length, b.length);
    return 0.75 + 0.25 * ratio;
  }
  const dist = levenshteinDistance(a, b);
  return Math.max(0, 1 - dist / Math.max(a.length, b.length));
}

/**
 * Python OCR サーバーの texts 配列（名前・技名・HP 数値・ノイズ混じり）を受け取り、
 * 「ポケモン名＋技名＋HP（数値）」の複合ファジー検索で
 * 最も確度の高いポケモンを特定する。
 *
 * @param {Array<string|{text: string, score?: number, box?: any, lang?: 'en'|'jp'}>} texts
 * @param {{threshold?: number}} [options]
 * @returns {null | {pokemon: object, confidence: number, matchedDetails: object}}
 */
export function estimatePokemonFromOcrTexts(texts, options = {}) {
  if (!Array.isArray(texts) || texts.length === 0) return null;

  // 診断ログ：options.debugLog !== false かつ DEBUG_OCR_LOG !== 'false' のときのみ出力
  const debugLog =
    options.debugLog !== false && process.env.DEBUG_OCR_LOG !== 'false';

  const pokemons = getAllPokemons();
  const numberCandidates = extractNumberCandidates(texts);

  // OCR テキスト候補（正規化・空文字除外）を作成。score は未指定なら 1.0。
  // lang（"en" / "jp"）を保持し、ハイブリッド OCR 由来の要素を区別可能にする。
  const textItems = [];
  for (const item of texts) {
    const raw =
      typeof item === 'string'
        ? item
        : item && typeof item.text === 'string'
          ? item.text
          : '';
    const norm = normalizeForMatch(raw);
    if (norm === '') continue;
    const score =
      item && typeof item.score === 'number' && !Number.isNaN(item.score)
        ? item.score
        : 1.0;
    const lang =
      item && typeof item === 'object' && typeof item.lang === 'string'
        ? item.lang
        : undefined; // 旧形式（lang 未指定）は undefined
    textItems.push({ text: norm, score, lang });
  }

  // 名前・技名の照合対象：lang === 'jp' または lang 未指定（旧形式）のテキストのみ。
  // 英語モデルが出した英字ノイズ（lang === 'en'）との不要な類似度比較を減らす。
  const jpTextItems = textItems.filter((t) => t.lang !== 'en');

  const threshold = options.threshold ?? 0.45;

  let best = null;
  const allScores = [];
  for (const p of pokemons) {
    // A. 名前スコア（重み 0.55）
    let bestNameSim = 0;
    for (const t of jpTextItems) {
      const sim = calcTextSimilarity(t.text, p.name);
      if (sim > bestNameSim) bestNameSim = sim;
    }
    const nameScore = bestNameSim * 0.55;

    // B. 技名スコア（重み 0.25）
    let moveScore = 0;
    if (p.moveName) {
      let bestMoveSim = 0;
      for (const t of jpTextItems) {
        const sim = calcTextSimilarity(t.text, p.moveName);
        if (sim > bestMoveSim) bestMoveSim = sim;
      }
      moveScore = bestMoveSim * 0.25;
    }

    // C. HP スコア（重み 0.20）
    let hpScore = 0;
    if (numberCandidates.includes(p.maxHp)) {
      hpScore = 0.2;
    } else if (numberCandidates.some((n) => Math.abs(n - p.maxHp) <= 10)) {
      hpScore = 0.08;
    }

    const confidence = Number(Math.min(1, nameScore + moveScore + hpScore).toFixed(3));
    const entry = { pokemon: p, confidence, nameScore, moveScore, hpScore };
    allScores.push(entry);
    if (best === null || confidence > best.confidence) {
      best = entry;
    }
  }

  // 上位 3 件（confidence 降順）を診断ログ用に取得
  const top3 = [...allScores]
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, 3);

  if (debugLog) {
    const inputDesc = texts.map((item) => {
      const raw =
        typeof item === 'string'
          ? item
          : item && typeof item.text === 'string'
            ? item.text
            : '';
      const lang =
        item && typeof item === 'object' && item.lang ? item.lang : '';
      return `[${lang}] "${raw}"`;
    });

    const lines = [
      '-------- [DB Fuzzy Search] --------',
      `Input texts (${texts.length}): ${inputDesc.join(', ')}`,
      `Number candidates: [${numberCandidates.join(', ')}]`,
      `Top 3 matches (threshold=${threshold}):`,
    ];
    top3.forEach((e, i) => {
      lines.push(
        `  #${i + 1} ${e.pokemon.name} (id=${e.pokemon.id}): ` +
          `total=${e.confidence.toFixed(3)} ` +
          `(name=${e.nameScore.toFixed(3)}, move=${e.moveScore.toFixed(3)}, hp=${e.hpScore.toFixed(3)})`,
      );
    });
    const bestConf = best ? best.confidence : 0;
    if (best && best.confidence >= threshold) {
      lines.push(
        `Result: MATCHED -> ${best.pokemon.name} (confidence=${best.confidence.toFixed(3)})`,
      );
    } else {
      lines.push(
        `Result: NOT MATCHED (best=${bestConf.toFixed(3)} < threshold=${threshold})`,
      );
    }
    lines.push('-----------------------------------');
    console.log(lines.join('\n'));
  }

  if (!best || best.confidence < threshold) return null;

  return {
    pokemon: best.pokemon,
    confidence: best.confidence,
    matchedDetails: {
      nameScore: Number(best.nameScore.toFixed(3)),
      moveScore: Number(best.moveScore.toFixed(3)),
      hpScore: Number(best.hpScore.toFixed(3)),
      numberCandidates,
    },
  };
}
