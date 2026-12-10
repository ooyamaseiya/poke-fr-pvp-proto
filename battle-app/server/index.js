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
});
