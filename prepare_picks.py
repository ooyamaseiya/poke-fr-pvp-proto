#!/usr/bin/env python3
"""
prepare_picks.py

ピック画像・立ち絵スプライトの一括準備スクリプト。

ポケモンごとに3枚の元画像（表裏合体ピック .webp ＋ 前姿スクショ ＋ 後ろ姿スクショ）を
フォルダに入れておくだけで、以下の処理を自動実行する:

1. 表裏合体 .webp から **裏面ピックのみ** を2段階クロップして PNG 化
   - 第1段階: 下半分を粗切り
   - 第2段階: 不透明ピクセルのバウンディングボックスを自動検出（8pxパッド付）
   - 透過がある場合は白背景に合成（OCR の精度安定化）
2. 切り出した裏面画像から **pickCode**（例: 3-2-001）を自動取得
   - ocr_server の /ocr-upright を最優先
   - フォールバック: 元ファイル名
   - 最終フォールバック: unknown_<フォルダ名>
3. 前・後ろのスクショ2枚から **72x72 ドット絵** を生成
   - 既存 build_sprites.py のパイプラインを再利用
   - crop_ui -> remove_background -> trim_and_square -> dotify
4. 管理画面の自動検出ルールに合わせ battle-app/public/picks/ へ出力
   - <pickCode>_front.png   (72x72 ドット絵 RGBA)
   - <pickCode>_back.png    (72x72 ドット絵 RGBA)
   - <pickCode>_pick_back.png (裏面ピックの正立画像 RGB・白背景)

使い方:
  python3 prepare_picks.py --test   # 最初の1フォルダのみ処理（動作確認・切り出しチェック）
  python3 prepare_picks.py          # 全フォルダをバッチ処理（3ファイル揃っていればスキップ）
  python3 prepare_picks.py --force  # 出力先ファイルが既に存在しても上書き再生成
"""

import argparse
import io
import json
import os
import re
import sys
import urllib.error
import urllib.request
import uuid

import numpy as np
from PIL import Image

# ----------------------------- 定数 -----------------------------
# pickCode 正規表現（例: 3-2-001）
PICK_CODE_RE = re.compile(r"\b(\d+-\d+-\d{2,3})\b")
# 元ファイル名からのフォールバック用（例: 3-2-001_kira.webp -> 3-2-001）
FILENAME_PICK_CODE_RE = re.compile(r"(\d+-\d+-\d{2,3})")
# スクショとして扱う画像拡張子（.webp はピック画像用）
IMAGE_EXTS = (".png", ".jpg", ".jpeg")
# バウンディングボックスの上下左右パッド (px)
PAD = 8
# OCR サーバーへのリクエストタイムアウト (秒)
OCR_TIMEOUT = 15


# ----------------------------- 解析 -----------------------------
def natural_key(name: str):
    """自然順ソート用のキー（1, 2, 10 の順になる）."""
    key = []
    for s in re.split(r"(\d+)", name):
        if s.isdigit():
            key.append((0, int(s), ""))
        else:
            key.append((1, 0, s.lower()))
    return key


# ----------------------------- Step 1: 裏面ピックの2段階クロップ -----------------------------
def extract_pick_back(webp_path):
    """表裏合体 .webp から裏面ピックのみを切り出す。

    1. 下半分を粗切り
    2. 不透明ピクセルのバウンディングボックスを自動検出（8pxパッド付）
       - 透過画像: alpha > 10 を対象
       - 不透明画像（白背景など）: r/g/b < 245 を対象
       - マスクが空の場合は固定比率 (0.27w, 0.52h)-(0.73w, h) で元画像から切り出し
    3. 透過部分がある場合は白背景にアルファ合成し、正立の RGB 画像を返す
    """
    img = Image.open(webp_path).convert("RGBA")
    w, h = img.size

    # --- 第1段階（粗切り）: 下半分 ---
    half = img.crop((0, int(h * 0.50), w, h))

    # --- 第2段階（バウンディングボックス自動検出） ---
    arr = np.array(half, dtype=np.uint8)
    alpha = arr[:, :, 3]
    has_transparent = bool((alpha < 255).any())
    if has_transparent:
        mask = alpha > 10
    else:
        mask = (
            (arr[:, :, 0] < 245)
            | (arr[:, :, 1] < 245)
            | (arr[:, :, 2] < 245)
        )

    if mask.any():
        ys, xs = np.where(mask)
        x0, y0 = int(xs.min()), int(ys.min())
        x1, y1 = int(xs.max()), int(ys.max())
        # 上下左右 8px の余白を付け、画像範囲外に出ないようクランプ
        x0 = max(0, x0 - PAD)
        y0 = max(0, y0 - PAD)
        x1 = min(half.width, x1 + PAD + 1)
        y1 = min(half.height, y1 + PAD + 1)
        print(f"    [crop] bbox=({x0},{y0})-({x1},{y1}) on {half.width}x{half.height}")
        cropped = half.crop((x0, y0, x1, y1))
    else:
        # フォールバック: 元画像から固定比率で切り出し
        box = (int(w * 0.27), int(h * 0.52), int(w * 0.73), h)
        print(f"    [crop] mask empty -> fallback fixed ratio {box}")
        cropped = img.crop(box)

    # --- 白背景合成（OCR の精度を安定させる） ---
    alpha_min = cropped.getchannel("A").getextrema()[0]
    if alpha_min < 255:
        white = Image.new("RGB", cropped.size, (255, 255, 255))
        white.paste(cropped, (0, 0), cropped.getchannel("A"))
        return white
    return cropped.convert("RGB")


# ----------------------------- Step 2: pickCode の自動取得 -----------------------------
def build_multipart(body: bytes, filename: str):
    """multipart/form-data ボディを構築する（単一の 'image' フィールド）。

    ocr_server/test_extract.py と同じ方式（標準ライブラリ urllib のみ）。
    """
    boundary = f"----OcrPrepareBoundary{uuid.uuid4().hex}"
    header = (
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="image"; filename="{filename}"\r\n'
        "Content-Type: application/octet-stream\r\n"
        "\r\n"
    )
    footer = f"\r\n--{boundary}--\r\n"
    body_bytes = header.encode("utf-8") + body + footer.encode("utf-8")
    content_type = f"multipart/form-data; boundary={boundary}"
    return body_bytes, content_type


def ocr_pick_code(pick_back_img, ocr_url):
    """裏面画像を OCR サーバーに POST し、texts から pickCode を探す。

    見つからなければ None。接続エラー等では例外を送出する。
    """
    buf = io.BytesIO()
    pick_back_img.save(buf, format="PNG")
    body, content_type = build_multipart(buf.getvalue(), "pick_back.png")
    req = urllib.request.Request(
        ocr_url,
        data=body,
        headers={"Content-Type": content_type},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=OCR_TIMEOUT) as resp:
        payload = json.loads(resp.read().decode("utf-8"))
    for entry in payload.get("texts", []):
        m = PICK_CODE_RE.search(str(entry.get("text", "")))
        if m:
            return m.group(1)
    return None


def resolve_pick_code(pick_back_img, webp_path, ocr_url, folder_name):
    """pickCode を優先順位で決定する。

    1. OCR サーバーへの問い合わせ（最優先）
    2. 元ファイル名からのフォールバック
    3. 最終フォールバック: unknown_<フォルダ名>

    Returns:
        (pick_code, source)  source: "ocr" / "filename" / "unknown"
    """
    # --- 1. OCR サーバー（最優先） ---
    try:
        code = ocr_pick_code(pick_back_img, ocr_url)
        if code:
            return code, "ocr"
        print(f"    [pickCode] WARNING: OCR server found no matching text")
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError,
            json.JSONDecodeError, OSError) as exc:
        print(f"    [pickCode] WARNING: OCR server unavailable ({exc})")
    # --- 2. 元ファイル名からのフォールバック ---
    m = FILENAME_PICK_CODE_RE.search(os.path.basename(webp_path))
    if m:
        return m.group(1), "filename"
    # --- 3. 最終フォールバック ---
    return f"unknown_{folder_name}", "unknown"


# ----------------------------- Step 3: スクショのドット絵化 -----------------------------
def build_view_sprite(screenshot_path, view, out_dir, pick_code, test_mode):
    """1枚のスクショに build_sprites のパイプラインを適用し、保存先を返す."""
    # 既存 build_sprites.py のパイプラインをそのまま再利用（重複実装を避ける）。
    # 遅延 import で、--help 等のヘルプ表示時に rembg 等の重依存が不要になる。
    from build_sprites import crop_ui, remove_background, trim_and_square, dotify, verify

    img = Image.open(screenshot_path).convert("RGBA")
    sprite = dotify(trim_and_square(remove_background(crop_ui(img)), view))
    out_path = os.path.join(out_dir, f"{pick_code}_{view}.png")
    sprite.save(out_path)
    print(f"    [saved] {out_path}")
    verify(sprite, out_path, detailed=test_mode)
    return out_path


# ----------------------------- メイン -----------------------------
def main():
    parser = argparse.ArgumentParser(
        description="ポケモンごとの元画像（表裏合体 .webp + 前後スクショ）から "
                    "裏面ピック画像と 72x72 ドット絵スプライトを一括生成する",
    )
    parser.add_argument("--input-dir", default="raw_images",
                        help="入力ルートディレクトリ (default: raw_images)")
    parser.add_argument("--output-dir", default="battle-app/public/picks",
                        help="出力ディレクトリ (default: battle-app/public/picks)")
    parser.add_argument("--ocr-url", default="http://127.0.0.1:8001/ocr-upright",
                        help="OCR エンドポイント URL (default: http://127.0.0.1:8001/ocr-upright)")
    parser.add_argument("--test", action="store_true",
                        help="最初の1フォルダのみ処理して終了（動作確認・切り出しチェック用）")
    parser.add_argument("--force", action="store_true",
                        help="出力先3ファイルが既に存在する場合でも上書き再生成する")
    args = parser.parse_args()

    input_dir = os.path.abspath(args.input_dir)
    output_dir = os.path.abspath(args.output_dir)
    if not os.path.isdir(input_dir):
        print(f"ERROR: input dir not found: {input_dir}")
        sys.exit(1)

    folders = [
        os.path.join(input_dir, name)
        for name in os.listdir(input_dir)
        if os.path.isdir(os.path.join(input_dir, name))
    ]
    folders.sort(key=lambda p: natural_key(os.path.basename(p)))
    if not folders:
        print(f"ERROR: no subdirectories found in {input_dir}/")
        sys.exit(1)
    if args.test:
        folders = folders[:1]
        print(f"== TEST MODE: processing first folder only: {os.path.basename(folders[0])} ==")

    os.makedirs(output_dir, exist_ok=True)

    n_ok = 0
    n_skip = 0
    n_warn = 0
    unknown_folders = []

    for folder in folders:
        folder_name = os.path.basename(folder)
        print(f"\n== [{folder_name}] ==")

        try:
            entries = [
                f for f in os.listdir(folder)
                if os.path.isfile(os.path.join(folder, f))
            ]
            # ピック画像: .webp（1枚）
            webp_files = [f for f in entries if f.lower().endswith(".webp")]
            # スクショ画像: .webp 以外の画像。作成日時が古いほうが front / 新しいほうが back
            shot_files = [f for f in entries if f.lower().endswith(IMAGE_EXTS)]
            shot_files.sort(key=lambda f: (os.path.getmtime(os.path.join(folder, f)), f))

            if len(webp_files) != 1:
                print(f"  [skip] no exactly one pick image (.webp): {webp_files}")
                n_warn += 1
                continue
            if len(shot_files) < 2:
                print(f"  [skip] fewer than 2 screenshots: {shot_files}")
                n_warn += 1
                continue

            webp_path = os.path.join(folder, webp_files[0])
            front_path = os.path.join(folder, shot_files[0])
            back_path = os.path.join(folder, shot_files[1])

            # --- Step 1: 裏面ピックの切り出し ---
            pick_back_img = extract_pick_back(webp_path)

            # --- Step 2: pickCode の自動取得 ---
            pick_code, source = resolve_pick_code(
                pick_back_img, webp_path, args.ocr_url, folder_name
            )
            print(f"  [pickCode] {pick_code} (source={source})")
            if source == "unknown":
                unknown_folders.append(folder_name)

            # --- 増分処理: 3ファイル揃っていればスキップ ---
            out_front = os.path.join(output_dir, f"{pick_code}_front.png")
            out_back = os.path.join(output_dir, f"{pick_code}_back.png")
            out_pick_back = os.path.join(output_dir, f"{pick_code}_pick_back.png")
            if not args.force and all(os.path.isfile(p) for p in (out_front, out_back, out_pick_back)):
                print(f"  [skip] outputs already exist (use --force to overwrite)")
                n_skip += 1
                continue

            # --- 裏面ピックの保存（RGB・白背景） ---
            pick_back_img.save(out_pick_back)
            print(f"    [saved] {out_pick_back}")

            # --- Step 3: スクショ2枚のドット絵化 ---
            for path, view in ((front_path, "front"), (back_path, "back")):
                build_view_sprite(path, view, output_dir, pick_code, args.test)

            n_ok += 1
        except Exception as exc:
            print(f"  [error] {exc}")
            n_warn += 1
            continue

    # --- Step 5: サマリー ---
    print("\n================ SUMMARY ================")
    print(f"  success: {n_ok}  skipped: {n_skip}  warnings/errors: {n_warn}")
    if unknown_folders:
        print("  pickCode acquisition failed (unknown_ fallback):")
        for name in unknown_folders:
            print(f"    - {name}")


if __name__ == "__main__":
    main()
