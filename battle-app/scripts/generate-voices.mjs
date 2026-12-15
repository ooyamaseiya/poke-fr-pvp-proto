// ja.json の voice 定義・動的シーン接続パーツ・ポケモン名・技名と manifest.json を
// VOICEVOX Engine へ一括生成する。
// Python 環境に依存しない（Node 22 標準の fetch と node:fs のみ）
// 生成先：public/voices/ja/（speakKey / speakDynamic がそのまま再生する URL）
// 既に存在する .wav はスキップし、--force 指定時のみ再生成する。
// manifest.json（名→相対パス）は名前から確実に WAV を引けるように出力し、
// 日本語ファイル名・URLエンコードによる環境差異を防ぐ

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { POKEMON_MASTER } from "../src/data/pokemonMaster.js";

const BASE_DIR = path.dirname(fileURLToPath(import.meta.url));
const jaLocale = JSON.parse(
  readFileSync(
    path.join(BASE_DIR, "..", "src", "i18n", "locales", "ja.json"),
    "utf8",
  ),
);

// 動的シークエンスの接続パーツ：固定テキスト（battleTts.js 側も同一パスを参照）
const PART_TEXTS = {
  confirm_prompt: "これでよければオッケーをおしてねなのだ！",
  particle_no: "の",
  fainted_suffix: "はたおれたのだ！",
  and_conjunction: "と",
};

function parseArgs(argv) {
  // Dev Container 既定値：voicevox-engine サービス名で直接疎通する
  const args = {
    url: "http://voicevox-engine:50021",
    speaker: 3,
    speed: 1.1,
    force: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--url" && argv[i + 1]) args.url = argv[++i];
    else if (argv[i] === "--speaker" && argv[i + 1])
      args.speaker = Number(argv[++i]);
    else if (argv[i] === "--speed" && argv[i + 1])
      args.speed = Number(argv[++i]);
    else if (argv[i] === "--force") args.force = true;
  }
  return args;
}

async function synthesize(baseUrl, speaker, speed, text) {
  const queryRes = await fetch(
    `${baseUrl}/audio_query?text=${encodeURIComponent(text)}&speaker=${speaker}`,
    { method: "POST" },
  );
  if (!queryRes.ok) {
    throw new Error(`audio_query failed: HTTP ${queryRes.status}`);
  }
  const audioQuery = await queryRes.json();
  // ゲームのテンポに合わせるため既定で少し速くする
  audioQuery.speedScale = speed;
  const synRes = await fetch(`${baseUrl}/synthesis?speaker=${speaker}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(audioQuery),
  });
  if (!synRes.ok) {
    throw new Error(`synthesis failed: HTTP ${synRes.status}`);
  }
  return Buffer.from(await synRes.arrayBuffer());
}

// server/db/pokemon.sqlite が存在する場合は全レコードを読む（DB 全体の対象生成）
async function loadDbPokemons() {
  const dbFile = path.join(BASE_DIR, "..", "server", "db", "pokemon.sqlite");
  if (!existsSync(dbFile)) return [];
  try {
    const { default: Database } = await import("better-sqlite3");
    const db = new Database(dbFile, { readonly: true });
    const rows = db
      .prepare("SELECT id, name, move_name, special_move_name FROM pokemons")
      .all();
    db.close();
    return rows;
  } catch (err) {
    console.warn(`SQLite 読み込み失敗、DB レコードをスキップ: ${err.message}`);
    return [];
  }
}

async function main() {
  const { url, speaker, speed, force } = parseArgs(process.argv.slice(2));
  const outDir = path.join(BASE_DIR, "..", "public", "voices", "ja");
  mkdirSync(outDir, { recursive: true });
  mkdirSync(path.join(outDir, "parts"), { recursive: true });
  mkdirSync(path.join(outDir, "pokemon"), { recursive: true });
  mkdirSync(path.join(outDir, "move"), { recursive: true });

  // ポケモン・技のソース：POKEMON_MASTER + DB 全レコード（id で重複排除）
  const dbPokemons = await loadDbPokemons();
  const pokemonMap = new Map();
  for (const p of POKEMON_MASTER) {
    if (p.id) {
      pokemonMap.set(String(p.id), {
        id: String(p.id),
        name: p.name,
        moveName: p.moveName,
        specialMoveName: "",
      });
    }
  }
  for (const p of dbPokemons) {
    if (!p.id || !p.name) continue;
    const key = String(p.id);
    const existing = pokemonMap.get(key);
    if (existing) {
      // POKEMON_MASTER 生成物にはギミック技名が欠落するため、
      // 技ボイスの網羅性のために DB 側フィールドで補完する
      existing.specialMoveName =
        existing.specialMoveName || p.special_move_name || "";
    } else {
      pokemonMap.set(key, {
        id: key,
        name: p.name,
        moveName: p.move_name || "",
        specialMoveName: p.special_move_name || "",
      });
    }
  }
  const pokemons = [...pokemonMap.values()];

  // 技名：通常技（moveName）とギミック技（specialMoveName）を重複排除し、
  // 名ハッシュ（djb2）で決定的なファイル名を付ける。技集合が変化しても
  // 既存ファイル名が崩れない（m_XXX の位置番号は並べ替えで全ファイルが
  // ずれるため採用しない）
  const moveNames = [...new Set(
    pokemons.flatMap((p) => [p.moveName, p.specialMoveName]),
  )]
    .filter((n) => typeof n === "string" && n.trim() !== "")
    .sort((a, b) => a.localeCompare(b, "ja"));
  const moveFiles = {};
  for (const name of moveNames) {
    let hash = 5381;
    for (let i = 0; i < name.length; i += 1) {
      hash = (hash * 33) ^ name.charCodeAt(i);
    }
    hash >>>= 0;
    moveFiles[name] = `move/m_${hash.toString(16).padStart(8, "0")}.wav`;
  }

  // manifest.json：名→相対パス（client 側は名前で解決）
  const manifest = { pokemon: {}, moves: {} };
  for (const p of pokemons) {
    if (!manifest.pokemon[p.name]) {
      manifest.pokemon[p.name] = `pokemon/${p.id}.wav`;
    }
  }
  for (const [name, file] of Object.entries(moveFiles)) {
    manifest.moves[name] = file;
  }

  const jobs = [];
  for (const [key, text] of Object.entries(jaLocale.voice)) {
    jobs.push({ file: `${key}.wav`, text });
  }
  for (const [partKey, text] of Object.entries(PART_TEXTS)) {
    jobs.push({ file: `parts/${partKey}.wav`, text });
  }
  for (const p of pokemons) {
    jobs.push({ file: `pokemon/${p.id}.wav`, text: `${p.name}！` });
  }
  for (const [name, file] of Object.entries(moveFiles)) {
    jobs.push({ file, text: `${name}！` });
  }

  console.log(
    `Generating ${jobs.length} voices from ${url} (speaker=${speaker}, speed=${speed})`,
  );
  let skipped = 0;
  let failed = 0;
  for (const job of jobs) {
    const outPath = path.join(outDir, job.file);
    if (!force && existsSync(outPath)) {
      skipped += 1;
      continue;
    }
    try {
      const wav = await synthesize(url, speaker, speed, job.text);
      writeFileSync(outPath, wav);
      console.log(`  ok: ${job.file} (${wav.length} bytes) <- ${job.text}`);
    } catch (err) {
      failed += 1;
      console.error(`  fail: ${job.file}: ${err.message}`);
    }
  }
  writeFileSync(
    path.join(outDir, "manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  console.log(
    `Done. generated=${jobs.length - skipped - failed}, skipped=${skipped}, failed=${failed}`,
  );
  if (failed > 0) {
    process.exit(1);
  }
}

main();
