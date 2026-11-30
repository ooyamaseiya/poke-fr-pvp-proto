// Express APIサーバー本体（ピック認識用）
// ESM（package.json の "type": "module" に合わせる）。

import express from 'express';
import multer from 'multer';
import dotenv from 'dotenv';

import {
  initDb,
  getAllPokemons,
  getPokemonCount,
  estimatePokemonFromDb,
} from './db/pokemonDb.js';
import { extractPickAttributes } from './services/onnxExtractor.js';

// 環境変数の読み込み
dotenv.config();

// DB初期化（テーブル作成＋空のときのみシード投入）
initDb();

const app = express();
const PORT = process.env.PORT || 3001;

// ミドルウェア
app.use(express.json());
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 最大10MB
});

// GET /api/health
app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    dbCount: getPokemonCount(),
    mode: 'mock',
  });
});

// GET /api/pokemons
app.get('/api/pokemons', (req, res) => {
  res.status(200).json(getAllPokemons());
});

// POST /api/recognize-pick
// フロントエンドの pickApi.js が使うフィールド名は 'image'
app.post('/api/recognize-pick', upload.single('image'), async (req, res) => {
  // 画像ファイルが未添付の場合
  if (!req.file) {
    res.status(400).json({ error: '画像ファイル（image）が必要です' });
    return;
  }

  try {
    const extracted = await extractPickAttributes(req.file.buffer);
    const matched = estimatePokemonFromDb({
      rawName: extracted.rawName,
      hp: extracted.hp,
    });

    if (matched === null) {
      // 信頼度閾値を下回り、確定できない場合
      res.status(200).json({
        pokemonId: null,
        name: '',
        confidence: 0,
        pokemon: null,
        extracted,
      });
    } else {
      // フロントエンドの EntryScreen.jsx が参照する pokemonId / name と完全互換
      res.status(200).json({
        pokemonId: matched.pokemon.id,
        name: matched.pokemon.name,
        confidence: matched.confidence,
        pokemon: matched.pokemon,
        extracted,
      });
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '認識処理中にサーバーエラーが発生しました' });
  }
});

app.listen(PORT, () => {
  console.log(`Pick recognize server listening on http://localhost:${PORT}`);
});
