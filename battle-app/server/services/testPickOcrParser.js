// server/services/pickOcrParser.js の suggestFromTexts 単体テスト
// 実行: node server/services/testPickOcrParser.js

import assert from 'node:assert/strict';
import { suggestFromTexts } from './pickOcrParser.js';

let failures = 0;
function check(label, fn) {
  try {
    fn();
    console.log(`[PASS] ${label}`);
  } catch (err) {
    failures += 1;
    console.error(`[FAIL] ${label}: ${err.message}`);
  }
}

// --- サーナイト実例：box なしパターン（手動・モックデータ想定） ---
// Gardevoir は jp/en 両方に同一文字列・同一スコアで重複出現（dedupe 対象）
const NO_BOX_TEXTS = [
  { text: '2-1-009', score: 0.99, box: [] },
  { text: 'サーナイト', score: 0.98, box: [] },
  { text: 'Gardevoir', score: 0.97, box: [], lang: 'jp' },
  { text: 'Gardevoir', score: 0.97, box: [], lang: 'en' },
  { text: 'ス-Ił-トレジ', score: 0.55, box: [] },
  { text: 'ほうようポケモン', score: 0.93, box: [] },
  { text: 'HP', score: 0.95, box: [] },
  { text: '139', score: 0.95, box: [] },
  { text: 'ATK', score: 0.95, box: [] },
  { text: '76', score: 0.95, box: [] },
  { text: 'DEF', score: 0.95, box: [] },
  { text: '76', score: 0.95, box: [] },
  { text: 'SP.ATK', score: 0.95, box: [] },
  { text: '142', score: 0.95, box: [] },
  { text: 'SP.DEF', score: 0.95, box: [] },
  { text: '131', score: 0.95, box: [] },
  { text: 'すばやさ', score: 0.95, box: [] },
  { text: 'マジカルシャイン', score: 0.92, box: [] },
  { text: 'Dazzling Gleam', score: 0.91, box: [], lang: 'en' },
  { text: 'テラバースト', score: 0.9, box: [] },
  { text: 'Tera Blast', score: 0.89, box: [], lang: 'en' },
  { text: '©Pokémon', score: 0.8, box: [] },
  { text: 'MADE IN CHINA', score: 0.78, box: [], lang: 'en' },
];

// --- サーナイト実例：box ありパターン ---
const box = (cx, cy, w = 40, h = 20) => [
  [cx - w / 2, cy - h / 2],
  [cx + w / 2, cy - h / 2],
  [cx + w / 2, cy + h / 2],
  [cx - w / 2, cy + h / 2],
];
const WITH_BOX_TEXTS = [
  { text: '2-1-009', score: 0.99, box: box(60, 30) },
  { text: 'サーナイト', score: 0.98, box: box(200, 70) },
  { text: 'Gardevoir', score: 0.97, box: box(200, 100), lang: 'jp' },
  { text: 'Gardevoir', score: 0.97, box: box(202, 101), lang: 'en' },
  { text: 'ス-Ił-トレジ', score: 0.55, box: box(200, 130) },
  { text: 'ほうようポケモン', score: 0.93, box: box(200, 155) },
  { text: 'HP', score: 0.95, box: box(60, 220) },
  // ラベルより上にある数値は採用されないことを確認するためのデコイ
  { text: '200', score: 0.95, box: box(110, 210) },
  { text: '139', score: 0.95, box: box(110, 235) },
  { text: 'ATK', score: 0.95, box: box(60, 260) },
  { text: '76', score: 0.95, box: box(110, 275) },
  { text: 'DEF', score: 0.95, box: box(60, 300) },
  { text: '76', score: 0.95, box: box(110, 315) },
  { text: 'SP.ATK', score: 0.95, box: box(60, 340) },
  { text: '142', score: 0.95, box: box(110, 355) },
  { text: 'SP.DEF', score: 0.95, box: box(60, 380) },
  { text: '131', score: 0.95, box: box(110, 395) },
  { text: 'すばやさ', score: 0.95, box: box(60, 430) },
  { text: 'マジカルシャイン', score: 0.92, box: box(200, 470, 80, 20) },
  { text: 'Dazzling Gleam', score: 0.91, box: box(200, 500, 80, 20), lang: 'en' },
  { text: 'テラバースト', score: 0.9, box: box(200, 530, 60, 20) },
  { text: 'Tera Blast', score: 0.89, box: box(200, 560, 60, 20), lang: 'en' },
  { text: '©Pokémon', score: 0.8, box: box(300, 600, 80, 20) },
  { text: 'MADE IN CHINA', score: 0.78, box: box(300, 620, 80, 20), lang: 'en' },
];

const noBox = suggestFromTexts(NO_BOX_TEXTS);
console.log('=== box なしパターン ===');
console.log(JSON.stringify(noBox, null, 2));

const withBox = suggestFromTexts(WITH_BOX_TEXTS);
console.log('\n=== box ありパターン ===');
console.log(JSON.stringify(withBox, null, 2));

console.log('\n=== 共通アサーション ===');
for (const [label, r] of [
  ['boxなし', noBox],
  ['boxあり', withBox],
]) {
  check(`${label}: pickCode === '2-1-009'`, () =>
    assert.equal(r.pickCode, '2-1-009'),
  );
  check(`${label}: name === 'サーナイト'`, () =>
    assert.equal(r.name, 'サーナイト'),
  );
  check(`${label}: nameEn === 'Gardevoir'`, () =>
    assert.equal(r.nameEn, 'Gardevoir'),
  );
  check(`${label}: rankTier === 'スーパートレジャー'（ス-Ił-トレジ を吸収）`, () =>
    assert.equal(r.rankTier, 'スーパートレジャー'),
  );
  check(`${label}: category === 'ほうようポケモン'`, () =>
    assert.equal(r.category, 'ほうようポケモン'),
  );
  check(`${label}: maxHp=139 atk=76 def=76 spAtk=142 spDef=131`, () => {
    assert.equal(r.maxHp, 139);
    assert.equal(r.atk, 76);
    assert.equal(r.def, 76);
    assert.equal(r.spAtk, 142);
    assert.equal(r.spDef, 131);
  });
  check(`${label}: moveName === 'マジカルシャイン'`, () =>
    assert.equal(r.moveName, 'マジカルシャイン'),
  );
  check(`${label}: moveNameEn === 'Dazzling Gleam'`, () =>
    assert.equal(r.moveNameEn, 'Dazzling Gleam'),
  );
  check(`${label}: specialMoveName === 'テラバースト'`, () =>
    assert.equal(r.specialMoveName, 'テラバースト'),
  );
  check(`${label}: specialMoveNameEn === 'Tera Blast'`, () =>
    assert.equal(r.specialMoveNameEn, 'Tera Blast'),
  );
  check(`${label}: gimmickType === 'テラスタル'`, () =>
    assert.equal(r.gimmickType, 'テラスタル'),
  );
  check(`${label}: すばやさ・ス-Ił-トレジ が名前・技名欄に混入しない`, () => {
    for (const field of [
      r.name,
      r.moveName,
      r.moveNameEn,
      r.specialMoveName,
      r.specialMoveNameEn,
    ]) {
      assert.ok(!field.includes('すばやさ'));
      assert.ok(!field.includes('ス-Ił-トレジ'));
    }
  });
}

// --- 分類（category）判定緩和：漢字混じり・末尾記号付きのパターン ---
const KANJI_CAT_TEXTS = [
  { text: '2-1-009', score: 0.99, box: [] },
  { text: 'サーナイト', score: 0.98, box: [] },
  { text: '雷光ポケモン', score: 0.95, box: [] },
  { text: 'マジカルシャイン', score: 0.92, box: [] },
];
const SUFFIX_CAT_TEXTS = [
  { text: '2-1-009', score: 0.99, box: [] },
  { text: 'サーナイト', score: 0.98, box: [] },
  { text: 'ほうようポケモン・', score: 0.92, box: [] },
  { text: 'マジカルシャイン', score: 0.92, box: [] },
];
const CANI_TEXTS = [
  { text: '2-1-009', score: 0.99, box: [] },
  { text: 'サーナイト', score: 0.98, box: [] },
  { text: 'ほうようポケモン', score: 0.93, box: [] },
  { text: 'ほうようポケモン', score: 0.93, box: [] },
  { text: 'マジカルシャイン', score: 0.92, box: [] },
];

console.log('\n=== 分類（category）判定緩和 ===');
const kanjiCat = suggestFromTexts(KANJI_CAT_TEXTS);
const suffixCat = suggestFromTexts(SUFFIX_CAT_TEXTS);
const dupCat = suggestFromTexts(CANI_TEXTS);

check('漢字混じり分類: category === "雷光ポケモン"', () =>
  assert.equal(kanjiCat.category, '雷光ポケモン'),
);
check('漢字混じり分類: 技名欄に混入しない', () => {
  assert.equal(kanjiCat.moveName, 'マジカルシャイン');
  assert.ok(!kanjiCat.moveName.includes('ポケモン'));
});
check('末尾記号付き分類: category === "ほうようポケモン・"', () =>
  assert.equal(suffixCat.category, 'ほうようポケモン・'),
);
check('末尾記号付き分類: 技名欄に混入しない', () => {
  assert.equal(suffixCat.moveName, 'マジカルシャイン');
  assert.ok(!suffixCat.moveName.includes('ポケモン'));
});
check('二重検出: category === "ほうようポケモン" かつ技名欄に混入しない', () => {
  assert.equal(dupCat.category, 'ほうようポケモン');
  assert.equal(dupCat.moveName, 'マジカルシャイン');
});

if (failures > 0) {
  console.error(`\n${failures} 件のテストが失敗しました`);
  process.exit(1);
}
console.log('\nすべてのテストに成功しました');
