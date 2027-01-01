// Express APIサーバー本体（エントリーポイント）
import express from 'express';
import multer from 'multer';
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  estimatePokemonFromOcrTexts,
  getAllMoves,
  getAllPokemons,
  getPokemonCount,
  initDb,
} from './db/pokemonDb.js';
import { extractPickAttributes } from './services/onnxExtractor.js';
import { PICKS_DIR } from './services/pickImageStore.js';
import { downloadObject, isRustfsEnabled } from './services/rustfsStore.js';
import adminRouter from './routes/admin.js';
import roomsRouter from './routes/rooms.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config();
initDb();

const app = express();
const PORT = process.env.PORT || 3001;

app.use(express.json());
app.use('/picks', express.static(PICKS_DIR));
app.use('/admin-assets', express.static(path.join(__dirname, 'public')));

// ローカル /picks/ に無く RustFS 有効時のみ RustFS から配信するフォールバック。
// 管理者UI のプレビュー・カードサムネイルは同一オリジンの /picks/ を直接参照するため、
// RustFS のみ存在する画像が 404 になるギャップを解消する。
// スプライトは 72x72 の小画像なのでメモリキャッシュで十分。
const PICK_FILE_RE = /^[A-Za-z0-9_-]{1,40}(?:_[A-Za-z]+)+\.(png|jpe?g|webp)$/i;
const pickFileCache = new Map();

app.get('/picks/:file', async (req, res) => {
  const file = req.params.file;
  if (!PICK_FILE_RE.test(file) || !isRustfsEnabled()) {
    res.status(404).end();
    return;
  }
  const cached = pickFileCache.get(file);
  if (cached) {
    res.setHeader('Content-Type', cached.contentType);
    res.end(cached.buffer);
    return;
  }
  try {
    const buffer = await downloadObject(file);
    const lower = file.toLowerCase();
    const contentType = lower.endsWith('.png')
      ? 'image/png'
      : lower.endsWith('.webp')
        ? 'image/webp'
        : 'image/jpeg';
    pickFileCache.set(file, { buffer, contentType });
    res.setHeader('Content-Type', contentType);
    res.end(buffer);
  } catch (err) {
    console.error('[picks] RustFS 配信失敗:', err.message);
    res.status(404).end();
  }
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

// GET /api/health
app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    dbCount: getPokemonCount(),
    mode: process.env.MOCK_EXTRACT === 'true' ? 'mock' : 'ocr',
  });
});

// GET /api/pokemons
app.get('/api/pokemons', (req, res) => {
  res.status(200).json(getAllPokemons());
});

// GET /api/moves（バトル画面が参照する公開技マスタ一覧）
app.get('/api/moves', (req, res) => {
  res.status(200).json(getAllMoves());
});

// POST /api/recognize-pick
app.post('/api/recognize-pick', upload.single('image'), async (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: '画像ファイル（image）が必要です' });
    return;
  }

  console.log(
    `[recognize-pick] received image (${req.file.size} bytes, ${req.file.mimetype})`,
  );

  try {
    const extracted = await extractPickAttributes(
      req.file.buffer,
      req.file.mimetype,
    );
    const matched = estimatePokemonFromOcrTexts(extracted.texts);

    if (matched === null) {
      res.status(200).json({
        pokemonId: null,
        name: '',
        confidence: 0,
        pokemon: null,
        orientation: extracted.orientation,
        extractedTexts: extracted.texts,
        isMock: extracted.isMock,
      });
      return;
    }

    res.status(200).json({
      pokemonId: matched.pokemon.id,
      name: matched.pokemon.name,
      confidence: matched.confidence,
      pokemon: matched.pokemon,
      matchedDetails: matched.matchedDetails,
      orientation: extracted.orientation,
      extractedTexts: extracted.texts,
      isMock: extracted.isMock,
    });
  } catch (err) {
    console.error('[recognize-pick error]', err);
    if (err.cause?.code === 'ECONNREFUSED' || err.status === 503) {
      res
        .status(503)
        .json({ error: 'OCRサーバーに接続できないか、モデルが未準備です' });
      return;
    }
    res.status(500).json({ error: '認識処理中にサーバーエラーが発生しました' });
  }
});

// ルーターマウント
app.use('/api/admin', adminRouter);
app.use('/api/rooms', roomsRouter);

// 管理者コンソール GUI
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

// 技登録コンソール GUI
app.get('/admin/moves', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'moves.html'));
});

app.listen(PORT, () => {
  console.log(`Pick recognize server listening on http://localhost:${PORT}`);
  // 環境変数漏れは起動ログで検知できるようにする（RustFS 無効だと
  // ローカル /picks/ 依存になり、RustFS 移行済み画像が全部 404 になる）
  if (!isRustfsEnabled()) {
    console.log('[startup] RustFS 未設定（RUSTFS_* 環境変数が不完全）のため画像はローカル /picks/ 配信のみ');
  }
});
