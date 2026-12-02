// 画像からポケモン名・技名・HP（OCR テキスト群）を抽出するモジュール（Python 推論 API 連携版）
// Step B-4-3a の Python 推論 API サーバー（POST /extract）を呼び出す本実装。
// 同一の関数インターフェース（extractPickAttributes）を維持する。
// ESM（package.json の "type": "module" に合わせる）。

import { getAllPokemons } from '../db/pokemonDb.js';

// OCRサーバーへの参照先（環境変数で上書き可能）
const OCR_SERVER_URL = process.env.OCR_SERVER_URL || 'http://127.0.0.1:8001';
// モックモード（Python OCR サーバーを起動せずに開発・テストしたい場合のフォールバック）
const IS_MOCK = process.env.MOCK_EXTRACT === 'true';

/**
 * 画像バッファからポケモン名・技名・HP（OCR テキスト群）を抽出する。
 *
 * - IS_MOCK が true の場合：Python OCR サーバーを起動せずに開発・テストしたい
 *   場合のフォールバックとして、登録済みポケモン（または MOCK_NAME / MOCK_HP）を
 *   Python API と同じ出力形式で返す。
 * - それ以外：Step B-4-3a の Python 推論 API（POST /extract）を呼び、
 *   方位推定結果（orientation）と OCR テキスト群（texts）を返す。
 *
 * @param {Buffer|Uint8Array} imageBuffer - 受信した画像バッファ
 * @param {string} [mimeType='image/jpeg'] - 画像の MIME タイプ
 * @returns {Promise<{orientation: object|null, texts: Array, isMock: boolean}>}
 */
export async function extractPickAttributes(imageBuffer, mimeType = 'image/jpeg') {
  // --- モックモード：Python OCR サーバーを起動せずに開発・テストしたい場合 ---
  if (IS_MOCK) {
    const bytes = imageBuffer?.length || 0;
    console.log(`[onnxExtractor:mock] received image (${bytes} bytes)`);

    let targetName;
    let targetMove;
    let targetHp;

    // 環境変数で特定のポケモンを固定して返す
    if (process.env.MOCK_NAME) {
      targetName = process.env.MOCK_NAME;
      targetHp = process.env.MOCK_HP ? Number(process.env.MOCK_HP) : null;
    } else {
      // 未指定なら登録済みポケモンからランダムに1体を選ぶ
      const pokemons = getAllPokemons();
      if (pokemons.length === 0) {
        return {
          orientation: { predicted_class: 0, confidence: 1.0, fallback_used: false },
          texts: [],
          isMock: true,
        };
      }
      const picked = pokemons[Math.floor(Math.random() * pokemons.length)];
      targetName = picked.name;
      targetMove = picked.moveName;
      targetHp = picked.maxHp;
    }

    return {
      orientation: { predicted_class: 0, confidence: 1.0, fallback_used: false },
      texts: [
        { text: targetName, score: 1.0, box: [] },
        ...(targetMove ? [{ text: targetMove, score: 1.0, box: [] }] : []),
        ...(targetHp ? [{ text: String(targetHp), score: 1.0, box: [] }] : []),
      ],
      isMock: true,
    };
  }

  // --- 本実装：Step B-4-3a の Python 推論 API（POST /extract）を呼び ---
  const form = new FormData();
  form.append(
    'image',
    new Blob([imageBuffer], { type: mimeType || 'image/jpeg' }),
  );

  const res = await fetch(`${OCR_SERVER_URL}/extract`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(15000), // タイムアウト対策
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    const err = new Error(
      `OCRサーバーからエラーが返されました (HTTP ${res.status})${
        detail ? `: ${detail.trim()}` : ''
      }`,
    );
    err.status = res.status === 503 ? 503 : 502;
    throw err;
  }

  const data = await res.json();
  return {
    orientation: data.orientation || null,
    texts: Array.isArray(data.texts) ? data.texts : [],
    isMock: false,
  };
}
