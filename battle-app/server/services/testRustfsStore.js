// rustfsStore の単体・統合テスト（外部通信なし・ローカルモック S3 サーバー完結）。
// node:http でモック S3 を立ち上げ、SigV4 ヘッダ形式・ボディ一致・失敗経路を検証する。
import http from 'node:http';
import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  downloadObject,
  isRustfsEnabled,
  listObjects,
  pickKeyFromRelativePath,
  uploadObject,
} from './rustfsStore.js';
import { resolvePickImages } from './pickImageStore.js';
import { generateGimmickSprites, regenerateGimmickForPick } from './gimmickSpriteGenerator.js';
import {
  deletePokemon,
  getAllPokemons,
  initDb,
  upsertPokemon,
} from '../db/pokemonDb.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PICKS_DIR = path.join(__dirname, '..', '..', 'public', 'picks');

const TEST_ENV_KEYS = [
  'RUSTFS_ENDPOINT',
  'RUSTFS_BUCKET',
  'RUSTFS_ACCESS_KEY',
  'RUSTFS_SECRET_KEY',
  'RUSTFS_REGION',
];
const savedEnv = {};

function setEnv(endpoint) {
  for (const key of TEST_ENV_KEYS) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }
  if (endpoint) {
    process.env.RUSTFS_ENDPOINT = endpoint;
    process.env.RUSTFS_BUCKET = 'poke-picks';
    process.env.RUSTFS_ACCESS_KEY = 'test-access';
    process.env.RUSTFS_SECRET_KEY = 'test-secret';
    process.env.RUSTFS_REGION = 'us-east-1';
  }
}

function restoreEnv() {
  for (const key of TEST_ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
}

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

// クライアントはステータス受信時点でソケットを切るため、モック側の req 'end'
// 記録が少し遅れる。期待件数になるまで短待機する。
async function waitForRequests(mock, count, timeoutMs = 2000) {
  const start = Date.now();
  while (mock.requests.length < count) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(`モック受信件数不足: ${mock.requests.length} < ${count}`);
    }
    await new Promise((r) => setTimeout(r, 25));
  }
}

async function startMockS3(status = 200) {
  const requests = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      requests.push({
        method: req.method,
        path: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks),
      });
      res.writeHead(status, { etag: '"mock"' });
      res.end();
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  return { port, requests, close: () => new Promise((r) => server.close(r)) };
}

const SIGNATURE_RE =
  /^AWS4-HMAC-SHA256 Credential=test-access\/\d{8}\/us-east-1\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/;

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`  ok - ${name}`);
}

const body = Buffer.from('fake-png-bytes-for-rustfs-test');

// --- pickKeyFromRelativePath ---
assert.strictEqual(pickKeyFromRelativePath('/picks/2-4-005_front.png'), '2-4-005_front.png');
assert.strictEqual(pickKeyFromRelativePath('/picks/'), null);
assert.strictEqual(pickKeyFromRelativePath('/assets/0383_front.png'), null);
assert.strictEqual(pickKeyFromRelativePath(null), null);
console.log('ok - pickKeyFromRelativePath');

// --- 未設定時は無効 ---
setEnv(null);
assert.strictEqual(isRustfsEnabled(), false);
await test('未設定時 uploadObject は Error を送出', async () => {
  await assert.rejects(
    uploadObject('2-4-005_front.png', body, 'image/png'),
    /RustFS 未設定/,
  );
});

// --- 設定済み: 成功経路 ---
const mock = await startMockS3(200);
setEnv(`http://127.0.0.1:${mock.port}`);
assert.strictEqual(isRustfsEnabled(), true);

await test('uploadObject 成功: PUT /bucket/key ・ボディ一致', async () => {
  const result = await uploadObject('2-4-005_front.png', body, 'image/png');
  assert.strictEqual(result.status, 200);
  await waitForRequests(mock, 1);
  assert.strictEqual(mock.requests.length, 1);
  const req = mock.requests[0];
  assert.strictEqual(req.method, 'PUT');
  assert.strictEqual(req.path, '/poke-picks/2-4-005_front.png');
  assert.strictEqual(req.headers['content-type'], 'image/png');
  assert.strictEqual(req.headers['x-amz-content-sha256'], sha256(body));
  assert.ok(SIGNATURE_RE.test(req.headers.authorization), req.headers.authorization);
  assert.strictEqual(req.body.toString('utf8'), body.toString('utf8'));
});

await test('uploadObject 成功: 別シークレットで署名が変わる（署名が payload 依存）', async () => {
  const reqsBefore = mock.requests.length;
  process.env.RUSTFS_SECRET_KEY = 'other-secret';
  await uploadObject('x.png', body, 'image/png');
  process.env.RUSTFS_SECRET_KEY = 'test-secret';
  await waitForRequests(mock, reqsBefore + 1);
  const signatureA = mock.requests[reqsBefore - 1].headers.authorization;
  const signatureB = mock.requests[reqsBefore].headers.authorization;
  assert.notStrictEqual(signatureA, signatureB);
});

// --- 403 系: エラー送出 ---
await test('非 2xx は Error を送出', async () => {
  const denied = await startMockS3(403);
  setEnv(`http://127.0.0.1:${denied.port}`);
  await assert.rejects(uploadObject('x.png', body, 'image/png'), /HTTP 403/);
  await denied.close();
});

// --- 接続不可: エラー送出 ---
await test('接続不可は Error を送出', async () => {
  setEnv('http://127.0.0.1:1');
  await assert.rejects(uploadObject('x.png', body, 'image/png'));
});

// --- gimmickSpriteGenerator 統合: 生成 + アップロード ---
await test('gimmickSpriteGenerator: 生成物の front/back をアップロード', async () => {
  const mock2 = await startMockS3(200);
  setEnv(`http://127.0.0.1:${mock2.port}`);
  const gen = await generateGimmickSprites('2-4-005', 'メガシンカ');
  assert.strictEqual(gen.warning, null);
  assert.strictEqual(gen.storageWarning, null);
  assert.strictEqual(gen.front, '/picks/2-4-005_mega_front.png');
  assert.strictEqual(gen.back, '/picks/2-4-005_mega_back.png');
  await waitForRequests(mock2, 2);
  const keys = mock2.requests.map((r) => r.path.slice(1)).sort();
  assert.deepStrictEqual(keys, [
    'poke-picks/2-4-005_mega_back.png',
    'poke-picks/2-4-005_mega_front.png',
  ]);
  for (const req of mock2.requests) {
    assert.ok(SIGNATURE_RE.test(req.headers.authorization));
  }
  await mock2.close();
});

// --- listObjects / downloadObject: オブジェクトストア付きモック S3 ---
// テスト画像は 72x72 単色 PNG（PIL 生成）
const spritePng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAEgAAABICAYAAABV7bNHAAAArElEQVR4nO3QQRGAMADAsDFdE4Ec3DMFuz7hkSjo9Xru9Q6O5tcBf2dQMCgYFAwKBgWDgkHBoGBQMCgYFAwKBgWDgkHBoGBQMCgYFAwKBgWDgkHBoGBQMCgYFAwKBgWDgkHBoGBQMCgYFAwKBgWDgkHBoGBQMCgYFAwKBgWDgkHBoGBQMCgYFAwKBgWDgkHBoGBQMCgYFAwKBgWDgkHBoGBQMCgYFAwKBgWDwga2fgKTo9Ih6QAAAABJRU5ErkJggg==',
  'base64',
);

// ListObjectsV2（GET /bucket?list-type=2&...）とオブジェクト GET を対応するモック。
function startMockS3WithStore(store) {
  const requests = [];
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      requests.push({
        method: req.method,
        path: u.pathname,
        query: Object.fromEntries(u.searchParams),
        rawUrl: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks),
      });
      if (req.method === 'PUT') {
        const key = decodeURIComponent(u.pathname.slice('/poke-picks/'.length));
        store.set(key, Buffer.concat(chunks));
        res.writeHead(200);
        res.end();
        return;
      }
      if (req.method === 'GET' && u.pathname === '/poke-picks') {
        const prefix = u.searchParams.get('prefix') || '';
        const keys = [...store.keys()].filter((k) => k.startsWith(prefix));
        const xml =
          '<?xml version="1.0" encoding="UTF-8"?>' +
          '<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">' +
          `<Name>poke-picks</Name><Prefix>${prefix}</Prefix>` +
          `<KeyCount>${keys.length}</KeyCount><IsTruncated>false</IsTruncated>` +
          keys.map((k) => `<Contents><Key>${k}</Key></Contents>`).join('') +
          '</ListBucketResult>';
        res.writeHead(200, { 'content-type': 'application/xml' });
        res.end(xml);
        return;
      }
      const key = decodeURIComponent(u.pathname.slice('/poke-picks/'.length));
      const buf = store.get(key);
      if (buf) {
        res.writeHead(200, { 'content-type': 'application/octet-stream' });
        res.end(buf);
      } else {
        res.writeHead(404, { 'content-type': 'application/xml' });
        res.end(
          '<Error><Code>NoSuchKey</Code><Message>The key does not exist</Message></Error>',
        );
      }
    });
  });
  return new Promise((r) =>
    server.listen(0, '127.0.0.1', () => {
      r({
        port: server.address().port,
        requests,
        close: () => new Promise((c) => server.close(c)),
      });
    }),
  );
}

const store = new Map([
  ['2-4-005_front.png', spritePng],
  ['2-4-005_front.webp', spritePng],
  ['9-9-999_front.png', spritePng],
  ['9-9-999_back.png', spritePng],
]);
const storeMock = await startMockS3WithStore(store);
setEnv(`http://127.0.0.1:${storeMock.port}`);

await test('listObjects: GET /bucket?list-type=2&max-keys=5&prefix=... （ソート済みクエリ + SigV4）', async () => {
  const before = storeMock.requests.length;
  const keys = await listObjects('2-4-005_front.', 5);
  assert.deepStrictEqual(keys.sort(), ['2-4-005_front.png', '2-4-005_front.webp']);
  await waitForRequests(storeMock, before + 1);
  const req = storeMock.requests[before];
  assert.strictEqual(req.method, 'GET');
  assert.strictEqual(req.path, '/poke-picks');
  assert.strictEqual(req.query['list-type'], '2');
  assert.strictEqual(req.query['max-keys'], '5');
  assert.strictEqual(req.query['prefix'], '2-4-005_front.');
  // SigV4 canonical 形式: クエリはキー順ソート（list-type < max-keys < prefix）で送信されること
  assert.ok(
    req.rawUrl.startsWith('/poke-picks?list-type=2&max-keys=5&prefix=2-4-005_front.'),
    req.rawUrl,
  );
  assert.strictEqual(req.headers['x-amz-content-sha256'], sha256(''));
  assert.ok(SIGNATURE_RE.test(req.headers.authorization), req.headers.authorization);
});

await test('listObjects: 未知 prefix は空配列を返す', async () => {
  const before = storeMock.requests.length;
  const keys = await listObjects('8-8-888_front.');
  assert.deepStrictEqual(keys, []);
  await waitForRequests(storeMock, before + 1);
});

await test('downloadObject: 200 はボディを返し、404 は Error を送出', async () => {
  const before = storeMock.requests.length;
  const buf = await downloadObject('9-9-999_front.png');
  assert.ok(buf.equals(spritePng));
  await waitForRequests(storeMock, before + 1);
  const req = storeMock.requests[before];
  assert.strictEqual(req.method, 'GET');
  assert.strictEqual(req.path, '/poke-picks/9-9-999_front.png');
  assert.ok(SIGNATURE_RE.test(req.headers.authorization), req.headers.authorization);

  const before2 = storeMock.requests.length;
  await assert.rejects(downloadObject('not-exists.png'), /HTTP 404/);
  await waitForRequests(storeMock, before2 + 1);
});

// --- resolvePickImages: RustFS 優先 + ローカルフォールバック ---
await test('resolvePickImages: RustFS 命中 → /picks/<basename>', async () => {
  const res = await resolvePickImages('9-9-999');
  assert.strictEqual(res.front, '/picks/9-9-999_front.png');
  assert.strictEqual(res.back, '/picks/9-9-999_back.png');
  assert.strictEqual(res.warning, null);
});

await test('resolvePickImages: RustFS 未命中 → ローカル findPickImages にフォールバック', async () => {
  const res = await resolvePickImages('2-4-003');
  assert.strictEqual(res.front, '/picks/2-4-003_front.png');
  assert.strictEqual(res.back, '/picks/2-4-003_back.png');
  assert.strictEqual(res.warning, null);
});

await test('resolvePickImages: RustFS 未設定 → ローカルのみ（リクエスト送出なし）', async () => {
  setEnv(null);
  const before = storeMock.requests.length;
  const res = await resolvePickImages('2-4-005');
  assert.strictEqual(res.front, '/picks/2-4-005_front.png');
  assert.strictEqual(res.back, '/picks/2-4-005_back.png');
  assert.strictEqual(res.warning, null);
  setEnv(`http://127.0.0.1:${storeMock.port}`);
  assert.strictEqual(storeMock.requests.length, before);
});

await test('resolvePickImages: 通信失敗 → 警告を伴ってローカルにフォールバック', async () => {
  setEnv('http://127.0.0.1:1');
  const res = await resolvePickImages('2-4-005');
  assert.strictEqual(res.front, '/picks/2-4-005_front.png');
  assert.strictEqual(res.back, '/picks/2-4-005_back.png');
  assert.ok(res.warning, 'warning が付与されること');
  setEnv(`http://127.0.0.1:${storeMock.port}`);
});

// --- gimmickSpriteGenerator 統合: ローカル未存在 + RustFS 命中 ---
await test('gimmickSpriteGenerator: ローカル未存在 + RustFS 命中 → 一時ファイル経由で生成・アップロード成功', async () => {
  const before = storeMock.requests.length;
  const gen = await generateGimmickSprites('9-9-999', 'メガシンカ');
  assert.strictEqual(gen.warning, null);
  assert.strictEqual(gen.storageWarning, null);
  assert.strictEqual(gen.front, '/picks/9-9-999_mega_front.png');
  assert.strictEqual(gen.back, '/picks/9-9-999_mega_back.png');
  // list x2 + download x2 + upload x2
  await waitForRequests(storeMock, before + 6);
  const puts = storeMock.requests.slice(before).filter((r) => r.method === 'PUT');
  assert.deepStrictEqual(
    puts.map((r) => r.path).sort(),
    ['/poke-picks/9-9-999_mega_back.png', '/poke-picks/9-9-999_mega_front.png'],
  );
  for (const req of puts) {
    assert.ok(SIGNATURE_RE.test(req.headers.authorization), req.headers.authorization);
  }
  // 一時ファイルは処理後に削除されること
  const leftovers = fs.readdirSync(os.tmpdir()).filter((f) =>
    f.startsWith(`gimmick-${process.pid}-9-9-999`),
  );
  assert.deepStrictEqual(leftovers, []);
  // テスト生成物を public/picks に残さない
  for (const f of ['9-9-999_mega_front.png', '9-9-999_mega_back.png']) {
    const p = path.join(PICKS_DIR, f);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
});

// --- gimmickSpriteGenerator: ローカル JPEG ベーススプライト（拡張子非依存） ---
// savePickImage は JPEG アップロード時 .jpg で保存するため、
// .png 固定探索だと RustFS 未設定時に生成不能になる回帰を検出する。
await test('gimmickSpriteGenerator: ローカル .jpg ベーススプライトでも生成できる（RustFS 未設定）', async () => {
  setEnv(null);
  const jpgPath = (side) => path.join(PICKS_DIR, `8-8-888_${side}.jpg`);
  for (const side of ['front', 'back']) {
    // PNG バイトを .jpg 名で配置（PIL は magic bytes で形式判定するため読める）
    fs.writeFileSync(jpgPath(side), spritePng);
  }
  try {
    const gen = await generateGimmickSprites('8-8-888', 'メガシンカ');
    assert.strictEqual(gen.warning, null);
    assert.strictEqual(gen.storageWarning, null);
    assert.strictEqual(gen.front, '/picks/8-8-888_mega_front.png');
    assert.strictEqual(gen.back, '/picks/8-8-888_mega_back.png');
  } finally {
    for (const side of ['front', 'back']) {
      const p = jpgPath(side);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
    for (const f of ['8-8-888_mega_front.png', '8-8-888_mega_back.png']) {
      const p = path.join(PICKS_DIR, f);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
  }
  setEnv(`http://127.0.0.1:${storeMock.port}`);
});

// --- regenerateGimmickForPick: 通常スプライト差し替え時の再生成 ---
// pickCode 一致ポケモンのみ更新し、対象外（なし）行は触らない。
// 行更新は targeted UPDATE のため、他フィールドは保存値のまま。
await test('regenerateGimmickForPick: pickCode 一致行を更新（RustFS アップロード + mega 列セット）', async () => {
  initDb();
  const before = storeMock.requests.length;
  upsertPokemon({
    id: 'test_regen_mega',
    name: '再生成テストA',
    maxHp: 100,
    pickCode: '9-9-999',
    gimmickType: 'メガシンカ',
  });
  upsertPokemon({
    id: 'test_regen_none',
    name: '再生成テストB',
    maxHp: 100,
    pickCode: '9-9-999',
    gimmickType: 'なし',
  });
  try {
    const result = await regenerateGimmickForPick('9-9-999');
    assert.strictEqual(result.updated, 1);
    assert.deepStrictEqual(result.warnings, []);
    const rows = getAllPokemons().filter((p) => p.id.startsWith('test_regen_'));
    const mega = rows.find((p) => p.id === 'test_regen_mega');
    assert.deepStrictEqual(mega.gimmickSprites, {
      front: '/picks/9-9-999_mega_front.png',
      back: '/picks/9-9-999_mega_back.png',
    });
    // メガシンカ互換: mega 列も同パス
    assert.strictEqual(mega.megaForm.sprites.front, '/picks/9-9-999_mega_front.png');
    assert.strictEqual(mega.megaForm.sprites.back, '/picks/9-9-999_mega_back.png');
    // 生成対象外（なし）行はスプライト未更新
    const none = rows.find((p) => p.id === 'test_regen_none');
    assert.strictEqual(none.gimmickSprites, null);
    // 生成物の RustFS アップロード（front / back 各 1 件）
    const puts = storeMock.requests.slice(before).filter((r) => r.method === 'PUT');
    assert.deepStrictEqual(
      puts.map((r) => r.path).sort(),
      ['/poke-picks/9-9-999_mega_back.png', '/poke-picks/9-9-999_mega_front.png'],
    );
  } finally {
    deletePokemon('test_regen_mega');
    deletePokemon('test_regen_none');
    for (const f of ['9-9-999_mega_front.png', '9-9-999_mega_back.png']) {
      const p = path.join(PICKS_DIR, f);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
  }
});

await mock.close();
await storeMock.close();
restoreEnv();
console.log(`\n全部OK（${passed} 件）`);
