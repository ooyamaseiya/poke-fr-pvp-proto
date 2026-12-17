#!/usr/bin/env python3
"""
build_mega_sprites.py

メガシンカフォームの 72x72 ドット絵スプライト（front / back）を生成する。

生スクショが揃っている場合:
  python3 build_mega_sprites.py --input-dir raw_mega_screenshots
  （フォルダ名 = pickCode、中身 = {pickCode}_front.png / {pickCode}_back.png のスクショ）

生スクショがない場合（PoC・プレースホルダ生成）:
  python3 build_mega_sprites.py --from-normal
  （既存の通常スプライト {pickCode}_front/back.png を読み込み、
   金色シフト + 輪郭強調でメガフォーム風の画像を生成する）

出力: battle-app/public/picks/{pickCode}_mega_front.png / _mega_back.png
"""

import argparse
import os
import sys

import numpy as np
from PIL import Image

# build_sprites.py の定数を直接参照（rembg 等の重依存を避けるためモジュール import しない）
SPRITE_SIZE = 72
MAX_COLORS = 8
ALPHA_THRESHOLD = 128
OUTLINE_COLOR = (0x14, 0x14, 0x1E)

PICKS_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "battle-app", "public", "picks")

# メガフォームのカラーシフト定数（金色・オレンジの光を表現）
MEGA_GOLD_SHIFT = (12, 8, -4)  # R+, G+, B-
MEGA_GLOW_ALPHA = 200          # 半透明グロー層の不透明度


def apply_mega_color_shift(sprite: Image.Image) -> Image.Image:
    """通常スプライトに金色シフトを適用し、メガフォーム風のカラーリングにする。

    1. RGB に (12, 8, -4) のシフトを適用（金色寄り）
    2. アルファが 255 のピクセルのみを対象（透明部分は無変更）
    """
    arr = np.array(sprite, dtype=np.int16)
    mask = arr[:, :, 3] == 255
    arr[mask, 0] = np.clip(arr[mask, 0] + MEGA_GOLD_SHIFT[0], 0, 255)
    arr[mask, 1] = np.clip(arr[mask, 1] + MEGA_GOLD_SHIFT[1], 0, 255)
    arr[mask, 2] = np.clip(arr[mask, 2] + MEGA_GOLD_SHIFT[2], 0, 255)
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def add_mega_glow(sprite: Image.Image) -> Image.Image:
    """不透明ピクセルの周囲に金色グロー（半透明 1px 環）を付与する。

    メガシンカの発光演出をドット絵サイズで表現するため、
    輪郭ピクセルを金色 (#FFD700 寄り) に再着色する。
    """
    arr = np.array(sprite, dtype=np.uint8)
    alpha = arr[:, :, 3]
    opaque = alpha == 255
    # 輪郭検出（透明ピクセルに隣接する不透明ピクセル）
    from scipy import ndimage
    transparent = alpha == 0
    dil = ndimage.binary_dilation(transparent, structure=np.ones((3, 3)))
    outline = opaque & dil
    # 輪郭を金色に再着色
    arr[outline, 0] = 255
    arr[outline, 1] = 215
    arr[outline, 2] = 0
    return Image.fromarray(arr, "RGBA")


def generate_mega_from_normal(normal_front: Image.Image, normal_back: Image.Image):
    """通常スプライトからメガフォームスプライトを生成する。

    1. 金色シフト
    2. 輪郭の金色再着色
    """
    mega_front = apply_mega_color_shift(normal_front)
    mega_front = add_mega_glow(mega_front)
    mega_back = apply_mega_color_shift(normal_back)
    mega_back = add_mega_glow(mega_back)
    return mega_front, mega_back


def process_pick_code(pick_code: str, out_dir: str) -> bool:
    """指定 pickCode の通常スプライトからメガスプライトを生成する。"""
    front_path = os.path.join(out_dir, f"{pick_code}_front.png")
    back_path = os.path.join(out_dir, f"{pick_code}_back.png")

    if not os.path.isfile(front_path) or not os.path.isfile(back_path):
        print(f"  [skip] {pick_code}: normal sprites not found")
        return False

    normal_front = Image.open(front_path).convert("RGBA")
    normal_back = Image.open(back_path).convert("RGBA")

    mega_front, mega_back = generate_mega_from_normal(normal_front, normal_back)

    out_front = os.path.join(out_dir, f"{pick_code}_mega_front.png")
    out_back = os.path.join(out_dir, f"{pick_code}_mega_back.png")
    mega_front.save(out_front)
    mega_back.save(out_back)
    print(f"  [saved] {out_front}")
    print(f"  [saved] {out_back}")
    return True


def main():
    parser = argparse.ArgumentParser(
        description="メガシンカフォームの 72x72 ドット絵スプライトを生成する",
    )
    parser.add_argument(
        "--from-normal",
        action="store_true",
        help="既存の通常スプライトから金色シフトでメガスプライトを生成（PoC）",
    )
    parser.add_argument(
        "--pick-codes",
        nargs="+",
        default=["2-4-005", "2-4-006", "2-5-007"],
        help="対象 pickCode 一覧 (default: 2-4-005 2-4-006 2-5-007)",
    )
    parser.add_argument(
        "--output-dir",
        default=PICKS_DIR,
        help=f"出力ディレクトリ (default: {PICKS_DIR})",
    )
    args = parser.parse_args()

    out_dir = os.path.abspath(args.output_dir)
    if not os.path.isdir(out_dir):
        print(f"ERROR: output dir not found: {out_dir}")
        sys.exit(1)

    n_ok = 0
    n_skip = 0
    for pick_code in args.pick_codes:
        print(f"\n== [{pick_code}] ==")
        if process_pick_code(pick_code, out_dir):
            n_ok += 1
        else:
            n_skip += 1

    print(f"\n== SUMMARY: {n_ok} generated, {n_skip} skipped ==")


if __name__ == "__main__":
    main()
