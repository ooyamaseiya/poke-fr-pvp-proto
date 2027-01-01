// ギミックスプライト自動生成フック。
// ポケモン登録時に gimmick_type が メガシンカ/ダイマックス/テラスタル の場合、
// ルートの build_mega_sprites.py を child_process.execFile で呼び、
// 生成した front/back の /picks 相対パスを返す。
// シェルインジェクション防止のため exec（シェル経由）ではなく execFile を使う。
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  findPickImages,
  isValidPickCode,
  PICKS_DIR,
} from './pickImageStore.js';
import {
  findPokemonsByPickCode,
  updateGimmickSprites,
} from '../db/pokemonDb.js';
import {
  downloadObject,
  isRustfsEnabled,
  listObjects,
  uploadObject,
} from './rustfsStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// build_mega_sprites.py はリポジトリルートにある
const SCRIPT_PATH = path.resolve(__dirname, '..', '..', '..', 'build_mega_sprites.py');

// gimmick_type（日本語）→ Python スクリプトのサフィックス引数
const GIMMICK_TYPE_SUFFIX = {
  'メガシンカ': 'mega',
  'ダイマックス': 'dmax',
  'テラスタル': 'tera',
};

// スクリプト実行のタイムアウト（画像生成は数秒程度）
const SCRIPT_TIMEOUT_MS = 15000;

const IMAGE_EXT_RE = /\.(png|jpe?g|webp)$/i;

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

// ベーススプライト（front / back）の解決: ローカルディスク優先、
// 無い場合 RustFS から取得して一時ファイル（os.tmpdir）に落として
// build_mega_sprites.py の --input-front / --input-back 入力として使う。
// 成功時は { path, temp }、失敗時は null（呼び出し側が警告で生成中止を判断する）。
// savePickImage は MIME により .jpg / .webp でも保存するため、
// 拡張子に依らない検索（findPickImages）でないとローカルファイルを漏らす。
async function resolveSideInput(pickCode, side) {
  const localRel = findPickImages(pickCode)[side];
  if (localRel) {
    return { path: path.join(PICKS_DIR, path.basename(localRel)), temp: false };
  }
  if (!isRustfsEnabled()) return null;
  const keys = await listObjects(`${pickCode}_${side}.`, 5);
  const key = keys.find((k) => IMAGE_EXT_RE.test(k));
  if (!key) return null;
  const buffer = await downloadObject(key);
  const tmpPath = path.join(
    os.tmpdir(),
    `gimmick-${process.pid}-${pickCode}_${side}${path.extname(key)}`,
  );
  fs.writeFileSync(tmpPath, buffer);
  return { path: tmpPath, temp: true };
}

// build_mega_sprites.py を実行し、/picks 相対パス（front / back）を resolve する。
function runScript(args, gimmickType) {
  return new Promise((resolve) => {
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

/**
 * ギミックスプライトを生成し、/picks 相対パス（front / back）を返す。
 *
 * @returns {Promise<{front: string, back: string, warning: string|null, storageWarning?: string|null}>}
 *   - gimmick_type が生成対象外（Zワザ/なし/空）→ front/back 空文字・warning null
 *   - pickCode 不正・スクリプト失敗・ベーススプライト未検出 → front/back 空文字・warning あり（登録自体は続行）
 *   - RustFS アップロード失敗 → storageWarning あり（front/back・登録自体は続行）
 */
export async function generateGimmickSprites(pickCode, gimmickType) {
  const suffix = gimmickSuffixFor(gimmickType);
  if (!suffix) {
    // Zワザ / なし / 空：スクリプトを起動せず空文字を返す
    return { front: '', back: '', warning: null };
  }

  if (!isValidPickCode(pickCode)) {
    return {
      front: '',
      back: '',
      warning: `pickCode が不正のためスプライトを生成できませんでした: ${pickCode}`,
    };
  }

  const tempPaths = [];
  try {
    // 入力元の通常スプライト（front / back）を解決。
    // ローカル未存在は RustFS 取得で補完し、両方未検出で生成不能。
    const [front, back] = await Promise.all([
      resolveSideInput(pickCode, 'front'),
      resolveSideInput(pickCode, 'back'),
    ]);
    const missing = [];
    if (!front) missing.push(`${pickCode}_front`);
    if (!back) missing.push(`${pickCode}_back`);
    if (missing.length > 0) {
      return {
        front: '',
        back: '',
        warning: `通常スプライトが見つからないため生成できませんでした: ${missing
          .map((s) => `${s}.png`)
          .join(' / ')}`,
      };
    }
    tempPaths.push(...[front, back].filter((s) => s.temp).map((s) => s.path));
    const args = [
      SCRIPT_PATH,
      '--pick-id',
      pickCode,
      '--gimmick-type',
      suffix,
      '--output-dir',
      PICKS_DIR,
    ];
    // 入力パスは常に明示指定（ローカルは .jpg / .webp もあり、
    // スクリプトの既定 .png 名に依存させないため）
    args.push('--input-front', front.path, '--input-back', back.path);
    return await runScript(args, gimmickType);
  } catch (err) {
    console.error('[gimmickSprite] ベーススプライトの取得に失敗:', err.message);
    return {
      front: '',
      back: '',
      warning: `通常スプライトの取得に失敗したため生成できませんでした: ${err.message}`,
    };
  } finally {
    // 一時ファイルは処理後に削除
    for (const p of tempPaths) {
      try {
        fs.unlinkSync(p);
      } catch {
        // 既に存在しない場合は無視
      }
    }
  }
}

/**
 * pickCode 一致ポケモンのギミックスプライトを全件再生成する
 * （通常スプライト差し替えフック。register 経路とは別の入口）。
 * gimmick_type が生成対象（メガシンカ/ダイマックス/テラスタル）の行のみ更新し、
 * 行更新は列限定 targeted UPDATE（updateGimmickSprites）で行う。
 * 失敗は非致命で warnings に集約する（呼び出し側が通知表示する）。
 *
 * @returns {Promise<{updated: number, warnings: string[]}>}
 */
export async function regenerateGimmickForPick(pickCode) {
  const warnings = [];
  if (!isValidPickCode(pickCode)) return { updated: 0, warnings };
  const rows = findPokemonsByPickCode(pickCode);
  let updated = 0;
  for (const row of rows) {
    if (!isGimmickSpriteTarget(row.gimmick_type)) continue;
    const gen = await generateGimmickSprites(pickCode, row.gimmick_type);
    if (gen.storageWarning) warnings.push(gen.storageWarning);
    if (!gen.front || !gen.back) {
      if (gen.warning) warnings.push(gen.warning);
      continue;
    }
    // メガシンカ互換: mega_sprite_* にも同パスを保存（登録経路と同一ルール）
    const isMega = row.gimmick_type === 'メガシンカ';
    updateGimmickSprites(row.id, {
      gimmickFront: gen.front,
      gimmickBack: gen.back,
      megaFront: isMega ? gen.front : '',
      megaBack: isMega ? gen.back : '',
    });
    updated += 1;
  }
  return { updated, warnings };
}
