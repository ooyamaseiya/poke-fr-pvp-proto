// ピック前後画像の保存・検索ヘルパー（server/index.js から分離）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isRustfsEnabled, listObjects } from './rustfsStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PICKS_DIR = path.join(__dirname, '..', '..', 'public', 'picks');

if (!fs.existsSync(PICKS_DIR)) {
  fs.mkdirSync(PICKS_DIR, { recursive: true });
}

const PICK_CODE_RE = /^[A-Za-z0-9_-]{1,40}$/;

export function isValidPickCode(code) {
  return typeof code === 'string' && PICK_CODE_RE.test(code);
}

export function findPickImages(pickCode) {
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

const IMAGE_EXT_RE = /\.(png|jpe?g|webp)$/i;

/**
 * 前後画像の自動解決: RustFS 優先 → ローカル findPickImages にフォールバック。
 * 通信失敗時は警告を伴ってローカル解決を続行する（登録自体は中断しない）。
 * @returns {Promise<{front: string|null, back: string|null, warning: string|null}>}
 *   front / back は従来どおり /picks/<basename> 形式。
 */
export async function resolvePickImages(pickCode) {
  if (!isValidPickCode(pickCode)) {
    return { front: null, back: null, warning: null };
  }
  const local = findPickImages(pickCode);
  if (!isRustfsEnabled()) {
    return { front: local.front, back: local.back, warning: null };
  }
  let warning = null;
  const resolveSide = async (side) => {
    try {
      const keys = await listObjects(`${pickCode}_${side}.`, 5);
      const key = keys.find((k) => IMAGE_EXT_RE.test(k));
      return key ? `/picks/${key}` : local[side];
    } catch (err) {
      console.error(`[resolvePickImages] RustFS 取得失敗 (${side}):`, err.message);
      warning = `RustFS からの画像取得に失敗したためローカル検索にフォールバックしました: ${err.message}`;
      return local[side];
    }
  };
  const [front, back] = await Promise.all([
    resolveSide('front'),
    resolveSide('back'),
  ]);
  return { front, back, warning };
}

export function savePickImage(pickCode, side, buffer, mimeType) {
  const ext =
    mimeType === 'image/png'
      ? '.png'
      : mimeType === 'image/webp'
        ? '.webp'
        : '.jpg';

  for (const f of fs.readdirSync(PICKS_DIR)) {
    if (
      f.startsWith(`${pickCode}_${side}.`) &&
      /\.(png|jpg|jpeg|webp)$/i.test(f) &&
      f.toLowerCase() !== `${pickCode}_${side}${ext.toLowerCase()}`
    ) {
      fs.unlinkSync(path.join(PICKS_DIR, f));
    }
  }

  fs.writeFileSync(path.join(PICKS_DIR, `${pickCode}_${side}${ext}`), buffer);
  return `/picks/${pickCode}_${side}${ext}`;
}
