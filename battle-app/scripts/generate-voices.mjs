// ja.json の voice 定義から VOICEVOX Engine へ一括音声生成する。
// Python 環境に依存しない（Node 22 標準の fetch と node:fs のみ）
// 生成先：public/voices/ja/${key}.wav（speakKey がそのまま再生する URL）

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BASE_DIR = path.dirname(fileURLToPath(import.meta.url));
const jaLocale = JSON.parse(
  readFileSync(
    path.join(BASE_DIR, "..", "src", "i18n", "locales", "ja.json"),
    "utf8",
  ),
);

function parseArgs(argv) {
  // Dev Container 既定値：voicevox-engine サービス名で直接疎通する
  const args = { url: "http://voicevox-engine:50021", speaker: 3, speed: 1.1 };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--url" && argv[i + 1]) args.url = argv[++i];
    else if (argv[i] === "--speaker" && argv[i + 1]) args.speaker = Number(argv[++i]);
    else if (argv[i] === "--speed" && argv[i + 1]) args.speed = Number(argv[++i]);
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

const { url, speaker, speed } = parseArgs(process.argv.slice(2));
const outDir = path.join(BASE_DIR, "..", "public", "voices", "ja");
mkdirSync(outDir, { recursive: true });

const entries = Object.entries(jaLocale.voice);
console.log(`Generating ${entries.length} voices from ${url} (speaker=${speaker}, speed=${speed})`);

let failed = 0;
for (const [key, text] of entries) {
  try {
    const wav = await synthesize(url, speaker, speed, text);
    writeFileSync(path.join(outDir, `${key}.wav`), wav);
    console.log(`  ok: ${key}.wav (${wav.length} bytes)`);
  } catch (err) {
    failed += 1;
    console.error(`  fail: ${key}: ${err.message}`);
  }
}

if (failed > 0) {
  console.error(`${failed}/${entries.length} voices failed`);
  process.exit(1);
}
console.log("Done.");
