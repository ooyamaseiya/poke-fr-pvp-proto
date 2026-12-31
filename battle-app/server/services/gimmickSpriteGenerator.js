// ギミックスプライト自動生成フック。
// ポケモン登録時に gimmick_type が メガシンカ/ダイマックス/テラスタル の場合、
// ルートの build_mega_sprites.py を child_process.execFile で呼び、
// 生成した front/back の /picks 相対パスを返す。
// シェルインジェクション防止のため exec（シェル経由）ではなく execFile を使う。
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isValidPickCode } from './pickImageStore.js';
import { isRustfsEnabled, uploadObject } from './rustfsStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// build_mega_sprites.py はリポジトリルートに、picks ディレクトリは battle-app/public 配下にある
const SCRIPT_PATH = path.resolve(__dirname, '..', '..', '..', 'build_mega_sprites.py');
const PICKS_DIR = path.resolve(__dirname, '..', '..', 'public', 'picks');

// gimmick_type（日本語）→ Python スクリプトのサフィックス引数
const GIMMICK_TYPE_SUFFIX = {
  'メガシンカ': 'mega',
  'ダイマックス': 'dmax',
  'テラスタル': 'tera',
};

// スクリプト実行のタイムアウト（画像生成は数秒程度）
const SCRIPT_TIMEOUT_MS = 15000;

/**
 * gimmick_type がスプライト生成対象か判定する。
 * Zワザ / なし / 空 / 既知でない値は false（生成しない）。
 */
export function isGimmickSpriteTarget(gimmickType) {
  return Object.prototype.hasOwnProperty.call(GIMMICK_TYPE_SUFFIX, gimmickType);
}

/**
 * gimmick_type のサフィックス（mega / dmax / tera）を返す。
 * 生成対象でなければ null。
 */
export function gimmickSuffixFor(gimmickType) {
  return isGimmickSpriteTarget(gimmickType) ? GIMMICK_TYPE_SUFFIX[gimmickType] : null;
}

/**
 * ギミックスプライトを生成し、/picks 相対パス（front / back）を返す。
 *
 * @returns {Promise<{front: string, back: string, warning: string|null}>}
 *   - gimmick_type が生成対象外（Zワザ/なし/空）→ front/back 空文字・warning null
 *   - pickCode 不正・スクリプト失敗 → front/back 空文字・warning あり（登録自体は続行）
 *   - RustFS アップロード失敗 → storageWarning あり（front/back・登録自体は続行）
 */
export function generateGimmickSprites(pickCode, gimmickType) {
  const suffix = gimmickSuffixFor(gimmickType);
  if (!suffix) {
    // Zワザ / なし / 空：スクリプトを起動せず空文字を返す
    return Promise.resolve({ front: '', back: '', warning: null });
  }

  if (!isValidPickCode(pickCode)) {
    return Promise.resolve({
      front: '',
      back: '',
      warning: `pickCode が不正のためスプライトを生成できませんでした: ${pickCode}`,
    });
  }

  // 入力元の通常スプライトが無い場合（front 画像未登録）は生成不能
  const inputFront = path.join(PICKS_DIR, `${pickCode}_front.png`);
  if (!fs.existsSync(inputFront)) {
    return Promise.resolve({
      front: '',
      back: '',
      warning: `通常スプライトが見つからないため生成できませんでした: ${pickCode}_front.png`,
    });
  }

  return new Promise((resolve) => {
    const args = [
      SCRIPT_PATH,
      '--pick-id',
      pickCode,
      '--gimmick-type',
      suffix,
      '--output-dir',
      PICKS_DIR,
    ];
    execFile(
      'python3',
      args,
      { timeout: SCRIPT_TIMEOUT_MS, encoding: 'utf8' },
      (error, stdout, stderr) => {
        if (error) {
          console.error('[gimmickSprite] 生成失敗:', error.message);
          if (stderr) console.error('[gimmickSprite] stderr:', stderr.trim());
          resolve({
            front: '',
            back: '',
            warning: `スプライト生成が失敗しました: ${error.message}`,
          });
          return;
        }
        // スクリプトは stdout に JSON のみを出力する契約
        let parsed = null;
        try {
          parsed = JSON.parse(stdout);
        } catch (_e) {
          console.error('[gimmickSprite] 出力 JSON パース失敗:', stdout.trim());
          resolve({
            front: '',
            back: '',
            warning: `スプライト生成の出力を解釈できませんでした`,
          });
          return;
        }
        if (!parsed?.generated || !parsed.front || !parsed.back) {
          resolve({
            front: '',
            back: '',
            warning: `スプライト生成が実行されませんでした（gimmick_type: ${gimmickType}）`,
          });
          return;
        }
        // 絶対パスを /picks 相対パスに変換して返す（フロントの withBase 解決用の契約）
        const toRel = (abs) => `/picks/${path.basename(abs)}`;
        const result = {
          front: toRel(parsed.front),
          back: toRel(parsed.back),
          warning: null,
          storageWarning: null,
        };
        if (!isRustfsEnabled()) {
          resolve(result);
          return;
        }
        // 生成物をディスクから読み上げて RustFS へ。失敗は storageWarning のみ。
        (async () => {
          for (const abs of [parsed.front, parsed.back]) {
            try {
              await uploadObject(path.basename(abs), fs.readFileSync(abs), 'image/png');
            } catch (err) {
              console.error('[gimmickSprite] RustFS アップロード失敗:', err.message);
              result.storageWarning = `RustFS アップロード失敗: ${err.message}`;
            }
          }
          resolve(result);
        })();
      },
    );
  });
}
