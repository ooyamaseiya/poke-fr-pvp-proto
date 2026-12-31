// rustfsStore の単体・統合テスト（外部通信なし・ローカルモック S3 サーバー完結）。
// node:http でモック S3 を立ち上げ、SigV4 ヘッダ形式・ボディ一致・失敗経路を検証する。
import http from 'node:http';
import assert from 'node:assert';
import crypto from 'node:crypto';
import {
  isRustfsEnabled,
  pickKeyFromRelativePath,
  uploadObject,
} from './rustfsStore.js';
import { generateGimmickSprites } from './gimmickSpriteGenerator.js';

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

await mock.close();
restoreEnv();
console.log(`\n全部OK（${passed} 件）`);
