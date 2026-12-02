// PokeAPI ＋ ローカルキャッシュによるポケモン・技のメタ情報自動補完サービス
// ESM（package.json の "type": "module" に合わせる）。
// 依存は Node.js 標準の fetch / fs / path のみ。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CACHE_FILE = path.join(__dirname, '..', 'db', 'poke_meta_cache.json');

// 英語タイプ名 → 日本語名（18タイプ）
const TYPE_JP_MAP = {
  normal: 'ノーマル',
  fire: 'ほのお',
  water: 'みず',
  electric: 'でんき',
  grass: 'くさ',
  ice: 'こおり',
  fighting: 'かくとう',
  poison: 'どく',
  ground: 'じめん',
  flying: 'ひこう',
  psychic: 'エスパー',
  bug: 'むし',
  rock: 'いわ',
  ghost: 'ゴースト',
  dragon: 'ドラゴン',
  dark: 'あく',
  steel: 'はがね',
  fairy: 'フェアリー',
};

// 技分類（damage_class）→ 日本語名
const MOVE_CATEGORY_JP_MAP = {
  physical: '物理',
  special: '特殊',
  status: '変化',
};

/**
 * ローカルキャッシュ（JSONファイル）を読み込む。
 * ファイル未作成・読込失敗時は空のオブジェクトから開始する。
 */
function loadCache() {
  try {
    const raw = fs.readFileSync(CACHE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      pokemons:
        parsed && typeof parsed.pokemons === 'object' && parsed.pokemons !== null
          ? parsed.pokemons
          : {},
      moves:
        parsed && typeof parsed.moves === 'object' && parsed.moves !== null
          ? parsed.moves
          : {},
    };
  } catch {
    return { pokemons: {}, moves: {} };
  }
}

/**
 * ローカルキャッシュを JSON ファイルへ書き戻す（失敗しても例外は投げない）。
 * 並列呼び出し（Promise.all）で両キャッシュが同時に書き込まれる競合を避けるため、
 * 書き込み前にファイルの最新状態を読み直してマージする。
 */
function saveCache(cache) {
  try {
    const latest = loadCache();
    const merged = {
      pokemons: { ...latest.pokemons, ...cache.pokemons },
      moves: { ...latest.moves, ...cache.moves },
    };
    fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
    fs.writeFileSync(CACHE_FILE, JSON.stringify(merged, null, 2), 'utf8');
  } catch (err) {
    console.error('[pokeMetaLookup] キャッシュ書き込みに失敗:', err.message);
  }
}

/**
 * 英語名を PokeAPI 用のスラッグ化。
 * 小文字化 → 前後空白除去 → 連続スペース・記号を `-` に置換（例：`Iron Head` → `iron-head`）。
 * 空文字を返す可能性あり。
 */
function slugify(nameEn) {
  if (nameEn === null || nameEn === undefined) return '';
  return String(nameEn)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}-]/gu, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * ポケモンのタイプ情報を補完する。
 * @param {string} [nameEn] ポケモン英語名（例：`Cobalion`）
 * @returns {Promise<null | { type1: string, type2: string }>}
 *   404・オフライン・タイムアウト時は例外を投げず null。
 */
export async function lookupPokemonMeta(nameEn) {
  const slug = slugify(nameEn);
  if (slug === '') return null;

  const cache = loadCache();
  if (cache.pokemons[slug]) return cache.pokemons[slug];

  try {
    const resp = await fetch(
      `https://pokeapi.co/api/v2/pokemon/${encodeURIComponent(slug)}`,
      { signal: AbortSignal.timeout(5000) },
    );
    if (!resp.ok) return null;
    const data = await resp.json();

    const types = (Array.isArray(data.types) ? data.types : []).slice().sort(
      (a, b) => (a.slot ?? 0) - (b.slot ?? 0),
    );
    const meta = {
      type1: TYPE_JP_MAP[types[0]?.type?.name] || '',
      type2: types[1] ? TYPE_JP_MAP[types[1].type?.name] || '' : '',
    };

    cache.pokemons[slug] = meta;
    saveCache(cache);
    return meta;
  } catch (err) {
    // オフライン・タイムアウト・ネットワークエラーは例外を投げず null
    console.error(
      '[pokeMetaLookup] lookupPokemonMeta 失敗:',
      err?.cause?.code || err?.message || err,
    );
    return null;
  }
}

/**
 * 技のタイプ・分類・威力を補完する。
 * @param {string} [moveNameEn] 技英語名（例：`Iron Head`）
 * @returns {Promise<null | { moveType: string, moveCategory: string, movePower: number|null }>}
 *   404・オフライン・タイムアウト時は例外を投げず null。
 */
export async function lookupMoveMeta(moveNameEn) {
  const slug = slugify(moveNameEn);
  if (slug === '') return null;

  const cache = loadCache();
  if (cache.moves[slug]) return cache.moves[slug];

  try {
    const resp = await fetch(
      `https://pokeapi.co/api/v2/move/${encodeURIComponent(slug)}`,
      { signal: AbortSignal.timeout(5000) },
    );
    if (!resp.ok) return null;
    const data = await resp.json();

    const meta = {
      moveType: TYPE_JP_MAP[data.type?.name] || '',
      moveCategory: MOVE_CATEGORY_JP_MAP[data.damage_class?.name] || '',
      movePower: typeof data.power === 'number' ? data.power : null,
    };

    cache.moves[slug] = meta;
    saveCache(cache);
    return meta;
  } catch (err) {
    // オフライン・タイムアウト・ネットワークエラーは例外を投げず null
    console.error(
      '[pokeMetaLookup] lookupMoveMeta 失敗:',
      err?.cause?.code || err?.message || err,
    );
    return null;
  }
}
