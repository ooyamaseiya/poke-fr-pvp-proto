// server/db/pokemonDb.js の複合ファジー検索（estimatePokemonFromOcrTexts）単体テストスクリプト
// 実行: node server/db/testOcrSearch.js

import {
  initDb,
  getAllPokemons,
  estimatePokemonFromOcrTexts,
} from './pokemonDb.js';

initDb();

const all = getAllPokemons();
if (all.length === 0) {
  console.error('[FAIL] DB に登録ポケモンが存在しない');
  process.exit(1);
}

const target = all[0]; // 先頭のポケモンを対象とする

let failures = 0;

function check(label, cond, detail) {
  const status = cond ? 'PASS' : 'FAIL';
  console.log(`[${status}] ${label}${detail ? ` - ${detail}` : ''}`);
  if (!cond) failures++;
}

function formatResult(result) {
  if (!result) return 'null';
  return (
    `id=${result.pokemon.id} name=${result.pokemon.name} confidence=${result.confidence} ` +
    `details=${JSON.stringify(result.matchedDetails)}`
  );
}

console.log('=== OCR 複合ファジー検索 単体テスト ===');
console.log(`対象ポケモン: ${target.name} (id=${target.id}, maxHp=${target.maxHp}, moveName=${target.moveName})`);

// --- Test 1: ノイズ混じり完全一致 ---
{
  const texts = [
    { text: target.name, score: 0.99 },
    { text: target.moveName, score: 0.98 },
    { text: `HP ${target.maxHp}`, score: 0.99 },
    { text: 'ポケエネ 3200', score: 0.99 },
    { text: '©Pokemon', score: 0.95 },
  ];
  const result = estimatePokemonFromOcrTexts(texts);
  console.log('\n--- Test 1: ノイズ混じり完全一致 ---');
  console.log('入力:', JSON.stringify(texts));
  console.log('結果:', formatResult(result));
  check(
    'Test 1',
    result !== null && result.pokemon.id === target.id && result.confidence >= 0.9,
    formatResult(result),
  );
}

// --- Test 2: 名前・技名に1文字誤読あり＋HP一致 ---
{
  const nameMiss =
    target.name.length >= 2 ? target.name.slice(0, -1) : target.name; // 末尾1文字を削る
  const lastCh = target.moveName.slice(-1);
  const moveMiss =
    target.moveName.length >= 1
      ? target.moveName.slice(0, -1) + (lastCh === 'き' ? 'く' : 'き')
      : target.moveName; // 末尾1文字を崩す
  const texts = [
    { text: nameMiss, score: 0.97 },
    { text: moveMiss, score: 0.96 },
    { text: `HP ${target.maxHp}`, score: 0.99 },
  ];
  const result = estimatePokemonFromOcrTexts(texts);
  console.log('\n--- Test 2: 名前・技名に1文字誤読あり＋HP一致 ---');
  console.log('入力:', JSON.stringify(texts));
  console.log('結果:', formatResult(result));
  check(
    'Test 2',
    result !== null && result.pokemon.id === target.id && result.confidence >= 0.45,
    formatResult(result),
  );
}

// --- Test 3: HP 欠損（読み取り失敗）で名前＋技名のみ ---
{
  const texts = [target.name, target.moveName]; // 数値が一切ない文字列配列
  const result = estimatePokemonFromOcrTexts(texts);
  console.log('\n--- Test 3: HP 欠損（名前＋技名のみ） ---');
  console.log('入力:', JSON.stringify(texts));
  console.log('結果:', formatResult(result));
  check(
    'Test 3',
    result !== null && result.pokemon.id === target.id && result.confidence >= 0.45,
    formatResult(result),
  );
}

// --- Test 4: 完全なノイズのみ ---
{
  const texts = [
    { text: 'ポケエネ 3200', score: 0.99 },
    { text: '©Nintendo', score: 0.95 },
  ];
  const result = estimatePokemonFromOcrTexts(texts);
  console.log('\n--- Test 4: 完全なノイズのみ ---');
  console.log('入力:', JSON.stringify(texts));
  console.log('結果:', formatResult(result));
  check('Test 4', result === null, 'null を期待');
}

// --- Test 5: ハイブリッド lang: 'en' / 'jp' 混在 ---
{
  // jp 側にポケモン名・技名＋誤読した数字（999）、en 側に正しい HP。
  // en の正しい HP が優先採用され、hpScore === 0.2 になることを確認する。
  const texts = [
    { text: target.name, score: 0.99, lang: 'jp' },
    { text: target.moveName, score: 0.98, lang: 'jp' },
    { text: '999', score: 0.95, lang: 'jp' },
    { text: String(target.maxHp), score: 0.99, lang: 'en' },
  ];
  const result = estimatePokemonFromOcrTexts(texts);
  console.log('\n--- Test 5: ハイブリッド lang: en/jp 混在 ---');
  console.log('入力:', JSON.stringify(texts));
  console.log('結果:', formatResult(result));
  check(
    'Test 5',
    result !== null &&
      result.pokemon.id === target.id &&
      result.confidence >= 0.45 &&
      result.matchedDetails.hpScore === 0.2,
    formatResult(result),
  );
}

console.log('\n=== 結果サマリー ===');
if (failures > 0) {
  console.log(`FAIL: ${failures} 件のテストに失敗`);
  process.exit(1);
}
console.log('全テスト PASS');
