// server/db/pokemonDb.js の動作確認用単体テストスクリプト
// 実行: node server/db/testDb.js

import {
  initDb,
  getPokemonCount,
  getAllPokemons,
  estimatePokemonFromDb,
} from './pokemonDb.js';

initDb();

console.log('=== ポケモンDB 単体テスト ===');
console.log('登録件数:', getPokemonCount());
console.log('一覧（先頭2件）:', JSON.stringify(getAllPokemons().slice(0, 2), null, 2));

const patterns = [
  { label: '1. 名前・HP 完全一致', input: { rawName: 'グラードン', hp: 180 } },
  { label: '2. 名前に1文字誤読・濁点抜け + HP一致', input: { rawName: 'グアードン', hp: 180 } },
  { label: '3. HP null（名前のみ一致）', input: { rawName: 'グラードン', hp: null } },
  { label: '4. 無関係な文字列・HP', input: { rawName: 'あいうえお', hp: 9999 } },
];

for (const { label, input } of patterns) {
  const result = estimatePokemonFromDb(input);
  console.log(`\n--- ${label} ---`);
  console.log('入力:', JSON.stringify(input));
  console.log(
    '結果:',
    result ? ` pokemon=${result.pokemon.name} (id=${result.pokemon.id}), confidence=${result.confidence}` : 'null',
  );
}
