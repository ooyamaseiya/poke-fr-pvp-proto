// ピック前後画像の保存・検索ヘルパー（server/index.js から分離）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
