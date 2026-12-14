// サーバー SQLite の pokemons テーブルを src/data/pokemonMaster.js として上書き生成する。
// DB ファイル欠損・テーブル読取不能・登録0件時は既存ファイルを壊さないよう非ゼロ終了させる。
// DB パスは第1引数または POKEMON_DB_PATH で上書き可能（既定: server/db/pokemon.sqlite）。
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const dbPath =
  process.argv[2] ||
  process.env.POKEMON_DB_PATH ||
  path.join(root, "server", "db", "pokemon.sqlite");
const outPath = path.join(root, "src", "data", "pokemonMaster.js");

if (!fs.existsSync(dbPath)) {
  console.error(`エラー: SQLite ファイルが見つかりません: ${dbPath}`);
  process.exit(1);
}

let rows;
try {
  const db = new Database(dbPath, { readonly: true });
  try {
    rows = db.prepare("SELECT * FROM pokemons ORDER BY id").all();
  } finally {
    db.close();
  }
} catch (err) {
  console.error(`エラー: pokemons テーブルを読み取れません: ${err.message}`);
  process.exit(1);
}

if (rows.length === 0) {
  console.error(
    `エラー: DB に登録ポケモンが 0 件です（${dbPath}）。pokemonMaster.js を空配列で壊さないため中止。`
  );
  process.exit(1);
}

const entries = rows.map((row) => {
  const type1 = row.type1 || "";
  const type2 = row.type2 || "";
  const moveCategory = row.move_category || "";
  return {
    id: String(row.id),
    name: String(row.name),
    type: type1,
    type1,
    type2,
    maxHp: row.max_hp,
    atk: row.atk ?? null,
    def: row.def ?? null,
    spd: row.spd,
    moveName: String(row.move_name || ""),
    moveType: row.move_type || "",
    moveCategory,
    movePower: row.move_power ?? null,
    isSpecial: moveCategory === "特殊",
    gimmickType: row.gimmick_type || "",
    sprites: {
      front: row.sprite_front || "",
      back: row.sprite_back || "",
    },
  };
});

const str = (v) => JSON.stringify(v);
const val = (v) => (typeof v === "number" || v === null ? String(v) : str(v));

const entriesSource = entries
  .map((p) => {
    const fields = [
      `id: ${str(p.id)}`,
      `name: ${str(p.name)}`,
      `type: ${str(p.type)}`,
      `type1: ${str(p.type1)}`,
      `type2: ${str(p.type2)}`,
      `maxHp: ${val(p.maxHp)}`,
      `atk: ${val(p.atk)}`,
      `def: ${val(p.def)}`,
      `spd: ${val(p.spd)}`,
      `moveName: ${str(p.moveName)}`,
      `moveType: ${str(p.moveType)}`,
      `moveCategory: ${str(p.moveCategory)}`,
      `movePower: ${val(p.movePower)}`,
      `isSpecial: ${p.isSpecial}`,
      `gimmickType: ${str(p.gimmickType)}`,
      `sprites: {
      front: ${str(p.sprites.front)},
      back: ${str(p.sprites.back)},
    },`,
    ];
    return `  {\n    ${fields.join(",\n    ")}\n  }`;
  })
  .join(",\n");

const content = [
  "// scripts/export-pokemon-master.mjs がサーバー SQLite から自動生成したファイル。",
  "// 手編集せず、DB 変更後は npm run export:pokemon で再生成する。",
  "export const POKEMON_MASTER = [",
  entriesSource,
  "];",
  "",
  "export const TEAM_SIZE = 6;",
  "export const LEAD_COUNT = 3;",
  "",
].join("\n");

fs.writeFileSync(outPath, content);
console.log(`エクスポート完了: ${entries.length} 件 → ${outPath}`);
