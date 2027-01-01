// S3互換オブジェクトストレージ（RustFS）へのアップロード・ダウンロード・一覧クライアント（サーバーサイド専用）。
// SigV4 は node:crypto で、HTTP/1.1 トランスポートは node:net/tls で直接実装する。
// Why: egress ホワイトリスト制約下で新規 npm 依存（minio 等）を追加しないため。
// なぜ自前トランスポートか: Node の global fetch は HTTP_PROXY 等のプロキシ環境変数を
// 参照しないが、本環境では外部通信は squid 経由が必須のため。
import crypto from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';

// 単一応答の待機上限（通常は数秒以内）
const REQUEST_TIMEOUT_MS = 20000;

// 空ボディの SigV4 payload ハッシュ（GET の一覧・ダウンロードに使う）
const EMPTY_SHA256 =
  'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

export function isRustfsEnabled() {
  return (
    Boolean(process.env.RUSTFS_ENDPOINT) &&
    Boolean(process.env.RUSTFS_BUCKET) &&
    Boolean(process.env.RUSTFS_ACCESS_KEY) &&
    Boolean(process.env.RUSTFS_SECRET_KEY)
  );
}

// /picks 相対パス（DB 契約）→ バケット直下のオブジェクトキー。
// フロントの resolvePickUrl が VITE_PICKS_BASE_URL 末尾に basename を結合するため、
// 先頭の /picks/ は落としてバケット直下に置く。
export function pickKeyFromRelativePath(relativePath) {
  if (typeof relativePath !== 'string' || !relativePath.startsWith('/picks/')) {
    return null;
  }
  const key = relativePath.slice('/picks/'.length);
  return key === '' ? null : key;
}

function hmacHex(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest('hex');
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

// SigV4 の完全 URI エンコード（非予約文字のみそのまま、~ は非エンコード）
function uriEncode(str) {
  return encodeURIComponent(str).replace(/%7E/g, '~');
}

// キー順ソート + 各キー・値の URI エンコードで canonical query string を作る
function buildCanonicalQuery(params) {
  return Object.keys(params)
    .sort()
    .map((k) => `${uriEncode(k)}=${uriEncode(params[k])}`)
    .join('&');
}

// XML エンティティの最小デコード（<Key> 値の復元用）
function decodeXmlEntity(s) {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function buildSigV4Headers({
  method,
  path,
  canonicalQuery,
  host,
  region,
  accessKey,
  secretKey,
  contentType,
  payloadHash,
}) {
  const amzDate = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const dateStamp = amzDate.slice(0, 8);
  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';
  const canonicalHeaders =
    `content-type:${contentType}\n` +
    `host:${host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const canonicalRequest =
    `${method}\n${path}\n${canonicalQuery}\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
  const stringToSign = `AWS4 REQUEST\n${amzDate}\n${scope}\n${sha256Hex(canonicalRequest)}`;
  let key = `AWS4${secretKey}`;
  key = hmacHex(key, dateStamp);
  key = hmacHex(key, region);
  key = hmacHex(key, 's3');
  key = hmacHex(key, 'aws4_request');
  const signature = hmacHex(key, stringToSign);
  return {
    'content-type': contentType,
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    authorization: `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

// 外部 RustFS への到達経路判定: HTTP(S)_PROXY が設定され NO_PROXY 未該当なら
// プロキシの CONNECT 経由にする（global fetch がプロキシ環境変数を無視する対策）。
function proxyFor(host) {
  const proxy =
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy;
  if (!proxy) return null;
  const noProxy = (process.env.NO_PROXY || process.env.no_proxy || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (noProxy.some((h) => host === h || host.endsWith(`.${h}`))) return null;
  const url = new URL(proxy);
  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80,
  };
}

function resolveEndpoint() {
  const endpoint = process.env.RUSTFS_ENDPOINT.replace(/\/+$/, '');
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error(`不正な RUSTFS_ENDPOINT: ${endpoint}`);
  }
  const scheme = url.protocol === 'http:' ? 'http:' : 'https:';
  return {
    scheme,
    host: url.hostname,
    port: url.port ? Number(url.port) : scheme === 'http:' ? 80 : 443,
  };
}

// HTTP リクエストを送出して { status, body } を返す。
// ボディ読み取りは content-length 優先、chunked フレーム解析にフォールバック。
// PUT 応答は通常空ボディ（Content-Length: 0）のためヘッダ受信時点で即確定する。
function httpRequest({ method, scheme, host, port, target, headers, body }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let socket;
    const bodyParts = [];

    const fail = (err) => {
      if (settled) return;
      settled = true;
      socket?.destroy();
      reject(err);
    };
    const finish = (status) => {
      if (settled) return;
      settled = true;
      socket?.end();
      resolve({ status, body: Buffer.concat(bodyParts) });
    };

    // ボディ消費状態機械: pending は未消費バッファ
    let pending = Buffer.alloc(0);
    let status = null;
    let mode = null; // 'fixed' | 'chunked' | 'closed'
    let remaining = 0;
    let chunkPos = -1;

    const consume = (chunk) => {
      pending = Buffer.concat([pending, chunk]);
      if (mode === 'fixed') {
        if (pending.length >= remaining) {
          bodyParts.push(pending.subarray(0, remaining));
          finish(status);
        }
        return;
      }
      if (mode === 'chunked') {
        for (;;) {
          if (chunkPos === -1) {
            const idx = pending.indexOf('\r\n');
            if (idx === -1) return;
            const size = parseInt(
              pending.subarray(0, idx).toString('latin1').split(';')[0],
              16,
            );
            if (Number.isNaN(size)) {
              fail(new Error('無効な chunk サイズ'));
              return;
            }
            pending = pending.subarray(idx + 2);
            if (size === 0) {
              finish(status);
              return;
            }
            chunkPos = size;
          }
          if (pending.length >= chunkPos + 2) {
            bodyParts.push(pending.subarray(0, chunkPos));
            pending = pending.subarray(chunkPos + 2);
            chunkPos = -1;
          } else {
            return;
          }
        }
      }
      // 'closed'（長さ不明）: 接続クローズまで累積
      bodyParts.push(pending);
      pending = Buffer.alloc(0);
    };

    const readStatus = (sock) => {
      let buf = '';
      const onData = (chunk) => {
        buf += chunk.toString('latin1');
        const idx = buf.indexOf('\r\n\r\n');
        if (idx === -1) return;
        sock.off('data', onData);
        const headerText = buf.slice(0, idx);
        const statusLine = headerText.slice(0, headerText.indexOf('\r\n'));
        const m = /^HTTP\/1\.\d (\d{3})/.exec(statusLine);
        if (!m) {
          fail(new Error(`無効なレスポンスヘッダ: ${statusLine}`));
          return;
        }
        status = Number(m[1]);
        let contentLength = null;
        let chunked = false;
        for (const line of headerText.split('\r\n').slice(1)) {
          const ci = line.indexOf(':');
          if (ci === -1) continue;
          const name = line.slice(0, ci).trim().toLowerCase();
          const value = line.slice(ci + 1).trim();
          if (name === 'content-length') contentLength = Number(value);
          else if (name === 'transfer-encoding' && /chunked/i.test(value))
            chunked = true;
        }
        if (chunked) {
          mode = 'chunked';
        } else if (contentLength !== null) {
          mode = 'fixed';
          remaining = contentLength;
          if (remaining === 0) {
            finish(status);
            return;
          }
        } else {
          mode = 'closed';
          sock.on('end', () => finish(status));
        }
        const rest = Buffer.from(buf.slice(idx + 4), 'latin1');
        if (rest.length > 0) consume(rest);
        else sock.on('data', consume);
      };
      sock.on('data', onData);
    };

    const send = (sock) => {
      sock.setTimeout(REQUEST_TIMEOUT_MS, () => fail(new Error('リクエストタイムアウト')));
      // content-length を付けないとボディが次リクエスト行としてパースされ
      // サーバーが 400 を返すため、署名対象外ヘッダとして追加する。
      const allHeaders = { ...headers, 'content-length': body.length };
      const headerLines = Object.entries(allHeaders).map(([k, v]) => `${k}: ${v}`);
      sock.write(`${method} ${target} HTTP/1.1\r\n${headerLines.join('\r\n')}\r\n\r\n`);
      sock.end(body);
      readStatus(sock);
    };

    if (scheme === 'http:') {
      socket = net.connect({ host, port });
      socket.once('connect', () => send(socket));
    } else {
      const proxy = proxyFor(host);
      if (!proxy) {
        socket = tls.connect({ host, port, servername: host });
        socket.once('secureConnect', () => send(socket));
      } else {
        socket = net.connect({ host: proxy.host, port: proxy.port });
        socket.once('connect', () => {
          // CONNECT 応答・TLS ハンドシェイクの stall 対策: secure 側の
          // タイムアウトはトンネル確立后才に効くため外側でも付ける
          // （トンネル確立後の通信は活動としてこのタイマーをリセットする）
          socket.setTimeout(REQUEST_TIMEOUT_MS, () =>
            fail(new Error('プロキシ応答タイムアウト')),
          );
          socket.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\n\r\n`);
          let buf = '';
          const onData = (chunk) => {
            buf += chunk.toString('latin1');
            const idx = buf.indexOf('\r\n\r\n');
            if (idx === -1) return;
            socket.off('data', onData);
            const statusLine = buf.slice(0, buf.indexOf('\r\n'));
            if (!/^HTTP\/1\.\d 200/.test(statusLine)) {
              fail(new Error(`プロキシ CONNECT 失敗: ${statusLine}`));
              return;
            }
            const secure = tls.connect({ socket, servername: host });
            secure.on('error', (err) => fail(err));
            secure.once('secureConnect', () => send(secure));
          };
          socket.on('data', onData);
        });
      }
    }
    socket.on('error', (err) => fail(err));
  });
}

/**
 * オブジェクトを PUT する。key はバケット直下（/picks/ プレフィックスなし）。
 * 未設定・キー不正・通信失敗・非 2xx の場合は Error を送出する（呼び出し側が登録継続を判断する）。
 */
export function uploadObject(key, buffer, contentType) {
  if (!isRustfsEnabled()) {
    return Promise.reject(new Error('RustFS 未設定のためアップロードできません'));
  }
  if (typeof key !== 'string' || key.trim() === '' || key.startsWith('/')) {
    return Promise.reject(new Error(`不正なオブジェクトキー: ${key}`));
  }
  let endpoint;
  try {
    endpoint = resolveEndpoint();
  } catch (err) {
    return Promise.reject(err);
  }
  const bucket = process.env.RUSTFS_BUCKET;
  const region = process.env.RUSTFS_REGION || 'us-east-1';
  const path = `/${bucket}/${encodeURI(key)}`;
  const payloadHash = sha256Hex(buffer);
  const headers = buildSigV4Headers({
    method: 'PUT',
    path,
    canonicalQuery: '',
    host: endpoint.host,
    region,
    accessKey: process.env.RUSTFS_ACCESS_KEY,
    secretKey: process.env.RUSTFS_SECRET_KEY,
    contentType,
    payloadHash,
  });
  return httpRequest({
    method: 'PUT',
    scheme: endpoint.scheme,
    host: endpoint.host,
    port: endpoint.port,
    target: path,
    headers,
    body: Buffer.from(buffer),
  }).then((result) => {
    if (result.status < 200 || result.status >= 300) {
      throw new Error(`RustFS アップロード失敗 (HTTP ${result.status})`);
    }
    return { key, status: result.status };
  });
}

/**
 * 指定 prefix を持つオブジェクトキーの一覧を返す（ListObjectsV2）。
 * side ごとに 1 リクエストでキーを確定するための最小リスト取得。
 * 未設定・通信失敗・非 2xx の場合は Error を送出する（呼び出し側がローカル検索にフォールバックする）。
 */
export function listObjects(prefix, maxKeys = 5) {
  if (!isRustfsEnabled()) {
    return Promise.reject(new Error('RustFS 未設定のためオブジェクト一覧を取得できません'));
  }
  if (typeof prefix !== 'string') {
    return Promise.reject(new Error(`不正な prefix: ${prefix}`));
  }
  let endpoint;
  try {
    endpoint = resolveEndpoint();
  } catch (err) {
    return Promise.reject(err);
  }
  const bucket = process.env.RUSTFS_BUCKET;
  const region = process.env.RUSTFS_REGION || 'us-east-1';
  // canonical query はキー順ソートが SigV4 の要求のため、wire 上のクエリも
  // 同一文字列を使う（署名対象と一致させる）。
  const query = buildCanonicalQuery({
    'list-type': '2',
    'max-keys': String(maxKeys),
    prefix,
  });
  const target = `/${bucket}?${query}`;
  const headers = buildSigV4Headers({
    method: 'GET',
    path: `/${bucket}`,
    canonicalQuery: query,
    host: endpoint.host,
    region,
    accessKey: process.env.RUSTFS_ACCESS_KEY,
    secretKey: process.env.RUSTFS_SECRET_KEY,
    contentType: 'application/octet-stream',
    payloadHash: EMPTY_SHA256,
  });
  return httpRequest({
    method: 'GET',
    scheme: endpoint.scheme,
    host: endpoint.host,
    port: endpoint.port,
    target,
    headers,
    body: Buffer.alloc(0),
  }).then((result) => {
    if (result.status < 200 || result.status >= 300) {
      throw new Error(`RustFS 一覧取得失敗 (HTTP ${result.status})`);
    }
    const xml = result.body.toString('utf8');
    return [...xml.matchAll(/<Key>([\s\S]*?)<\/Key>/g)].map((m) =>
      decodeXmlEntity(m[1]),
    );
  });
}

/**
 * オブジェクトをダウンロードしてボディを Buffer で返す。
 * 未設定・キー不正・通信失敗・非 2xx（404 等）は Error を送出する（呼び出し側がフォールバックを判断する）。
 */
export function downloadObject(key) {
  if (!isRustfsEnabled()) {
    return Promise.reject(new Error('RustFS 未設定のためダウンロードできません'));
  }
  if (typeof key !== 'string' || key.trim() === '' || key.startsWith('/')) {
    return Promise.reject(new Error(`不正なオブジェクトキー: ${key}`));
  }
  let endpoint;
  try {
    endpoint = resolveEndpoint();
  } catch (err) {
    return Promise.reject(err);
  }
  const bucket = process.env.RUSTFS_BUCKET;
  const region = process.env.RUSTFS_REGION || 'us-east-1';
  const target = `/${bucket}/${encodeURI(key)}`;
  const headers = buildSigV4Headers({
    method: 'GET',
    path: target,
    canonicalQuery: '',
    host: endpoint.host,
    region,
    accessKey: process.env.RUSTFS_ACCESS_KEY,
    secretKey: process.env.RUSTFS_SECRET_KEY,
    contentType: 'application/octet-stream',
    payloadHash: EMPTY_SHA256,
  });
  return httpRequest({
    method: 'GET',
    scheme: endpoint.scheme,
    host: endpoint.host,
    port: endpoint.port,
    target,
    headers,
    body: Buffer.alloc(0),
  }).then((result) => {
    if (result.status < 200 || result.status >= 300) {
      throw new Error(`RustFS ダウンロード失敗 (HTTP ${result.status})`);
    }
    return result.body;
  });
}
