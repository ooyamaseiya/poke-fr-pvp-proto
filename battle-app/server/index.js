// Express APIサーバー本体（ピック認識用）
// ESM（package.json の "type": "module" に合わせる）。

import express from 'express';
import multer from 'multer';
import dotenv from 'dotenv';
import fs from 'node:fs';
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
import { lookupPokemonMeta, lookupMoveMeta } from './services/pokeMetaLookup.js';
import roomsRouter from './routes/rooms.js';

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

// ---------------------------------------------------------------------------
// ピック前後画像の配信ディレクトリ（Step Admin-3a）
// ---------------------------------------------------------------------------
const PICKS_DIR = path.join(__dirname, '..', 'public', 'picks');
if (!fs.existsSync(PICKS_DIR)) {
  fs.mkdirSync(PICKS_DIR, { recursive: true });
}
app.use('/picks', express.static(PICKS_DIR));

// ピック番号のバリデーション：パストラバーサル防止のため
// [A-Za-z0-9_-]{1,40} に一致するもののみ許可。
const PICK_CODE_RE = /^[A-Za-z0-9_-]{1,40}$/;
function isValidPickCode(code) {
  return typeof code === 'string' && PICK_CODE_RE.test(code);
}

// 既存の前後画像を検出する。見つかったら "/picks/<filename>"、
// 見つからなければ null を返す（{ front, back }）。
function findPickImages(pickCode) {
  if (!isValidPickCode(pickCode)) return { front: null, back: null };
  const files = fs.existsSync(PICKS_DIR) ? fs.readdirSync(PICKS_DIR) : [];
  const find = (side) => {
    const found = files.find(
      (f) =>
        f.startsWith(`${pickCode}_${side}.`) &&
        /\.(png|jpg|jpeg|webp)$/i.test(f),
    );
    return found ? `/picks/${found}` : null;
  };
  return { front: find('front'), back: find('back') };
}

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

// OCR結果（texts 配列）からスペック・ピック番号・階級などの初期候補を
// ヒューリスティックに推定する（Step Admin-3a 強化版）。
// 入力: { text, score?, box?, lang?: 'jp'|'en' } の配列。
function suggestFromTexts(texts) {
  const entries = (Array.isArray(texts) ? texts : []).map((t) => ({
    text: typeof t.text === 'string' ? t.text : '',
    score: typeof t.score === 'number' ? t.score : 0,
    box: Array.isArray(t.box) ? t.box : [],
    lang: typeof t.lang === 'string' ? t.lang : undefined,
  }));

  // box ポリゴンの中心座標を返す（box 未指定なら null）
  const center = (e) => {
    if (!e.box || e.box.length === 0) return null;
    const cx = e.box.reduce((s, p) => s + (p?.[0] ?? 0), 0) / e.box.length;
    const cy = e.box.reduce((s, p) => s + (p?.[1] ?? 0), 0) / e.box.length;
    return { cx, cy };
  };

  // --- 1. pickCode：\b\d+-\d+-\d{2,3}\b（例：3-2-018） ---
  let pickCode = '';
  for (const e of entries) {
    const m = e.text.match(/\b\d+-\d+-\d{2,3}\b/);
    if (m) {
      pickCode = m[0];
      break;
    }
  }

  // --- 2. 5ステータス：ラベル文字列を基準に同一テキスト内、
  //      なければ box 中心座標が最も近い（特に右下・直下・右隣）
  //      2〜3桁数値（10 <= n <= 500）を割り当てる ---
  const STAT_LABELS = [
    { key: 'maxHp', re: /\bhp\b/i },
    { key: 'atk', re: /(?<!sp\.?)(?<!sp)\batk\b/i },
    { key: 'spAtk', re: /\bsp\.?atk\b/i },
    { key: 'def', re: /(?<!sp\.?)(?<!sp)\bdef\b/i },
    { key: 'spDef', re: /\bsp\.?def\b/i },
  ];
  const numberInText = (text) => {
    const m = text.match(/\b([1-9][0-9]{1,2})\b/);
    if (!m) return null;
    const n = parseInt(m[1], 10);
    return n >= 10 && n <= 500 ? n : null;
  };
  const stats = {};
  for (const { key, re } of STAT_LABELS) {
    stats[key] = null;
    const labelEntries = entries.filter((e) => re.test(e.text));
    if (labelEntries.length === 0) continue;
    // a) ラベルと同じテキスト内に含まれる数値
    for (const e of labelEntries) {
      const n = numberInText(e.text);
      if (n !== null) {
        stats[key] = n;
        break;
      }
    }
    // b) box 中心座標が最も近い数値（上方にあるものはペナルティ）
    if (stats[key] === null) {
      let bestValue = null;
      let bestDist = Infinity;
      for (const e of entries) {
        if (labelEntries.includes(e)) continue;
        const n = numberInText(e.text);
        if (n === null) continue;
        const nc = center(e);
        if (!nc) continue;
        for (const l of labelEntries) {
          const lc = center(l);
          if (!lc) continue;
          const dx = Math.abs(nc.cx - lc.cx);
          const dy = nc.cy - lc.cy; // 正 = ラベルの下側
          const dist = dx + (dy >= 0 ? dy : dy * 4);
          if (dist < bestDist) {
            bestDist = dist;
            bestValue = n;
          }
        }
      }
      if (bestValue !== null) stats[key] = bestValue;
    }
  }

  // maxHp 専用フォールバック：既存の 2〜3桁数値スキャンを維持
  // （pickCode を含むテキスト・既割当てラベルは除外）
  if (stats.maxHp === null) {
    for (const e of entries) {
      if (pickCode !== '' && e.text.includes(pickCode)) continue;
      if (STAT_LABELS.some(({ re }) => re.test(e.text))) continue;
      const m = e.text.match(/\b([1-9][0-9]{1,2})\b/g);
      if (m) {
        for (const mm of m) {
          const n = parseInt(mm, 10);
          if (n >= 30 && n <= 400) {
            stats.maxHp = n;
            break;
          }
        }
        if (stats.maxHp !== null) break;
      }
    }
  }

  // --- 3. 日本語テキスト候補（lang === 'jp' または未指定） ---
  const jpEntries = entries.filter((e) => e.lang !== 'en');
  const rankEntry = jpEntries.find((e) => /スーパートレジャー|トレジャー/.test(e.text));
  const tagEntry = jpEntries.find((e) => /でんせつ|まぼろし/.test(e.text));
  const catEntry = jpEntries.find((e) => /[ぁ-んァ-ヶー]+ポケモン/.test(e.text));
  const rankTier = rankEntry ? rankEntry.text.trim() : '';
  const specialTag = tagEntry
    ? /でんせつ/.test(tagEntry.text)
      ? 'でんせつ'
      : 'まぼろし'
    : '';
  const category = catEntry ? catEntry.text.trim() : '';

  const excluded = new Set();
  [rankEntry, tagEntry, catEntry].forEach((e) => {
    if (e) excluded.add(e);
  });
  // ノイズ（ラベル・pickCode・数値・上記特定項目）判定
  const isNoise = (e) =>
    excluded.has(e) ||
    (pickCode !== '' && e.text.includes(pickCode)) ||
    STAT_LABELS.some(({ re }) => re.test(e.text)) ||
    /\d/.test(e.text);

  // name 候補：全角カタカナ2文字以上、ノイズ除外、スコア最高・同点なら上部を優先
  const nameCandidates = jpEntries.filter(
    (e) => /[ァ-ヶー]{2,}/.test(e.text) && !isNoise(e),
  );
  let name = '';
  if (nameCandidates.length > 0) {
    const top = [...nameCandidates].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const ay = center(a)?.cy ?? 0;
      const by = center(b)?.cy ?? 0;
      return ay - by;
    });
    name = top[0].text.trim();
  }
  const nameEntry =
    nameCandidates.find((e) => e.text.trim() === name) || null;
  if (nameEntry) excluded.add(nameEntry);

  // moveName / specialMoveName 候補：残り日本語テキストを
  // Y 座標（上から下）順に並べ、1つ目・2つ目を採用
  const moveCandidates = jpEntries
    .filter(
      (e) =>
        !excluded.has(e) &&
        e.text.trim() !== name &&
        e.text.trim().length >= 2 &&
        /[\u3040-\u30ff\u30a0-\u30ff\u4e00-\u9fff]/.test(e.text),
    )
    .sort((a, b) => (center(a)?.cy ?? 0) - (center(b)?.cy ?? 0));
  const moveName = moveCandidates[0]?.text.trim() ?? '';
  const specialMoveName = moveCandidates[1]?.text.trim() ?? '';

  // --- 4. 英語テキスト候補（lang === 'en'） ---
  const enNoiseRe =
    /pokemon|nintendo|creatures|game ?freak|t-arts|marv|made ?in ?china/i;
  const enLabelRe = /^(hp|atk|def|sp\.?atk|sp\.?def)$/i;
  const enCandidates = entries
    .filter((e) => e.lang === 'en')
    .filter(
      (e) =>
        /[A-Za-z]/.test(e.text) && // 数字・型番のみのテキストを除外
        !enNoiseRe.test(e.text) && // 著作権表記を除外
        !enLabelRe.test(e.text.trim()), // ラベルを除外
    )
    .sort((a, b) => {
      const ay = center(a)?.cy ?? Infinity;
      const by = center(b)?.cy ?? Infinity;
      if (ay !== by) return ay - by;
      return b.score - a.score;
    });
  const nameEn = enCandidates[0]?.text.trim() ?? '';
  const moveNameEn = enCandidates[1]?.text.trim() ?? '';
  const specialMoveNameEn = enCandidates[2]?.text.trim() ?? '';

  return {
    pickCode,
    maxHp: stats.maxHp,
    atk: stats.atk,
    def: stats.def,
    spAtk: stats.spAtk,
    spDef: stats.spDef,
    name,
    moveName,
    specialMoveName,
    rankTier,
    specialTag,
    category,
    nameEn,
    moveNameEn,
    specialMoveNameEn,
  };
}

// GET /api/admin/pokemons
app.get('/api/admin/pokemons', (req, res) => {
  res.status(200).json(getAllPokemons());
});

// POST /api/admin/pokemons（新規登録・上書き更新。Step Admin-3a で全拡張フィールド対応）
app.post('/api/admin/pokemons', (req, res) => {
  const body = req.body || {};
  const {
    id,
    name,
    maxHp,
    spd,
    moveName,
    spriteFront,
    spriteBack,
    pickCode,
    nameEn,
    atk,
    def,
    spAtk,
    spDef,
    type1,
    type2,
    moveNameEn,
    moveType,
    moveCategory,
    movePower,
    gimmickType,
    specialMoveName,
    specialMoveNameEn,
    grade,
    rankTier,
    specialTag,
    category,
  } = body;

  // バリデーション
  if (typeof name !== 'string' || name.trim() === '') {
    res.status(400).json({ error: 'name は必須です（空文字不可）' });
    return;
  }
  if (typeof maxHp !== 'number' || !Number.isInteger(maxHp) || maxHp <= 0) {
    res.status(400).json({ error: 'maxHp は正の整数である必要があります' });
    return;
  }

  // spriteFront / spriteBack が空で pickCode が指定されている場合は、
  // picks ディレクトリの前後画像で自動補完する
  let resolvedFront = spriteFront != null ? spriteFront : null;
  let resolvedBack = spriteBack != null ? spriteBack : null;
  if (isValidPickCode(pickCode)) {
    const images = findPickImages(pickCode);
    if (resolvedFront == null && images.front) resolvedFront = images.front;
    if (resolvedBack == null && images.back) resolvedBack = images.back;
  }

  const saved = upsertPokemon({
    id,
    name,
    maxHp,
    spd: typeof spd === 'number' ? spd : 3,
    moveName: typeof moveName === 'string' ? moveName : '',
    spriteFront: resolvedFront,
    spriteBack: resolvedBack,
    pickCode,
    nameEn,
    atk,
    def,
    spAtk,
    spDef,
    type1,
    type2,
    moveNameEn,
    moveType,
    moveCategory,
    movePower,
    gimmickType,
    specialMoveName,
    specialMoveNameEn,
    grade,
    rankTier,
    specialTag,
    category,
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

// ---------------------------------------------------------------------------
// ピック前後画像管理 API（Step Admin-3a）
// ---------------------------------------------------------------------------

// GET /api/admin/pick-images/:pickCode
app.get('/api/admin/pick-images/:pickCode', (req, res) => {
  const pickCode = req.params.pickCode;
  if (!isValidPickCode(pickCode)) {
    res.status(400).json({ error: '不正なピック番号です' });
    return;
  }
  const images = findPickImages(pickCode);
  res.status(200).json({ pickCode, front: images.front, back: images.back });
});

// POST /api/admin/pick-images/:pickCode/:side
// side は 'front' / 'back' のみ。画像を picks ディレクトリへ保存（上書き）。
app.post(
  '/api/admin/pick-images/:pickCode/:side',
  upload.single('image'),
  (req, res) => {
    const pickCode = req.params.pickCode;
    const side = req.params.side;
    if (!isValidPickCode(pickCode)) {
      res.status(400).json({ error: '不正なピック番号です' });
      return;
    }
    if (side !== 'front' && side !== 'back') {
      res.status(400).json({ error: 'side は front / back のみです' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: '画像ファイル（image）が必要です' });
      return;
    }

    // MIME タイプから拡張子を決定
    const ext =
      req.file.mimetype === 'image/png'
        ? '.png'
        : req.file.mimetype === 'image/webp'
          ? '.webp'
          : '.jpg';

    // 同じ pickCode・同じ side で別拡張子の既存ファイルがあれば削除
    for (const f of fs.readdirSync(PICKS_DIR)) {
      if (
        f.startsWith(`${pickCode}_${side}.`) &&
        /\.(png|jpg|jpeg|webp)$/i.test(f) &&
        f.toLowerCase() !== `${pickCode}_${side}${ext.toLowerCase()}`
      ) {
        fs.unlinkSync(path.join(PICKS_DIR, f));
      }
    }

    fs.writeFileSync(path.join(PICKS_DIR, `${pickCode}_${side}${ext}`), req.file.buffer);
    res.status(200).json({
      pickCode,
      side,
      url: `/picks/${pickCode}_${side}${ext}`,
    });
  },
);

// ---------------------------------------------------------------------------
// メタ情報手動補完 API（Step Admin-3a）
// ---------------------------------------------------------------------------

// POST /api/admin/lookup-meta
// { nameEn?, moveNameEn? } → PokeAPI（＋ローカルキャッシュ）でメタ補完
app.post('/api/admin/lookup-meta', async (req, res) => {
  const body = req.body || {};
  const [pokemonMeta, moveMeta] = await Promise.all([
    lookupPokemonMeta(body.nameEn),
    lookupMoveMeta(body.moveNameEn),
  ]);
  res.status(200).json({ pokemonMeta, moveMeta });
});

// POST /api/admin/analyze-pick（正立画像 → スペック自動抽出。Step Admin-3a 強化）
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

    // 自動補完の連結：PokeAPI メタ＋picks 前後画像
    const [pokemonMeta, moveMeta] = await Promise.all([
      lookupPokemonMeta(suggested.nameEn),
      lookupMoveMeta(suggested.moveNameEn),
    ]);
    const images = isValidPickCode(suggested.pickCode)
      ? findPickImages(suggested.pickCode)
      : { front: null, back: null };

    res.status(200).json({
      suggested: {
        name: suggested.name,
        pickCode: suggested.pickCode,
        maxHp: suggested.maxHp,
        atk: suggested.atk,
        def: suggested.def,
        spAtk: suggested.spAtk,
        spDef: suggested.spDef,
        spd: 3,
        moveName: suggested.moveName,
        moveNameEn: suggested.moveNameEn,
        moveType: moveMeta?.moveType ?? '',
        moveCategory: moveMeta?.moveCategory ?? '',
        movePower: moveMeta?.movePower ?? null,
        specialMoveName: suggested.specialMoveName,
        specialMoveNameEn: suggested.specialMoveNameEn,
        rankTier: suggested.rankTier,
        specialTag: suggested.specialTag,
        category: suggested.category,
        type1: pokemonMeta?.type1 ?? '',
        type2: pokemonMeta?.type2 ?? '',
        spriteFront: images.front,
        spriteBack: images.back,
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
// ルーム管理 API（Step Net-1：HTTP ポーリング方式の通信対戦）
// ---------------------------------------------------------------------------
app.use('/api/rooms', roomsRouter);

// ---------------------------------------------------------------------------
// 管理者コンソール GUI（Step Admin-2）：/admin で HTML を配信
// ---------------------------------------------------------------------------
app.get("/admin", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "admin.html"));
});

app.listen(PORT, () => {
  console.log(`Pick recognize server listening on http://localhost:${PORT}`);
});
