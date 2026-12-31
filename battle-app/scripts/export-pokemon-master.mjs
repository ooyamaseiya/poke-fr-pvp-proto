// E2E・シミュレーション用の静的スナップショットを src/data/pokemonMaster.js として生成する。
// フロントエンドは実行時に /api/pokemons（SQLite）を直接読むため、このファイルは
// テスト固定データ・CLI シミュレーションのデータ源としてのみ使用される。
// DB パスは第1引数または POKEMON_DB_PATH で上書き可能（既定: server/db/data/pokemon.sqlite）。
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const dbPath =
  process.argv[2] ||
  process.env.POKEMON_DB_PATH ||
  path.join(root, "server", "db", "data", "pokemon.sqlite");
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
  // 未設定（'' / null）の項目は megaForm から落として、適用側で通常値へフォールバックさせる
  const megaForm = {};
  if (row.mega_name) megaForm.name = row.mega_name;
  if (row.mega_type1) megaForm.type1 = row.mega_type1;
  if (row.mega_type2) megaForm.type2 = row.mega_type2;
  if (row.mega_atk != null) megaForm.atk = row.mega_atk;
  if (row.mega_def != null) megaForm.def = row.mega_def;
  if (row.mega_spd != null) megaForm.spd = row.mega_spd;
  const megaFront = row.mega_sprite_front || "";
  const megaBack = row.mega_sprite_back || "";
  if (megaFront || megaBack) megaForm.sprites = { front: megaFront, back: megaBack };
  // ギミックスプライト：gimmick_sprite_* を優先、空なら mega_sprite_* をフォールバック
  const gimmickFront = row.gimmick_sprite_front || row.mega_sprite_front || "";
  const gimmickBack = row.gimmick_sprite_back || row.mega_sprite_back || "";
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
    // is_floating カラム未追加時は undefined → false になるよう Boolean 化
    isFloating: Boolean(row.is_floating),
    sprites: {
      front: row.sprite_front || "",
      back: row.sprite_back || "",
    },
    gimmickSprites:
      gimmickFront || gimmickBack
        ? { front: gimmickFront, back: gimmickBack }
        : null,
    megaForm: Object.keys(megaForm).length ? megaForm : null,
  };
});

const str = (v) => JSON.stringify(v);
const val = (v) => (typeof v === "number" || v === null ? String(v) : str(v));

const megaFormSource = (mf) => {
  if (!mf) return "megaForm: null";
  const f = [];
  if (mf.name !== undefined) f.push(`name: ${str(mf.name)}`);
  if (mf.type1 !== undefined) f.push(`type1: ${str(mf.type1)}`);
  if (mf.type2 !== undefined) f.push(`type2: ${str(mf.type2)}`);
  if (mf.atk !== undefined) f.push(`atk: ${val(mf.atk)}`);
  if (mf.def !== undefined) f.push(`def: ${val(mf.def)}`);
  if (mf.spd !== undefined) f.push(`spd: ${val(mf.spd)}`);
  if (mf.sprites) {
    f.push(`sprites: {\n      front: ${str(mf.sprites.front)},\n      back: ${str(mf.sprites.back)},\n    }`);
  }
  return `megaForm: {\n      ${f.join(",\n      ")}\n    }`;
};

const gimmickSpritesSource = (gs) => {
  if (!gs) return "gimmickSprites: null";
  return `gimmickSprites: {\n      front: ${str(gs.front)},\n      back: ${str(gs.back)},\n    }`;
};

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
      `isFloating: ${p.isFloating}`,
      `sprites: {
      front: ${str(p.sprites.front)},
      back: ${str(p.sprites.back)},
    }`,
      gimmickSpritesSource(p.gimmickSprites),
      megaFormSource(p.megaForm),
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
