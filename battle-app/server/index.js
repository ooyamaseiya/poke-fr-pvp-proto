// Express APIサーバー本体（ピック認識用）
// ESM（package.json の "type": "module" に合わせる）。

import express from 'express';
import multer from 'multer';
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// ESM なので __dirname 相当を fileURLToPath で取得
const __dirname = path.dirname(fileURLToPath(import.meta.url));

import {
  initDb,
  getAllPokemons,
  getPokemonCount,
  estimatePokemonFromOcrTexts,
  upsertPokemon,
  deletePokemon,
} from './db/pokemonDb.js';
import { extractPickAttributes } from './services/onnxExtractor.js';

// 環境変数の読み込み
dotenv.config();

// OCRサーバーへの参照先（正立画像専用OCR用）
const OCR_SERVER_URL = process.env.OCR_SERVER_URL || 'http://127.0.0.1:8001';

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
    mode: process.env.MOCK_EXTRACT === 'true' ? 'mock' : 'ocr',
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

  console.log(
    `[recognize-pick] received image (${req.file.size} bytes, ${req.file.mimetype})`,
  );

  try {
    const extracted = await extractPickAttributes(req.file.buffer, req.file.mimetype);
    console.log(
      `[recognize-pick] ocr done: texts=${extracted.texts.length}, orient=${JSON.stringify(extracted.orientation)}`,
    );
    const matched = estimatePokemonFromOcrTexts(extracted.texts);
    console.log(
      `[recognize-pick] matched=${matched ? `${matched.pokemon.name} (${matched.confidence})` : 'null'}`,
    );

    if (matched === null) {
      // DB に該当なし（フロントエンドで「ポケモンが みつかりませんでした」と案内される）
      res.status(200).json({
        pokemonId: null,
        name: '',
        confidence: 0,
        pokemon: null,
        orientation: extracted.orientation,
        extractedTexts: extracted.texts,
        isMock: extracted.isMock,
      });
    } else {
      // フロントエンドの EntryScreen.jsx が参照する pokemonId / name と完全互換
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
    }
  } catch (err) {
    console.error('[recognize-pick error]', err);
    // 接続拒否・モデル未準備（503）：OCRサーバー側の問題として案内
    if (err.cause?.code === 'ECONNREFUSED' || err.status === 503) {
      res.status(503).json({ error: 'OCRサーバーに接続できないか、モデルが未準備です' });
      return;
    }
    res.status(500).json({ error: '認識処理中にサーバーエラーが発生しました' });
  }
});

// ---------------------------------------------------------------------------
// 管理コンソール用 API（Step Admin-1）
// ---------------------------------------------------------------------------

// OCR結果（texts 配列）からスペックの初期候補をヒューリスティックに推定する。
function suggestFromTexts(texts) {
  const entries = (Array.isArray(texts) ? texts : []).map((t) => ({
    text: typeof t.text === 'string' ? t.text : '',
    score: typeof t.score === 'number' ? t.score : 0,
    box: Array.isArray(t.box) ? t.box : [],
  }));

  // --- HP 候補：2〜3桁の数字（30〜400 の範囲）で最初に該当するものを採用 ---
  let hp = null;
  for (const entry of entries) {
    const matches = entry.text.match(/\b([1-9][0-9]{1,2})\b/g);
    if (matches) {
      for (const m of matches) {
        const n = parseInt(m, 10);
        if (n >= 30 && n <= 400) {
          hp = n;
          break;
        }
      }
      if (hp !== null) break;
    }
  }

  // --- name 候補：全角カタカナ2文字以上のテキスト、スコア最高・同点なら上部を優先 ---
  const nameCandidates = entries.filter((e) => /[ァ-ヶー]{2,}/.test(e.text));
  let name = '';
  if (nameCandidates.length > 0) {
    const top = [...nameCandidates].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const ay = a.box.length > 0 ? a.box[0][1] : 0;
      const by = b.box.length > 0 ? b.box[0][1] : 0;
      return ay - by;
    });
    name = top[0].text.trim();
  }

  // --- moveName 候補：name 候補以外の日本語テキスト（2文字以上）、スコア最高 ---
  const moveCandidates = entries.filter(
    (e) =>
      e.text.trim() !== name &&
      e.text.trim().length >= 2 &&
      /[\u3040-\u30ff\u30a0-\u30ff\u4e00-\u9fff]/.test(e.text),
  );
  let moveName = '';
  if (moveCandidates.length > 0) {
    const top = [...moveCandidates].sort((a, b) => b.score - a.score);
    moveName = top[0].text.trim();
  }

  return { hp, name, moveName };
}

// GET /api/admin/pokemons
app.get('/api/admin/pokemons', (req, res) => {
  res.status(200).json(getAllPokemons());
});

// POST /api/admin/pokemons（新規登録・上書き更新）
app.post('/api/admin/pokemons', (req, res) => {
  const body = req.body || {};
  const { id, name, maxHp, spd, moveName, spriteFront, spriteBack } = body;

  // バリデーション
  if (typeof name !== 'string' || name.trim() === '') {
    res.status(400).json({ error: 'name は必須です（空文字不可）' });
    return;
  }
  if (typeof maxHp !== 'number' || !Number.isInteger(maxHp) || maxHp <= 0) {
    res.status(400).json({ error: 'maxHp は正の整数である必要があります' });
    return;
  }

  const saved = upsertPokemon({
    id,
    name,
    maxHp,
    spd: typeof spd === 'number' ? spd : 3,
    moveName: typeof moveName === 'string' ? moveName : '',
    spriteFront: spriteFront != null ? spriteFront : null,
    spriteBack: spriteBack != null ? spriteBack : null,
  });

  res.status(200).json(saved);
});

// DELETE /api/admin/pokemons/:id
app.delete('/api/admin/pokemons/:id', (req, res) => {
  const deleted = deletePokemon(req.params.id);
  if (!deleted) {
    res.status(404).json({ error: '対象のポケモンが存在しません' });
    return;
  }
  res.status(200).json({ deleted: true, id: req.params.id });
});

// POST /api/admin/analyze-pick（正立画像 → スペック自動抽出）
app.post('/api/admin/analyze-pick', upload.single('image'), async (req, res) => {
  // 画像ファイルが未添付の場合
  if (!req.file) {
    res.status(400).json({ error: '画像ファイル（image）が必要です' });
    return;
  }

  try {
    const form = new FormData();
    form.append(
      'image',
      new Blob([req.file.buffer], { type: req.file.mimetype || 'image/jpeg' }),
    );

    const resp = await fetch(`${OCR_SERVER_URL}/ocr-upright`, {
      method: 'POST',
      body: form,
    });

    if (!resp.ok) {
      const detail = await resp.json().catch(() => ({}));
      res.status(503).json({
        error: 'OCRサーバーに接続できませんでした（手動入力は利用可能です）',
        detail,
      });
      return;
    }

    const data = await resp.json();
    const texts = Array.isArray(data.texts) ? data.texts : [];
    const suggested = suggestFromTexts(texts);

    res.status(200).json({
      suggested: {
        name: suggested.name,
        maxHp: suggested.hp,
        spd: 3,
        moveName: suggested.moveName,
      },
      rawTexts: texts,
    });
  } catch (err) {
    console.error(err);
    res.status(503).json({
      error: 'OCRサーバーに接続できませんでした（手動入力は利用可能です）',
    });
  }
});

// ---------------------------------------------------------------------------
// 管理者コンソール GUI（Step Admin-2）：/admin で HTML を配信
// ---------------------------------------------------------------------------
app.get("/admin", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "admin.html"));
});

app.listen(PORT, () => {
  console.log(`Pick recognize server listening on http://localhost:${PORT}`);
});
