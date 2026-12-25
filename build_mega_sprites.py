#!/usr/bin/env python3
"""
build_mega_sprites.py

ギミックフォーム（メガシンカ / ダイマックス / テラスタル）の
72x72 ドット絵スプライト（front / back）を、通常スプライトから生成する。

単一生成（サーバーの自動生成フックが使うインターフェース）:
  python3 build_mega_sprites.py --pick-id 2-5-007 --gimmick-type tera
  python3 build_mega_sprites.py --pick-id 2-5-007 --gimmick-type メガシンカ

引数:
  --pick-id       対象 pickCode（例: 2-5-007）
  --gimmick-type  mega / dmax / tera、または日本語名
                  （メガシンカ / ダイマックス / テラスタル）。
                  Zワザ / なし は何も生成せず正常終了（exit 0）。
  --input-front   入力 front 画像（未指定: <output-dir>/{pick-id}_front.png）
  --input-back    入力 back 画像（未指定: <output-dir>/{pick-id}_back.png）
  --output-dir    出力ディレクトリ（未指定: battle-app/public/picks/）

出力: {output-dir}/{pick-id}_{suffix}_front.png / _{suffix}_back.png
  （suffix = mega / dmax / tera）

stdout は JSON のみ（成功時に生成したファイルパスを含む）。
人間向けログは stderr に出す。エラー時は非0の終了コードで終了する。

レガシー一括モード（従来動作の互換維持）:
  python3 build_mega_sprites.py --from-normal --pick-codes 2-4-005 2-4-006
"""

import argparse
import json
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

# build_sprites.py の定数を直接参照（rembg 等の重依存を避けるためモジュール import しない）
SPRITE_SIZE = 72
MAX_COLORS = 8
ALPHA_THRESHOLD = 128
OUTLINE_COLOR = (0x14, 0x14, 0x1E)

PICKS_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "battle-app", "public", "picks")

# 日本語名・ローマ字の双方を受け付けられるよう、gimmick_type → 出力サフィックスをマップする
GIMMICK_SUFFIX_MAP = {
    "メガシンカ": "mega",
    "ダイマックス": "dmax",
    "テラスタル": "tera",
    "mega": "mega",
    "dmax": "dmax",
    "tera": "tera",
}

# ギミック非対象（スプライト生成しない）種別
NO_GIMMICK_TYPES = {"Zワザ", "なし"}

# メガフォームのカラーシフト定数（金色・オレンジの光を表現）
MEGA_GOLD_SHIFT = (12, 8, -4)  # R+, G+, B-
MEGA_GLOW_COLOR = (255, 215, 0)  # 金色 (#FFD700)
# ダイマックス：赤黒いオーラ（輪郭の赤黒色）
DMAX_AURA_COLOR = (110, 22, 22)
DMAX_SATURATION = 1.4
DMAX_CONTRAST = 1.18
# テラスタル：結晶/宝石のハイライト（水色系の縁・きらめき）
TERA_EDGE_COLOR = (60, 200, 230)
TERA_CONTRAST = 1.1


def _opaque_mask(arr) -> np.ndarray:
    """アルファ 255 のピクセル（不透明）のマスクを返す。"""
    return arr[:, :, 3] == 255


def apply_mega_color_shift(sprite: Image.Image) -> Image.Image:
    """通常スプライトに金色シフトを適用し、メガフォーム風のカラーリングにする。"""
    arr = np.array(sprite, dtype=np.int16)
    mask = arr[:, :, 3] == 255
    arr[mask, 0] = np.clip(arr[mask, 0] + MEGA_GOLD_SHIFT[0], 0, 255)
    arr[mask, 1] = np.clip(arr[mask, 1] + MEGA_GOLD_SHIFT[1], 0, 255)
    arr[mask, 2] = np.clip(arr[mask, 2] + MEGA_GOLD_SHIFT[2], 0, 255)
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def add_outline(sprite: Image.Image, color) -> Image.Image:
    """不透明ピクセルの輪郭（透明ピクセルに隣接するピクセル）を指定色で再着色する。
    ドット絵サイズで発光・オーラを表現するための共通ヘルパー。"""
    arr = np.array(sprite, dtype=np.uint8)
    opaque = _opaque_mask(arr)
    transparent = arr[:, :, 3] == 0
    dil = ndimage.binary_dilation(transparent, structure=np.ones((3, 3)))
    outline = opaque & dil
    arr[outline, 0] = color[0]
    arr[outline, 1] = color[1]
    arr[outline, 2] = color[2]
    return Image.fromarray(arr, "RGBA")


def _adjust_channel(sprite: Image.Image, amount) -> Image.Image:
    """不透明ピクセルの RGB を中心（128）から amount 倍にスケールする。
    amount > 1 でコントラスト増、amount による彩度感の強調も得られる。"""
    arr = np.array(sprite, dtype=np.float32)
    mask = _opaque_mask(arr.astype(np.uint8))
    rgb = (arr[:, :, :3] - 128.0) * amount + 128.0
    rgb = np.clip(rgb, 0, 255)
    arr[:, :, :3] = np.where(mask[:, :, None], rgb, arr[:, :, :3])
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def add_mega_glow(sprite: Image.Image) -> Image.Image:
    """不透明ピクセルの輪郭を金色に再着色し、メガシンカの発光演出を表現する。"""
    return add_outline(sprite, MEGA_GLOW_COLOR)


def generate_mega_from_normal(normal_front, normal_back):
    """通常スプライトからメガフォームスプライトを生成する（金色シフト + 金色輪郭）。"""
    mega_front = add_mega_glow(apply_mega_color_shift(normal_front))
    mega_back = add_mega_glow(apply_mega_color_shift(normal_back))
    return mega_front, mega_back


def _process_dmax(img: Image.Image) -> Image.Image:
    """ダイマックス風：彩度・コントラストの強調 + 赤黒いオーラ輪郭。"""
    img = _adjust_channel(img, DMAX_SATURATION)
    img = _adjust_channel(img, DMAX_CONTRAST)
    img = add_outline(img, DMAX_AURA_COLOR)
    return img


def generate_dmax_from_normal(normal_front, normal_back):
    """通常スプライトからダイマックス風スプライトを生成する。"""
    return _process_dmax(normal_front), _process_dmax(normal_back)


def _process_tera(img: Image.Image) -> Image.Image:
    """テラスタル風：コントラスト調整 + 明るい部分のきらめき + 水色系の縁。"""
    img = _adjust_channel(img, TERA_CONTRAST)
    arr = np.array(img, dtype=np.float32)
    mask = _opaque_mask(arr.astype(np.uint8))
    brightness = arr[:, :, :3].mean(axis=2)
    sparkle = mask & (brightness > 150)
    arr[sparkle, 0] = np.minimum(arr[sparkle, 0] + 60, 255)
    arr[sparkle, 1] = np.minimum(arr[sparkle, 1] + 60, 255)
    arr[sparkle, 2] = np.minimum(arr[sparkle, 2] + 90, 255)
    img = Image.fromarray(arr.astype(np.uint8), "RGBA")
    img = add_outline(img, TERA_EDGE_COLOR)
    return img


def generate_tera_from_normal(normal_front, normal_back):
    """通常スプライトからテラスタル風スプライトを生成する。"""
    return _process_tera(normal_front), _process_tera(normal_back)


GENERATORS = {
    "mega": generate_mega_from_normal,
    "dmax": generate_dmax_from_normal,
    "tera": generate_tera_from_normal,
}


def _load_input(path: str, side: str) -> Image.Image:
    if not os.path.isfile(path):
        raise FileNotFoundError(f"{side} input not found: {path}")
    return Image.open(path).convert("RGBA")


def generate_single(pick_id, gimmick_type, input_front, input_back, output_dir):
    """単一 pickCode のギミックフォームスプライトを生成し、成功時の JSON を返す。

    Zワザ / なし の場合は何も生成せず generated=False の JSON を返す（正常終了）。
    入力画像欠損時は FileNotFoundError を送出する。
    """
    result = {
        "pick_id": pick_id,
        "gimmick_type": gimmick_type,
        "generated": False,
        "front": None,
        "back": None,
    }

    if gimmick_type in NO_GIMMICK_TYPES:
        print(f"  [skip] {pick_id}: gimmick_type={gimmick_type} は生成対象外", file=sys.stderr)
        return result

    suffix = GIMMICK_SUFFIX_MAP.get(gimmick_type)
    if suffix is None:
        raise ValueError(f"unknown gimmick_type: {gimmick_type}")
    result["suffix"] = suffix

    front_path = input_front or os.path.join(output_dir, f"{pick_id}_front.png")
    back_path = input_back or os.path.join(output_dir, f"{pick_id}_back.png")
    normal_front = _load_input(front_path, "front")
    normal_back = _load_input(back_path, "back")

    generator = GENERATORS[suffix]
    form_front, form_back = generator(normal_front, normal_back)

    out_front = os.path.join(output_dir, f"{pick_id}_{suffix}_front.png")
    out_back = os.path.join(output_dir, f"{pick_id}_{suffix}_back.png")
    form_front.save(out_front)
    form_back.save(out_back)
    print(f"  [saved] {out_front}", file=sys.stderr)
    print(f"  [saved] {out_back}", file=sys.stderr)

    result.update({"generated": True, "front": out_front, "back": out_back})
    return result


def main():
    parser = argparse.ArgumentParser(
        description="ギミックフォーム（メガ/ダイマックス/テラスタル）の 72x72 スプライトを生成する",
    )
    parser.add_argument("--pick-id", help="対象 pickCode（例: 2-5-007）")
    parser.add_argument(
        "--gimmick-type",
        help="mega / dmax / tera または 日本語名（メガシンカ/ダイマックス/テラスタル）",
    )
    parser.add_argument("--input-front", help="入力 front 画像パス")
    parser.add_argument("--input-back", help="入力 back 画像パス")
    parser.add_argument(
        "--output-dir",
        default=PICKS_DIR,
        help=f"出力ディレクトリ (default: {PICKS_DIR})",
    )
    # レガシー一括モード（従来動作の互換維持）
    parser.add_argument(
        "--from-normal",
        action="store_true",
        help="既存の通常スプライトからメガスプライトを生成（PoC・一括）",
    )
    parser.add_argument(
        "--pick-codes",
        nargs="+",
        default=None,
        help="対象 pickCode 一覧（レガシー一括モード）",
    )
    args = parser.parse_args()

    out_dir = os.path.abspath(args.output_dir)
    if not os.path.isdir(out_dir):
        print(f"ERROR: output dir not found: {out_dir}", file=sys.stderr)
        sys.exit(1)

    # レガシー一括モード：従来どおりメガスプライトを一括生成
    if args.from_normal:
        pick_codes = args.pick_codes or ["2-4-005", "2-4-006", "2-5-007"]
        for pick_code in pick_codes:
            print(f"\n== [{pick_code}] ==", file=sys.stderr)
            try:
                generate_single(pick_code, "mega", None, None, out_dir)
            except FileNotFoundError as e:
                print(f"  [skip] {e}", file=sys.stderr)
        return

    if not args.pick_id or not args.gimmick_type:
        print("ERROR: --pick-id と --gimmick-type の指定が必要です", file=sys.stderr)
        sys.exit(1)

    print(f"\n== [{args.pick_id}] {args.gimmick_type} ==", file=sys.stderr)
    try:
        result = generate_single(
            args.pick_id,
            args.gimmick_type,
            args.input_front,
            args.input_back,
            out_dir,
        )
    except FileNotFoundError as e:
        print(f"ERROR: {e}", file=sys.stderr)
        sys.exit(1)
    except ValueError as e:
        print(f"ERROR: {e}", file=sys.stderr)
        sys.exit(1)

    # stdout は JSON のみ（サーバーの execFile がパースするための契約）
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
