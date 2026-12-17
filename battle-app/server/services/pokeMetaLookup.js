// PokeAPI ＋ ローカルキャッシュによるポケモン・技のメタ情報自動補完サービス
// ESM（package.json の "type": "module" に合わせる）。
// 依存は Node.js 標準の fetch / fs / path のみ。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import tls from 'node:tls';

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
 * HTTP/1.1 chunked 転送符号化のボディをデコードする。
 * `Connection: close` で受信する素のソケットにはフレーム除去がないため必要。
 */
function decodeChunked(buf) {
  const out = [];
  let i = 0;
  while (i < buf.length) {
    const lineEnd = buf.indexOf('\r\n', i);
    if (lineEnd === -1) break;
    const size = parseInt(buf.subarray(i, lineEnd).toString('utf8').split(';')[0].trim(), 16);
    if (!Number.isFinite(size) || size === 0) break;
    out.push(buf.subarray(lineEnd + 2, lineEnd + 2 + size));
    i = lineEnd + 2 + size + 2;
  }
  return Buffer.concat(out);
}

/**
 * 本開発環境では外部への直接接続が egress プロキシ（squid）のみで、
 * Node のグローバル fetch は HTTPS_PROXY 環境変数を自動参照しないため、
 * 標準 net/tls/https で最小の CONNECT トンネルを通す。
 * 環境変数が無い通常環境では直接 fetch にフォールバックする。
 * 失敗時は例外を投げず null を返す。
 */
async function fetchJson(urlStr) {
  try {
    const proxyRaw = process.env.HTTPS_PROXY || process.env.https_proxy || '';
    const proxy = proxyRaw ? new URL(proxyRaw) : null;

    if (!proxy) {
      const resp = await fetch(urlStr, { signal: AbortSignal.timeout(5000) });
      if (!resp.ok) return null;
      return resp.json();
    }

    const url = new URL(urlStr);
    const port = url.port ? Number(url.port) : 443;

    return await new Promise((resolve, reject) => {
      const conn = net.connect({
        host: proxy.hostname,
        port: proxy.port ? Number(proxy.port) : 3128,
      });
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        conn.destroy();
        reject(err);
      };
      // Node 26 から Agent#createConnection が無視されるため、素のソケットでトンネルを張る
      conn.setTimeout(5000, () => fail(new Error('timeout')));
      conn.once('error', fail);
      conn.once('connect', () => {
        conn.write(
          `CONNECT ${url.hostname}:${port} HTTP/1.1\r\n` +
            `Host: ${url.hostname}:${port}\r\n\r\n`,
        );
      });
      let header = '';
      const onData = (chunk) => {
        if (settled) return;
        header += chunk.toString('latin1');
        if (!header.includes('\r\n\r\n')) return;
        conn.removeListener('data', onData);
        const status = Number(header.split(' ', 2)[1]);
        if (status !== 200) {
          fail(new Error(`proxy CONNECT failed: ${status}`));
          return;
        }
        const socket = tls.connect({ socket: conn, servername: url.hostname });
        socket.once('error', fail);
        socket.once('secure', () => {
          socket.write(
            `GET ${url.pathname}${url.search} HTTP/1.1\r\n` +
              `Host: ${url.hostname}:${port}\r\n` +
              `Connection: close\r\n\r\n`,
          );
          const chunks = [];
          socket.on('data', (c) => { chunks.push(c); });
          socket.once('end', () => {
            if (settled) return;
            const buf = Buffer.concat(chunks);
            const sep = buf.indexOf('\r\n\r\n');
            const head = buf.subarray(0, sep).toString('utf8');
            const statusLine = head.split('\r\n')[0].split(' ')[1];
            if (Number(statusLine) !== 200) {
              fail(new Error(`HTTP ${statusLine}`));
              return;
            }
            let body = buf.subarray(sep + 4);
            if (/^transfer-encoding:\s*chunked/im.test(head)) {
              body = decodeChunked(body);
            }
            try {
              resolve(JSON.parse(body.toString('utf8')));
            } catch (err) {
              fail(err);
            }
          });
        });
      };
      conn.on('data', onData);
    });
  } catch (err) {
    console.error(
      '[pokeMetaLookup] fetch 失敗:',
      err?.cause?.code || err?.message || err,
    );
    return null;
  }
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

  const data = await fetchJson(
    `https://pokeapi.co/api/v2/pokemon/${encodeURIComponent(slug)}`,
  );
  if (!data) return null;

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

  const data = await fetchJson(
    `https://pokeapi.co/api/v2/move/${encodeURIComponent(slug)}`,
  );
  if (!data) return null;

  const meta = {
    moveType: TYPE_JP_MAP[data.type?.name] || '',
    moveCategory: MOVE_CATEGORY_JP_MAP[data.damage_class?.name] || '',
    movePower: typeof data.power === 'number' ? data.power : null,
  };

  cache.moves[slug] = meta;
  saveCache(cache);
  return meta;
}
