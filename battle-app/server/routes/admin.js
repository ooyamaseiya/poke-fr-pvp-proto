// 管理コンソール用 API ルーター（ベースパス: /api/admin）
import { Router } from 'express';
import multer from 'multer';
import {
  deleteMove,
  deletePokemon,
  getAllMoves,
  getAllPokemons,
  upsertMove,
  upsertPokemon,
} from '../db/pokemonDb.js';
import {
  isValidPickCode,
  resolvePickImages,
  savePickImage,
} from '../services/pickImageStore.js';
import { suggestFromTexts } from '../services/pickOcrParser.js';
import { lookupMoveMeta, lookupPokemonMeta } from '../services/pokeMetaLookup.js';
import { generateGimmickSprites, regenerateGimmickForPick } from '../services/gimmickSpriteGenerator.js';
import {
  isRustfsEnabled,
  pickKeyFromRelativePath,
  uploadObject,
} from '../services/rustfsStore.js';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

const getOcrServerUrl = () =>
  process.env.OCR_SERVER_URL || 'http://127.0.0.1:8001';

router.get('/pokemons', (req, res) => {
  res.status(200).json(getAllPokemons());
});

router.post('/pokemons', async (req, res) => {
  const body = req.body || {};
  const { name, maxHp, spd, moveName, spriteFront, spriteBack, pickCode } = body;

  if (typeof name !== 'string' || name.trim() === '') {
    res.status(400).json({ error: 'name は必須です（空文字不可）' });
    return;
  }
  if (typeof maxHp !== 'number' || !Number.isInteger(maxHp) || maxHp <= 0) {
    res.status(400).json({ error: 'maxHp は正の整数である必要があります' });
    return;
  }

  let resolvedFront = spriteFront != null ? spriteFront : null;
  let resolvedBack = spriteBack != null ? spriteBack : null;
  let pickImageWarning = null;
  if (isValidPickCode(pickCode)) {
    const images = await resolvePickImages(pickCode);
    pickImageWarning = images.warning;
    if (resolvedFront == null && images.front) resolvedFront = images.front;
    if (resolvedBack == null && images.back) resolvedBack = images.back;
  }

  // ギミック（メガシンカ/ダイマックス/テラスタル）の自動スプライト生成。
  // 失敗しても登録自体は続行し、gimmick_sprite_* は空文字で保存して警告を返す。
  const gimmickType = typeof body.gimmickType === 'string' ? body.gimmickType : '';
  const gen = await generateGimmickSprites(pickCode, gimmickType);
  // メガシンカ互換：既存の mega_sprite_* にも同じパスを保存する
  const isMega = gimmickType === 'メガシンカ';
  const megaFront = isMega ? gen.front : '';
  const megaBack = isMega ? gen.back : '';

  const saved = upsertPokemon({
    ...body,
    spd: typeof spd === 'number' ? spd : 3,
    moveName: typeof moveName === 'string' ? moveName : '',
    spriteFront: resolvedFront,
    spriteBack: resolvedBack,
    megaSpriteFront: megaFront,
    megaSpriteBack: megaBack,
    gimmickSpriteFront: gen.front,
    gimmickSpriteBack: gen.back,
  });

  res.status(200).json({
    ...saved,
    gimmickWarning: gen.warning,
    storageWarning: gen.storageWarning,
    pickImageWarning,
  });
});

router.delete('/pokemons/:id', (req, res) => {
  const deleted = deletePokemon(req.params.id);
  if (!deleted) {
    res.status(404).json({ error: '対象のポケモンが存在しません' });
    return;
  }
  res.status(200).json({ deleted: true, id: req.params.id });
});

// ---- 技登録コンソール（moves） ----

router.get('/moves', (req, res) => {
  res.status(200).json(getAllMoves());
});

router.post('/moves', (req, res) => {
  const body = req.body || {};
  const { name, id } = body;

  if (typeof name !== 'string' || name.trim() === '') {
    res.status(400).json({ error: 'name（技名）は必須です（空文字不可）' });
    return;
  }

  try {
    const saved = upsertMove({
      ...body,
      name: name.trim(),
      id: id != null ? id : null,
    });
    res.status(200).json(saved);
  } catch (err) {
    console.error('[admin/moves] upsert 失敗:', err);
    res.status(400).json({ error: '技の登録に失敗しました' });
  }
});

router.delete('/moves/:id', (req, res) => {
  const deleted = deleteMove(req.params.id);
  if (!deleted) {
    res.status(404).json({ error: '対象の技が存在しません' });
    return;
  }
  res.status(200).json({ deleted: true, id: req.params.id });
});

router.get('/pick-images/:pickCode', async (req, res) => {
  const pickCode = req.params.pickCode;
  if (!isValidPickCode(pickCode)) {
    res.status(400).json({ error: '不正なピック番号です' });
    return;
  }
  const images = await resolvePickImages(pickCode);
  res.status(200).json({
    pickCode,
    front: images.front,
    back: images.back,
    warning: images.warning,
  });
});

router.post('/pick-images/:pickCode/:side', upload.single('image'), async (req, res) => {
  const { pickCode, side } = req.params;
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

  const url = savePickImage(pickCode, side, req.file.buffer, req.file.mimetype);

  // アップロード失敗は登録（保存）を中断せず警告のみ返す（ローカル /picks/ 配信がフォールバック）。
  let storageWarning = null;
  if (isRustfsEnabled()) {
    try {
      await uploadObject(
        pickKeyFromRelativePath(url),
        req.file.buffer,
        req.file.mimetype || 'application/octet-stream',
      );
    } catch (err) {
      console.error('[pick-images] RustFS アップロード失敗:', err.message);
      storageWarning = `RustFS アップロード失敗: ${err.message}`;
    }
  }

  // 通常スプライト差し替え後は、pickCode 一致ポケモンのギミックスプライトも
  // 再生成する（再生成は Python 実行で数秒かかるため、失敗は警告のみで中断しない）。
  let gimmickWarning = null;
  let gimmickUpdated = 0;
  try {
    const regen = await regenerateGimmickForPick(pickCode);
    gimmickUpdated = regen.updated;
    if (regen.warnings.length > 0) gimmickWarning = regen.warnings.join(' / ');
  } catch (err) {
    console.error('[pick-images] ギミックスプライト再生成失敗:', err.message);
    gimmickWarning = `ギミックスプライト再生成失敗: ${err.message}`;
  }

  res.status(200).json({ pickCode, side, url, storageWarning, gimmickWarning, gimmickUpdated });
});

router.post('/lookup-meta', async (req, res) => {
  const body = req.body || {};
  const [pokemonMeta, moveMeta] = await Promise.all([
    lookupPokemonMeta(body.nameEn),
    lookupMoveMeta(body.moveNameEn),
  ]);
  res.status(200).json({ pokemonMeta, moveMeta });
});

router.post('/analyze-pick', upload.single('image'), async (req, res) => {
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

    const resp = await fetch(`${getOcrServerUrl()}/ocr-upright`, {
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

    const [pokemonMeta, moveMeta] = await Promise.all([
      lookupPokemonMeta(suggested.nameEn),
      lookupMoveMeta(suggested.moveNameEn),
    ]);
    const images = isValidPickCode(suggested.pickCode)
      ? await resolvePickImages(suggested.pickCode)
      : { front: null, back: null, warning: null };

    res.status(200).json({
      suggested: {
        name: suggested.name,
        nameEn: suggested.nameEn,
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
        gimmickType: suggested.gimmickType || 'なし',
        type1: pokemonMeta?.type1 ?? '',
        type2: pokemonMeta?.type2 ?? '',
        spriteFront: images.front,
        spriteBack: images.back,
      },
      rawTexts: texts,
      imageWarning: images.warning,
    });
  } catch (err) {
    console.error(err);
    res.status(503).json({
      error: 'OCRサーバーに接続できませんでした（手動入力は利用可能です）',
    });
  }
});

export default router;
