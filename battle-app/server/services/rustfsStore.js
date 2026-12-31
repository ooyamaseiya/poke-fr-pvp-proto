// S3互換オブジェクトストレージ（RustFS）へのアップロードクライアント（サーバーサイド専用）。
// SigV4 は node:crypto で、HTTP/1.1 トランスポートは node:net/tls で直接実装する。
// Why: egress ホワイトリスト制約下で新規 npm 依存（minio 等）を追加しないため。
// なぜ自前トランスポートか: Node の global fetch は HTTP_PROXY 等のプロキシ環境変数を
// 参照しないが、本環境では外部通信は squid 経由が必須のため。
import crypto from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';

// 画像 PUT 1 件の応答待ち上限（通常は数秒以内）
const REQUEST_TIMEOUT_MS = 20000;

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

function buildSigV4Headers({
  path,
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
  const canonicalRequest = `PUT\n${path}\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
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

// PUT を行い、HTTP ステータスコードを返す。
function putRequest({ scheme, host, port, path, headers, body }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let socket;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      socket?.destroy();
      reject(err);
    };
    const finish = (status) => {
      if (settled) return;
      settled = true;
      socket.end();
      resolve(status);
    };

    const readStatus = (sock) => {
      let buf = '';
      const onData = (chunk) => {
        buf += chunk.toString('latin1');
        const idx = buf.indexOf('\r\n\r\n');
        if (idx === -1) return;
        sock.off('data', onData);
        const statusLine = buf.slice(0, buf.indexOf('\r\n'));
        const m = /^HTTP\/1\.\d (\d{3})/.exec(statusLine);
        if (!m) {
          fail(new Error(`無効なレスポンスヘッダ: ${statusLine}`));
          return;
        }
        finish(Number(m[1]));
      };
      sock.on('data', onData);
    };

    const send = (sock) => {
      sock.setTimeout(REQUEST_TIMEOUT_MS, () => fail(new Error('リクエストタイムアウト')));
      // content-length を付けないとボディが次リクエスト行としてパースされ
      // サーバーが 400 を返すため、署名対象外ヘッダとして追加する。
      const allHeaders = { ...headers, 'content-length': body.length };
      const headerLines = Object.entries(allHeaders).map(([k, v]) => `${k}: ${v}`);
      sock.write(`PUT ${path} HTTP/1.1\r\n${headerLines.join('\r\n')}\r\n\r\n`);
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
  const endpoint = process.env.RUSTFS_ENDPOINT.replace(/\/+$/, '');
  const bucket = process.env.RUSTFS_BUCKET;
  const region = process.env.RUSTFS_REGION || 'us-east-1';
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    return Promise.reject(new Error(`不正な RUSTFS_ENDPOINT: ${endpoint}`));
  }
  const scheme = url.protocol === 'http:' ? 'http:' : 'https:';
  const host = url.hostname;
  const port = url.port ? Number(url.port) : scheme === 'http:' ? 80 : 443;
  const path = `/${bucket}/${encodeURI(key)}`;
  const payloadHash = sha256Hex(buffer);
  const headers = buildSigV4Headers({
    path,
    host,
    region,
    accessKey: process.env.RUSTFS_ACCESS_KEY,
    secretKey: process.env.RUSTFS_SECRET_KEY,
    contentType,
    payloadHash,
  });
  return putRequest({ scheme, host, port, path, headers, body: Buffer.from(buffer) }).then(
    (status) => {
      if (status < 200 || status >= 300) {
        throw new Error(`RustFS アップロード失敗 (HTTP ${status})`);
      }
      return { key, status };
    },
  );
}
