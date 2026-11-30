// 画像からポケモン名・HPを抽出するモジュール（仮モック版）
// Step B-4-3で本物のONNX推論（onnxruntime-node 等）へそのまま差し替えられるよう、
// 同一の関数インターフェース（extractPickAttributes）を維持する。
// ESM（package.json の "type": "module" に合わせる）。

import { getAllPokemons } from '../db/pokemonDb.js';

/**
 * 画像バッファからポケモン名・HPを抽出する（モック）。
 * @param {Buffer|Uint8Array} imageBuffer - 受信した画像バッファ
 * @returns {Promise<{ rawName: string, hp: number|null, isMock: boolean }>}
 */
export async function extractPickAttributes(imageBuffer) {
  const bytes = imageBuffer?.length || 0;
  console.log(`[onnxExtractor:mock] received image (${bytes} bytes)`);

  // 環境変数で特定のポケモンを固定して返す
  if (process.env.MOCK_NAME) {
    return {
      rawName: process.env.MOCK_NAME,
      hp: process.env.MOCK_HP ? Number(process.env.MOCK_HP) : null,
      isMock: true,
    };
  }

  // 未指定なら登録済みポケモンからランダムに1体を選ぶ
  // （6体登録テスト時に同じポケモンばかり返って重複エラーになるのを防ぐため）
  const pokemons = getAllPokemons();
  if (pokemons.length === 0) {
    return { rawName: '', hp: null, isMock: true };
  }
  const picked = pokemons[Math.floor(Math.random() * pokemons.length)];
  return { rawName: picked.name, hp: picked.maxHp, isMock: true };
}
