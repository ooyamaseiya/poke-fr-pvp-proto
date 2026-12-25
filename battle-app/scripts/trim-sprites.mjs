// public/picks/*_front.png / *_back.png のアルファ透明余白（バウンディングボックス外）を
// 機械的に除去する。*_pick_back.png（カメラ認識用）は絶対に処理しない。
// 外部 PNG ライブラリ（sharp 等）が未インストールのため、環境の python3+Pillow を使う。
// 差分は Git で確認できる前提で上書き保存する。--dry-run で事前確認可能。
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const picksDir = path.resolve(import.meta.dirname, "..", "public", "picks");
const dryRun = process.argv.includes("--dry-run");

const files = fs
  .readdirSync(picksDir)
  .filter((f) => /_(front|back)\.png$/.test(f) && !/_pick_back\.png$/.test(f))
  .map((f) => path.join(picksDir, f))
  .sort();

if (files.length === 0) {
  console.error(`エラー: ${picksDir} に対象 PNG（*_front.png / *_back.png）が見つかりません`);
  process.exit(1);
}

// argv: [--dry-run] <file>...  stdin 経由でプログラムを渡す（-c の引用符問題 avoidance）
const pyCode = `
import sys
from PIL import Image

dry = "--dry-run" in sys.argv
files = [a for a in sys.argv[1:] if not a.startswith("--")]
for p in files:
    with Image.open(p) as im:
        im = im.convert("RGBA")
        bbox = im.getchannel("A").getbbox()
        if bbox is None:
            print(p + "\\tNO_ALPHA_PIXELS\\t" + str(im.size))
            continue
        left, upper, right, lower = bbox
        w, h = im.size
        trim = (left, upper, w - right, h - lower)
        if dry:
            print(p + "\\tDRY_RUN\\t" + str(im.size) + "\\tbbox=" + str(bbox) + "\\ttrim=" + str(trim))
            continue
        if trim == (0, 0, 0, 0):
            print(p + "\\tNO_TRIM\\t" + str(im.size))
            continue
        im.crop((left, upper, right, lower)).save(p, "PNG")
        print(p + "\\tTRIMMED\\t" + str(im.size) + "\\t->\\t(" + str(right - left) + ", " + str(lower - upper) + ")\\ttrim=" + str(trim))
`;

const args = dryRun ? ["--dry-run", ...files] : files;

const run = () =>
  new Promise((resolve, reject) => {
    const child = spawn("python3", ["-", ...args], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.stdin.end(pyCode);
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0 ? resolve(out) : reject(new Error(err || `python3 exited with ${code}`))
    );
  });

run()
  .then((out) => {
    for (const line of out.trim().split("\n")) {
      const [file, status, ...rest] = line.split("\t");
      const name = path.basename(file);
      console.log(`${status === "DRY_RUN" ? "[dry-run]" : status} ${name} ${rest.join(" ")}`);
    }
    console.log(
      `対象 ${files.length} 件${dryRun ? "（dry-run：ファイルは変更されていません）" : " を処理しました"}`
    );
  })
  .catch((err) => {
    console.error(`エラー: ${err.message}`);
    console.error("hint: python3 と Pillow（PIL）がインストールされていることを確認してください");
    process.exit(1);
  });
